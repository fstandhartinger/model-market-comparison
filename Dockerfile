# syntax=docker/dockerfile:1
# Portable container image built with BuildKit.
FROM node:20-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci && find /app/node_modules -exec touch -h -d '2020-01-01T00:00:00Z' {} +

FROM deps AS build
WORKDIR /app
# CR-848: .next/cache (~1.4 GB webpack cache) is build-only; dropping it keeps every deploy image smaller on sandy-prod.
# CR-1053: prebuild validates the evidence. Copy and remove it in one step so it is absent from the cached build layer.
# CR-1143: link the validation evidence (~4.3 GB) from the build context instead of copying it. Each deploy's write burst
# slows the production Postgres on the same disks; the links are removed again below.
# CR-1145: partition /app (excluding node_modules, copied from deps) into disjoint /stage/* buckets with pinned mtimes
# so closed JevBench versions and prerendered API .body/.meta payloads stay cached across deploys on sandy-prod.
RUN --mount=type=bind,target=/src \
    bash -c 'set -euo pipefail; \
      tar -C /src --exclude=./data/raw/benchmarks/history --exclude=./data/raw/benchmarks/daily-evidence -cf - . \
        | tar -xf - --no-same-owner; \
      for d in history daily-evidence; do ln -s /src/data/raw/benchmarks/$d data/raw/benchmarks/$d; done' \
    && npm run build && rm -rf \
    .next/cache \
    .next/types \
    data/raw/benchmarks/history \
    data/raw/benchmarks/daily-evidence \
    ops/rebuild-2026-09/evidence \
    && node scripts/stage-docker-layers.mjs /app /stage

FROM node:20-slim AS run
# eMudhra CA distrust (Oct 2026): current CA bundle, and make Node trust it instead of its bundled root list
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
# Heap: V8 default (~790 MB in a 1536M container) OOM-crashed next-server 35x on 16 Nov 2026; raise it below the limit.
# CR-964 (7 Dec 2026): the Coolify limits are now 3 CPUs / 3072M (were 1 CPU / 1536M: the container was CPU-throttled in
# every period under the /benchmarks/result scraper load), so the heap limit goes to 2304 MB. Keep both in step.
ENV NODE_OPTIONS="--use-openssl-ca --max-old-space-size=2304"
WORKDIR /app
# CR-1145: copy immutable node_modules and closed JevBench version buckets as independent --link layers first;
# newest version decade and changing runtime/HTML files last. Keep in sync with scripts/stage-docker-layers.mjs.
COPY --link --from=deps /app/node_modules /app/node_modules
COPY --link --from=build /stage/v1-0-7 /app
COPY --link --from=build /stage/v1-8-000 /app
COPY --link --from=build /stage/v1-8-030 /app
COPY --link --from=build /stage/v1-8-060 /app
COPY --link --from=build /stage/v1-8-080 /app
COPY --link --from=build /stage/v1-8-100 /app
COPY --link --from=build /stage/v1-8-110 /app
COPY --link --from=build /stage/v1-8-120 /app
COPY --link --from=build /stage/v1-8-130 /app
COPY --link --from=build /stage/v1-8-140 /app
COPY --link --from=build /stage/v1-8-150 /app
COPY --link --from=build /stage/rest /app
ARG SOURCE_COMMIT=unknown
# Coolify injects SOURCE_COMMIT for every deployed container. Local/non-Coolify
# images retain the explicit non-identity sentinel rather than a guessed SHA.
ENV NODE_ENV=production \
    SOURCE_COMMIT=${SOURCE_COMMIT}
EXPOSE 3000
# Structured JSON logs + request ids (CR-822, logging standard AGENTS.md; logkit/README.md). No IPs or user agents.
ENV LOG_APP=benchmark-heaven LOG_IP=0 LOG_UA=0
# Seed the DB at boot when DATABASE_URL is set (skips if snapshot unchanged), then serve (same as `npm start`, with logkit).
# CR-964: the load guard is preloaded first, so logkit (wrapping it) still logs its 429/503 answers. BH_LOAD_GUARD=0 turns it off.
CMD ["sh", "-c", "node scripts/seed-db.mjs || true; exec node -r ./ops/load-guard/preload.cjs -r ./logkit/logkit-preload.cjs node_modules/next/dist/bin/next start -p ${PORT:-3000}"]
