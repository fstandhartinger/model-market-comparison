import { validateImageJevV04CoreFeed } from '../lib/imagejev-v04-core-feed.mjs';

const num = (value: number, digits = 2) => value.toLocaleString('en-US', {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const signed = (value: number, digits = 2) => `${value >= 0 ? '+' : '−'}${num(Math.abs(value), digits)}`;
const pct = (value: number) => `${num(value * 100, 1)} %`;

const LANG_NAMES: Record<string, string> = {
  de: 'German (de)',
  en: 'English (en)',
  es: 'Spanish (es)',
  fr: 'French (fr)',
  id: 'Indonesian (id)',
  it: 'Italian (it)',
  ja: 'Japanese (ja)',
  ko: 'Korean (ko)',
  nl: 'Dutch (nl)',
  pl: 'Polish (pl)',
  pt: 'Portuguese (pt)',
  tr: 'Turkish (tr)',
  vi: 'Vietnamese (vi)',
  zh: 'Chinese (zh)',
};

const BREAKDOWN_KINDS = [
  { key: 'image_type', label: 'image type' },
  { key: 'use_case', label: 'use case' },
  { key: 'language', label: 'language' },
] as const;

const EQUATING_AXES = [
  { key: 'raw_capability', label: 'Raw Capability' },
  { key: 'intelligence', label: 'Intelligence' },
  { key: 'calibration', label: 'Calibration' },
  { key: 'composite', label: 'Composite' },
] as const;

/** Aggregate-only ImageJevBench Core v0.4 board (separate scale; v0.3 stays intact on /image-jev-bench). */
export function ImageJevV04CoreSection({ feed }: { feed: unknown }) {
  const data = validateImageJevV04CoreFeed(feed);
  if (!data) return null;
  const totalItems = data.items_sealed + data.items_public;
  return <section id="imagejev-v04-core" className="mt-6" aria-labelledby="imagejev-v04-core-heading" data-bh-imagejev-v04-core data-feed-kind={data.data_kind}>
    <header className="mt-6 max-w-5xl">
      <p className="bh-eyebrow">Image benchmark · {data.revision} · Measured aggregates</p>
      <h2 id="imagejev-v04-core-heading" className="mt-1 text-2xl font-semibold">JevImageBench Capability Score — Core v0.4</h2>
      <p className="mt-3">Core v0.4 uses a fresh {data.items_sealed.toLocaleString('en-US')}-sealed + {data.items_public.toLocaleString('en-US')}-public item pool on a separate scale. Scores are not directly comparable with v0.3 scores; v0.3.0 remains intact on <a href="/image-jev-bench" className="text-accent underline">/image-jev-bench</a>.</p>
      <p className="bh-muted mt-2 text-sm">{data.rows.length.toLocaleString('en-US')} systems · {data.items_sealed.toLocaleString('en-US')} sealed + {data.items_public.toLocaleString('en-US')} public items ({totalItems.toLocaleString('en-US')} total) · {data.provenance.synthetic_pct.toFixed(0)} % generated synthetic ({data.provenance.real_photo_items} real photos) · Updated <time dateTime={data.built_utc}>{data.built_utc.slice(0, 10)}</time></p>
      <p className="bh-muted mt-2 text-sm">Raw Capability is the mean of sealed Intelligence and Calibration (0–100), before serving-budget caps. No ranks are assigned on the Core v0.4 scale yet; five v0.3 self-hosted anchors are measured alongside new candidates for scale equating.</p>
    </header>

    <div className="bh-panel mt-4 p-4" aria-label="Core v0.4 raw capability scores">
      <ul className="space-y-4">
        {data.rows.map((row) => <li key={row.id}>
          <div className="mb-1 flex flex-wrap justify-between gap-2 text-sm">
            <span>{row.name} <span className="bh-thin-tag ml-1.5">{row.role === 'candidate' ? 'Candidate' : 'v0.3 anchor'}</span></span>
            <strong>{num(row.raw_capability)}</strong>
          </div>
          <div role="meter" aria-label={`${row.name} raw Capability`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.raw_capability}
            aria-valuetext={`${num(row.raw_capability)} out of 100`} className="h-3 overflow-hidden rounded bg-accent/10">
            <div className="h-full rounded bg-accent" style={{ width: `${row.raw_capability}%` }} />
          </div>
        </li>)}
      </ul>
    </div>

    <section className="mt-8" aria-labelledby="imagejev-v04-core-results-heading">
      <h3 id="imagejev-v04-core-results-heading" className="text-xl font-semibold">Core v0.4 aggregates — sealed draw ({data.items_sealed.toLocaleString('en-US')} items)</h3>
      <div className="mt-3 overflow-x-auto">
        <table className="bh-table w-full" data-bh-imagejev-v04-core-table>
          <caption className="sr-only">{data.revision} measured sealed aggregates across all {data.rows.length} systems.</caption>
          <thead>
            <tr>
              {['System', 'Raw Capability', 'Intelligence', 'Calibration', 'Composite', 'Median latency (s)', 'USD / 1,000 decisions', 'Public vs sealed gap', 'Items (S / P)'].map((label) => (
                <th scope="col" key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => <tr key={row.id} data-bh-imagejev-v04-core-row={row.id}>
              <th scope="row" className="text-left font-normal">
                <span>{row.name}</span>
                <span className="bh-muted block text-xs">{row.repo} · {row.licence}</span>
              </th>
              <td>{num(row.raw_capability)}</td>
              <td>{num(row.intelligence)}</td>
              <td>{num(row.calibration)}</td>
              <td>{num(row.composite)}</td>
              <td>{num(row.latency_p50_s, 3)}</td>
              <td>{num(row.usd_per_1000, 5)}</td>
              <td>{signed(row.public_vs_sealed_gap_pp)} pp</td>
              <td>{row.n_sealed.toLocaleString('en-US')} / {row.n_public.toLocaleString('en-US')}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>

    {data.equating_v03 && <section className="mt-8 max-w-5xl" aria-labelledby="imagejev-v04-core-equating-heading" data-bh-imagejev-v04-core-equating>
      <h3 id="imagejev-v04-core-equating-heading" className="text-xl font-semibold">v0.3 anchor equating summary ({data.equating_v03.n_anchors_scored} self-hosted anchors)</h3>
      <p className="bh-muted mt-1 text-sm">Empirical relationship between published v0.3 scores and Core v0.4 sealed scores across the {data.equating_v03.n_anchors_scored} shared public self-hosted anchors (Imajev-4B, imajev 9B, JPT-4B, Qwen3.5-4B generic baseline, OmniJev-9B v4). Core v0.4 is substantially harder than v0.3; shown for scale context only.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="bh-table w-full">
          <thead>
            <tr>
              {['Axis', 'Anchors', 'Median (v0.3 − v0.4)', 'Mean (v0.3 − v0.4)', 'Pearson r', 'Spearman ρ', 'LOO MAE (median shift)'].map((label) => (
                <th scope="col" key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {EQUATING_AXES.map(({ key, label }) => {
              const fit = data.equating_v03!.fits[key];
              return <tr key={key}>
                <th scope="row" className="text-left font-normal">{label}</th>
                <td>{fit.n}</td>
                <td>{signed(fit.median_offset_v03_minus_v04)}</td>
                <td>{signed(fit.mean_offset_v03_minus_v04)}</td>
                <td>{num(fit.pearson_r, 3)}</td>
                <td>{num(fit.spearman_rho, 2)}</td>
                <td>{num(fit.loo_mae_additive_median)}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </section>}

    <section className="mt-8" aria-labelledby="imagejev-v04-core-breakdowns-heading">
      <h3 id="imagejev-v04-core-breakdowns-heading" className="text-xl font-semibold">Per-system breakdowns — sealed draw ({data.items_sealed.toLocaleString('en-US')} items)</h3>
      <p className="bh-muted mt-1 text-sm">Every displayed cell across all 14 image types, 5 TypeSafe use cases and 14 languages rests on at least 30 scored items (minimum 40 items per cell).</p>
      <div className="mt-4 space-y-4">
        {data.rows.map((row) => <details key={row.id} className="bh-panel p-4" open={row.role === 'candidate'} data-bh-imagejev-v04-core-system-breakdowns={row.id}>
          <summary className="cursor-pointer font-semibold">{row.name} — 14 image types · 5 use cases · 14 languages</summary>
          <div className="mt-4 space-y-6">
            {BREAKDOWN_KINDS.map(({ key, label }) => <div key={`${row.id}-${key}`} data-bh-imagejev-v04-core-breakdown={key}>
              <h4 className="text-base font-semibold">{row.name} by {label}</h4>
              <div className="mt-2 overflow-x-auto">
                <table className="bh-table w-full">
                  <thead>
                    <tr>
                      {['Cell', 'Items', 'Correct', 'Accuracy', 'Chance level', 'Intelligence'].map((col) => (
                        <th scope="col" key={col}>{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {row.breakdowns_sealed[key].map((cell) => <tr key={cell.id} data-bh-imagejev-v04-core-cell={`${row.id}:${key}:${cell.id}`}>
                      <th scope="row" className="text-left font-normal">{cell.label ?? LANG_NAMES[cell.id] ?? cell.id}</th>
                      <td>{cell.n.toLocaleString('en-US')}</td>
                      <td>{cell.correct.toLocaleString('en-US')}</td>
                      <td>{pct(cell.accuracy)}</td>
                      <td>{pct(cell.chance)}</td>
                      <td>{num(cell.intelligence)}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
            </div>)}
          </div>
        </details>)}
      </div>
    </section>

    <section id="imagejev-v04-core-method" className="bh-panel mt-8 max-w-5xl p-4" aria-labelledby="imagejev-v04-core-method-heading" data-bh-imagejev-v04-core-provenance>
      <h3 id="imagejev-v04-core-method-heading" className="text-xl font-semibold">Core v0.4 method &amp; image provenance disclosure</h3>
      <p className="mt-2">{data.provenance.disclosure}</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
        <li><b>Image provenance ({data.provenance.decision_key}):</b> {data.provenance.synthetic_items.toLocaleString('en-US')} generated synthetic images ({data.provenance.synthetic_pct.toFixed(1)} %) and {data.provenance.real_photo_items.toLocaleString('en-US')} real photos across {data.provenance.families} accepted generator families ({data.provenance.visual_designs} independent visual designs).</li>
        <li><b>Scoring &amp; isolation:</b> Self-hosted systems run inside offline (<code>--network none</code>) disposable RTX PRO 6000 96 GB VMs with opaque item tokens, zero retries, and the standing 10.0 s per-item timeout rule. Cost uses measured request GPU seconds at the pipeline standard USD 1.19/GPU-hour (disposable VM rental USD 2.19/h disclosed separately).</li>
        <li><b>H2O-Lightning-4B v2.0.6:</b> <code>h2oai/h2o-lightning-4b@2e0521ad</code> (Apache-2.0), unmodified <code>serve.sh</code> (vLLM 0.30.0 + h2oai two-way attention overlay <code>a36449a1</code>, default <code>aa</code> mode, BF16, residual calibrator, inline base64 PNG, external image URLs disabled), 1,200/1,200 sealed + 300/300 public valid, 0 errors, 0 over 10 s.</li>
        {data.rows.some((row) => row.id === 'sensenova-decision-4b') && <li data-bh-imagejev-v04-core-sensenova><b>SenseNova Decision 4B:</b> <code>sensenova/SenseNova-Decision-4B@e45a98ae</code> with the author&apos;s server at <code>02e00fda</code> (Apache-2.0), measured on 28 Dec 2026 with <code>--profile decisive</code>, as the author asked. This is an opt-in profile; the default is <code>raw</code>. It moves a yes/no probability between 0.199 and 0.801 to 0.199 or 0.801 and never changes the side; choice and score answers do not change. Calibration is scored on the values after this step. It moved 144 of 300 sealed yes/no answers. With the default profile the same answers would score Calibration 64.39 instead of 60.77 and Raw Capability 45.96 instead of 44.15. Disposable VM rental was USD 3.05/h.</li>}
        {data.rows.some((row) => row.id === 'wald-4b-v2-1') && <li data-bh-imagejev-v04-core-wave4="wald-4b-v2-1"><b>Wald 4B v2.1:</b> <code>org2ai/Wald-4B@5fbae66a</code> (Apache-2.0), tag v2.1, with the author&apos;s server and its default effort auto: the server answers in one pass and thinks for up to 512 tokens when its top probability is below 0.7. It thought on 1,008 of 1,200 sealed items. 1,200 of 1,200 sealed and 300 of 300 public answers valid, 0 over 10 s. Measured on 28 Dec 2026; disposable VM rental USD 3.05/h.</li>}
        {data.rows.some((row) => row.id === 'seb-9b') && <li data-bh-imagejev-v04-core-wave4="seb-9b"><b>Seb-9B:</b> <code>ironbcc/seb-9b@4ae564d6</code> (Apache-2.0), with stock vLLM 0.30.0 and the command from the model card (one token, probabilities read from the option letters). The card documents no server of its own, so a small adapter of ours turns each request into the card&apos;s prompt; the image goes before the text. 1,200 of 1,200 sealed and 300 of 300 public answers valid, 0 over 10 s. Measured on 28 Dec 2026; disposable VM rental USD 3.05/h.</li>}
        {data.rows.some((row) => row.id === 'amos-1-large') && <li data-bh-imagejev-v04-core-wave4="amos-1-large"><b>Amos 1 large:</b> <code>mukaddamzaid/amos-1-large@a018c369</code> (Apache-2.0), 27B, with the author&apos;s code and the card&apos;s settings (one forward pass, up to 131,072 tokens, images capped at 1,048,576 pixels). The author&apos;s optional thinking service was not connected. 1,200 of 1,200 sealed and 300 of 300 public answers valid, 0 over 10 s. Measured on 28 Dec 2026; disposable VM rental USD 3.05/h.</li>}
        {data.rows.some((row) => row.id === 'pplx-decider-v1-1-27b') && <li data-bh-imagejev-v04-core-wave4="pplx-decider-v1-1-27b"><b>Pplx-decider v1.1 27B:</b> <code>perplexity-ai/pplx-decider-v1.1-27b@61eca6f0</code> (Apache-2.0), with the author&apos;s DecisionModel code and the shipped calibration temperature. Images use the shipped default cap of 2048x2048; the author&apos;s own evaluation used 512x512. The model takes at most 8,192 tokens of text and image. 1,200 of 1,200 sealed and 300 of 300 public answers valid, 0 over 10 s. Measured on 28 Dec 2026; disposable VM rental USD 3.05/h.</li>}
        {data.rows.some((row) => row.id === 'spx-cd-omni') && <li data-bh-imagejev-v04-core-wave4="spx-cd-omni"><b>SPX-CD-Omni:</b> <code>SurdAI/spx-cd-omni@06a786a1</code> (Apache-2.0), with the author&apos;s infer.py (one image view, temperature 1.0, the author&apos;s defaults) on Transformers 5.16.1, the adapter on the gemma-4-12B-it base at 43c9d014 in BF16. The author&apos;s published numbers used a 4-bit base. The base revision is our pin, because the adapter names none. 1,200 of 1,200 sealed and 300 of 300 public answers valid, 0 over 10 s. Measured on 28 Dec 2026; disposable VM rental USD 3.05/h.</li>}
        {data.rows.some((row) => row.id === 'spx-cd-flash') && <li data-bh-imagejev-v04-core-wave4="spx-cd-flash"><b>SPX-CD-Flash:</b> <code>SurdAI/spx-cd-flash@9d648e68</code> (Apache-2.0), with the author&apos;s infer.py (one image view, temperature 1.0, the author&apos;s defaults) on Transformers 5.16.1, the adapter on the Qwen3.6-35B-A3B base at 345d467b in BF16. The author&apos;s published numbers used a 4-bit base. Images are capped at 524,288 pixels by the author&apos;s default. The base revision is our pin, because the adapter names none. 1,200 of 1,200 sealed and 300 of 300 public answers valid, 0 over 10 s. Measured on 28 Dec 2026; disposable VM rental USD 3.05/h.</li>}
        {data.rows.some((row) => row.id === 'spx-cd-pro') && <li data-bh-imagejev-v04-core-wave4="spx-cd-pro"><b>SPX-CD-Pro:</b> <code>SurdAI/spx-cd-pro@04f53c55</code> (Apache-2.0), with the author&apos;s infer.py (one image view, temperature 1.0, the author&apos;s defaults) on Transformers 5.16.1, the adapter on the Qwen3.8-27B base at 37561816 in BF16. The author&apos;s published numbers used a 4-bit base. Images are capped at 524,288 pixels by the author&apos;s default. The base revision is our pin, because the adapter names none. 1,200 of 1,200 sealed and 300 of 300 public answers valid, 0 over 10 s. Measured on 28 Dec 2026; disposable VM rental USD 3.05/h.</li>}
        <li><b>v0.3 equating anchors:</b> Five public open-weight v0.3 models (Imajev-4B, imajev 9B, JPT-4B, Qwen3.5-4B generic baseline, OmniJev-9B v4) measured offline on the same 1,200+300 Core v0.4 draw (7,500 items, 0 errors) via the pinned v0.3 self-hosted runner.</li>
      </ul>
    </section>
  </section>;
}
