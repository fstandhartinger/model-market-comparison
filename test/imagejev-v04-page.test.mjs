import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { startNextServer } from './helpers/next-server.mjs';

async function withPage(fixture, check) {
  const previous = process.env.IMAGEJEV_V04_PREVIEW_FIXTURE;
  if (fixture) process.env.IMAGEJEV_V04_PREVIEW_FIXTURE = '1';
  else delete process.env.IMAGEJEV_V04_PREVIEW_FIXTURE;
  let handle;
  try {
    handle = await startNextServer('/image-jev-bench/v0.4');
    assert.ok(handle.firstResponse?.ok, handle.log());
    const html = (await handle.firstResponse.text()).replace(/<!--[\s\S]*?-->/g, '');
    await check(html, handle);
  } finally {
    if (previous === undefined) delete process.env.IMAGEJEV_V04_PREVIEW_FIXTURE;
    else process.env.IMAGEJEV_V04_PREVIEW_FIXTURE = previous;
    if (handle?.server.exitCode === null) {
      handle.stop();
      await once(handle.server, 'exit');
    }
  }
}

test('measured v0.4-A feed renders the Gemini row, use-case cells and disclosure, indexed and without fixture labels', { timeout: 60_000 }, async () => {
  await withPage(false, (html) => {
    assert.match(html, /ImageJevBench v0\.4/);
    assert.match(html, /<nav\b/);
    assert.match(html, /href="\/image-jev-bench"/);
    assert.match(html, /data-feed-kind="measured"/);
    assert.match(html, /Gemini Decision 1/);
    assert.match(html, /OpenChoice v2 Ultra 31B/);
    assert.match(html, /OpenChoice v2 Pro 26B-A4B/);
    assert.match(html, /OpenChoice v2 Compact 9B/);
    assert.match(html, /H2O-Lightning-4B v2\.0\.6/);
    assert.match(html, /JDI-decision-1\.6/);
    assert.match(html, /DecideVision/);
    assert.match(html, /VisionJEV-v0\.2-9B/);
    assert.match(html, /SenseNova Decision 4B/);
    assert.match(html, /Wald 4B v2\.1/);
    assert.match(html, /Seb-9B/);
    assert.match(html, /Amos 1 large/);
    assert.match(html, /Pplx-decider v1\.1 27B/);
    assert.match(html, /SPX-CD-Omni/);
    assert.match(html, /SPX-CD-Flash/);
    assert.match(html, /SPX-CD-Pro/);
    assert.match(html, /opt-in profile; the default is raw/);
    assert.equal((html.match(/data-bh-imagejev-v04-row="/g) ?? []).length, 16);
    assert.match(html, /data-bh-imagejev-v04-breakdown="use_case"/);
    assert.match(html, /data-bh-imagejev-v04-breakdown="image_type"/);
    assert.equal((html.match(/data-bh-imagejev-v04-cell="/g) ?? []).length, 192);
    assert.match(html, /Compare models only within the same evaluation pool/);
    assert.doesNotMatch(html, /name="robots" content="noindex/);
    assert.doesNotMatch(html, /FICTIONAL FIXTURE|Fixture Amber|data-bh-imagejev-v04-method-placeholder|Results are not available yet/);
    assert.doesNotMatch(html, /data-bh-v03-measured|data-bh-mm-ranking|<th[^>]*>Rank|delta_v03/);
  });
});

test('explicit local fixture preview renders v0.4 only, fictional labels and disclosure placeholder', { timeout: 60_000 }, async () => {
  await withPage(true, (html) => {
    assert.match(html, /data-bh-imagejev-v04=/);
    assert.match(html, /data-feed-kind="fixture"/);
    assert.match(html, /FICTIONAL FIXTURE — NOT BENCHMARK RESULTS/);
    assert.match(html, /data-bh-imagejev-v04-method-placeholder=/);
    assert.match(html, /release owner to supply/);
    assert.match(html, /separate scale/);
    assert.match(html, /name="robots" content="noindex, nofollow/);
    assert.match(html, /aria-valuenow="75"/);
    assert.match(html, /aria-valuenow="62"/);
    assert.match(html, /Fixture Amber \(fictional\)/);
    assert.match(html, /Fixture Cobalt \(fictional\)/);
    assert.equal((html.match(/data-bh-imagejev-v04-row="/g) ?? []).length, 2);
    assert.doesNotMatch(html, /data-bh-v03-measured|data-bh-mm-ranking|<th[^>]*>Rank|delta_v03/);
  });
});
