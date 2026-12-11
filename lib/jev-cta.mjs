import { jevSystemSlug } from "./jev-system-slug.mjs";

export const CTA_MODEL = "reax-1.4";
export const CTA_GO_PATH = "/go/use/reax-1.4";
export const CTA_TARGET_HREF = `https://decisionmodels.io/models/${CTA_MODEL}?ref=jevbench&utm_source=benchmarkheaven&utm_medium=use-button&utm_campaign=bh-use-button&utm_content=${CTA_MODEL}`;

export const ctaSkipsSystem = (systemKey) => /^reax(?:[-_.\d]|$)/i.test(systemKey);
export const ctaDetailPage = (systemKey) => jevSystemSlug(systemKey);

/** Assign by page on the server so cached pages and open tabs keep their placement. */
export function ctaVariant(pageSlug) {
  let hash = 0x811c9dc5;
  for (const char of pageSlug) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return (hash >>> 31) === 0 ? "a" : "b";
}

export const CTA_COPY = {
  eyebrow: "Try a Jev-compatible model",
  headline: "REAX 1.4 on Decision Models",
  text: "Use it through a Jev-compatible hosted API or on dedicated hosting; the model page lists the current terms.",
  button: "Open REAX 1.4",
  // Same facts as the existing Use-button and compare-page disclosures (lib/use-model.ts, lib/dm-compare-links.ts).
  disclosure: "Decision Models is run by the same company as Benchmark Heaven. On pages where it appears, this box never affects scores or ranks.",
};
