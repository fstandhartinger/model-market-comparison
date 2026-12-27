import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CTA_COPY, CTA_GO_PATH, CTA_PREVIOUS_GO_PATH, CTA_TARGET_HREF, ctaDetailPage, ctaVariant,
} from '../lib/jev-cta.mjs';
import { handleUseGo, resolveTarget, SERVICE_UA } from '../lib/use-go.mjs';
import { documentPageview } from '../lib/umami-pageview.mjs';

const require = createRequire(import.meta.url);
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const GUIDE_SLUGS = ['api', 'alternatives', 'how-to-choose', 'open-source-jev', 'evaluate-alternatives', 'calibration-reliability'];

async function loadComponent() {
  let code = ts.transpileModule(await read('../components/JevReaxCta.tsx'), { compilerOptions: {
    module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  code = code.replace(/\bfrom\s*(["'])([^"']+)\1/g, (_, quote, specifier) => {
    const target = specifier.startsWith('.') ? new URL(specifier, new URL('../components/JevReaxCta.tsx', import.meta.url)).href : `file://${require.resolve(specifier)}`;
    return `from ${quote}${target}${quote}`;
  });
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}
const { JevReaxCta } = await loadComponent();
const render = (props) => renderToStaticMarkup(React.createElement(JevReaxCta, props));

const renderDetail = (systemKey) => render({ group: 'detail', systemKey, slot: ctaVariant(ctaDetailPage(systemKey)) });
const origin = 'https://benchmarkheaven.com';
function run(referer, headers = {}) {
  const request = new Request(`http://localhost:3000${CTA_GO_PATH}?p=jev-guide-a&to=https://example.invalid`, {
    headers: { 'user-agent': CHROME, 'x-real-ip': '203.0.113.10', 'x-forwarded-host': 'benchmarkheaven.com',
      ...(referer ? { referer } : {}), ...headers },
  });
  const sent = [];
  const response = handleUseGo(request, {
    website: 'site-id', log: () => {},
    fetchImpl: async (url, init) => { sent.push({ url, init }); return new Response('ok'); },
  });
  return { response, sent };
}

test('the CTA is a single static placement per page with the same destination in both arms', () => {
  const variants = new Set();
  for (const slug of GUIDE_SLUGS) {
    const chosen = ctaVariant(slug);
    variants.add(chosen);
    for (const slot of ['a', 'b']) {
      const html = render({ group: 'guide', slug, slot });
      if (slot !== chosen) {
        assert.equal(html, '');
        continue;
      }
      assert.match(html, new RegExp(`data-bh-jev-cta="${slot}"`));
      assert.match(html, /href="\/go\/use\/reax-1\.5"/);
      assert.match(html, /rel="nofollow noopener"/);
      assert.match(html, /referrerPolicy="no-referrer"/i);
      assert.match(html, /Decision Models is run by the same company as Benchmark Heaven/);
      assert.match(html, /href="\/independence"/);
      assert.doesNotMatch(html, /<script| hidden=|[?&](?:p|m|t)=/);
    }
  }
  assert.deepEqual([...variants].sort(), ['a', 'b']);
});

test('same-origin box navigation counts even with a suppressed referrer, with no request details sent to analytics', () => {
  assert.ok(resolveTarget(CTA_TARGET_HREF));
  const referrers = [undefined, 'not a URL', 'https://example.invalid/jev-models/api',
    ...GUIDE_SLUGS.map(slug => `${origin}/jev-models/${slug}/?fixture=query`), origin + '/jev-models/amber-4b'];
  for (const referrer of referrers) {
    const { response, sent } = run(referrer, { 'sec-fetch-site': 'same-origin' });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), CTA_TARGET_HREF);
    assert.equal(sent.length, 1);
    const body = JSON.parse(sent[0].init.body);
    assert.equal(body.payload.url, '/jev-cta');
    assert.deepEqual(body.payload.data, { model: 'reax-1.5', target: 'cta' });
    assert.doesNotMatch(sent[0].init.body, /fixture|203\.0\.113\.10/);
    assert.deepEqual(sent[0].init.headers, {
      'content-type': 'application/json', 'user-agent': SERVICE_UA,
    });
    assert.notEqual(SERVICE_UA, CHROME);
  }
});

test('the former REAX 1.4 link still resolves to the current box destination and counts the same way', () => {
  const sent = [];
  const response = handleUseGo(new Request(`http://localhost:3000${CTA_PREVIOUS_GO_PATH}`, {
    headers: { 'user-agent': CHROME, 'x-forwarded-host': 'benchmarkheaven.com', 'sec-fetch-site': 'same-origin' },
  }), { website: 'site-id', log: () => {}, fetchImpl: async (url, init) => { sent.push({ url, init }); return new Response('ok'); } });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), CTA_TARGET_HREF);
  assert.equal(JSON.parse(sent[0].init.body).payload.url, '/jev-cta');
});

test('privacy opt-outs follow the same tagged route without a click event', () => {
  for (const headers of [{ 'sec-gpc': '1' }, { dnt: '1' }]) {
    const { response, sent } = run(origin + '/jev-models/api', headers);
    assert.equal(response.headers.get('location'), CTA_TARGET_HREF);
    assert.equal(sent.length, 0);
  }
  assert.match(CTA_TARGET_HREF, /[?&]ref=jevbench&.*utm_campaign=bh-use-button&.*utm_content=reax-1\.5$/);
});

test('wording rules: Jev-compatible, no rank/score claims, no endorsement by the Decision Index, our models are never called Jev', () => {
  const words = Object.values(CTA_COPY).join(' ');
  assert.match(words, /Jev-compatible/);
  assert.ok(words.includes('never affects scores or ranks'), 'the disclosure keeps the existing independence sentence');
  assert.doesNotMatch(words.replace('never affects scores or ranks', ''), /#\s?1\b|number one|\bbest\b|top[- ]?\d|rank|score|index|leaderboard|\bfree\b|cheapest|fastest/i);
  assert.doesNotMatch(words.replace(/REAX 1\.5/g, ''), /\d/, 'no numbers except the model name');
  assert.equal(CTA_COPY.headline, 'REAX 1.5 on Decision Models');
  assert.doesNotMatch(renderDetail('amber-4b').replace(/reax-1\.5|REAX 1\.5/g, ''), /\b(?:Jev 1|our Jev|Jev model)\b/);
});

test('detail pages use canonical slugs and omit REAX model pages', () => {
  for (const model of ['reax-1.4', 'REAX_1.5', 'reax']) assert.equal(renderDetail(model), '');
  for (const model of ['reaction-4b', 'amber-4b', 'kushal-gemma4-31b-it-autoloops']) {
    assert.match(renderDetail(model), new RegExp(`data-bh-jev-cta="${ctaVariant(ctaDetailPage(model))}"`));
  }
});

test('wiring: every detail variant and every guide page renders A before its main results and B after them', async () => {
  const before = (source, a, b) => { const x = source.indexOf(a), y = source.indexOf(b); assert.ok(x >= 0 && y >= 0 && x < y, `${a} before ${b}`); };
  const detailPage = await read('../app/jev-models/[system]/page.tsx');
  assert.equal((detailPage.match(/<JevReaxCta group="detail" slot="a"/g) ?? []).length, 3, 'A4, current release, legacy rows');
  assert.equal((detailPage.match(/<JevReaxCta group="detail" slot="b"/g) ?? []).length, 3);
  assert.doesNotMatch(detailPage, /group="guide"/);
  const v141 = await read('../components/JevV141SystemDetail.tsx');
  const v15 = await read('../components/JevV15SystemDetail.tsx');
  for (const [source, main] of [[v141, 'jev-v141-system-axes'], [v15, 'jev-v15-system-axes']]) {
    assert.equal((source.match(/<JevReaxCta group="detail"/g) ?? []).length, 2);
    before(source, 'slot="a"', main);
    before(source, main, 'slot="b"');
  }
  const guide = async (path, mainMarker) => {
    const source = await read(path);
    assert.equal((source.match(/<JevReaxCta group="guide"/g) ?? []).length, 2, path);
    before(source, '<h1', 'slot="a"');
    before(source, 'slot="a"', mainMarker);
    before(source, mainMarker, 'slot="b"');
  };
  await guide('../app/jev-models/alternatives/page.tsx', 'Top 15 by Capability Score');
  await guide('../app/jev-models/how-to-choose/page.tsx', 'chooser-accuracy');
  await guide('../app/jev-models/open-source-jev/page.tsx', 'data-bh-jev-open-top');
  const api = await read('../app/jev-models/api/page.tsx');
  assert.match(api, /ctaAfterHeader=\{<JevReaxCta group="guide" slug="api" slot="a" \/>\} ctaAfterBoard=\{<JevReaxCta group="guide" slug="api" slot="b" \/>\}/);
  const route = await read('../components/JevBenchV16ReleaseRoute.tsx');
  before(route, '{ctaAfterHeader}', '<JevBenchV16Board artifact');
  before(route, '<JevBenchV16Board artifact', '{ctaAfterBoard}');
  const decisionGuide = await read('../components/DecisionBenchmarkGuide.tsx');
  before(decisionGuide, 'slot="a"', '{children}');
  before(decisionGuide, '{children}', 'slot="b"');
  for (const name of ['evaluate-alternatives', 'calibration-reliability']) assert.match(await read(`../app/jev-models/${name}/page.tsx`), /reaxCta="[a-z-]+"/);
  // not on: methodology/data (opt-in prop only), comparison pages (already carry the disclosed compare link), release archive pages
  assert.doesNotMatch(await read('../components/JevComparisonPage.tsx'), /JevReaxCta/);
  assert.doesNotMatch(await read('../app/jev-models/methodology/page.tsx'), /reaxCta/);
});

test('page views already cover the pages (server-side Umami page view of every /jev-models/* document request)', () => {
  const doc = (path) => ({
    nextUrl: new URL(`https://benchmarkheaven.com${path}`), url: `https://benchmarkheaven.com${path}`, method: 'GET',
    headers: new Headers({ 'user-agent': CHROME, 'x-real-ip': '203.0.113.9', 'x-forwarded-host': 'benchmarkheaven.com', 'sec-fetch-dest': 'document', accept: 'text/html' }),
  });
  for (const path of ['/jev-models/amber-4b', '/jev-models/api', '/jev-models/alternatives', '/jev-models/how-to-choose', '/jev-models/open-source-jev',
    '/jev-models/evaluate-alternatives', '/jev-models/calibration-reliability', '/jev-models/jev-vs-kev']) {
    assert.deepEqual(documentPageview(doc(path)), { hostname: 'benchmarkheaven.com', url: path }, path);
  }
});
