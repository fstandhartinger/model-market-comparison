import test from 'node:test';
import assert from 'node:assert/strict';
import { startNextServer } from './helpers/next-server.mjs';

// CR-252 (1 Oct 2026): every model name in the ImageJevBench overall ranking linked to /jev-models/<imagejev key>,
// a JevBench system page that does not exist for image-only systems, so 49 of 51 names opened a 404.
// CR-254 adds real Image detail pages; retain the 404/anchor crawl and require all 50 detail links.
// This crawls every internal link on the three benchmark pages of the production build: each path must answer
// 200 (after redirects), and each in-page anchor must name an element on that page. Runs after the production build.
const PAGES = ['/image-jev-bench', '/jev-models', '/audio-jev-bench'];
// Ids that only exist after hydration: JevCapabilityLazy renders JevCapabilityChart with ssr: false.
const CLIENT_ONLY_IDS = new Set(['jev14-capability-views']);

test('every internal link on the benchmark pages opens a page or an element that exists', { timeout: 180000 }, async () => {
  const { base, server } = await startNextServer('/jev-models');
  try {
    const broken = [];
    const checked = new Map();
    let modelLinks = 0;
    let imageSystemDetails = 0;
    for (const page of PAGES) {
      const response = await fetch(`${base}${page}`);
      assert.equal(response.status, 200, `${page} must render`);
      const html = (await response.text()).replace(/<!--[\s\S]*?-->/g, '');
      const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
      const anchors = [...html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
      for (const href of new Set(anchors)) {
        if (/^\/(?:jev-models|image-jev-bench)\/[^/?#]+$/.test(href) || href.startsWith('#imagejev-system-')) modelLinks += 1;
        if (href.startsWith('#')) {
          if (href.length > 1 && !ids.has(decodeURIComponent(href.slice(1))) && !CLIENT_ONLY_IDS.has(href.slice(1))) broken.push(`${page} → ${href} (no such element)`);
          continue;
        }
        if (!href.startsWith('/') || href.startsWith('//') || href.startsWith('/_next/')) continue;
        const path = href.split('#')[0];
        if (path === '/go/use' || path.startsWith('/go/use?') || path.startsWith('/go/use/')) {
          // CR-938: /go/use redirects off-site to decisionmodels.io; check the 302 target locally without following external hosts or counting a click.
          if (!checked.has(path)) {
            const res = await fetch(`${base}${path}`, { redirect: 'manual', headers: { dnt: '1' } });
            const loc = res.headers.get('location') ?? '';
            checked.set(path, res.status === 302 && /^https:\/\/(?:www\.)?decisionmodels\.io\//.test(loc) ? 200 : `${res.status} -> ${loc || 'no location'}`);
          }
          if (checked.get(path) !== 200) broken.push(`${page} → ${href} (${checked.get(path)})`);
          continue;
        }
        if (!checked.has(path)) checked.set(path, (await fetch(`${base}${path}`, { redirect: 'follow' })).status);
        if (checked.get(path) !== 200) broken.push(`${page} → ${href} (${checked.get(path)})`);
      }
      // CR-850: /image-jev-bench/v0.4 is a separate-scale board, not a system detail page (the crawl above still requires it to open).
      if (page === '/image-jev-bench') imageSystemDetails = new Set(anchors.filter((href) => /^\/image-jev-bench\/[^/?#]+$/.test(href) && !/^\/image-jev-bench\/v\d/.test(href))).size;
    }
    assert.deepEqual(broken, [], `broken links:\n${broken.join('\n')}`);
    assert.ok(modelLinks >= 50, `the crawl must see the model links (found ${modelLinks})`);
    // v0.3.0: measured rows plus the dated v0.1.5 carries that keep their v0.1.5 detail page (CR-333: + Wity-1 reasoning off -> 56; CR-414: + 2 Liquid rows -> 58; CR-459: + H2O-Lightning-4B image -> 59; CR-482: + 2 Jev + images rows, - s1-vision -> 60; CR-496: + Sage 1.4 + images -> 61; CR-497 (kettei): + kettei-fat, kettei-chub -> 63; CR-500 (celeris): + Celeris-1 Decision -> 64; CR-506 (basal): + basal-omni-1.0-ultra -> 65; CR-866: + Minimodels Vision One -> 71; CR-892: + Minimodels Optical -> 72; CR-974: + Minimodels Optical 1.1 -> 73).
    assert.equal(imageSystemDetails, 73, `CR-254: every ImageJev system has a working detail page (found ${imageSystemDetails})`);
  } finally {
    server.kill('SIGTERM');
  }
});
