import { gunzipSync, gzipSync } from "node:zlib";
import { getDataset } from "../../../lib/data";
import { publicDataset } from "../../../lib/retired-aa-fields.mjs";
import type { Dataset } from "../../../lib/types";

export const dynamic = "force-dynamic";

// CR-964: the export used to deep-clone (publicDataset) and JSON.stringify the whole ~44 MB dataset on every request,
// about +158 MB of heap per request while the client downloaded it; in the 6-7 Dec heap-OOM crash logs it was in
// flight minutes before each crash (one for 58 s). The body is now built once per dataset object and kept gzip-compressed
// (~2.5 MB, outside the V8 heap). For clients without gzip the plain bytes are unzipped once on first use and kept too
// (also outside the heap). Both are streamed as zero-copy views (Readable.toWeb was not used: on Node 20 a client abort
// mid-stream threw "Controller is already closed" as an uncaught exception in the local replay).
let body: { dataset: Dataset; gzip: Buffer; plain?: Buffer } | undefined;

function bodyFor(dataset: Dataset) {
  if (body?.dataset !== dataset) body = { dataset, gzip: gzipSync(JSON.stringify(publicDataset(dataset)), { level: 6 }) };
  return body;
}

/** Full read-only export of the whole dataset (models + offers + benchmarks +
 *  providers + source dates) — the canonical machine-readable feed of this app. */
export async function GET(req: Request) {
  const b = bodyFor(await getDataset());
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
    Vary: "Accept-Encoding",
  };
  if (/\bgzip\b/i.test(req.headers.get("accept-encoding") ?? "")) {
    return new Response(chunks(b.gzip), { headers: { ...headers, "Content-Encoding": "gzip", "Content-Length": String(b.gzip.length) } });
  }
  b.plain ??= gunzipSync(b.gzip);
  return new Response(chunks(b.plain), { headers: { ...headers, "Content-Length": String(b.plain.length) } });
}

/** Zero-copy stream of the cached buffer in 64 KB views; it follows the client's download speed. */
function chunks(buf: Buffer): ReadableStream<Uint8Array> {
  let at = 0, done = false;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (done) return;
      if (at >= buf.length) { done = true; controller.close(); return; }
      const end = Math.min(at + 65536, buf.length);
      controller.enqueue(buf.subarray(at, end));
      at = end;
    },
    cancel() { done = true; },
  });
}
