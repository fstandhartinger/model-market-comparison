// Title and description of one /benchmarks/result page. Every result page used to be titled "Benchmark result", so a
// searcher could not tell one from another. Display text only: every value comes from the dataset as the page shows it.
import { formatNative } from './benchmark-matrix.mjs';

/** @param {{ model: string, benchmark: string, cohort?: string | null, value?: number | null, unit?: string | null,
 *   higherBetter?: boolean | null, basis?: string | null, date?: string | null, familyValue?: boolean }} r */
export function resultMeta({ model, benchmark, cohort, value, unit, higherBetter, basis, date, familyValue }) {
  const scope = cohort ? ` (${cohort})` : '';
  const shown = typeof value === 'number' && Number.isFinite(value) ? formatNative(value, unit) : null;
  const title = shown ? `${model} on ${benchmark}${scope}: ${shown}` : `${model} on ${benchmark}${scope}`;
  const direction = higherBetter == null ? null : higherBetter ? 'higher is better' : 'lower is better';
  const facts = [direction, familyValue ? 'one value per model family' : null, basis ? basis.replaceAll('_', ' ') : null,
    date ? date.slice(0, 10) : null].filter(Boolean).join(', ');
  const lead = shown ? `${model} on ${benchmark}${scope}: ${shown}` : `${model} on ${benchmark}${scope}`;
  return { title, description: `${lead}${facts ? ` (${facts})` : ''}. With its source and the other compared models.` };
}
