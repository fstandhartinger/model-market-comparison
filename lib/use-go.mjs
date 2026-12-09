// Count eligible Use redirects in our self-hosted analytics. The destination keeps
// the existing campaign labels. The event describes the link and uses a service
// user agent so analytics cannot associate it with the visitor's page views.
import { publicOrigin } from "./account-sync.mjs";
import { allowForward, UMAMI_ORIGIN } from "./umami-pageview.mjs";
import { BOT_UA } from "./visit-stats.mjs";

export const GO_HOSTS = new Set(["decisionmodels.io", "www.decisionmodels.io"]);
/** Paths on decisionmodels.io a Use link may lead to: hub model pages and the entry pages of the sign-up flow. */
export const GO_PATH = /^\/(?:models(?:\/[a-z0-9][a-z0-9._-]{0,80})?|dashboard|login|signup)?$/;
/** Only these existing campaign and navigation parameters survive. */
export const GO_PARAMS = new Set(["ref", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "start"]);
const PARAM_VALUE = /^[A-Za-z0-9._~:\-]{0,120}$/;
const FRAGMENT = /^[a-z0-9_-]{1,40}$/i;
export const GO_PAGES = new Set(["jev-models", "image-jev-bench"]);
export const GO_TARGETS = new Set(["hub", "dedicated", "api", "local", "hardware"]);
const MODEL = /^[a-z0-9._-]{1,80}$/i;
export const EVENT_NAME = "use_model_click";
export const EVENT_TIMEOUT_MS = 2000;
/** Bounded outbound load, separate from the page-view budget. */
export const MAX_CLICKS_PER_MINUTE = 300;

const clickBucket = { minute: -1, used: 0 };

/**
 * Validate `to` against the allowlist and rebuild the address from its parsed parts.
 * @returns {{ href: string } | null} the sanitized target, or null when not allowed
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
  return { href: `https://${url.hostname}${url.pathname}${search ? `?${search}` : ""}${hash ? `#${hash}` : ""}` };
}

/** The exact body sent to Umami. */
export function clickPayload({ website, hostname, page, model, target }) {
  return { type: "event", payload: { website, hostname, url: `/${page}`, name: EVENT_NAME, data: { model, target } } };
}

async function sendClick(body, fetchImpl) {
  try {
    await fetchImpl(`${UMAMI_ORIGIN}/api/send`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "BenchmarkHeavenUseCounter/1.0" },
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
 * GET /go/use?to=<decisionmodels.io address>&m=<model key>&p=<jev-models|image-jev-bench>&t=<hub|dedicated|api|local|hardware>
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
  const origin = publicOrigin(h);
  if (!origin || !website) return done("analytics_unavailable", to.href);
  if (!allowForward(now.getTime(), clickBucket, MAX_CLICKS_PER_MINUTE)) return done("limited", to.href);
  defer(sendClick(clickPayload({ website, hostname: new URL(origin).hostname, page, model, target: targetKind }), fetchImpl));
  return done("redirect", to.href);
}
