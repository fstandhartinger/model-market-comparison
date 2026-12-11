'use client';

import type { KeyboardEvent } from 'react';

/** Links point to static routes so every epoch page stays prerendered and works before hydration. */
export function JevPoolEpochSwitcher({ epoch, basePath = '/jev-models' }: { epoch: 'e1' | 'e2'; basePath?: string }) {
  const move = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const links = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLAnchorElement>('[role="tab"]'));
    const next = event.key === 'Home' ? links[0] : event.key === 'End' ? links[1] : links[epoch === 'e1' ? 1 : 0];
    next.focus(); next.click();
  };
  const hrefFor = (value: 'e1' | 'e2') => value === 'e1' ? basePath : `${basePath}/epoch-2`;
  return <div className="my-5" data-bh-jev-pool-epoch={epoch}>
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="JevBench pool epoch">
      {(['e1', 'e2'] as const).map((value, i) => <a key={value} role="tab" id={`jev-epoch-${value}`}
        href={hrefFor(value)} aria-selected={epoch === value} aria-controls="jev-epoch-panel"
        tabIndex={epoch === value ? 0 : -1} onKeyDown={move}
        className={`rounded-lg border px-4 py-2 text-sm ${epoch === value ? 'border-accent text-accent font-semibold' : 'border-line bh-muted'}`}>
        {i === 0 ? 'Pool Epoch 1 (Oct–Nov 2026)' : 'Pool Epoch 2 (Dec 2026+)'}
      </a>)}
    </div>
    <p className="bh-muted mt-2 text-xs">Each epoch has its own reference scale. Scores and ranks compare systems within the selected epoch.</p>
  </div>;
}
