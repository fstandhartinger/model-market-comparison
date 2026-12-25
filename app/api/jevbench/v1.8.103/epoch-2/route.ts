import { readJevbenchV18103ForBoard, serializeV18103 } from '../../../../../lib/jevbench-v18103-release.mjs';

export const dynamic = 'force-static';

export async function GET() {
  const release = await readJevbenchV18103ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(serializeV18103(release.epoch2)), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': release.epoch2Sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
