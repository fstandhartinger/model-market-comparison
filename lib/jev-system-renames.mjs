// CR-1102 (2026-12-24): live-board display renames when an operator publicly discloses an anonymous
// submission under its official name with byte-identical weights. Archived release snapshots keep
// their original published records; the frozen internal artifact key and evaluated model_pin stay
// unchanged so receipts, breakdowns, categories and Use-page mappings remain intact.
export const JEV_LIVE_SYSTEM_RENAMES = Object.freeze({
  'starlord-27b-v2.4': Object.freeze({
    previousDisplay: 'Starlord-27B-v2.4',
    display: 'Qoder Decision 1 (formerly Starlord-27B-v2.4)',
    repo: 'https://huggingface.co/xsdfasfgsa/Qoder-Decision-1',
    renameNote:
      'Renamed from Starlord-27B-v2.4 to Qoder Decision 1 on 2026-12-24 at the author\'s request; weights are byte-identical to evaluated revision xsdfasfgsa/Starlord-27B-v2.4@c4829ff3d1ef.',
  }),
  'starlord-4b-v2.4': Object.freeze({
    previousDisplay: 'Starlord-4B-v2.4',
    display: 'Qoder Decision Lite 1 (formerly Starlord-4B-v2.4)',
    repo: 'https://huggingface.co/xsdfasfgsa/Qoder-Decision-Lite-1',
    renameNote:
      'Renamed from Starlord-4B-v2.4 to Qoder Decision Lite 1 on 2026-12-24 at the author\'s request; weights are byte-identical to evaluated revision xsdfasfgsa/Starlord-4B-v2.4@4dcd0af990d5.',
  }),
});

function appendRenameNote(text, note) {
  if (typeof text !== 'string' || !text.trim()) return note;
  return text.includes(note) ? text : `${text} ${note}`;
}

export function applyJevLiveSystemRenameRow(row) {
  const entry = row && Object.hasOwn(JEV_LIVE_SYSTEM_RENAMES, row.key) ? JEV_LIVE_SYSTEM_RENAMES[row.key] : null;
  if (!entry) return row;
  const note = entry.renameNote;
  return {
    ...row,
    display: entry.display,
    repo: entry.repo,
    ...(row.source_url !== undefined ? { source_url: entry.repo } : {}),
    rename_note: note,
    ...(typeof row.disclosure === 'string' ? { disclosure: appendRenameNote(row.disclosure, note) } : {}),
    ...(Array.isArray(row.disclosures)
      ? { disclosures: row.disclosures.includes(note) ? row.disclosures : [...row.disclosures, note] }
      : {}),
    ...(typeof row.notes === 'string' ? { notes: appendRenameNote(row.notes, note) } : {}),
    ...(typeof row.underlying === 'string' ? { underlying: appendRenameNote(row.underlying, note) } : {}),
  };
}

function renameLeaderWording(wording) {
  if (typeof wording !== 'string') return wording;
  let updated = wording;
  for (const entry of Object.values(JEV_LIVE_SYSTEM_RENAMES)) {
    if (!updated.includes(entry.display) && updated.includes(entry.previousDisplay)) {
      updated = updated.replaceAll(entry.previousDisplay, entry.display);
    }
  }
  return updated;
}

export function applyJevLiveRenames(artifact) {
  if (!artifact || !Array.isArray(artifact.systems)) return artifact;
  const systems = artifact.systems.map(applyJevLiveSystemRenameRow);
  const board = artifact.board
    ? Object.fromEntries(
        Object.entries(artifact.board).map(([metric, view]) => [
          metric,
          view && typeof view.leader_wording === 'string'
            ? { ...view, leader_wording: renameLeaderWording(view.leader_wording) }
            : view,
        ]),
      )
    : artifact.board;
  return { ...artifact, systems, board };
}
