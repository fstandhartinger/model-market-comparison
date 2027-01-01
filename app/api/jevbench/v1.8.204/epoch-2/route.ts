import { readJevbenchV18204ForBoard, serializeV18204 } from '../../../../../lib/jevbench-v18204-release.mjs';

export const dynamic = 'force-static';

export async function GET() {
  const release = await readJevbenchV18204ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(serializeV18204(release.epoch2)), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': release.epoch2Sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
