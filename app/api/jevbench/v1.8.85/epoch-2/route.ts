import { readJevbenchV1885ForBoard, serializeV1885 } from '../../../../../lib/jevbench-v1885-release.mjs';

export const dynamic = 'force-static';

export async function GET() {
  const release = await readJevbenchV1885ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(serializeV1885(release.epoch2)), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': release.epoch2Sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
