import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { clickDay, clickPayload, DMD_FORMAT, EVENT_NAME, handleUseGo, resolveTarget } from '../lib/use-go.mjs';

// Funnel measurement S1 (job dm-funnel-measurable-growth-20261204): Use links -> /go/use, UTC day label dmd (contract v2: no per-click value).

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const TARGET = 'https://decisionmodels.io/models/qwen3-8b?ref=jevbench&utm_source=benchmarkheaven&utm_medium=use-button&utm_campaign=bh-use-button&utm_content=qwen3-8b#dedicated';
const goUrl = (over = {}) => {
  const q = new URLSearchParams({ to: TARGET, m: 'qwen3-8b', p: 'jev-models', t: 'dedicated', ...over });
  for (const [k, v] of Object.entries(over)) if (v === null) q.delete(k);
  return `http://localhost:3000/go/use?${q}`;
};
const req = (url = goUrl(), headers = {}) => new Request(url, {
  headers: { 'user-agent': CHROME, 'x-real-ip': '203.0.113.10', 'x-forwarded-host': 'benchmarkheaven.com', ...headers },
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
  for (const bad of [{ to: 'https://evil.com/' }, { to: null }, { m: 'a b' }, { m: null }, { p: 'admin' }, { t: 'evil' }]) {
    const { response, sent, logs } = run(req(goUrl(bad)));
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('location'), null);
    assert.equal(sent.length, 0);
    assert.equal(logs[0].outcome, 'bad_target');
  }
});

test('redirect: 302 to the target plus dmd=<UTC day> after the utm labels, keeping the fragment; headers as specified', async () => {
  const { response, sent, deferred } = run(req());
  assert.equal(response.status, 302);
  const location = response.headers.get('location');
  const url = new URL(location);
  assert.equal(url.origin + url.pathname, 'https://decisionmodels.io/models/qwen3-8b');
  assert.equal(url.hash, '#dedicated');
  for (const [k, v] of Object.entries({ ref: 'jevbench', utm_source: 'benchmarkheaven', utm_medium: 'use-button', utm_campaign: 'bh-use-button', utm_content: 'qwen3-8b' })) assert.equal(url.searchParams.get(k), v);
  const dmd = url.searchParams.get('dmd');
  assert.match(dmd, DMD_FORMAT);
  assert.equal(dmd, '261205', 'UTC click day');
  assert.deepEqual([...url.searchParams.keys()], ['ref', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'dmd'], 'dmd comes after the utm labels');
  assert.ok(location.endsWith('&dmd=261205#dedicated'));
  assert.ok(!location.includes('dmc'));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
  await Promise.all(deferred);
  assert.equal(sent.length, 1);
});

test('the day is the UTC day of the click, also around midnight and the year change', () => {
  assert.equal(clickDay(new Date('2026-12-05T23:59:59Z')), '261205');
  assert.equal(clickDay(new Date('2026-12-06T00:00:00Z')), '261206');
  assert.equal(clickDay(new Date('2027-01-02T00:00:00Z')), '270102');
  assert.equal(clickDay(new Date('2026-12-05T23:30:00-05:00')), '261206', 'UTC, not the local day');
  const { response } = run(req(), { now: new Date('2026-12-31T23:59:59Z') });
  assert.match(response.headers.get('location'), /&dmd=261231#dedicated$/);
});

test('redirect to a target without a query string appends dmd with ?', () => {
  const { response } = run(req(goUrl({ to: 'https://decisionmodels.io/models/x#api' })));
  assert.equal(response.headers.get('location'), 'https://decisionmodels.io/models/x?dmd=261205#api');
});

test('a smuggled dmd (or other per-click value) in `to` is dropped: the address is rebuilt with the server day only', () => {
  const smuggled = 'https://decisionmodels.io/models/x?utm_source=benchmarkheaven&dmd=000000&dmc=zzz&dmd=111111#api';
  const { response } = run(req(goUrl({ to: smuggled })));
  assert.equal(response.headers.get('location'), 'https://decisionmodels.io/models/x?utm_source=benchmarkheaven&dmd=261205#api');
  // Also on the paths without a count the smuggled value never survives.
  const plain = run(req(goUrl({ to: smuggled }), { 'sec-gpc': '1' }));
  assert.equal(plain.response.headers.get('location'), 'https://decisionmodels.io/models/x?utm_source=benchmarkheaven#api');
});

test('click event: umami use_model_click with {model, target, day}, forwarding the client IP and UA as page views do', async () => {
  const { response, sent, deferred } = run(req());
  await Promise.all(deferred);
  const dmd = new URL(response.headers.get('location')).searchParams.get('dmd');
  assert.equal(sent[0].url, 'https://bh-analytics.app.mintapis.com/api/send');
  assert.equal(sent[0].init.headers['x-bh-client-ip'], '203.0.113.10');
  assert.equal(sent[0].init.headers['user-agent'], CHROME);
  const body = JSON.parse(sent[0].init.body);
  assert.deepEqual(body, {
    type: 'event',
    payload: { website: 'site-id', hostname: 'benchmarkheaven.com', url: '/jev-models', name: EVENT_NAME, data: { model: 'qwen3-8b', target: 'dedicated', day: '261205' } },
  });
  assert.equal(body.payload.data.day, dmd, 'event day = label day');
  assert.deepEqual(Object.keys(body.payload.data), ['model', 'target', 'day'], 'labels only: no per-click or per-visitor value');
  assert.equal(body.payload.name, 'use_model_click');
  assert.deepEqual(clickPayload({ website: 'w', hostname: 'h', page: 'image-jev-bench', model: 'm', target: 'hub', day: '261205' }).payload.url, '/image-jev-bench');
});

test('a failing or hanging analytics call never fails the redirect', async () => {
  const { response, deferred } = run(req(), { fetchImpl: async () => { throw new Error('umami down'); } });
  assert.equal(response.status, 302);
  await Promise.all(deferred);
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

test('no trusted IP / unknown host / no analytics website: plain redirect, no label, no event', () => {
  for (const [headers, over] of [[{ 'x-real-ip': 'not-an-ip' }, {}], [{ 'x-forwarded-host': 'evil.example' }, {}], [{}, { website: '' }]]) {
    const { response, sent, deferred, logs } = run(req(goUrl(), headers), over);
    assert.equal(response.status, 302);
    assert.ok(!/dm[cd]/.test(response.headers.get('location')));
    assert.equal(deferred.length + sent.length, 0);
    assert.equal(logs[0].outcome, 'no_identity');
  }
});

test('log line carries event, outcome, model, page and never IP, user agent or address', () => {
  const { response, logs } = run(req());
  assert.deepEqual(logs, [{ event: 'use_go', outcome: 'redirect', model: 'qwen3-8b', page: 'jev-models' }]);
  assert.match(response.headers.get('location'), /dmd=261205/);
  const text = JSON.stringify(logs);
  for (const secret of ['203.0.113.10', 'Mozilla', '261205', 'dmd', 'decisionmodels', 'utm_']) assert.ok(!text.includes(secret), secret);
  const bad = run(req(goUrl({ to: 'https://evil.com/<script>', m: '<x>' })));
  assert.deepEqual(bad.logs, [{ event: 'use_go', outcome: 'bad_target', model: null, page: 'jev-models' }]);
  const out = [];
  const original = console.log;
  console.log = (line) => out.push(line);
  try { handleUseGo(req(goUrl(), { dnt: '1' }), { website: 'w', fetchImpl: async () => {} }); } finally { console.log = original; }
  assert.deepEqual(JSON.parse(out[0]), { event: 'use_go', outcome: 'optout', model: 'qwen3-8b', page: 'jev-models' });
});

test('route, links, robots and middleware are wired as specified', async () => {
  const [route, lib, button, robots, middleware] = await Promise.all([
    read('../app/go/use/route.ts'), read('../lib/use-model.ts'), read('../components/UseModelButton.tsx'), read('../app/robots.ts'), read('../middleware.ts'),
  ]);
  assert.match(route, /export async function GET\(request: Request\)/);
  assert.match(route, /handleUseGo\(request/);
  assert.match(lib, /return `\/go\/use\?to=\$\{encodeURIComponent\(useModelHref\(key, benchmark, target\)\)\}&m=\$\{encodeURIComponent\(key\)\}&p=\$\{useModelPage\(benchmark\)\}&t=\$\{target\}`;/);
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
  assert.ok(page.includes('Use links to decisionmodels.io pass through our server, which counts the click in our self-hosted analytics like a page view and adds the day of the click to the link. For this click count we record the model, link type and click day. If your browser sends Global Privacy Control or Do Not Track, this click is not counted and no day is added.'));
  assert.ok(!page.includes('nothing is counted and nothing is added'), 'opt-out is scoped to this click count');
  assert.ok(page.indexOf('adds the day of the click to the link') > page.indexOf('id="visitor-statistics"'));
  assert.ok(page.indexOf('adds the day of the click to the link') < page.indexOf('Accounts (Sign in with Google)'));
  // placeholder date: must be set to the actual publication date before release (see PR body)
  assert.match(page, /Last updated: [A-Z][a-z]+ \d{1,2}, 2026/);
});
