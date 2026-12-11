import { readJevbenchV1831ForBoard, serializeV1831 } from '../../../../lib/jevbench-v1831-release.mjs';

export async function GET(request: Request) {
  const release = await readJevbenchV1831ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  const epoch2 = new URL(request.url).searchParams.get('epoch') === 'e2';
  return new Response(new Uint8Array(epoch2 ? serializeV1831(release.epoch2) : release.bytes), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': epoch2 ? release.epoch2Sha256 : release.sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
