import { readJevbenchV1849ForBoard, serializeV1849 } from '../../../../../lib/jevbench-v1849-release.mjs';

export const dynamic = 'force-static';

export async function GET() {
  const release = await readJevbenchV1849ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(serializeV1849(release.epoch2)), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': release.epoch2Sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
