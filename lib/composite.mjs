import COMPOSITE_CALIBRATION from "./composite-calibration.mjs";

/**
 * Compute a model-mean-imputed composite capability score for the current catalog.
 *
 * The score has five independent, equally weighted slots:
 *
 *   1. Artificial Analysis Coding Agent Index v2.1 (exact model variant)
 *   2. Epoch AI general Capabilities Index (ECI)
 *   3. Epoch AI Software Engineering ECI
 *   4. DesignArena Web Apps (agentic) — the data key stays `frontend`
 *   5. DesignArena Fullstack
 *
 * Raw benchmark scales have very different distributions. Each observed slot is
 * converted against a versioned, frozen reference distribution. Each Epoch
 * scale is linked to Coding Agent through models measured on both. Each
 * DesignArena scale is linked to the mean of the available Coding Agent and
 * Epoch scores using a monotone fit on paired observations from the overlap.
 * A quarter percentile point at each end of the reference range is reserved for
 * monotone extrapolation beyond the frozen reference. The reference does not move
 * when the current catalog changes. For each model, every
 * missing slot is assigned that model's mean observed percentile. Algebraically
 * the five-slot result is therefore exactly the mean of the available
 * percentiles: missing fields cannot move its base score up or down. A row with
 * no reliable observed slot receives the neutral fallback 50.
 *
 * The final pass enforces one coverage-neutral ordering invariant. If model A
 * has reliable values for every slot observed for model B, and A is no worse in
 * any of those slots (strictly better in at least one), B's missing slots must
 * not make B rank above A. B (the less-covered row) is lowered just below A;
 * A is never raised (CR-65.3). Coverage strictly increases along every
 * constraint, so the relationship graph is acyclic.
 */

export const DEFAULT_MIN_DA_BATTLES = 200;
const SLOT_KEYS = [
  "aa_coding_agent",
  "epoch_eci",
  "epoch_eci_software",
  "designarena_frontend",
  "designarena_fullstack",
];
export const COMPOSITE_DEFINITION = Object.freeze({
  version: "composite-v5-coding-agent-v2.1",
  slotCount: SLOT_KEYS.length,
  slots: Object.freeze(SLOT_KEYS),
});

export const ANCHOR_SLOT = "aa_coding_agent";
const EPOCH_SLOTS = SLOT_KEYS.filter((key) => key.startsWith("epoch_"));
const CORE_SLOTS = [ANCHOR_SLOT, ...EPOCH_SLOTS];
const DESIGNARENA_SLOTS = SLOT_KEYS.filter((key) => key.startsWith("designarena_"));

const SLOT_COUNT = SLOT_KEYS.length;
const NEUTRAL_SCORE = 50;
const REFERENCE_HEADROOM = 0.25;
const DOMINANCE_MARGIN = 0.1;
const PROJECTION_TOLERANCE = 1e-9;

const finiteOrNull = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
const clamp100 = (value) => Math.max(0, Math.min(100, value));
const mean = (values) => values.reduce((total, value) => total + value, 0) / values.length;

// Stabilize frozen knots across JS engines. This precision is far finer than
// the source ratings while keeping calibration bytes reproducible.
const referencePrecision = (value) => Number(value.toFixed(10));

// Standard Elo expected score against a fixed 1000-rated reference opponent,
// expressed on the Composite's 0..100 scale.
const eloExpectedScore = (elo) => referencePrecision(100 / (1 + 10 ** ((1000 - elo) / 400)));

// Empirical percentile over unique values. Using unique values prevents duplicate
// source aliases or cloned catalog rows from changing everybody else's score.
// A one-value source has no relative information, so its sole value is neutral.
function percentile(value, sortedUniqueValues) {
  if (sortedUniqueValues.length <= 1) return NEUTRAL_SCORE;
  const index = sortedUniqueValues.indexOf(value);
  if (index < 0) throw new Error(`composite percentile value missing from distribution: ${value}`);
  return (index / (sortedUniqueValues.length - 1)) * 100;
}

export const MIN_LINK_COHORT = 10;

// CR-65.2: link the scales inside the common cohort. A sparse board with too
// few overlapping observations keeps its own scale.
function linkCohort(effective, key, targetPercentile) {
  const pairs = new Map();
  for (const { slots } of effective) {
    if (slots[key] == null) continue;
    const target = targetPercentile(slots);
    if (target != null) pairs.set(`${slots[key]}|${target}`, [slots[key], target]);
  }
  if (pairs.size < MIN_LINK_COHORT) return null;
  if (DESIGNARENA_SLOTS.includes(key)) return monotonePairedLink(pairs.values());
  return {
    values: [...pairs.values()].map(([value]) => value).sort((a, b) => a - b),
    anchors: [...pairs.values()].map(([, target]) => target).sort((a, b) => a - b),
  };
}

// Pool adjacent ratings whose mean anchors do not increase, retaining the
// weight of each distinct (rating, target) pair. Use the center of each pool
// as a knot so interpolation preserves distinctions between different ratings.
function monotonePairedLink(pairs) {
  const targetsByRating = new Map();
  for (const [rating, target] of pairs) {
    if (!targetsByRating.has(rating)) targetsByRating.set(rating, []);
    targetsByRating.get(rating).push(target);
  }
  const values = [...targetsByRating.keys()].sort((a, b) => a - b);
  if (values.length < MIN_LINK_COHORT) return null;

  const blocks = [];
  for (const rating of values) {
    const targets = targetsByRating.get(rating).sort((a, b) => a - b);
    blocks.push({ ratingSum: rating * targets.length, targetSum: targets.reduce((a, b) => a + b, 0), count: targets.length });
    while (blocks.length >= 2) {
      const right = blocks.at(-1);
      const left = blocks.at(-2);
      if (left.targetSum / left.count < right.targetSum / right.count) break;
      blocks.splice(-2, 2, {
        ratingSum: left.ratingSum + right.ratingSum,
        targetSum: left.targetSum + right.targetSum,
        count: left.count + right.count,
      });
    }
  }
  if (blocks.length < 2) return null;
  return {
    values: blocks.map(({ ratingSum, count }) => ratingSum / count),
    anchors: blocks.map(({ targetSum, count }) => targetSum / count),
  };
}

/** Mid-rank position (0 … n−1, fractional between values) of `value` in the ascending array `sorted`. */
function rankPosition(value, sorted) {
  const n = sorted.length;
  let lo = 0; while (lo < n && sorted[lo] < value) lo += 1;
  let hi = lo; while (hi < n && sorted[hi] === value) hi += 1;
  if (hi > lo) return lo + (hi - lo - 1) / 2;
  if (lo === 0) return 0;
  if (lo === n) return n - 1;
  return lo - 1 + (value - sorted[lo - 1]) / (sorted[lo] - sorted[lo - 1]);
}
/** Linear-interpolated order statistic of the ascending array `sorted` at fractional position `position`. */
function atPosition(sorted, position) {
  const i = Math.floor(position), f = position - i;
  return i + 1 < sorted.length ? sorted[i] + f * (sorted[i + 1] - sorted[i]) : sorted[sorted.length - 1];
}

function referenceTailScale(sorted) {
  if (sorted.length < 2) return 1;
  const q1 = atPosition(sorted, (sorted.length - 1) * 0.25);
  const q3 = atPosition(sorted, (sorted.length - 1) * 0.75);
  const iqr = q3 - q1;
  return iqr > 0 && Number.isFinite(iqr) ? iqr : Math.max(sorted.at(-1) - sorted[0], 1);
}

// Compress the whole empirical percentile line by 0.5 points so its endpoints
// land at 0.25 and 99.75. That leaves room for exponential tails to join
// continuously without pinning every out-of-reference observation to 0 or 100.
const REFERENCE_SPAN = 1 - 2 * REFERENCE_HEADROOM / 100;
const referencePercentile = (percentile) => REFERENCE_HEADROOM + percentile * REFERENCE_SPAN;

function scoreAgainstReference(value, sortedValues, sortedPercentiles, bounded) {
  if (sortedValues.length <= 1 || sortedPercentiles.length !== sortedValues.length) return NEUTRAL_SCORE;

  const min = sortedValues[0];
  const max = sortedValues.at(-1);
  const scale = referenceTailScale(sortedValues);
  const minScore = referencePercentile(sortedPercentiles[0]);
  const maxScore = referencePercentile(sortedPercentiles.at(-1));
  // DesignArena uses Elo expected scores, whose input domain ends at 0 and 100.
  // Normalize the exponential over the available distance to that endpoint.
  if (bounded && value < min) {
    return minScore * (1 - Math.expm1(-(min - value) / scale) / Math.expm1(-min / scale));
  }
  if (bounded && value > max) {
    return maxScore + (100 - maxScore) * Math.expm1(-(value - max) / scale) / Math.expm1(-(100 - max) / scale);
  }
  if (value < min) return minScore * Math.exp(-(min - value) / scale);
  if (value > max) return 100 - (100 - maxScore) * Math.exp(-(value - max) / scale);

  return referencePercentile(atPosition(sortedPercentiles, rankPosition(value, sortedValues)));
}

function calibratedSlotScorer(keys, { distributions, links }) {
  const curves = new Map(keys.map((key) => {
    const values = distributions[key] ?? [];
    return [key, links[key] ?? {
      values,
      anchors: values.map((_, index) => values.length <= 1 ? NEUTRAL_SCORE : index / (values.length - 1) * 100),
    }];
  }));
  return (key, value) => {
    const { values, anchors } = curves.get(key);
    return scoreAgainstReference(value, values, anchors, DESIGNARENA_SLOTS.includes(key));
  };
}

function effectiveSlots(row, minDesignArenaBattles) {
  const scores = row.scores || {};
  const battles = row.designarenaBattles || {};
  const aaCodingAgent = finiteOrNull(scores.aa_coding_agent);
  const epochEci = finiteOrNull(scores.epoch_eci);
  const epochEciSoftware = finiteOrNull(scores.epoch_eci_software);
  const frontendElo = finiteOrNull(scores.designarena_frontend);
  const fullstackElo = finiteOrNull(scores.designarena_fullstack);
  const frontendBattles = finiteOrNull(battles.frontend) ?? 0;
  const fullstackBattles = finiteOrNull(battles.fullstack) ?? 0;

  return {
    aa_coding_agent: aaCodingAgent == null ? null : clamp100(aaCodingAgent),
    epoch_eci: epochEci,
    epoch_eci_software: epochEciSoftware,
    designarena_frontend: frontendElo == null || frontendBattles < minDesignArenaBattles
      ? null : eloExpectedScore(frontendElo),
    designarena_fullstack: fullstackElo == null || fullstackBattles < minDesignArenaBattles
      ? null : eloExpectedScore(fullstackElo),
  };
}

/** Number of reliable source slots behind a Composite value. The count keeps
 * the neutral 50 fallback distinct from an actually measured model. */
export function compositeEvidenceCount(row, { minDesignArenaBattles = DEFAULT_MIN_DA_BATTLES } = {}) {
  const slots = effectiveSlots(row, minDesignArenaBattles);
  return SLOT_KEYS.filter((key) => slots[key] != null).length;
}

/** Build a calibration artifact. Runtime scoring uses the checked-in reference and never calls this implicitly. */
export function buildCompositeCalibration(rows, { minDesignArenaBattles = DEFAULT_MIN_DA_BATTLES } = {}) {
  const effective = rows.map((row) => ({
    id: row.id,
    slots: effectiveSlots(row, minDesignArenaBattles),
  }));
  const distributions = Object.fromEntries(SLOT_KEYS.map((key) => [
    key,
    [...new Set(effective.map((row) => row.slots[key]).filter((value) => value != null))].sort((a, b) => a - b),
  ]));

  const links = {};
  for (const key of EPOCH_SLOTS) {
    const link = linkCohort(effective, key, (slots) => slots[ANCHOR_SLOT] == null ? null
      : percentile(slots[ANCHOR_SLOT], distributions[ANCHOR_SLOT]));
    if (link) links[key] = link;
  }

  // Match each DesignArena cohort to what its models' other available
  // measurements imply. Restricting this cohort to Coding Agent alone
  // mismatches the reference for models measured on Epoch only.
  const coreScore = calibratedSlotScorer(CORE_SLOTS, { distributions, links });
  const corePercentile = (slots) => {
    const scores = CORE_SLOTS.filter((key) => slots[key] != null).map((key) => coreScore(key, slots[key]));
    return scores.length ? referencePrecision(clamp100((mean(scores) - REFERENCE_HEADROOM) / REFERENCE_SPAN)) : null;
  };
  for (const key of DESIGNARENA_SLOTS) {
    const link = linkCohort(effective, key, corePercentile);
    if (link) links[key] = link;
  }
  return { distributions, links };
}

export function computeCompositeScoreDetails(rows, {
  minDesignArenaBattles = DEFAULT_MIN_DA_BATTLES,
  calibration = COMPOSITE_CALIBRATION,
} = {}) {
  if (!rows.length) return { scores: new Map(), baseScores: new Map() };

  const effective = rows.map((row) => ({
    id: row.id,
    slots: effectiveSlots(row, minDesignArenaBattles),
  }));

  const slotScore = calibratedSlotScorer(SLOT_KEYS, calibration);

  const baseScores = new Map(effective.map((row) => {
    const observedPercentiles = SLOT_KEYS
      .filter((key) => row.slots[key] != null)
      .map((key) => slotScore(key, row.slots[key]));
    if (!observedPercentiles.length) return [row.id, NEUTRAL_SCORE];

    const modelMean = mean(observedPercentiles);
    const total = SLOT_KEYS.reduce((sum, key) => {
      const value = row.slots[key];
      return sum + (value == null ? modelMean : slotScore(key, value));
    }, 0);
    // Keep full precision for sorting and threshold filters; presentation layers
    // round to one decimal without creating artificial ranking ties here.
    return [row.id, total / SLOT_COUNT];
  }));

  const evidenceCount = (row) => SLOT_KEYS.filter((key) => row.slots[key] != null).length;
  const dominatesAllObservedEvidence = (dominator, candidate) => {
    const observed = SLOT_KEYS.filter((key) => candidate.slots[key] != null);
    if (!observed.length || evidenceCount(dominator) <= observed.length) return false;
    if (observed.some((key) => dominator.slots[key] == null || dominator.slots[key] < candidate.slots[key])) {
      return false;
    }
    return observed.some((key) => dominator.slots[key] > candidate.slots[key]);
  };

  // Collapse exact evidence clones before projecting. Besides reducing work,
  // this keeps a duplicated catalog alias from changing any existing score.
  const groupsBySignature = new Map();
  for (const row of effective) {
    const signature = JSON.stringify(SLOT_KEYS.map((key) => row.slots[key]));
    if (!groupsBySignature.has(signature)) {
      groupsBySignature.set(signature, {
        signature,
        slots: row.slots,
        ids: [],
        base: baseScores.get(row.id) ?? NEUTRAL_SCORE,
      });
    }
    groupsBySignature.get(signature).ids.push(row.id);
  }
  const groups = [...groupsBySignature.values()].sort((a, b) => a.signature.localeCompare(b.signature));
  const constraints = [];
  for (let dominatorIndex = 0; dominatorIndex < groups.length; dominatorIndex += 1) {
    for (let candidateIndex = 0; candidateIndex < groups.length; candidateIndex += 1) {
      if (dominatesAllObservedEvidence(groups[dominatorIndex], groups[candidateIndex])) {
        constraints.push([dominatorIndex, candidateIndex]);
      }
    }
  }

  // CR-65.3 (data & math gauntlet C4): the projection is one-sided. Only the less-covered row of a violated
  // pair is lowered; the dominator keeps its own score. A symmetric least-squares projection also raised the
  // better-measured row, so adding one thin dominated row moved a well-measured model (`gpt-5.2-codex::openrouter`
  // 26.4 → 52.7, `claude-opus-5::low` 86.0 → 90.15). Coverage strictly increases along every constraint, so rows
  // are settled from the most to the least covered: each row ends at min(own base, every dominator's final score
  // − margin). That is the largest score set that satisfies every constraint without raising anybody, and it is
  // independent of input order. A row can never be pushed below 0; at the floor the margin is waived.
  const values = groups.map((group) => group.base);
  const dominatorsOf = groups.map(() => []);
  for (const [dominatorIndex, candidateIndex] of constraints) dominatorsOf[candidateIndex].push(dominatorIndex);
  const order = groups.map((_, index) => index)
    .sort((a, b) => evidenceCount(groups[b]) - evidenceCount(groups[a]) || a - b);
  for (const index of order) {
    for (const dominatorIndex of dominatorsOf[index]) {
      values[index] = Math.min(values[index], values[dominatorIndex] - DOMINANCE_MARGIN);
    }
    values[index] = Math.max(0, values[index]);
  }
  const remainingViolation = constraints.some(([dominatorIndex, candidateIndex]) =>
    values[candidateIndex] > 0 && values[dominatorIndex] + PROJECTION_TOLERANCE < values[candidateIndex] + DOMINANCE_MARGIN);
  if (remainingViolation) throw new Error("Composite dominance projection left an inverted constraint");

  const adjusted = new Map();
  groups.forEach((group, index) => {
    const score = clamp100(values[index]);
    group.ids.forEach((id) => adjusted.set(id, score));
  });
  return { scores: adjusted, baseScores };
}

export function computeCompositeScores(rows, options = {}) {
  return computeCompositeScoreDetails(rows, options).scores;
}

// CR-74.4 (Florian 2026-09-17): the Main Composite takes the Benchmaxxing signal in only marginally. A positive signal
// (headline boards ahead of held-out ones, in percentile points) lowers the score by BENCHMAXX_COMPOSITE_WEIGHT per
// point; a negative or missing signal changes nothing (no bonus). w = 1 is the smallest round weight (0.01, 0.02, 0.05,
// 0.1 … 0.9, 1) that puts GPT-6 Astra above Claude Fable 5.1 on the 2026-09-17 data (exact threshold ≈ 0.90; see
// scripts/cr74-composite-penalty.mjs). The Options checkbox "Include Benchmaxxing signal in the score" (on by default)
// switches it off. The weight must stay ≤ BENCHMAXX_COMPOSITE_WEIGHT_CAP (test/cr-74-4-composite-benchmaxxing.test.mjs).
export const BENCHMAXX_COMPOSITE_WEIGHT = 1;
export const BENCHMAXX_COMPOSITE_WEIGHT_CAP = 1;

/** The Main Composite with the Benchmaxxing penalty: `composite − w·max(0, signal)`, clamped to 0…100.
 *  Identity when `include` is false, the composite is missing, or the signal is null / ≤ 0. */
export function benchmaxxingAdjustedComposite(composite, signal, include = true) {
  if (typeof composite !== "number" || !Number.isFinite(composite)) return composite ?? null;
  if (!include || typeof signal !== "number" || !Number.isFinite(signal) || signal <= 0) return composite;
  return clamp100(composite - BENCHMAXX_COMPOSITE_WEIGHT * signal);
}
