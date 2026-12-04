import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CTA_COPY, CTA_PAGES, CTA_SHOW_SCRIPT, CTA_TARGET_HREF, ctaDayNumber, ctaGoHref, ctaPage, ctaSkipsSystem, ctaVariant,
} from '../lib/jev-cta.mjs';
import { GO_PAGES, GO_TARGETS, handleUseGo, resolveTarget } from '../lib/use-go.mjs';
import { documentPageview } from '../lib/umami-pageview.mjs';

// Slice bh-cta (job dm-funnel-measurable-growth-20261204): disclosed REAX 1.4 box on JevBench detail + guide pages,
// honest cookie-free A/B by UTC day parity (even = A under the title, odd = B after the main results).

const require = createRequire(import.meta.url);
const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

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

const goRequest = (href, headers = {}) => new Request(`http://localhost:3000${href}`, {
  headers: { 'user-agent': CHROME, 'x-real-ip': '203.0.113.10', 'x-forwarded-host': 'benchmarkheaven.com', ...headers },
});
function run(request, now = new Date('2026-12-05T10:00:00Z')) {
  const sent = [], logs = [];
  const response = handleUseGo(request, {
    website: 'site-id', now, log: (l) => logs.push(l),
    fetchImpl: async (url, init) => { sent.push({ url, init }); return new Response('ok'); }, defer: () => {},
  });
  return { response, sent, logs };
}

test('variant by UTC day parity: even day number = A, odd = B, with an injectable clock; flips exactly at UTC midnight', () => {
  // day number of 1970-01-01 is 0 (even => A); 1970-01-02 is 1 (odd => B)
  assert.equal(ctaVariant(new Date('1970-01-01T00:00:00Z')), 'a');
  assert.equal(ctaVariant(new Date('1970-01-01T23:59:59.999Z')), 'a');
  assert.equal(ctaVariant(new Date('1970-01-02T00:00:00Z')), 'b');
  // 4 Dec 2026 is day 20 791 (odd => B), 5 Dec is A
  assert.equal(ctaDayNumber(new Date('2026-12-04T00:00:00Z')), 20791);
  assert.equal(ctaVariant(new Date('2026-12-04T23:59:59Z')), 'b');
  assert.equal(ctaVariant(new Date('2026-12-05T00:00:00Z')), 'a');
  // strictly alternating over 60 consecutive days, independent of the local time zone (instants only)
  let previous = null;
  for (let i = 0; i < 60; i++) {
    const day = new Date(Date.UTC(2026, 11, 5 + i, 12));
    const variant = ctaVariant(day);
    assert.notEqual(variant, previous);
    assert.equal(variant, i % 2 === 0 ? 'a' : 'b');
    previous = variant;
  }
});

test('inline script shows exactly the box of the day (same rule as ctaVariant), stores and sends nothing', () => {
  for (const iso of ['2026-12-04T08:00:00Z', '2026-12-05T08:00:00Z', '2026-12-06T23:59:59Z', '2027-01-01T00:00:00Z']) {
    for (const slot of ['a', 'b']) {
      const parent = { hidden: true, getAttribute: (name) => (name === 'data-bh-jev-cta' ? slot : null) };
      const touched = [];
      const sandbox = {
        document: { currentScript: { parentElement: parent }, get cookie() { touched.push('cookie'); return ''; }, set cookie(_) { touched.push('cookie'); } },
        Date: { now: () => Date.parse(iso) },
        localStorage: new Proxy({}, { get() { touched.push('localStorage'); }, set() { touched.push('localStorage'); return true; } }),
        sessionStorage: new Proxy({}, { get() { touched.push('sessionStorage'); } }),
        fetch: () => { touched.push('fetch'); },
      };
      vm.runInNewContext(CTA_SHOW_SCRIPT, sandbox);
      assert.equal(parent.hidden, ctaVariant(new Date(iso)) !== slot, `${iso} ${slot}`);
      assert.deepEqual(touched, []);
    }
  }
  assert.doesNotMatch(CTA_SHOW_SCRIPT, /cookie|localStorage|sessionStorage|fetch|XMLHttp|sendBeacon|indexedDB|random/i);
});

test('page keys: jev-detail-a/b and jev-guide-a/b are allowlisted for /go/use, anything else is not', () => {
  assert.deepEqual(CTA_PAGES, ['jev-detail-a', 'jev-detail-b', 'jev-guide-a', 'jev-guide-b']);
  for (const page of CTA_PAGES) assert.ok(GO_PAGES.has(page), page);
  assert.ok(GO_PAGES.has('jev-models') && GO_PAGES.has('image-jev-bench'), 'existing keys stay');
  assert.ok(GO_TARGETS.has('cta') && GO_TARGETS.has('hub'));
  assert.equal(ctaPage('detail', 'b'), 'jev-detail-b');
  assert.throws(() => ctaPage('detail', 'c'));
  assert.throws(() => ctaPage('other', 'a'));
  for (const bad of ['jev-detail-c', 'jev-detail', 'jev-guide-', 'jev-detail-a ', 'jev-detail-A', 'admin', '']) {
    const { response, sent, logs } = run(goRequest(`/go/use?to=${encodeURIComponent(CTA_TARGET_HREF)}&m=reax-1.4&p=${encodeURIComponent(bad)}&t=cta`));
    assert.equal(response.status, 400, bad);
    assert.equal(sent.length, 0);
    assert.equal(logs[0].outcome, 'bad_target');
  }
});

test('the box link goes through /go/use to the REAX 1.4 hub page with the usual labels; the redirect adds the UTC day label and counts the click', () => {
  assert.equal(CTA_TARGET_HREF, 'https://decisionmodels.io/models/reax-1.4?ref=jevbench&utm_source=benchmarkheaven&utm_medium=use-button&utm_campaign=bh-use-button&utm_content=reax-1.4');
  assert.ok(resolveTarget(CTA_TARGET_HREF), 'target passes the allowlist');
  for (const group of ['detail', 'guide']) {
    for (const slot of ['a', 'b']) {
      const href = ctaGoHref(group, slot);
      assert.match(href, /^\/go\/use\?to=/);
      const params = new URL(href, 'http://localhost').searchParams;
      assert.equal(params.get('to'), CTA_TARGET_HREF);
      assert.equal(params.get('m'), 'reax-1.4');
      assert.equal(params.get('p'), `jev-${group}-${slot}`);
      assert.equal(params.get('t'), 'cta');
      const { response, sent, logs } = run(goRequest(href));
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('location'), `${CTA_TARGET_HREF}&dmd=261205`);
      assert.equal(sent.length, 1);
      const body = JSON.parse(sent[0].init.body);
      assert.equal(body.payload.name, 'use_model_click');
      assert.equal(body.payload.url, `/jev-${group}-${slot}`);
      assert.deepEqual(body.payload.data, { model: 'reax-1.4', target: 'cta', day: '261205' });
      assert.deepEqual(logs, [{ event: 'use_go', outcome: 'redirect', model: 'reax-1.4', page: `jev-${group}-${slot}` }]);
    }
  }
  // GPC/DNT: plain redirect, no label, no event
  const { response, sent } = run(goRequest(ctaGoHref('detail', 'a'), { 'sec-gpc': '1' }));
  assert.equal(response.headers.get('location'), CTA_TARGET_HREF);
  assert.equal(sent.length, 0);
});

test('rendered box: hidden by default, one per slot, disclosed, /go/use link with rel nofollow, the right page key per placement', () => {
  for (const group of ['detail', 'guide']) {
    for (const slot of ['a', 'b']) {
      const html = render({ group, slot });
      assert.match(html, /<aside[^>]*\shidden=""/, 'hidden until the day script / effect shows it');
      assert.match(html, new RegExp(`data-bh-jev-cta="${slot}"`));
      assert.match(html, new RegExp(`data-bh-jev-cta-group="${group}"`));
      const link = html.match(/<a [^>]*data-bh-jev-cta-link[^>]*>/)?.[0] ?? '';
      assert.ok(link.includes(`href="${ctaGoHref(group, slot).replaceAll('&', '&amp;')}"`), link);
      assert.match(link, /rel="nofollow noopener"/);
      assert.match(link, /href="\/go\/use\?/, 'only through /go/use, never a direct link to the other site');
      assert.doesNotMatch(link.replace(/href="[^"]*"/, ''), /decisionmodels\.io/);
      // disclosure
      assert.match(html, /data-bh-jev-cta-disclosure/);
      assert.ok(html.includes('Decision Models is run by the same company as Benchmark Heaven'));
      assert.ok(html.includes('never affects scores or ranks'));
      assert.match(html, /href="\/independence"/);
      assert.ok(html.includes(`<script>${CTA_SHOW_SCRIPT}</script>`), 'inline day script present');
    }
  }
});

test('wording rules: Jev-compatible, no rank/score claims, no endorsement by the Decision Index, our models are never called Jev', () => {
  const words = Object.values(CTA_COPY).join(' ');
  assert.match(words, /Jev-compatible/);
  assert.ok(words.includes('never affects scores or ranks'), 'the disclosure keeps the existing independence sentence');
  assert.doesNotMatch(words.replace('never affects scores or ranks', ''), /#\s?1\b|number one|\bbest\b|top[- ]?\d|rank|score|index|leaderboard|\bfree\b|cheapest|fastest/i);
  assert.doesNotMatch(words.replace(/REAX 1\.4/g, ''), /\d/, 'no numbers except the model name');
  assert.equal(CTA_COPY.headline, 'REAX 1.4 on Decision Models');
  assert.doesNotMatch(render({ group: 'detail', slot: 'a' }).replace(/reax-1\.4|REAX 1\.4/g, ''), /\b(?:Jev 1|our Jev|Jev model)\b/);
});

test('the REAX model\'s own page never gets the box; other systems do', () => {
  assert.equal(render({ group: 'detail', slot: 'a', systemKey: 'reax-1.4' }), '');
  assert.equal(render({ group: 'detail', slot: 'b', systemKey: 'REAX_1.5' }), '');
  assert.equal(render({ group: 'detail', slot: 'b', systemKey: 'reax' }), '');
  assert.ok(render({ group: 'detail', slot: 'a', systemKey: 'amber-4b' }).includes('data-bh-jev-cta'));
  assert.ok(render({ group: 'detail', slot: 'a', systemKey: 'reaction-4b' }).includes('data-bh-jev-cta'));
  assert.ok(ctaSkipsSystem('reax-1.4') && !ctaSkipsSystem('reaction-4b') && !ctaSkipsSystem(undefined));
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
  assert.match(api, /ctaAfterHeader=\{<JevReaxCta group="guide" slot="a" \/>\} ctaAfterBoard=\{<JevReaxCta group="guide" slot="b" \/>\}/);
  const route = await read('../components/JevBenchV16ReleaseRoute.tsx');
  before(route, '{ctaAfterHeader}', '<JevBenchV16Board artifact');
  before(route, '<JevBenchV16Board artifact', '{ctaAfterBoard}');
  const decisionGuide = await read('../components/DecisionBenchmarkGuide.tsx');
  before(decisionGuide, 'slot="a"', '{children}');
  before(decisionGuide, '{children}', 'slot="b"');
  for (const name of ['evaluate-alternatives', 'calibration-reliability']) assert.match(await read(`../app/jev-models/${name}/page.tsx`), /<DecisionGuide reaxCta /);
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

test('no storage, no id anywhere in the box code', async () => {
  for (const path of ['../lib/jev-cta.mjs', '../components/JevReaxCta.tsx']) {
    assert.doesNotMatch((await read(path)).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''), /localStorage|sessionStorage|document\.cookie|Math\.random|randomUUID|getRandomValues|fingerprint|sendBeacon/, path);
  }
});
