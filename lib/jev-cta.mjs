// Funnel measurement (job dm-funnel-measurable-growth-20261204, slice bh-cta, plan rows #2/#3): one compact, disclosed box on
// the JevBench model detail pages and the JevBench guide pages that offers REAX 1.4 on Decision Models through the
// first-party redirect /go/use (lib/use-go.mjs).
//
// Honest A/B without any storage or id: two placements, A = directly under the page title/summary, B = after the main
// results table. Which one is shown is decided by the UTC day: even day number = A, odd = B. The day number is the number of
// whole UTC days since 1970-01-01 (floor(ms / 86 400 000)). Nothing is stored, no cookie, no id, no per-visitor value; the pages
// are static, so both boxes are rendered hidden and a tiny inline script (plus an effect after a client-side navigation)
// shows the one of the day. The click link carries the placement actually shown in its page key (p=jev-detail-a, ...).

export const CTA_MODEL = "reax-1.4";
export const CTA_TARGET = "cta";
export const CTA_GROUPS = ["detail", "guide"];
export const CTA_SLOTS = ["a", "b"];
export const CTA_DAY_MS = 86_400_000;
/** The page keys /go/use accepts for the box: jev-detail-a, jev-detail-b, jev-guide-a, jev-guide-b. */
export const CTA_PAGES = CTA_GROUPS.flatMap((group) => CTA_SLOTS.map((slot) => `jev-${group}-${slot}`));

/** Number of whole UTC days since 1970-01-01 (the A/B day number). */
export const ctaDayNumber = (now = new Date()) => Math.floor(now.getTime() / CTA_DAY_MS);

/** The placement shown on a UTC day: even day number = "a", odd = "b". `now` is injectable for tests. */
export const ctaVariant = (now = new Date()) => (ctaDayNumber(now) % 2 === 0 ? "a" : "b");

/** Page key of the click record, e.g. jev-detail-a. */
export function ctaPage(group, slot) {
  if (!CTA_GROUPS.includes(group) || !CTA_SLOTS.includes(slot)) throw new Error(`bad CTA placement ${group}/${slot}`);
  return `jev-${group}-${slot}`;
}

/** Decision Models address of the offer: the usual Use-button labels (same as lib/use-model.ts useModelHref for the hub target). */
export const CTA_TARGET_HREF = `https://decisionmodels.io/models/${CTA_MODEL}?ref=jevbench&utm_source=benchmarkheaven&utm_medium=use-button&utm_campaign=bh-use-button&utm_content=${CTA_MODEL}`;

/** What the link renders: our own first-party redirect, which records the click server-side (nothing on the device). */
export function ctaGoHref(group, slot) {
  return `/go/use?to=${encodeURIComponent(CTA_TARGET_HREF)}&m=${encodeURIComponent(CTA_MODEL)}&p=${ctaPage(group, slot)}&t=${CTA_TARGET}`;
}

/** Pages of the REAX model itself never get the box (the offer would point at the page you are on). */
export const ctaSkipsSystem = (systemKey) => typeof systemKey === "string" && /^reax(?:[-_.\d]|$)/i.test(systemKey);

export const CTA_COPY = {
  eyebrow: "Try a Jev-compatible model",
  headline: "REAX 1.4 on Decision Models",
  text: "Use it through a Jev-compatible hosted API or on dedicated hosting; the model page lists the current terms.",
  button: "Open REAX 1.4",
  // Same facts as the existing Use-button and compare-page disclosures (lib/use-model.ts, lib/dm-compare-links.ts).
  disclosure: "Decision Models is run by the same company as Benchmark Heaven. This box is the same on every JevBench model and guide page and never affects scores or ranks.",
};

/**
 * Inline script placed INSIDE the hidden box: shows it when the UTC day parity matches the box's slot.
 * Same rule as ctaVariant (even day number = a). Reads the clock only; stores and sends nothing.
 */
export const CTA_SHOW_SCRIPT = `(function(){var e=document.currentScript&&document.currentScript.parentElement;if(e&&(Math.floor(Date.now()/${CTA_DAY_MS})%2===0)===(e.getAttribute("data-bh-jev-cta")==="a"))e.hidden=false;})();`;
