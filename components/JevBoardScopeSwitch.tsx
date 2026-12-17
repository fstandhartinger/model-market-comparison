import type { JevScope } from '../lib/jevbench-scope.mjs';

const OPTIONS: ReadonlyArray<{ scope: JevScope; label: string; href: string }> = [
  { scope: 'all', label: 'All', href: '/jev-models' },
  { scope: 'open', label: 'Open weights', href: '/jev-models/open-weights' },
  { scope: 'api', label: 'API-hosted', href: '/jev-models/api' },
];

const DESCRIPTION: Record<JevScope, string> = {
  all: 'Open-weight models and hosted APIs ranked together on the unified Epoch 1 scale.',
  open: 'Open-weight models run on our own hardware, ranked within open weights on the unified Epoch 1 scale.',
  api: 'Hosted API offerings measured through provider endpoints, ranked within API-hosted models on the unified Epoch 1 scale.',
};

/** Florian 17 Dec 2026: three-way JevBench view switch matching the CR-423 filter bar.
 *  Each option is its own shareable URL; ranks are numbered within the chosen view. */
export function JevBoardScopeSwitch({ scope }: { scope: JevScope }) {
  return <div className="bh-panel mt-4 p-3 text-sm" data-bh-jev-board-filter={scope}>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <nav aria-label="JevBench board" className="inline-flex max-w-full overflow-x-auto rounded-md border border-line" data-bh-jev-board-filter-nav>
        {OPTIONS.map((option, index) => <a key={option.scope} href={option.href}
          aria-current={scope === option.scope ? 'page' : undefined}
          className={`inline-flex min-h-9 items-center whitespace-nowrap px-3 py-1.5 font-semibold ${scope === option.scope ? 'bh-release-tab-active bg-accent' : 'text-accent hover:bg-panel'} ${index > 0 ? 'border-l border-line' : ''}`}
          data-bh-jev-board-filter-option={option.scope}>{option.label}</a>)}
      </nav>
      <span className="bh-muted min-w-0 flex-1 basis-64" data-bh-jev-board-filter-why>
        {DESCRIPTION[scope]}
      </span>
    </div>
  </div>;
}
