import { readJevbenchV1854ForBoard, serializeV1854 } from '../../../../../lib/jevbench-v1854-release.mjs';

export const dynamic = 'force-static';

export async function GET() {
  const release = await readJevbenchV1854ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(serializeV1854(release.epoch2)), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': release.epoch2Sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
