import { SCORE_LABELS, type ScoreKey } from './types';

export function scoreVersion(key: ScoreKey, dates?: Record<string, string>) {
  if (key === 'composite') return '5 fixed inputs; Epoch ECI ' + (dates?.epoch_eci?.slice(0, 10) || 'date unavailable') + '; Coding Agent v1.4';
  if (key === 'epoch_eci' || key === 'epoch_eci_software') return 'Epoch source ' + (dates?.epoch_eci?.slice(0, 10) || 'date unavailable');
  if (key === 'aa_coding_agent') return 'v1.4 snapshot ' + (dates?.aa_coding_agents || 'date unavailable') + ' (AA now publishes v2.1)';
  if (key === 'aa_agentic_index') return 'snapshot ' + (dates?.openrouter_aa_relay || 'date unavailable') + ' · Artificial Analysis via OpenRouter';
  if (key.startsWith('cat_')) return 'category composite · fixed anchor benchmarks';
  const source = key.startsWith('designarena') ? dates?.designarena : undefined;
  return 'snapshot ' + (source || 'date unavailable');
}

export function scoreLabel(key: ScoreKey, dates?: Record<string, string>) {
  return SCORE_LABELS[key] + ' · ' + scoreVersion(key, dates);
}

export function scoreChartLabel(key: ScoreKey, dates?: Record<string, string>) {
  const labels: Record<ScoreKey, string> = {
    composite: 'Composite · 5 fixed inputs',
    aa_coding_agent: 'AA Coding Agent',
    aa_agentic_index: 'AA Agentic',
    epoch_eci: 'Epoch ECI',
    epoch_eci_software: 'Epoch Software ECI',
    designarena_frontend: 'DA Web Apps Elo',
    designarena_fullstack: 'DA Full-Stack Elo',
    cat_coding: 'Coding composite',
    cat_agentic: 'Agentic composite',
    cat_science: 'Science composite',
    cat_long_context: 'Long-context composite',
  };
  const short = scoreVersion(key, dates).replace('snapshot ', '');
  return key === 'composite' ? labels[key] : labels[key] + ' · ' + short;
}
