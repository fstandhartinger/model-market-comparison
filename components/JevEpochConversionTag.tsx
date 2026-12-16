export function JevEpochConversionTag({ row }: { row: { key: string; epoch_conversion?: 'e2' } }) {
  if (row.epoch_conversion !== 'e2') return null;
  return <a className="bh-thin-tag ml-1.5 shrink-0 align-middle" href="#jev-epoch-conversion"
    data-bh-jev-converted={row.key} aria-label="Epoch 2 result converted to the Epoch 1 scale">≈E2</a>;
}

export function JevEpochTie({ neighbour }: { neighbour?: string }) {
  if (!neighbour) return null;
  return <a className="bh-muted ml-1.5 whitespace-nowrap text-[10px] font-normal underline" href="#jev-epoch-conversion"
    data-bh-jev-about-equal={neighbour} title="Within the conversion error of the preceding official rank">about equal</a>;
}
