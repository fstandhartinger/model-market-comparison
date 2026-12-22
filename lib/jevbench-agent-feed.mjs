import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { assembleJevBoard, readLatestJevbenchRelease } from './jevbench-live-board.mjs';
import { V170_METHOD } from './jevbench-v170-release.mjs';
import { readJevbenchV161Release } from './jevbench-v16-release.mjs';
import { readJevbenchV157Release } from './jevbench-v15-release.mjs';
import { readCohortRows, jevSupersededBaseKeys, jevLiveAllArtifact } from './jevbench-cohort-merge.mjs';
import { jevLatencyJsonFields } from './jev-latency.mjs';
import { readUnifiedJevbench, scopeUnifiedJevbench } from './jevbench-unified.mjs';
import { jevFeedMethodFields } from './jev-decision-limit.mjs';
import { readCurrentJevbench, CURRENT_JEVBENCH_PAGE } from './jevbench-current.mjs';
import { jevClassRows, JEV_V16_CLASS_OPTIONS } from './jevbench-jev-class.mjs';
import { jevV15BoardSystem } from './jevbench-v15-board.mjs';
import { jevScopeClassifier, jevbenchScopeArtifact, jevRowScope } from './jevbench-scope.mjs';

const finite = (v) => Number.isFinite(v) ? v : null;

/**
 * Explicit public projection. Do not serialize raw artifacts or arbitrary row fields.
 * `options` (live merged board only): `scopeArtifact` is the unscoped merged artifact the open/api scope views are cut
 * from (defaults to `artifact`), `isApi` the board's scope classifier, `latestRelease` the newest release on the board.
 */
export function projectJevbenchFeed(artifact, artifactSha256, options = {}) {
  if (!['released', 'published'].includes(artifact.status)) throw new Error('Agent feed requires a released or published artifact');
  const classOptions = options.unified || /^v1\.6(\.|$)/.test(String(artifact.revision)) ? { ...JEV_V16_CLASS_OPTIONS, nearCapPrecision: true } : undefined;
  const view = jevClassRows(artifact.systems.map(jevV15BoardSystem), classOptions);
  let rank = 0;
  const capabilities = new Map(view.rows.map((r) => [r.row.key, {
    score: options.unified ? finite(r.row.capability) : r.capability,
    rank: options.unified ? r.row.ranks.capability : r.inClass && r.row.ranked ? ++rank : null,
    eligible: options.unified ? r.row.ranks.capability !== null : r.inClass && !!r.row.ranked,
    within_caps: r.inClass,
    reasons: r.reasons,
  }]));
  // Review 6 Oct 2026: /jev-models ranks open weights only (API offerings live on /jev-models/api), so the feed also
  // carries the open-board Capability rank the page shows. `capability.rank` stays the combined rank for compatibility.
  const isApi = options.isApi ?? jevScopeClassifier(artifact.systems);
  const scopeSource = options.scopeArtifact ?? artifact;
  const openArtifact = options.unified ? scopeUnifiedJevbench(options.unified, 'open').artifact : jevbenchScopeArtifact(scopeSource, 'open', isApi);
  const openComposite = new Map(openArtifact.systems.map((s) => [s.key, s.ranked ? s.rank ?? null : null]));
  const openView = jevClassRows(openArtifact.systems.map(jevV15BoardSystem), classOptions);
  let openRank = 0;
  const openRanks = new Map(openView.rows.map((r) => [r.row.key, options.unified ? r.row.ranks.capability : r.inClass && r.row.ranked && jevRowScope(r.row, isApi) === 'open' ? ++openRank : null]));
  const apiArtifact = options.unified ? scopeUnifiedJevbench(options.unified, 'api').artifact : jevbenchScopeArtifact(scopeSource, 'api', isApi);
  const apiComposite = new Map(apiArtifact.systems.map((s) => [s.key, s.ranked ? s.rank ?? null : null]));
  const apiView = jevClassRows(apiArtifact.systems.map(jevV15BoardSystem), classOptions);
  let apiRank = 0;
  const apiRanks = new Map(apiView.rows.map((r) => [r.row.key, options.unified ? r.row.ranks.capability : r.inClass && r.row.ranked && jevRowScope(r.row, isApi) === 'api' ? ++apiRank : null]));
  const latestRelease = options.latestRelease ?? artifact.revision;
  // v1.7.0 (10 s rule): the board object carries `method`; archive projections do not and keep schema_version 1 unchanged.
  const method = options.method ?? artifact.method ?? null;
  return {
    schema_version: method ? 2 : 1,
    benchmark: 'JevBench',
    // Newest JevBench release on the live merged board; `base_release` is the release the board is built on.
    revision: latestRelease,
    latest_release: latestRelease,
    latest_release_page: `/jev-models/${latestRelease}`,
    base_release: options.baseRelease ?? artifact.revision,
    ...(method ? { restated_by: options.restatedBy ?? artifact.restated_by ?? latestRelease, method: { label: method.label, decision_limit_s: method.decision_limit_s, treatment: method.treatment, rule: 'A decision over 10 s (measured latency) counts as a wrong answer and as zero calibration for that item.' } } : {}),
    source: { page: '/jev-models', version_page: CURRENT_JEVBENCH_PAGE,
      // Legacy field retained for existing clients; it names a version page, not immutable bytes.
      frozen_page: CURRENT_JEVBENCH_PAGE,
      artifact: `/api/jevbench/${options.baseRelease ?? artifact.revision}`, artifact_sha256: artifactSha256,
      ...(options.unified ? { board_artifact: '/api/jevbench-alldata/board-unified' } : {}) },
    boards: { open: '/jev-models', api: '/jev-models/api' },
    headline: 'capability',
    composite_option: artifact.headline,
    weights: Object.fromEntries(['intelligence', 'calibration', 'speed', 'cost'].map((axis) => [axis, artifact.options[artifact.headline].weights[axis]])),
    capability_policy: {
      definition: 'Arithmetic mean of Intelligence and Calibration; ranked models within both official caps',
      reference_key: view.reference.key || 'jev-1.13.0@v1.5.7',
      cost_cap_usd_per_1000: view.limits.cost,
      median_latency_cap_s: view.limits.latency,
      factor: view.limits.factor,
    },
    systems: artifact.systems.map((row) => ({
      key: row.key,
      name: row.display,
      board: jevRowScope(row, isApi),
      source_url: row.repo ?? null,
      axes: Object.fromEntries(['intelligence', 'calibration', 'speed', 'cost'].map((axis) => [axis, finite(row.axes?.[axis])])),
      capability: { ...(capabilities.get(row.key) ?? { score: null, rank: null, eligible: false, within_caps: false, reasons: ['Intelligence or Calibration unavailable'] }), open_board_rank: openRanks.get(row.key) ?? null, api_board_rank: apiRanks.get(row.key) ?? null },
      composite_score: finite(options.unified ? row.scores?.[artifact.headline] : row.jevbench_score),
      rank: row.rank ?? null,
      open_board_rank: openComposite.get(row.key) ?? null,
      api_board_rank: apiComposite.get(row.key) ?? null,
      measured_in: row.measured_in ?? row.draw?.release ?? artifact.revision,
      draw: row.draw ? { id: row.draw.id ?? null, label: row.draw.label ?? null, release: row.draw.release ?? null, measured_on: row.draw.measured_on ?? null, status: row.draw.status ?? null } : null,
      ranked: !!row.ranked,
      listing: row.listing,
      not_ranked_because: row.not_ranked_because ?? row.not_scored_reason ?? null,
      price: { kind: row.cost?.kind ?? 'unpriced', usd_per_1000_decisions: finite(row.cost?.usd_per_1000), basis: row.cost?.basis ?? null },
      latency: { p50_s_raw: finite(row.speed?.p50_s_raw), p50_s_adjusted: finite(row.speed?.p50_s_adjusted), adjustment: row.speed?.adjustment ?? null, ...jevLatencyJsonFields(row.speed, row.endpoint_kind),
        // v1.7.0: p95 and n of all decisions, the 10 s counts, the method and the v1.6 values (separate keys, never mixed into the v1.7 ones).
        ...(method ? { p95_s_raw: finite(row.speed?.p95_s_raw), p95_s_adjusted: finite(row.speed?.p95_s_adjusted), ...(row.publication_scope === 'standard-axes-only' ? {} : { n: finite(row.speed?.n) }) } : {}) },
      ...(method ? jevFeedMethodFields(row) : {}),
    })),
  };
}

export async function readJevbenchAgentFeed(root = process.cwd()) {
  const unified = await readUnifiedJevbench(root);
  if (unified) {
    const { artifact } = unified;
    const { sha256: releaseSha256 } = await readJevbenchV161Release(root);
    const feed = projectJevbenchFeed(artifact, releaseSha256, {
      unified, method: V170_METHOD, restatedBy: 'v1.7.0', baseRelease: 'v1.6.1',
    });
    const bytes = JSON.stringify(feed) + '\n';
    return { feed, bytes, sha256: createHash('sha256').update(bytes).digest('hex'), artifact, releaseSha256 };
  }
  // The legacy feed applies when the unified board has no published release.
  // The feed lists the merged live board the pages render (lib/jevbench-live-board.mjs), numbered like /jev-models/all.
  // Same inputs and same classifier as components/JevBenchV16ReleaseRoute.tsx.
  const [release, previous, apiA4] = await Promise.all([
    readJevbenchV161Release(root), readJevbenchV157Release(root),
    readFile(path.join(root, 'data/jevbench-api-a4-equated.json'), 'utf8').then(JSON.parse),
  ]);
  const { artifact: base, categories, carry } = release;
  const board = await assembleJevBoard({ release: { artifact: base, categories, carry }, previous, live: true, apiA4, root });
  const { published, publishedCarry } = board;
  const isApi = jevScopeClassifier(published.systems, publishedCarry.rows, previous.artifact.systems, previous.artifact.not_measured);
  const latestRelease = await readLatestJevbenchRelease(base.revision, root);
  const artifact = jevLiveAllArtifact(published, isApi);
  const feed = projectJevbenchFeed(artifact, release.sha256, { scopeArtifact: published, isApi, latestRelease, method: board.method ?? null, restatedBy: board.restated_by });
  const bytes = JSON.stringify(feed) + '\n';
  return { feed, bytes, sha256: createHash('sha256').update(bytes).digest('hex'), artifact, releaseSha256: release.sha256 };
}

/**
 * The feed of the v1.6.1 release alone (the pre-merge projection). The SEO pages and llms-full are built per release row and
 * keep this view; /api/jevbench/latest and the MCP tools serve readJevbenchAgentFeed (the merged live board).
 */
export async function readJevbenchReleaseFeed(root = process.cwd()) {
  const { artifact, sha256 } = await readCurrentJevbench(root);
  const feed = projectJevbenchFeed(artifact, sha256);
  const bytes = JSON.stringify(feed) + '\n';
  return { feed, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** Base SEO projection, omitting superseded measurements without admitting later-draw rows. */
export async function readJevbenchSeoFeed(root = process.cwd()) {
  const { artifact, sha256 } = await readCurrentJevbench(root);
  const superseded = jevSupersededBaseKeys(artifact, await readCohortRows(root));
  const projected = superseded.size ? { ...artifact, systems: artifact.systems.filter(s => !superseded.has(s.key)) } : artifact;
  const feed = projectJevbenchFeed(projected, sha256);
  const bytes = JSON.stringify(feed) + '\n';
  return { feed, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}
