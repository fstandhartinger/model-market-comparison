import { Readable } from "node:stream";
import { createGunzip, gzipSync } from "node:zlib";
import { getDataset } from "../../../lib/data";
import { publicDataset } from "../../../lib/retired-aa-fields.mjs";
import type { Dataset } from "../../../lib/types";

export const dynamic = "force-dynamic";

// CR-964: the export used to deep-clone (publicDataset) and JSON.stringify the whole ~44 MB dataset on every request,
// about +158 MB of heap per request while the client downloaded it; in the 6-7 Dec heap-OOM crash logs it was in
// flight minutes before each crash (one for 58 s). The body is now built once per dataset object and kept gzip-compressed
// (~2.5 MB, outside the V8 heap). Clients without gzip get a streamed gunzip of the same bytes.
let body: { dataset: Dataset; gzip: Buffer } | undefined;

function gzipBody(dataset: Dataset): Buffer {
  if (body?.dataset !== dataset) body = { dataset, gzip: gzipSync(JSON.stringify(publicDataset(dataset)), { level: 6 }) };
  return body.gzip;
}

/** Full read-only export of the whole dataset (models + offers + benchmarks +
 *  providers + source dates) — the canonical machine-readable feed of this app. */
export async function GET(req: Request) {
  const gzip = gzipBody(await getDataset());
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
    Vary: "Accept-Encoding",
  };
  if (/\bgzip\b/i.test(req.headers.get("accept-encoding") ?? "")) {
    return new Response(chunks(gzip), { headers: { ...headers, "Content-Encoding": "gzip", "Content-Length": String(gzip.length) } });
  }
  return new Response(Readable.toWeb(Readable.from([gzip]).pipe(createGunzip())) as ReadableStream<Uint8Array>, { headers });
}

/** Zero-copy stream of the cached buffer in 64 KB views; it follows the client's download speed. */
function chunks(buf: Buffer): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= buf.length) { controller.close(); return; }
      const end = Math.min(at + 65536, buf.length);
      controller.enqueue(buf.subarray(at, end));
      at = end;
    },
  });
}
