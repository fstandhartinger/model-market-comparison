import { readJevbenchV18144ForBoard, serializeV18144 } from '../../../../../lib/jevbench-v18144-release.mjs';

export const dynamic = 'force-static';

export async function GET() {
  const release = await readJevbenchV18144ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(serializeV18144(release.epoch2)), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': release.epoch2Sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
