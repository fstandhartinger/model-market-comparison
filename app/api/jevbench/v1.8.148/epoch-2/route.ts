import { readJevbenchV18148ForBoard, serializeV18148 } from '../../../../../lib/jevbench-v18148-release.mjs';

export const dynamic = 'force-static';

export async function GET() {
  const release = await readJevbenchV18148ForBoard();
  if (!release) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(serializeV18148(release.epoch2)), { headers: {
    'Content-Type': 'application/json; charset=utf-8', 'X-Content-SHA256': release.epoch2Sha256,
    'Cache-Control': 'public, max-age=3600',
  } });
}
