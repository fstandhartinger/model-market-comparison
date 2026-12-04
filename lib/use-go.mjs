// Funnel measurement S1 (job dm-funnel-measurable-growth-20261204, DESIGN.md "Contract v2" items 1-2): the Use links to
// decisionmodels.io go through our own first-party redirect /go/use. The click is counted server-side as the Umami event
// `use_model_click` (data: model, target, day), sent server-to-server with the visitor's trusted client IP and User-Agent
// in the same way as the page views of lib/umami-pageview.mjs, so the click joins the visitor's anonymous Umami session
// like a page view. The redirect adds one shared campaign-type label to the target address next to the utm labels:
// `dmd=<UTC day yymmdd>`, the same for everybody that day. There is no per-click or per-visitor value anywhere.
// Nothing is generated, written or read on the visitor's device. The IP and UA are never logged.
//
// Replaces the former client-side relay app/api/use-model-event (it sent no client IP, so clicks could never join a
// visit). GPC/DNT, prefetches and bots get the plain redirect: no label, no event.
import { publicOrigin } from "./account-sync.mjs";
import { allowForward, clientIdentity, UMAMI_ORIGIN } from "./umami-pageview.mjs";
import { BOT_UA } from "./visit-stats.mjs";
import { CTA_PAGES } from "./jev-cta.mjs";

export const GO_HOSTS = new Set(["decisionmodels.io", "www.decisionmodels.io"]);
/** Paths on decisionmodels.io a Use link may lead to: hub model pages and the entry pages of the sign-up flow. */
export const GO_PATH = /^\/(?:models(?:\/[a-z0-9][a-z0-9._-]{0,80})?|dashboard|login|signup)?$/;
/** Query parameters of the target that survive (everything else, including a smuggled `dmd`, is dropped; the day label is added by the redirect). */
export const GO_PARAMS = new Set(["ref", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "start"]);
const PARAM_VALUE = /^[A-Za-z0-9._~:\-]{0,120}$/;
const FRAGMENT = /^[a-z0-9_-]{1,40}$/i;
// jev-detail-a/b, jev-guide-a/b: the placements of the disclosed REAX 1.4 box (lib/jev-cta.mjs); the key says which placement the click came from.
export const GO_PAGES = new Set(["jev-models", "image-jev-bench", ...CTA_PAGES]);
export const GO_TARGETS = new Set(["hub", "dedicated", "api", "local", "hardware", "cta"]);
const MODEL = /^[a-z0-9._-]{1,80}$/i;
export const DMD_FORMAT = /^\d{6}$/;
export const EVENT_NAME = "use_model_click";
export const EVENT_TIMEOUT_MS = 2000;
/** Bounded outbound load, separate from the page-view budget. */
export const MAX_CLICKS_PER_MINUTE = 300;

const clickBucket = { minute: -1, used: 0 };

/** UTC click day as yymmdd, e.g. 261205. The only value the redirect adds to the address. */
export function clickDay(now = new Date()) {
  return now.toISOString().slice(2, 10).replace(/-/g, "");
}

/**
 * Validate `to` against the allowlist and rebuild the address from its parsed parts.
 * @returns {{ href: string, hostname: string } | null} the target without a day label, or null when not allowed
 */
export function resolveTarget(to) {
  if (typeof to !== "string" || to.length > 600 || !to.startsWith("https://")) return null;
  let url;
  try { url = new URL(to); } catch { return null; }
  if (url.protocol !== "https:" || !GO_HOSTS.has(url.hostname) || url.username || url.password || url.port) return null;
  if (!GO_PATH.test(url.pathname)) return null;
  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (GO_PARAMS.has(key) && PARAM_VALUE.test(value) && !kept.has(key)) kept.append(key, value);
  }
  const hash = url.hash.slice(1);
  if (hash && !FRAGMENT.test(hash)) return null;
  const search = kept.toString();
  return { href: `https://${url.hostname}${url.pathname}${search ? `?${search}` : ""}${hash ? `#${hash}` : ""}`, hostname: url.hostname, hasQuery: Boolean(search), hash };
}

/** Append `dmd=<day>` after the existing labels (and before the fragment). */
function withDay(target, day) {
  const [beforeHash] = target.href.split("#");
  const joined = `${beforeHash}${target.hasQuery ? "&" : "?"}dmd=${day}`;
  return target.hash ? `${joined}#${target.hash}` : joined;
}

/** The exact body sent to Umami. */
export function clickPayload({ website, hostname, page, model, target, day }) {
  return { type: "event", payload: { website, hostname, url: `/${page}`, name: EVENT_NAME, data: { model, target, day } } };
}

async function sendClick(body, identity, fetchImpl) {
  try {
    await fetchImpl(`${UMAMI_ORIGIN}/api/send`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": identity.userAgent, "x-bh-client-ip": identity.clientIp },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(EVENT_TIMEOUT_MS),
    });
  } catch { /* analytics never interrupts or fails the redirect */ }
}

const redirect = (location) => new Response(null, {
  status: 302,
  headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "strict-origin-when-cross-origin", "X-Robots-Tag": "noindex" },
});

const defaultLog = (line) => console.log(JSON.stringify(line));

/**
 * GET /go/use?to=<decisionmodels.io address>&m=<model key>&p=<jev-models|image-jev-bench|jev-detail-a|jev-detail-b|jev-guide-a|jev-guide-b>&t=<hub|dedicated|api|local|hardware|cta>
 * @param {Request} request
 * @param {{ fetchImpl?: typeof fetch, now?: Date, website?: string, log?: Function,
 *           defer?: (promise: Promise<unknown>) => void }} [deps]
 */
export function handleUseGo(request, { fetchImpl = fetch, now = new Date(), website = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID, log = defaultLog, defer = () => {} } = {}) {
  const params = new URL(request.url).searchParams;
  const to = resolveTarget(params.get("to"));
  const model = params.get("m") ?? "";
  const page = params.get("p") ?? "";
  const targetKind = params.get("t") ?? "hub";
  const valid = Boolean(to) && MODEL.test(model) && GO_PAGES.has(page) && GO_TARGETS.has(targetKind);
  // Log only values that passed validation, never an address, IP or user agent.
  const fields = { model: MODEL.test(model) ? model : null, page: GO_PAGES.has(page) ? page : null };
  if (!valid) {
    log({ event: "use_go", outcome: "bad_target", ...fields });
    return new Response("Bad link", { status: 400, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  const done = (outcome, location) => { log({ event: "use_go", outcome, model, page }); return redirect(location); };
  const h = request.headers;
  if (["1", "yes"].includes(h.get("dnt") || "") || h.get("sec-gpc") === "1") return done("optout", to.href);
  if (/prefetch|prerender/i.test(`${h.get("sec-purpose") ?? ""} ${h.get("purpose") ?? ""} ${h.get("x-moz") ?? ""}`)) return done("prefetch", to.href);
  const ua = h.get("user-agent") ?? "";
  if (!ua || BOT_UA.test(ua)) return done("bot", to.href);
  // Only add the day for clicks eligible for the same-site event. Umami delivery is asynchronous and can fail.
  const origin = publicOrigin(h);
  const identity = clientIdentity(h);
  if (!origin || !identity || !website) return done("no_identity", to.href);
  if (!allowForward(now.getTime(), clickBucket, MAX_CLICKS_PER_MINUTE)) return done("limited", to.href);
  const day = clickDay(now);
  defer(sendClick(clickPayload({ website, hostname: new URL(origin).hostname, page, model, target: targetKind, day }), identity, fetchImpl));
  return done("redirect", withDay(to, day));
}
