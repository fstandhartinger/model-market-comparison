// CR-1270 (2026-12-30): live-board licence labels for a repository whose licence changed after the evaluated
// revision. The label names the revision it holds for and the link opens that revision. Archived release
// snapshots keep their published records; scores, ranks, model_pin and every other field stay unchanged.
export const JEV_LIVE_LICENCE_LABELS = Object.freeze({
  'lp-decision-31b': Object.freeze({
    model_pin: 'listeningpost/LP-Decision-31B@3127381cbc6299d4079c7cd786d2af12ecf477a1',
    licence: 'Apache-2.0 at the evaluated revision 3127381c; the repository changed to MITNC-1.0 on 20 Dec 2026',
    repo: 'https://huggingface.co/listeningpost/LP-Decision-31B/tree/3127381cbc6299d4079c7cd786d2af12ecf477a1',
  }),
});

/** A row measured at another revision keeps its own label: the entry only holds for the revision it names. */
export function applyJevLiveLicenceLabels(artifact) {
  if (!artifact || !Array.isArray(artifact.systems)) return artifact;
  return { ...artifact, systems: artifact.systems.map(row => {
    const entry = Object.hasOwn(JEV_LIVE_LICENCE_LABELS, row.key) ? JEV_LIVE_LICENCE_LABELS[row.key] : null;
    return entry && row.model_pin === entry.model_pin ? { ...row, licence: entry.licence, repo: entry.repo } : row;
  }) };
}
