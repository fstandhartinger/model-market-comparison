import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { clickPayload, EVENT_NAME, handleUseGo, resolveTarget, SERVICE_UA } from '../lib/use-go.mjs';
import { BOT_UA } from '../lib/visit-stats.mjs';

// Benchmark Heaven Use redirects preserve campaign labels and count link events.

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const TARGET = 'https://decisionmodels.io/models/qwen3-8b?ref=jevbench&utm_source=benchmarkheaven&utm_medium=use-button&utm_campaign=bh-use-button&utm_content=qwen3-8b#dedicated';
const goUrl = (over = {}) => {
  const q = new URLSearchParams({ to: TARGET, ...over });
  for (const [k, v] of Object.entries(over)) if (v === null) q.delete(k);
  return `http://localhost:3000/go/use?${q}`;
};
const req = (url = goUrl(), headers = {}) => new Request(url, {
  headers: { 'user-agent': CHROME, 'sec-fetch-site': 'same-origin', 'x-real-ip': '203.0.113.10', 'x-forwarded-host': 'benchmarkheaven.com', ...headers },
});
function run(request, over = {}) {
  const sent = [], logs = [], deferred = [];
  const response = handleUseGo(request, {
    website: 'site-id', now: new Date('2026-12-05T10:00:00Z'), log: (l) => logs.push(l),
    fetchImpl: async (url, init) => { sent.push({ url, init }); return new Response('ok'); },
    defer: (p) => deferred.push(p), ...over,
  });
  return { response, sent, logs, deferred };
}

test('allowlist: decisionmodels.io (and www) hub, login and dashboard paths pass; everything else is rejected', () => {
  const withUserInfo = new URL('https://decisionmodels.io/models/x');
  withUserInfo.username = 'fixture-user';
  withUserInfo.password = withUserInfo.username;
  const misleadingHost = new URL('https://example.invalid/models/x');
  misleadingHost.username = 'decisionmodels.io';
  for (const ok of [
    TARGET,
    'https://www.decisionmodels.io/models/kimi-k2.5?utm_source=benchmarkheaven',
    'https://decisionmodels.io/models',
    'https://decisionmodels.io/dashboard?start=jev',
    'https://decisionmodels.io/login',
    'https://decisionmodels.io/',
  ]) assert.ok(resolveTarget(ok), ok);
  for (const evil of [
    'https://evil.com/models/x', '//evil.com', '//decisionmodels.io/models/x', 'javascript:alert(1)', 'data:text/html,x',
    'http://decisionmodels.io/models/x', 'https://decisionmodels.io.evil.com/models/x', 'https://evildecisionmodels.io/models/x',
    misleadingHost.href, 'https://decisionmodels.io\\@evil.com/models/x', withUserInfo.href,
    'https://decisionmodels.io:8443/models/x', 'https://decisionmodels.io/admin', 'https://decisionmodels.io/models/../admin',
    'https://decisionmodels.io/models/x/y', 'https://decisionmodels.io/models/x#a b', '/models/x', 'models/x', '', null, undefined,
    'https://' + 'a'.repeat(700),
  ]) assert.equal(resolveTarget(evil), null, String(evil));
});

test('allowlist: only the known attribution parameters survive; a smuggled day label and other parameters are dropped', () => {
  const t = resolveTarget('https://decisionmodels.io/models/x?utm_source=benchmarkheaven&dmd=261201&redirect=//evil.com&utm_medium=use-button&utm_medium=other');
  assert.equal(t.href, 'https://decisionmodels.io/models/x?utm_source=benchmarkheaven&utm_medium=use-button');
  assert.equal(resolveTarget('https://decisionmodels.io/models/x?utm_source=a%0d%0ab').href, 'https://decisionmodels.io/models/x');
});

test('bad targets answer 400 without redirect, without event and log only bad_target', () => {
  for (const bad of [{ to: 'https://evil.com/' }, { to: null }, { to: '/models/x' }]) {
    const { response, sent, logs } = run(req(goUrl(bad)));
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('location'), null);
    assert.equal(sent.length, 0);
    assert.equal(logs[0].outcome, 'bad_target');
  }
});

test('redirect preserves the destination and campaign labels', async () => {
  const { response, sent, deferred } = run(req());
  assert.equal(response.status, 302);
  const location = response.headers.get('location');
  const url = new URL(location);
  assert.equal(url.origin + url.pathname, 'https://decisionmodels.io/models/qwen3-8b');
  assert.equal(url.hash, '#dedicated');
  for (const [k, v] of Object.entries({ ref: 'jevbench', utm_source: 'benchmarkheaven', utm_medium: 'use-button', utm_campaign: 'bh-use-button', utm_content: 'qwen3-8b' })) assert.equal(url.searchParams.get(k), v);
  assert.deepEqual([...url.searchParams.keys()], ['ref', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content']);
  assert.equal(location, TARGET);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
  await Promise.all(deferred);
  assert.equal(sent.length, 1);
});

test('direct requests still redirect, while only requests with same-origin context count', () => {
  for (const [site, referer, expected] of [
    ['none', '', 0],
    ['', 'https://other.invalid/jev-models', 0],
    ['', 'https://benchmarkheaven.com.other.invalid/jev-models', 0],
    ['', 'bad URL', 0],
    ['', 'https://benchmarkheaven.com/jev-models?private=1', 1],
    ['same-origin', '', 1],
  ]) {
    const { response, sent } = run(req(goUrl(), { 'sec-fetch-site': site, referer }));
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), TARGET);
    assert.equal(sent.length, expected);
    if (expected) assert.doesNotMatch(sent[0].init.body, /private=1/);
  }
});

test('a destination without campaign parameters keeps its fragment and redirects without measurement', () => {
  const { response, sent } = run(req(goUrl({ to: 'https://decisionmodels.io/models/x#api' })));
  assert.equal(response.headers.get('location'), 'https://decisionmodels.io/models/x#api');
  assert.equal(sent.length, 0);
});

test('a smuggled dmd (or other per-click value) in `to` is dropped: the redirect preserves only accepted parameters', () => {
  const smuggled = 'https://decisionmodels.io/models/x?utm_source=benchmarkheaven&dmd=000000&dmc=zzz&dmd=111111#api';
  const { response } = run(req(goUrl({ to: smuggled })));
  assert.equal(response.headers.get('location'), 'https://decisionmodels.io/models/x?utm_source=benchmarkheaven#api');
  // Also on the paths without a count the smuggled value never survives.
  const plain = run(req(goUrl({ to: smuggled }), { 'sec-gpc': '1' }));
  assert.equal(plain.response.headers.get('location'), 'https://decisionmodels.io/models/x?utm_source=benchmarkheaven#api');
});

test('click event carries link metadata and a fixed non-visitor service user agent accepted by Umami', async () => {
  const { sent, deferred } = run(req());
  await Promise.all(deferred);
  assert.equal(sent[0].url, 'https://bh-analytics.app.mintapis.com/api/send');
  assert.deepEqual(sent[0].init.headers, {
    'content-type': 'application/json',
    'user-agent': SERVICE_UA,
  });
  // Must stay distinct from the visitor's browser UA and not trip our own or Umami's single-product isbot pattern.
  assert.notEqual(SERVICE_UA, CHROME);
  assert.equal(BOT_UA.test(SERVICE_UA), false);
  assert.doesNotMatch(SERVICE_UA, /^[\w .\-(?:):%]+(?:\/v?\d+(?:\.\d+)?(?:\.\d{1,10})*?)?(?:,|$)/i);
  const body = JSON.parse(sent[0].init.body);
  assert.deepEqual(body, {
    type: 'event',
    payload: { website: 'site-id', hostname: 'benchmarkheaven.com', url: '/jev-models', name: EVENT_NAME, data: { model: 'qwen3-8b', target: 'dedicated' } },
  });
  assert.equal(body.payload.name, 'use_model_click');
  assert.deepEqual(clickPayload({ website: 'w', hostname: 'h', page: 'image-jev-bench', model: 'm', target: 'hub' }).payload.url, '/image-jev-bench');
});

test('only navigation resolves event fields, even if an old link also sends measurement parameters', () => {
  const img = 'https://decisionmodels.io/models/image-model?ref=imagejevbench&utm_content=other-slug';
  const { response, sent } = run(req(goUrl({ to: img, m: 'old-key', p: 'jev-models', t: 'api' })));
  assert.equal(response.headers.get('location'), img);
  const event = JSON.parse(sent[0].init.body).payload;
  assert.equal(event.url, '/image-jev-bench');
  assert.deepEqual(event.data, { model: 'image-model', target: 'hub' });
  assert.equal(run(req(goUrl({ to: img + '#unrecognized' }))).sent.length, 0);
});

test('a failed, rejected, bot-filtered or hanging analytics call never fails the redirect', async () => {
  const { response, deferred, logs } = run(req(), { fetchImpl: async () => { throw new Error('umami down'); } });
  assert.equal(response.status, 302);
  await Promise.all(deferred);
  assert.ok(logs.some((log) => log.outcome === 'analytics_failed'));
  const rejected = run(req(), { fetchImpl: async () => new Response(null, { status: 400 }) });
  await Promise.all(rejected.deferred);
  assert.ok(rejected.logs.some((log) => log.outcome === 'analytics_rejected' && log.status === 400));
  // Umami v3 returns HTTP 200 {"beep":"boop"} when its bot filter drops a hit: log visibly instead of staying silent.
  const filtered = run(req(), {
    fetchImpl: async () => new Response(JSON.stringify({ beep: 'boop' }), { status: 200, headers: { 'content-type': 'application/json' } }),
  });
  assert.equal(filtered.response.status, 302);
  await Promise.all(filtered.deferred);
  assert.deepEqual(filtered.logs, [
    { event: 'use_go', outcome: 'redirect', model: 'qwen3-8b', page: 'jev-models', target: 'dedicated' },
    { event: 'use_go', outcome: 'analytics_filtered', model: 'qwen3-8b', page: 'jev-models', target: 'dedicated' },
  ]);
  const accepted = run(req(), {
    fetchImpl: async () => new Response(JSON.stringify({ cache: 'tok', sessionId: 's', visitId: 'v' }), { status: 200, headers: { 'content-type': 'application/json' } }),
  });
  await Promise.all(accepted.deferred);
  assert.deepEqual(accepted.logs, [
    { event: 'use_go', outcome: 'redirect', model: 'qwen3-8b', page: 'jev-models', target: 'dedicated' },
  ]);
  // The response is returned synchronously: it can never wait for the analytics promise.
  const never = new Promise(() => {});
  const hung = run(req(), { fetchImpl: () => never });
  assert.equal(hung.response.status, 302);
});

test('GPC / DNT: plain 302 to the target without dmd and without any event', () => {
  for (const headers of [{ 'sec-gpc': '1' }, { dnt: '1' }]) {
    const { response, sent, deferred, logs } = run(req(goUrl(), headers));
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), TARGET.replace(/#.*/, '') + '#dedicated');
    assert.ok(!/dm[cd]/.test(response.headers.get('location')));
    assert.equal(deferred.length, 0);
    assert.equal(sent.length, 0);
    assert.equal(logs[0].outcome, 'optout');
  }
});

test('prefetch / prerender and bots: plain 302 without dmd and without event', () => {
  const cases = [
    [{ 'sec-purpose': 'prefetch' }, 'prefetch'], [{ purpose: 'prefetch' }, 'prefetch'], [{ 'sec-purpose': 'prefetch;prerender' }, 'prefetch'],
    [{ 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }, 'bot'],
    [{ 'user-agent': 'curl/8.5.0' }, 'bot'], [{ 'user-agent': 'WhatsApp/2.23' }, 'bot'], [{ 'user-agent': '' }, 'bot'],
  ];
  for (const [headers, outcome] of cases) {
    const { response, sent, deferred, logs } = run(req(goUrl(), headers));
    assert.equal(response.status, 302, outcome);
    assert.ok(response.headers.get('location').startsWith('https://decisionmodels.io/models/qwen3-8b?'));
    assert.ok(!/dm[cd]/.test(response.headers.get('location')));
    assert.equal(deferred.length + sent.length, 0);
    assert.equal(logs[0].outcome, outcome);
  }
});

test('unknown host or missing analytics configuration: redirect without an event', () => {
  for (const [headers, over] of [[{ 'x-forwarded-host': 'evil.example' }, {}], [{}, { website: '' }]]) {
    const { response, sent, deferred, logs } = run(req(goUrl(), headers), over);
    assert.equal(response.status, 302);
    assert.ok(!/dm[cd]/.test(response.headers.get('location')));
    assert.equal(deferred.length + sent.length, 0);
    assert.equal(logs[0].outcome, 'analytics_unavailable');
  }
});

test('log line carries event, outcome, model, page and never IP, user agent or address', () => {
  const { response, logs } = run(req());
  assert.deepEqual(logs, [{ event: 'use_go', outcome: 'redirect', model: 'qwen3-8b', page: 'jev-models', target: 'dedicated' }]);
  assert.equal(response.headers.get('location'), TARGET);
  const text = JSON.stringify(logs);
  for (const secret of ['203.0.113.10', 'Mozilla', '261205', 'dmd', 'decisionmodels', 'utm_']) assert.ok(!text.includes(secret), secret);
  const bad = run(req(goUrl({ to: 'https://evil.com/<script>', m: '<x>' })));
  assert.deepEqual(bad.logs, [{ event: 'use_go', outcome: 'bad_target' }]);
  const out = [];
  const original = console.log;
  console.log = (line) => out.push(line);
  try { handleUseGo(req(goUrl(), { dnt: '1' }), { website: 'w', fetchImpl: async () => {} }); } finally { console.log = original; }
  assert.deepEqual(JSON.parse(out[0]), { event: 'use_go', outcome: 'optout' });
});

test('route, links, robots and middleware are wired as specified', async () => {
  const [route, lib, button, robots, middleware] = await Promise.all([
    read('../app/go/use/route.ts'), read('../lib/use-model.ts'), read('../components/UseModelButton.tsx'), read('../app/robots.ts'), read('../middleware.ts'),
  ]);
  assert.match(route, /export async function GET\(request: Request\)/);
  assert.match(route, /handleUseGo\(request/);
  assert.match(lib, /return `\/go\/use\?to=\$\{encodeURIComponent\(useModelHref\(key, benchmark, target\)\)\}`;/);
  assert.equal((button.match(/useModelGoHref\(/g) ?? []).length, 3, 'button, option list and "all options" link');
  assert.doesNotMatch(button, /useModelHref\(/, 'no Use link goes to decisionmodels.io directly');
  assert.doesNotMatch(button, /use-model-event|sendBeacon|track\(/, 'no client-side click relay (it would double count)');
  assert.equal((button.match(/rel="nofollow noopener"/g) ?? []).length, 3);
  assert.doesNotMatch(button, /<Link\b|next\/link/, 'plain <a>, no Next prefetch');
  assert.match(robots, /disallow: \["\/account", "\/go\/"\]/);
  assert.match(middleware, /path\.startsWith\("\/go\/"\)\) return NextResponse\.next\(\);/);
});

test('privacy page carries the legal sentence for Use links, in the Visitor statistics section, with a current date', async () => {
  const page = (await read('../app/privacy/page.tsx')).replace(/\s+/g, ' ');
  const disclosure = 'We count eligible clicks on Use links to Decision Models';
  assert.ok(page.includes(disclosure));
  assert.ok(page.includes('page category, selected model and link type'));
  assert.ok(page.includes('Global Privacy Control or Do Not Track skips the click analytics event'));
  assert.ok(page.indexOf(disclosure) > page.indexOf('id="visitor-statistics"'));
  assert.ok(page.indexOf(disclosure) < page.indexOf('Accounts (Sign in with Google)'));
  // placeholder date: must be set to the actual publication date before release (see PR body)
  assert.match(page, /Last updated: [A-Z][a-z]+ \d{1,2}, 2026/);
});
