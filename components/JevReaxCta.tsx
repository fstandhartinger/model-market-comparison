import { CTA_COPY, CTA_GO_PATH, ctaDetailPage, ctaSkipsSystem, ctaVariant } from '../lib/jev-cta.mjs';

type CtaProps = { slot: 'a' | 'b' } & (
  { group: 'detail'; systemKey: string } | { group: 'guide'; slug: string }
);

export function JevReaxCta(props: CtaProps) {
  if (props.group === 'detail' && ctaSkipsSystem(props.systemKey)) return null;
  const slug = props.group === 'detail' ? ctaDetailPage(props.systemKey) : props.slug;
  if (ctaVariant(slug) !== props.slot) return null;
  return <aside className="bh-panel bh-jev-cta" aria-label={CTA_COPY.headline}
    data-bh-jev-cta={props.slot} data-bh-jev-cta-group={props.group}>
    <div className="bh-jev-cta-main">
      <p className="bh-eyebrow">{CTA_COPY.eyebrow}</p>
      <p className="text-sm"><b>{CTA_COPY.headline}.</b> {CTA_COPY.text}</p>
      <p className="bh-muted mt-1 text-xs" data-bh-jev-cta-disclosure>{CTA_COPY.disclosure} <a href="/independence" className="text-accent underline">Why this link?</a></p>
    </div>
    <a className="bh-use-model-btn bh-jev-cta-btn" href={CTA_GO_PATH} target="_blank" rel="nofollow noopener" referrerPolicy="no-referrer" data-bh-jev-cta-link>{CTA_COPY.button}</a>
  </aside>;
}
