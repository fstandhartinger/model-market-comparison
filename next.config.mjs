import { JEV_SYSTEM_SLUG_REDIRECTS, JEV_SUPERSEDED_SLUG_REDIRECTS } from './lib/jev-system-slug.mjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next's memory-cache sizing JSON-expands large prerendered RSC Buffers.
  // Keep the default disk cache without that transient heap allocation.
  cacheMaxMemorySize: 0,
  // This app lives inside a monorepo with sibling lockfiles; pin the tracing root.
  outputFileTracingRoot: import.meta.dirname,
  // CR-518: the JevBench board pages are heavy; on the shared 12-core build host under load (~40) the default worker
  // count made /jev-models/api, /all and release pages pass even 180 s per page (20 Oct 2026). Fewer build workers
  // (NEXT_BUILD_CPUS overrides) give each page more CPU; the API board needed ~160 s in a warm dev render, so 900 s per page.
  staticPageGenerationTimeout: 900,
  experimental: { cpus: Number(process.env.NEXT_BUILD_CPUS) || 4 },
  // Bundle the committed dataset.json as a runtime fallback when no DB is set.
  outputFileTracingIncludes: {
    "/**": ["./data/dataset.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.31-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.32-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.51-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.50-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.49-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.48-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.47-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.46-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.45-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.44-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.43-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.42-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.41-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.40-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.39-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.38-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.37-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.36-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.35-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.34-*.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.33-*.json"],
    "/api/jevbench-alldata/*": ["./data/jevbench-v1.8.51-alldata.json", "./data/jevbench-v1.8.50-alldata.json", "./data/jevbench-v1.8.49-alldata.json", "./data/jevbench-v1.8.48-alldata.json", "./data/jevbench-v1.8.47-alldata.json", "./data/jevbench-v1.8.46-alldata.json", "./data/jevbench-v1.8.45-alldata.json", "./data/jevbench-v1.8.44-alldata.json", "./data/jevbench-v1.8.43-alldata.json", "./data/jevbench-v1.8.42-alldata.json", "./data/jevbench-v1.8.41-alldata.json", "./data/jevbench-v1.8.40-alldata.json", "./data/jevbench-v1.8.39-alldata.json", "./data/jevbench-v1.8.38-alldata.json", "./data/jevbench-v1.8.37-alldata.json", "./data/jevbench-v1.8.36-alldata.json", "./data/jevbench-v1.8.35-alldata.json", "./data/jevbench-v1.8.34-alldata.json", "./data/jevbench-v1.8.33-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.51-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.50-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.49-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.48-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.47-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.46-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.45-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.44-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.43-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.42-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.41-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.40-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.39-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.38-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.37-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.36-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.35-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.34-publication.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.33-publication.json", "./data/jevbench-v1.8.32-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.32-publication.json", "./data/jevbench-v1.8.31-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.31-publication.json","./data/jevbench-v1.8.10-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.10-publication.json", "./data/jevbench-v1.8.11-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.11-publication.json", "./data/jevbench-v1.8.12-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.12-publication.json", "./data/jevbench-v1.8.14-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.14-publication.json", "./data/jevbench-v1.8.13-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.13-publication.json", "./data/jevbench-v1.8.15-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.15-publication.json", "./data/jevbench-v1.8.16-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.16-publication.json", "./data/jevbench-v1.8.17-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.17-publication.json", "./data/jevbench-v1.8.18-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.18-publication.json", "./data/jevbench-v1.8.19-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.19-publication.json", "./data/jevbench-v1.8.20-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.20-publication.json", "./data/jevbench-v1.8.21-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.21-publication.json", "./data/jevbench-v1.8.22-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.22-publication.json", "./data/jevbench-v1.8.23-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.23-publication.json", "./data/jevbench-v1.8.24-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.24-publication.json", "./data/jevbench-v1.8.25-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.25-publication.json", "./data/jevbench-v1.8.30-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.30-publication.json", "./data/jevbench-v1.8.29-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.29-publication.json", "./data/jevbench-v1.8.28-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.28-publication.json", "./data/jevbench-v1.8.27-alldata.json", "./data/raw/benchmarks/jevbench/v1.8/jevbench-v1.8.27-publication.json"],
    // Request-time v0.4 feed (absent until release), with opt-in local fixture preview.
    "/image-jev-bench/v0.4": ["./data/imagejev-v04.json", "./data/fixtures/imagejev-v04.fixture.json"],
  },
  // CR-56.3: WebMCP tools may register only in this site's own top-level pages and same-origin frames
  // (a cross-origin frame never gets them; unknown to browsers without WebMCP).
  // CR-170: renamed JevBench system pages keep their old URL as a permanent redirect.
  // The /image-jev-bench/v0.1.4 archive URL existed only during the 29-30 Sep v0.2 page (rolled back).
  // CR-439: /submit is the single submission flow; the old priority-request form redirects there (query string kept).
  // The /success and /cancel pages stay for Stripe sessions created before the merge.
  async redirects() {
    return [...JEV_SYSTEM_SLUG_REDIRECTS, { source: "/jev-models/request-evaluation", destination: "/submit", permanent: true }, { source: "/image-jev-bench/v0.1.4", destination: "/image-jev-bench", permanent: false },
      ...JEV_SUPERSEDED_SLUG_REDIRECTS];
  },
  async headers() {
    return [
      { source: "/:path*", headers: [{ key: "Permissions-Policy", value: "tools=(self)" }] },
      // Unlisted work-in-progress previews (e.g. the unpublished JevBench v1.5 page): never indexed.
      { source: "/wip-oiifi41ouv1f/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] },
      // Unlisted AudioJevBench WIP preview: never indexed, even if a link leaks.
      { source: "/wip-33gyqg9xwm5y/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] },
    ];
  },
};

export default nextConfig;
