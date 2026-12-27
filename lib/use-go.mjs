// Count eligible Use redirects in our self-hosted analytics. The destination keeps
// the existing campaign labels. The event describes the link and uses a service
// user agent so analytics cannot associate it with the visitor's page views.
import { publicOrigin } from "./account-sync.mjs";
import { allowForward, UMAMI_ORIGIN } from "./umami-pageview.mjs";
import { BOT_UA } from "./visit-stats.mjs";
import { CTA_GO_PATH, CTA_MODEL, CTA_PREVIOUS_GO_PATH, CTA_TARGET_HREF } from "./jev-cta.mjs";

export const GO_HOSTS = new Set(["decisionmodels.io", "www.decisionmodels.io"]);
/** Paths on decisionmodels.io a Use link may lead to: hub model pages and the entry pages of the sign-up flow. */
export const GO_PATH = /^\/(?:models(?:\/[a-z0-9][a-z0-9._-]{0,80})?|dashboard|login|signup)?$/;
/** Only these existing campaign and navigation parameters survive. */
export const GO_PARAMS = new Set(["ref", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "start"]);
const PARAM_VALUE = /^[A-Za-z0-9._~:\-]{0,120}$/;
const FRAGMENT = /^[a-z0-9_-]{1,40}$/i;
const BENCHMARK_PAGES = new Map([
  ["jevbench", "jev-models"],
  ["imagejevbench", "image-jev-bench"],
]);
const MODEL_LINK_TARGETS = new Set(["dedicated", "api", "local", "hardware"]);
export const EVENT_NAME = "use_model_click";
export const EVENT_TIMEOUT_MS = 2000;
/**
 * Constant non-visitor User-Agent for server-side click counts. Umami v3 runs `isbot`
 * on `/api/send` and silently drops single-product agents (e.g. `Name/1.0`) with HTTP 200
 * `{"beep":"boop"}`. Using a fixed generic browser UA passes Umami's bot filter while
 * keeping the visitor's real IP address and browser User-Agent excluded.
 */
export const SERVICE_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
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

async function sendClick(body, fetchImpl, log, fields) {
  try {
    const response = await fetchImpl(`${UMAMI_ORIGIN}/api/send`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": SERVICE_UA },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(EVENT_TIMEOUT_MS),
    });
    if (!response.ok) {
      log({ event: "use_go", outcome: "analytics_rejected", status: response.status, ...fields });
      return;
    }
    // Umami v3 answers HTTP 200 {"beep":"boop"} when its bot filter silently drops an event.
    let parsed = null;
    try { parsed = await response.json(); } catch { /* non-JSON 2xx (e.g. unit fixtures) */ }
    if (parsed && typeof parsed === "object" && "beep" in parsed) {
      log({ event: "use_go", outcome: "analytics_filtered", ...fields });
    }
  } catch {
    // The analytics service must never interrupt the navigation.
    log({ event: "use_go", outcome: "analytics_failed", ...fields });
  }
}

const redirect = (location) => new Response(null, {
  status: 302,
  headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "strict-origin-when-cross-origin", "X-Robots-Tag": "noindex" },
});

const defaultLog = (line) => console.log(JSON.stringify(line));

/** Classify the requested model link from the sanitized Decision Models destination. */
function modelLinkFields(to) {
  const url = new URL(to.href);
  const model = url.pathname.match(/^\/models\/([^/]+)$/)?.[1];
  const page = BENCHMARK_PAGES.get(url.searchParams.get("ref"));
  const fragment = url.hash.slice(1);
  if (!model || !page || (fragment && !MODEL_LINK_TARGETS.has(fragment))) return null;
  return { model, page, target: fragment || "hub" };
}

/** Accept same-origin navigation, including links that suppress the Referer. */
function hasSameOriginContext(headers, origin) {
  if (headers.get("sec-fetch-site") === "same-origin") return true;
  const referer = headers.get("referer");
  if (!referer) return false;
  try {
    return new URL(referer).origin === origin;
  } catch {
    return false;
  }
}

/**
 * GET /go/use?to=<decisionmodels.io address>
 * @param {Request} request
 * @param {{ fetchImpl?: typeof fetch, now?: Date, website?: string, log?: Function,
 *           defer?: (promise: Promise<unknown>) => void }} [deps]
 */
export function handleUseGo(request, { fetchImpl = fetch, now = new Date(), website = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID, log = defaultLog, defer = () => {} } = {}) {
  const url = new URL(request.url);
  const cta = url.pathname === CTA_GO_PATH || url.pathname === CTA_PREVIOUS_GO_PATH;
  const to = cta ? { href: CTA_TARGET_HREF } : resolveTarget(url.searchParams.get("to"));
  if (!to) {
    log({ event: "use_go", outcome: "bad_target" });
    return new Response("Bad link", { status: 400, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  const done = (outcome) => { log({ event: "use_go", outcome }); return redirect(to.href); };
  const h = request.headers;
  if (["1", "yes"].includes(h.get("dnt") || "") || h.get("sec-gpc") === "1") return done("optout");
  if (/prefetch|prerender/i.test(`${h.get("sec-purpose") ?? ""} ${h.get("purpose") ?? ""} ${h.get("x-moz") ?? ""}`)) return done("prefetch");
  const ua = h.get("user-agent") ?? "";
  if (!ua || BOT_UA.test(ua)) return done("bot");
  const origin = publicOrigin(h);
  if (!origin || !website) return done("analytics_unavailable");
  if (!hasSameOriginContext(h, origin)) return done("no_page_context");
  const fields = cta
    ? { model: CTA_MODEL, target: "cta", page: "jev-cta" }
    : modelLinkFields(to);
  if (!fields) return done("unclassified");
  if (!allowForward(now.getTime(), clickBucket, MAX_CLICKS_PER_MINUTE)) return done("limited");
  const body = clickPayload({ website, hostname: new URL(origin).hostname, ...fields });
  defer(sendClick(body, fetchImpl, log, fields));
  log({ event: "use_go", outcome: "redirect", ...fields });
  return redirect(to.href);
}
