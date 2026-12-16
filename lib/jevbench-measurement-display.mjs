const value = (row, metric) => metric === 'capability' ? row.capability : row.scores?.[metric];
const interval = (row, metric) => metric === 'capability'
  ? row.v16?.ci95?.capability : row.v16?.ci95?.composite?.[metric] ?? row.composite_ci95?.[metric];
const isInterval = bounds => Array.isArray(bounds) && bounds.length === 2 && bounds.every(Number.isFinite);

function boundsOnBoard(row, metric) {
  const limits = interval(row, metric);
  if (!isInterval(limits)) return null;
  const rawPoint = row.published_scores && value(row.published_scores, metric);
  const drawOffset = metric === 'capability' && row.draw?.offset
    ? (row.draw.offset.I + row.draw.offset.C) / 2 : 0;
  const shift = Number.isFinite(rawPoint) ? value(row, metric) - rawPoint : drawOffset;
  return limits.map(limit => limit + shift);
}

function markerFor(upper, lower, metric, margin) {
  const marker = { upper: upper.key, lower: lower.key };
  const differentDraws = upper.draw?.id && lower.draw?.id && upper.draw.id !== lower.draw.id;
  if (differentDraws && [upper, lower].some(row => row.draw?.status === 'anchor-runs-pending')) {
    // The unified board passes a comparison margin: leaders within it share the rank, leaders outside it do not.
    if (margin > 0) return value(upper, metric) - value(lower, metric) < margin
      ? { ...marker, tie: true, reason: 'epoch-conversion-margin' } : null;
    return { ...marker, tie: false, reason: 'draws-not-equated' };
  }
  if (upper.epoch_conversion || lower.epoch_conversion) {
    return value(upper, metric) - value(lower, metric) <= margin
      ? { ...marker, tie: true, reason: 'epoch-conversion-margin' } : null;
  }
  const a = boundsOnBoard(upper, metric);
  const b = boundsOnBoard(lower, metric);
  if ((a && b && a[0] <= b[1] && b[0] <= a[1]) ||
      (a && a[0] <= value(lower, metric) && value(lower, metric) <= a[1]) ||
      (b && b[0] <= value(upper, metric) && value(upper, metric) <= b[1])) {
    return { ...marker, tie: true, reason: 'overlapping-95-intervals' };
  }
  return null;
}

function leaderEvidence(view, rows, metric, margin) {
  const [head, second] = view.order;
  if (!second) return view;
  const upper = rows.get(head);
  const lower = rows.get(second);
  const marker = markerFor(upper, lower, metric, margin);
  if (!marker) return view;
  const together = `${upper.display} and ${lower.display}`;
  const leader_wording = {
    'draws-not-equated': `${together} have the two highest scores. Their draws have yet to be equated.`,
    'epoch-conversion-margin': `${together} are tied within the epoch conversion margin.`,
    'overlapping-95-intervals': `${together} are tied within the reported 95% intervals.`,
  }[marker.reason];
  return { ...view, markers: [marker], leader_wording };
}

const number = text => Number(text.replaceAll(',', ''));
const totals = /([\d,]+)\s+input\s*\+\s*([\d,]+)\s+output\s+tokens\s+over\s+([\d,]+)\s+(?:decisions|items)/i;
const gpuPrice = /GPU-time (?:cost (?:= )?|estimate (?:applies: )?)USD ([\d.]+)\s*(?:\/\s*1,000|per\s+1,000)/i;
const throughput = /([\d,]+(?:\.\d+)?)\s+tok(?:ens)?\/s\b/i;
const rental = /USD\s+([\d.]+)\s*\/\s*h(?:our)?\b/i;
const load = /([\d.]+)%\s+(?:average\s+)?load\b|average load\s+([\d.]+)%/i;
const perDecision = /([\d,]+(?:\.\d+)?)\s+tokens\s*(?:\/\s*|per\s+)decision\b/i;

export function tokensPerDecision(row, previous) {
  if (Number.isFinite(row.tokens_per_decision) && row.tokens_per_decision >= 0) return row.tokens_per_decision;
  // Recover the measured usage from the v1.8 cost proof when the scored cost is still that exact result.
  if (row.pool_epoch !== 'e2' && previous && Number.isFinite(previous.new_cost) &&
      Math.abs(previous.new_cost - row.cost?.usd_per_1000) < 1e-12 && Number.isFinite(previous.usage?.tokens_per_decision)) {
    return previous.usage.tokens_per_decision;
  }
  const basis = row.price?.basis ?? row.cost?.basis;
  if (typeof basis !== 'string') return null;
  const recordedTotals = basis.match(totals);
  if (recordedTotals && number(recordedTotals[3]) > 0) {
    return (number(recordedTotals[1]) + number(recordedTotals[2])) / number(recordedTotals[3]);
  }
  const statedAverage = basis.match(perDecision);
  if (statedAverage) return number(statedAverage[1]);
  // The documented GPU-time equation prices input and output at the same rate.
  const rate = basis.match(rental);
  const utilization = basis.match(load);
  const speed = basis.match(throughput);
  const gpu = basis.match(gpuPrice);
  const usd = gpu ? number(gpu[1])
    : /GPU-time leg binds|lower than (?:old |the )?.*?list-price leg/i.test(basis) ? row.cost?.usd_per_1000 : null;
  if (rate && utilization && speed && Number.isFinite(usd) && number(rate[1]) > 0) {
    return usd * 3.6 * number(speed[1]) * number(utilization[1] ?? utilization[2]) / (100 * number(rate[1]));
  }
  return null;
}

export function withMeasurementDisplay(artifact, margins = {}, priorCost = {}) {
  const systems = artifact.systems.map(row => ({ ...row, tokens_per_decision: tokensPerDecision(row, priorCost[row.key]) }));
  const rows = new Map(systems.map(row => [row.key, row]));
  const board = Object.fromEntries(Object.entries(artifact.board).map(([metric, view]) =>
    [metric, leaderEvidence(view, rows, metric, margins[metric] ?? 0)]));
  const statuses = new Map();
  for (const [metric, view] of Object.entries(board)) {
    for (const marker of view.markers ?? []) {
      if (!marker.reason) continue;
      for (const key of [marker.upper, marker.lower]) {
        const label = marker.reason === 'draws-not-equated' ? 'Equating pending' : 'Tie';
        statuses.set(key, { ...statuses.get(key), [metric]: label });
      }
    }
  }
  return { ...artifact, board, systems: systems.map(row =>
    statuses.has(row.key) ? { ...row, leader_status: statuses.get(row.key) } : row) };
}
