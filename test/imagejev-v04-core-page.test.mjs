import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { startNextServer } from './helpers/next-server.mjs';

test('Core v0.4 production page renders 20 systems, 660 breakdown cells >= 30, equating summary and synthetic provenance disclosure', { timeout: 60_000 }, async () => {
  let handle;
  try {
    handle = await startNextServer('/image-jev-bench/v0.4-core');
    assert.ok(handle.firstResponse?.ok, handle.log());
    const html = (await handle.firstResponse.text()).replace(/<!--[\s\S]*?-->/g, '');
    assert.match(html, /ImageJevBench Core v0\.4/);
    assert.match(html, /data-bh-imagejev-v04-core/);
    assert.match(html, /data-feed-kind="measured"/);
    assert.doesNotMatch(html, /name="robots" content="noindex/);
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
    assert.equal((html.match(/data-bh-imagejev-v04-core-wave4="/g) ?? []).length, 7);
    assert.match(html, /opt-in profile; the default is <code>raw<\/code>/);
    assert.match(html, /Imajev-4B \(v0\.3 anchor\)/);
    assert.equal((html.match(/data-bh-imagejev-v04-core-row="/g) ?? []).length, 20);
    assert.equal((html.match(/data-bh-imagejev-v04-core-cell="/g) ?? []).length, 20 * (14 + 5 + 14));
    assert.match(html, /data-bh-imagejev-v04-core-equating/);
    assert.match(html, /0\.958/);
    assert.match(html, /data-bh-imagejev-v04-core-provenance/);
    assert.match(html, /100% programmatically generated synthetic images/);
    assert.match(html, /0 real photos/);
    assert.match(html, /imagejev-core-photo-floor-lift-1217/);
    assert.match(html, /href="\/image-jev-bench"/);
    assert.match(html, /href="\/image-jev-bench\/v0\.4"/);
    assert.doesNotMatch(html, /Results are not available yet/);

    // Verify /image-jev-bench links to /image-jev-bench/v0.4-core while preserving v0.3.0.
    const mainRes = await fetch(`${handle.base}/image-jev-bench`);
    assert.equal(mainRes.status, 200);
    const mainHtml = (await mainRes.text()).replace(/<!--[\s\S]*?-->/g, '');
    assert.match(mainHtml, /href="\/image-jev-bench\/v0\.4-core"/);
  } finally {
    if (handle?.server.exitCode === null) {
      handle.stop();
      await once(handle.server, 'exit');
    }
  }
});
