'use client';

import { useEffect, useRef } from 'react';
import { CTA_COPY, CTA_SHOW_SCRIPT, ctaGoHref, ctaSkipsSystem, ctaVariant } from '../lib/jev-cta.mjs';

/** Disclosed offer box (job dm-funnel-measurable-growth-20261204, slice bh-cta). Rendered hidden in the static HTML for BOTH
 *  placements (slot "a" = under the page title/summary, slot "b" = after the main results table); the UTC day parity decides
 *  which one is shown: an inline script for a normal page load, the effect below for a client-side navigation (React never runs
 *  inline scripts it renders on the client). No storage, no id; see lib/jev-cta.mjs. Without JavaScript nothing is shown. */
export function JevReaxCta({ group, slot, systemKey }: { group: 'detail' | 'guide'; slot: 'a' | 'b'; systemKey?: string }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => { if (box.current) box.current.hidden = ctaVariant(new Date()) !== slot; }, [slot]);
  if (ctaSkipsSystem(systemKey)) return null;
  return <aside ref={box} hidden suppressHydrationWarning className="bh-panel bh-jev-cta" aria-label={CTA_COPY.headline}
    data-bh-jev-cta={slot} data-bh-jev-cta-group={group}>
    <div className="bh-jev-cta-main">
      <p className="bh-eyebrow">{CTA_COPY.eyebrow}</p>
      <p className="text-sm"><b>{CTA_COPY.headline}.</b> {CTA_COPY.text}</p>
      <p className="bh-muted mt-1 text-xs" data-bh-jev-cta-disclosure>{CTA_COPY.disclosure} <a href="/independence" className="text-accent underline">Why this link?</a></p>
    </div>
    <a className="bh-use-model-btn bh-jev-cta-btn" href={ctaGoHref(group, slot)} target="_blank" rel="nofollow noopener" data-bh-jev-cta-link>{CTA_COPY.button}</a>
    <script dangerouslySetInnerHTML={{ __html: CTA_SHOW_SCRIPT }} />
  </aside>;
}
