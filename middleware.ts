import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { countRequest } from "./lib/visit-counter";
import { clientIdentity, documentPageview, sendPageview } from "./lib/umami-pageview.mjs";

export function middleware(req: NextRequest, event?: NextFetchEvent) {
  const path = req.nextUrl.pathname;
  if (!path.startsWith("/api/")) {
    // Pages live on the apex host only: www served 200 copies with an apex canonical, which Search Console listed as
    // duplicates and alternates. /api/* stays on both hosts (the merge queue reads /api/meta on each).
    if (requestHost(req) === "www.benchmarkheaven.com") {
      return NextResponse.redirect(`https://benchmarkheaven.com${path}${req.nextUrl.search}`, 301);
    }
    // /go/* are first-party redirects (lib/use-go.mjs), not pages: they record their own click event and must not count as page loads.
    if (path.startsWith("/go/")) return NextResponse.next();
    if (path === "/jev-models" || path === "/jev-models/v1.8.31" || path === "/jev-models/v1.8.210" || path === "/jev-models/v1.8.209" || path === "/jev-models/v1.8.208" || path === "/jev-models/v1.8.207" || path === "/jev-models/v1.8.206" || path === "/jev-models/v1.8.205" || path === "/jev-models/v1.8.204" || path === "/jev-models/v1.8.203" || path === "/jev-models/v1.8.202" || path === "/jev-models/v1.8.201" || path === "/jev-models/v1.8.200" || path === "/jev-models/v1.8.199" || path === "/jev-models/v1.8.198" || path === "/jev-models/v1.8.197" || path === "/jev-models/v1.8.196" || path === "/jev-models/v1.8.195" || path === "/jev-models/v1.8.194" || path === "/jev-models/v1.8.193" || path === "/jev-models/v1.8.192" || path === "/jev-models/v1.8.191" || path === "/jev-models/v1.8.190" || path === "/jev-models/v1.8.189" || path === "/jev-models/v1.8.188" || path === "/jev-models/v1.8.187" || path === "/jev-models/v1.8.186" || path === "/jev-models/v1.8.185" || path === "/jev-models/v1.8.184" || path === "/jev-models/v1.8.183" || path === "/jev-models/v1.8.182" || path === "/jev-models/v1.8.181" || path === "/jev-models/v1.8.180" || path === "/jev-models/v1.8.179" || path === "/jev-models/v1.8.178" || path === "/jev-models/v1.8.177" || path === "/jev-models/v1.8.176" || path === "/jev-models/v1.8.175" || path === "/jev-models/v1.8.174" || path === "/jev-models/v1.8.173" || path === "/jev-models/v1.8.172" || path === "/jev-models/v1.8.171" || path === "/jev-models/v1.8.170" || path === "/jev-models/v1.8.169" || path === "/jev-models/v1.8.168" || path === "/jev-models/v1.8.167" || path === "/jev-models/v1.8.166" || path === "/jev-models/v1.8.165" || path === "/jev-models/v1.8.164" || path === "/jev-models/v1.8.163" || path === "/jev-models/v1.8.162" || path === "/jev-models/v1.8.161" || path === "/jev-models/v1.8.160" || path === "/jev-models/v1.8.159" || path === "/jev-models/v1.8.158" || path === "/jev-models/v1.8.157" || path === "/jev-models/v1.8.156" || path === "/jev-models/v1.8.155" || path === "/jev-models/v1.8.154" || path === "/jev-models/v1.8.153" || path === "/jev-models/v1.8.152" || path === "/jev-models/v1.8.151" || path === "/jev-models/v1.8.150" || path === "/jev-models/v1.8.149" || path === "/jev-models/v1.8.148" || path === "/jev-models/v1.8.147" || path === "/jev-models/v1.8.146" || path === "/jev-models/v1.8.145" || path === "/jev-models/v1.8.144" || path === "/jev-models/v1.8.143" || path === "/jev-models/v1.8.142" || path === "/jev-models/v1.8.141" || path === "/jev-models/v1.8.140" || path === "/jev-models/v1.8.139" || path === "/jev-models/v1.8.138" || path === "/jev-models/v1.8.137" || path === "/jev-models/v1.8.136" || path === "/jev-models/v1.8.135" || path === "/jev-models/v1.8.134" || path === "/jev-models/v1.8.133" || path === "/jev-models/v1.8.132" || path === "/jev-models/v1.8.131" || path === "/jev-models/v1.8.130" || path === "/jev-models/v1.8.129" || path === "/jev-models/v1.8.128" || path === "/jev-models/v1.8.127" || path === "/jev-models/v1.8.126" || path === "/jev-models/v1.8.125" || path === "/jev-models/v1.8.124" || path === "/jev-models/v1.8.123" || path === "/jev-models/v1.8.122" || path === "/jev-models/v1.8.121" || path === "/jev-models/v1.8.120" || path === "/jev-models/v1.8.119" || path === "/jev-models/v1.8.118" || path === "/jev-models/v1.8.117" || path === "/jev-models/v1.8.116" || path === "/jev-models/v1.8.115" || path === "/jev-models/v1.8.114" || path === "/jev-models/v1.8.113" || path === "/jev-models/v1.8.112" || path === "/jev-models/v1.8.111" || path === "/jev-models/v1.8.110" || path === "/jev-models/v1.8.109" || path === "/jev-models/v1.8.108" || path === "/jev-models/v1.8.107" || path === "/jev-models/v1.8.106" || path === "/jev-models/v1.8.105" || path === "/jev-models/v1.8.104" || path === "/jev-models/v1.8.103" || path === "/jev-models/v1.8.102" || path === "/jev-models/v1.8.101" || path === "/jev-models/v1.8.100" || path === "/jev-models/v1.8.99" || path === "/jev-models/v1.8.98" || path === "/jev-models/v1.8.97" || path === "/jev-models/v1.8.96" || path === "/jev-models/v1.8.95" || path === "/jev-models/v1.8.94" || path === "/jev-models/v1.8.93" || path === "/jev-models/v1.8.92" || path === "/jev-models/v1.8.91" || path === "/jev-models/v1.8.90" || path === "/jev-models/v1.8.89" || path === "/jev-models/v1.8.88" || path === "/jev-models/v1.8.87" || path === "/jev-models/v1.8.86" || path === "/jev-models/v1.8.85" || path === "/jev-models/v1.8.84" || path === "/jev-models/v1.8.83" || path === "/jev-models/v1.8.82" || path === "/jev-models/v1.8.81" || path === "/jev-models/v1.8.80" || path === "/jev-models/v1.8.79" || path === "/jev-models/v1.8.78" || path === "/jev-models/v1.8.77" || path === "/jev-models/v1.8.76" || path === "/jev-models/v1.8.75" || path === "/jev-models/v1.8.74" || path === "/jev-models/v1.8.73" || path === "/jev-models/v1.8.72" || path === "/jev-models/v1.8.71" || path === "/jev-models/v1.8.70" || path === "/jev-models/v1.8.69" || path === "/jev-models/v1.8.68" || path === "/jev-models/v1.8.67" || path === "/jev-models/v1.8.66" || path === "/jev-models/v1.8.65" || path === "/jev-models/v1.8.64" || path === "/jev-models/v1.8.63" || path === "/jev-models/v1.8.62" || path === "/jev-models/v1.8.61" || path === "/jev-models/v1.8.60" || path === "/jev-models/v1.8.59" || path === "/jev-models/v1.8.58" || path === "/jev-models/v1.8.57" || path === "/jev-models/v1.8.56" || path === "/jev-models/v1.8.55" || path === "/jev-models/v1.8.54" || path === "/jev-models/v1.8.53" || path === "/jev-models/v1.8.52" || path === "/jev-models/v1.8.51" || path === "/jev-models/v1.8.50" || path === "/jev-models/v1.8.49" || path === "/jev-models/v1.8.48" || path === "/jev-models/v1.8.47" || path === "/jev-models/v1.8.46" || path === "/jev-models/v1.8.45" || path === "/jev-models/v1.8.44" || path === "/jev-models/v1.8.43" || path === "/jev-models/v1.8.42" || path === "/jev-models/v1.8.41" || path === "/jev-models/v1.8.40" || path === "/jev-models/v1.8.39" || path === "/jev-models/v1.8.38" || path === "/jev-models/v1.8.37" || path === "/jev-models/v1.8.36" || path === "/jev-models/v1.8.35" || path === "/jev-models/v1.8.34" || path === "/jev-models/v1.8.33" || path === "/jev-models/v1.8.32") {
      const epoch = req.nextUrl.searchParams.get("epoch");
      if (epoch === "e2" || epoch === "e1") {
        return NextResponse.redirect(epochRedirectUrl(req, epoch === "e2" ? `${path}/epoch-2` : path), 307);
      }
    }
    // CR-67.4: aggregate page counts from the request itself; see lib/visit-stats.mjs.
    try { countRequest(req); } catch { /* statistics must never break a page */ }
    // CR-177.1: the same page load, forwarded once to our own Umami so it has page views at all. No client
    // code, nothing read from the device; see lib/umami-pageview.mjs. waitUntil keeps the forward alive after
    // the response without delaying it; it can never reject.
    try {
      const hit = documentPageview(req);
      if (hit) {
        const forward = sendPageview(hit, { identity: clientIdentity(req.headers) });
        if (typeof event?.waitUntil === "function") event.waitUntil(forward);
      }
    } catch { /* statistics must never break a page */ }
    return NextResponse.next();
  }
  // Make every /api/* route a public, read-only, CORS-enabled JSON API so other
  // sites/tools can consume the data directly from the browser.
  // CR-5.1: sign-in and account routes are same-origin only — no public CORS headers there.
  // CR-67.4: so is the operator's visitor report.
  // CR-177.1: and so is the page-view report — it is a same-origin write, not public data.
  if (path.startsWith("/api/auth") || path.startsWith("/api/account") || path.startsWith("/api/operator/")
    || path === "/api/page-view") return NextResponse.next();
  // CR-335 (A34): the read-only MCP endpoint takes JSON-RPC by POST, so its preflight also allows POST and the MCP headers.
  const cors = path === "/api/mcp" ? MCP_CORS : CORS;
  if (req.method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers: cors });
  }
  if (path === "/api/jevbench/v1.8.210" || path === "/api/jevbench/v1.8.209" || path === "/api/jevbench/v1.8.208" || path === "/api/jevbench/v1.8.207" || path === "/api/jevbench/v1.8.206" || path === "/api/jevbench/v1.8.205" || path === "/api/jevbench/v1.8.204" || path === "/api/jevbench/v1.8.203" || path === "/api/jevbench/v1.8.202" || path === "/api/jevbench/v1.8.201" || path === "/api/jevbench/v1.8.200" || path === "/api/jevbench/v1.8.199" || path === "/api/jevbench/v1.8.198" || path === "/api/jevbench/v1.8.197" || path === "/api/jevbench/v1.8.196" || path === "/api/jevbench/v1.8.195" || path === "/api/jevbench/v1.8.194" || path === "/api/jevbench/v1.8.193" || path === "/api/jevbench/v1.8.192" || path === "/api/jevbench/v1.8.191" || path === "/api/jevbench/v1.8.190" || path === "/api/jevbench/v1.8.189" || path === "/api/jevbench/v1.8.188" || path === "/api/jevbench/v1.8.187" || path === "/api/jevbench/v1.8.186" || path === "/api/jevbench/v1.8.185" || path === "/api/jevbench/v1.8.184" || path === "/api/jevbench/v1.8.183" || path === "/api/jevbench/v1.8.182" || path === "/api/jevbench/v1.8.181" || path === "/api/jevbench/v1.8.180" || path === "/api/jevbench/v1.8.179" || path === "/api/jevbench/v1.8.178" || path === "/api/jevbench/v1.8.177" || path === "/api/jevbench/v1.8.176" || path === "/api/jevbench/v1.8.175" || path === "/api/jevbench/v1.8.174" || path === "/api/jevbench/v1.8.173" || path === "/api/jevbench/v1.8.172" || path === "/api/jevbench/v1.8.171" || path === "/api/jevbench/v1.8.170" || path === "/api/jevbench/v1.8.169" || path === "/api/jevbench/v1.8.168" || path === "/api/jevbench/v1.8.167" || path === "/api/jevbench/v1.8.166" || path === "/api/jevbench/v1.8.165" || path === "/api/jevbench/v1.8.164" || path === "/api/jevbench/v1.8.163" || path === "/api/jevbench/v1.8.162" || path === "/api/jevbench/v1.8.161" || path === "/api/jevbench/v1.8.160" || path === "/api/jevbench/v1.8.159" || path === "/api/jevbench/v1.8.158" || path === "/api/jevbench/v1.8.157" || path === "/api/jevbench/v1.8.156" || path === "/api/jevbench/v1.8.155" || path === "/api/jevbench/v1.8.154" || path === "/api/jevbench/v1.8.153" || path === "/api/jevbench/v1.8.152" || path === "/api/jevbench/v1.8.151" || path === "/api/jevbench/v1.8.150" || path === "/api/jevbench/v1.8.149" || path === "/api/jevbench/v1.8.148" || path === "/api/jevbench/v1.8.147" || path === "/api/jevbench/v1.8.146" || path === "/api/jevbench/v1.8.145" || path === "/api/jevbench/v1.8.144" || path === "/api/jevbench/v1.8.143" || path === "/api/jevbench/v1.8.142" || path === "/api/jevbench/v1.8.141" || path === "/api/jevbench/v1.8.140" || path === "/api/jevbench/v1.8.139" || path === "/api/jevbench/v1.8.138" || path === "/api/jevbench/v1.8.137" || path === "/api/jevbench/v1.8.136" || path === "/api/jevbench/v1.8.135" || path === "/api/jevbench/v1.8.134" || path === "/api/jevbench/v1.8.133" || path === "/api/jevbench/v1.8.132" || path === "/api/jevbench/v1.8.131" || path === "/api/jevbench/v1.8.130" || path === "/api/jevbench/v1.8.129" || path === "/api/jevbench/v1.8.128" || path === "/api/jevbench/v1.8.127" || path === "/api/jevbench/v1.8.126" || path === "/api/jevbench/v1.8.125" || path === "/api/jevbench/v1.8.124" || path === "/api/jevbench/v1.8.123" || path === "/api/jevbench/v1.8.122" || path === "/api/jevbench/v1.8.121" || path === "/api/jevbench/v1.8.120" || path === "/api/jevbench/v1.8.119" || path === "/api/jevbench/v1.8.118" || path === "/api/jevbench/v1.8.117" || path === "/api/jevbench/v1.8.116" || path === "/api/jevbench/v1.8.115" || path === "/api/jevbench/v1.8.114" || path === "/api/jevbench/v1.8.113" || path === "/api/jevbench/v1.8.112" || path === "/api/jevbench/v1.8.111" || path === "/api/jevbench/v1.8.110" || path === "/api/jevbench/v1.8.109" || path === "/api/jevbench/v1.8.108" || path === "/api/jevbench/v1.8.107" || path === "/api/jevbench/v1.8.106" || path === "/api/jevbench/v1.8.105" || path === "/api/jevbench/v1.8.104" || path === "/api/jevbench/v1.8.103" || path === "/api/jevbench/v1.8.102" || path === "/api/jevbench/v1.8.101" || path === "/api/jevbench/v1.8.100" || path === "/api/jevbench/v1.8.99" || path === "/api/jevbench/v1.8.98" || path === "/api/jevbench/v1.8.97" || path === "/api/jevbench/v1.8.96" || path === "/api/jevbench/v1.8.95" || path === "/api/jevbench/v1.8.94" || path === "/api/jevbench/v1.8.93" || path === "/api/jevbench/v1.8.92" || path === "/api/jevbench/v1.8.91" || path === "/api/jevbench/v1.8.90" || path === "/api/jevbench/v1.8.89" || path === "/api/jevbench/v1.8.88" || path === "/api/jevbench/v1.8.87" || path === "/api/jevbench/v1.8.86" || path === "/api/jevbench/v1.8.85" || path === "/api/jevbench/v1.8.84" || path === "/api/jevbench/v1.8.83" || path === "/api/jevbench/v1.8.82" || path === "/api/jevbench/v1.8.81" || path === "/api/jevbench/v1.8.80" || path === "/api/jevbench/v1.8.79" || path === "/api/jevbench/v1.8.78" || path === "/api/jevbench/v1.8.77" || path === "/api/jevbench/v1.8.76" || path === "/api/jevbench/v1.8.75" || path === "/api/jevbench/v1.8.74" || path === "/api/jevbench/v1.8.73" || path === "/api/jevbench/v1.8.72" || path === "/api/jevbench/v1.8.71" || path === "/api/jevbench/v1.8.70" || path === "/api/jevbench/v1.8.69" || path === "/api/jevbench/v1.8.68" || path === "/api/jevbench/v1.8.67" || path === "/api/jevbench/v1.8.66" || path === "/api/jevbench/v1.8.65" || path === "/api/jevbench/v1.8.64" || path === "/api/jevbench/v1.8.63" || path === "/api/jevbench/v1.8.62" || path === "/api/jevbench/v1.8.61" || path === "/api/jevbench/v1.8.60" || path === "/api/jevbench/v1.8.59" || path === "/api/jevbench/v1.8.58" || path === "/api/jevbench/v1.8.57" || path === "/api/jevbench/v1.8.56" || path === "/api/jevbench/v1.8.55" || path === "/api/jevbench/v1.8.54" || path === "/api/jevbench/v1.8.53" || path === "/api/jevbench/v1.8.52" || path === "/api/jevbench/v1.8.51" || path === "/api/jevbench/v1.8.50" || path === "/api/jevbench/v1.8.49" || path === "/api/jevbench/v1.8.48" || path === "/api/jevbench/v1.8.47" || path === "/api/jevbench/v1.8.46" || path === "/api/jevbench/v1.8.45" || path === "/api/jevbench/v1.8.44" || path === "/api/jevbench/v1.8.43" || path === "/api/jevbench/v1.8.42" || path === "/api/jevbench/v1.8.41" || path === "/api/jevbench/v1.8.40" || path === "/api/jevbench/v1.8.39" || path === "/api/jevbench/v1.8.38" || path === "/api/jevbench/v1.8.37" || path === "/api/jevbench/v1.8.36" || path === "/api/jevbench/v1.8.35" || path === "/api/jevbench/v1.8.34" || path === "/api/jevbench/v1.8.33" || path === "/api/jevbench/v1.8.32") {
    const epoch = req.nextUrl.searchParams.get("epoch");
    if (epoch === "e2" || epoch === "e1") {
      const redir = NextResponse.redirect(epochRedirectUrl(req, epoch === "e2" ? `${path}/epoch-2` : path), 307);
      for (const [k, v] of Object.entries(cors)) redir.headers.set(k, v);
      return redir;
    }
  }
  if (path === "/api/jevbench/v1.8.31") {
    const epoch = req.nextUrl.searchParams.get("epoch");
    if (epoch === "e2" || epoch === "e1") {
      const redir = NextResponse.redirect(epochRedirectUrl(req, epoch === "e2" ? "/api/jevbench/v1.8.31/epoch-2" : path), 307);
      for (const [k, v] of Object.entries(cors)) redir.headers.set(k, v);
      return redir;
    }
  }
  const res = NextResponse.next();
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
}

function epochRedirectUrl(req: NextRequest, pathname: string): URL {
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  const proto = (req.headers.get("x-forwarded-proto") ?? "").split(",")[0].trim()
    || (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const origin = host ? `${proto}://${host}` : req.nextUrl.origin;
  const params = new URLSearchParams(req.nextUrl.searchParams);
  params.delete("epoch");
  const qs = params.toString();
  return new URL(`${pathname}${qs ? `?${qs}` : ""}`, origin);
}

function requestHost(req: NextRequest): string {
  return (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
}

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const MCP_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Max-Age": "86400",
};

// Node runtime: the visit counter keeps daily totals in process memory and writes them with pg.
export const config = {
  matcher: ["/api/:path*", "/((?!_next/|api/|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|txt|xml|webmanifest|js|css|map|woff2?|json|pdf)$).*)"],
  runtime: "nodejs",
};
