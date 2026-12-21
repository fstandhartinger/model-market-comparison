import { readJevbenchV1851ForBoard, serializeV1851 } from '../../../../../lib/jevbench-v1851-release.mjs';

export const dynamic = 'force-static';

export async function GET() {
  const release = await readJevbenchV1851ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(serializeV1851(release.epoch2)), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': release.epoch2Sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
