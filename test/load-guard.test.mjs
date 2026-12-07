// CR-964: load guard for next-server (ops/load-guard/load-guard.cjs).
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';
const require = createRequire(import.meta.url);
const { createGuard, routeClass, clientKey } = require('../ops/load-guard/load-guard.cjs');

test('only /benchmarks/result and the heavy routes are classified; everything else passes untouched', () => {
  assert.equal(routeClass('/benchmarks/result?axis=a&model=b'), 'result');
  assert.equal(routeClass('/benchmarks'), null);
  assert.equal(routeClass('/benchmarks/results'), null);
  assert.equal(routeClass('/api/dataset'), 'heavy');
  assert.equal(routeClass('/jev-models'), 'heavy');
  assert.equal(routeClass('/jev-models/all?x=1'), 'heavy');
  assert.equal(routeClass('/api/meta'), null);
  assert.equal(routeClass('/'), null);
});

test('client key is the single X-Real-Ip address only', () => {
  assert.equal(clientKey({ 'x-real-ip': '203.0.113.9' }), '203.0.113.9');
  assert.equal(clientKey({ 'x-real-ip': '203.0.113.9, 10.0.0.1' }), null);
  assert.equal(clientKey({}), null);
});

test('per-client limit on result pages, per minute, other clients unaffected', () => {
  let t = 0;
  const g = createGuard({ resultPerMin: 3 }, () => 0.1, () => t);
  const a = { 'x-real-ip': '198.51.100.1' }, b = { 'x-real-ip': '198.51.100.2' };
  for (let i = 0; i < 3; i++) { const d = g.decide('/benchmarks/result?x', a); assert.equal(d.action, 'pass'); d.release(); }
  assert.equal(g.decide('/benchmarks/result?x', a).action, 'limit');
  assert.equal(g.decide('/benchmarks/result?x', b).action, 'pass');
  assert.equal(g.decide('/compare', a).action, 'pass', 'other routes are never limited');
  t += 60000;
  assert.equal(g.decide('/benchmarks/result?x', a).action, 'pass', 'a new minute resets the window');
  const r = g.report();
  assert.equal(r.limited, 1);
  assert.equal(r.resultClients, 1);
  assert.equal(JSON.stringify(r).includes('198.51.100'), false, 'the report never contains an address');
});

test('result pages are shed while the heap is near its limit or too many requests are in flight', () => {
  let heap = 0.5;
  const g = createGuard({ heapShed: 0.85, maxInflight: 2, resultPerMin: 1000 }, () => heap, (() => { let t = 0; return () => (t += 200); })());
  const d1 = g.decide('/benchmarks/result?1', {}), d2 = g.decide('/', {});
  assert.equal(d1.action, 'pass'); assert.equal(d2.action, 'pass');
  assert.equal(g.decide('/benchmarks/result?2', {}).action, 'shed', 'in-flight cap');
  assert.equal(g.decide('/about', {}).action, 'pass', 'ordinary pages are not shed by the cap');
  d1.release(); d2.release();
  heap = 0.9;
  assert.equal(g.decide('/benchmarks/result?3', {}).action, 'shed', 'heap pressure');
  heap = 0.5;
  assert.equal(g.decide('/benchmarks/result?4', {}).action, 'pass');
});

test('heavy routes run two at a time; the third waits and starts when a slot frees', async () => {
  const g = createGuard({ heavySlots: 2, heavyWaitMs: 1000 }, () => 0.2);
  const a = g.decide('/api/dataset', {}), b = g.decide('/jev-models', {});
  assert.equal(a.action, 'pass'); assert.equal(b.action, 'pass');
  assert.equal(g.decide('/jev-models/all', {}).action, 'queue');
  const started = new Promise((resolve) => g.enqueue((release) => resolve(release), () => resolve(null)));
  a.release();
  const release = await started;
  assert.equal(typeof release, 'function', 'the waiting request got the freed slot');
  release(); b.release();
  assert.equal(g.state.heavyActive, 0);
});

test('a waiting heavy request gives up with 503 after the wait limit', async () => {
  const g = createGuard({ heavySlots: 1, heavyWaitMs: 50 }, () => 0.2);
  const a = g.decide('/api/dataset', {});
  assert.equal(g.decide('/api/dataset', {}).action, 'queue');
  // The guard's timers are unref'd (they must never keep a server process alive); keep this test's loop alive.
  const keepAlive = setTimeout(() => {}, 2000);
  const outcome = await new Promise((resolve) => g.enqueue(() => resolve('ran'), () => resolve('gave-up')));
  clearTimeout(keepAlive);
  assert.equal(outcome, 'gave-up');
  a.release();
});

test('installed on a real http.Server: 429 for an over-limit client, normal answers otherwise', async () => {
  const { install } = require('../ops/load-guard/load-guard.cjs');
  const guard = install(createGuard({ resultPerMin: 2 }, () => 0.1));
  const server = http.createServer((req, res) => { res.end('ok'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const get = (path) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path, headers: { 'x-real-ip': '192.0.2.7' } }, (res) => {
    let body = ''; res.on('data', (c) => body += c); res.on('end', () => resolve({ status: res.statusCode, retry: res.headers['retry-after'], body }));
  }).on('error', reject));
  try {
    assert.equal((await get('/benchmarks/result?a')).status, 200);
    assert.equal((await get('/benchmarks/result?b')).status, 200);
    const third = await get('/benchmarks/result?c');
    assert.equal(third.status, 429); assert.equal(third.retry, '60');
    assert.equal((await get('/models/x')).status, 200);
    assert.equal(guard.state.inflight, 0, 'every passed request released its slot');
  } finally { server.close(); }
});
