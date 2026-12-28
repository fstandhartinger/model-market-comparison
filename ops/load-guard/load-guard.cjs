'use strict';
/**
 * CR-964 / CR-1196: load guard for the Benchmark Heaven next-server (preloaded with `node -r`, before logkit, so logkit
 * still logs every answer it gives). It answers before Next.js parses or renders anything.
 *
 * Why (bh-heap-latency-20261207, 7 Dec 2026): about 100-200k requests a day go to /benchmarks/result from clients with
 * a browser user agent and mostly no referrer (first-party counter: 895,785 of 931,610 page views in 8 days). They keep
 * the heap at 450-750 MB of the 1152 MB limit. When the heavy routes (/api/dataset, the 10 MB /jev-models pages) are
 * in flight at the same time, the heap reaches its limit: GC then runs back to back, every request slows down, more
 * requests pile up in flight and the server stalls (7 Dec 11:56-12:22Z, p50 15.9 s) or dies (heap OOM 6 Dec 07:22Z,
 * 15:20Z, 7 Dec 01:39Z). The guard breaks that loop:
 *   1. per client (the X-Real-Ip our Traefik sets), at most BH_GUARD_RESULT_PER_MIN /benchmarks/result requests per
 *      minute -> 429 with Retry-After;
 *   2. while the heap is above BH_GUARD_HEAP_SHED of its limit, or more than BH_GUARD_MAX_INFLIGHT requests are in
 *      flight, new /benchmarks/result requests get 503 with Retry-After (temporary for crawlers, nothing is lost);
 *   3. heavy routes (/api/dataset, /jev-models pages) run at most BH_GUARD_HEAVY_SLOTS renders at a time; others wait
 *      in a short queue (no work done, almost no memory) and get 503 only after BH_GUARD_HEAVY_WAIT_MS.
 *      A heavy slot is freed on response `finish`, socket `close`, or after BH_GUARD_HEAVY_HOLD_MS (CR-1196 / N280),
 *      whichever comes first, so slow client downloads cannot pin heavy slots and starve other visitors.
 * Once a minute it logs one aggregate line (`load_guard`): counts only, never an IP or user agent.
 */
const http = require('http');
const v8 = require('v8');

const num = (name, fallback) => { const v = Number(process.env[name]); return Number.isFinite(v) && v > 0 ? v : fallback; };

const DEFAULTS = Object.freeze({
  resultPerMin: num('BH_GUARD_RESULT_PER_MIN', 120),
  heapShed: num('BH_GUARD_HEAP_SHED', 0.85),
  maxInflight: num('BH_GUARD_MAX_INFLIGHT', 96),
  heavySlots: num('BH_GUARD_HEAVY_SLOTS', 2),
  heavyWaitMs: num('BH_GUARD_HEAVY_WAIT_MS', 20000),
  heavyHoldMs: num('BH_GUARD_HEAVY_HOLD_MS', 5000),
  heavyQueue: num('BH_GUARD_HEAVY_QUEUE', 64),
  maxClients: 200000,
});

/** Route class of a request target: 'result', 'heavy' or null (everything else is never touched). */
function routeClass(url) {
  const path = String(url || '').split('?')[0];
  if (path === '/benchmarks/result' || path === '/benchmarks/result/') return 'result';
  if (path === '/api/dataset' || path === '/jev-models' || path.startsWith('/jev-models/')) return 'heavy';
  return null;
}

/** The single client address our ingress sets; null when absent or not plausibly one address. */
function clientKey(headers) {
  const v = headers && headers['x-real-ip'];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.length > 0 && s.length <= 45 && !/[\s,]/.test(s) ? s : null;
}

/**
 * Pure state machine (tested in test/load-guard.test.mjs). `heapShare()` returns used/limit.
 * decide() returns { action: 'pass' | 'limit' | 'shed' | 'queue', release?: () => void }.
 */
function createGuard(opts = {}, heapShare = () => { const h = v8.getHeapStatistics(); return h.used_heap_size / h.heap_size_limit; }, now = () => Date.now()) {
  const o = { ...DEFAULTS, ...opts };
  const s = { minute: -1, perClient: new Map(), inflight: 0, heavyActive: 0, heavyWaiting: [],
    stats: { pass: 0, limited: 0, shedHeap: 0, shedInflight: 0, heavyQueued: 0, heavyShed: 0, heavyTimedOut: 0, maxInflight: 0, maxHeap: 0 } };
  let heapAt = 0, heap = 0;
  const heapNow = () => { const t = now(); if (t - heapAt >= 100) { heap = heapShare(); heapAt = t; if (heap > s.stats.maxHeap) s.stats.maxHeap = heap; } return heap; };
  const tick = () => { const m = Math.floor(now() / 60000); if (m !== s.minute) { s.minute = m; s.perClient = new Map(); } };

  function begin() { s.inflight++; if (s.inflight > s.stats.maxInflight) s.stats.maxInflight = s.inflight; let done = false; return () => { if (!done) { done = true; s.inflight--; } }; }

  function acquireHeavy() {
    s.heavyActive++; s.stats.pass++;
    const endReq = begin();
    let heavyDone = false;
    let holdTimer = null;
    const releaseHeavy = (timedOut = false) => {
      if (heavyDone) return;
      heavyDone = true;
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      if (timedOut) s.stats.heavyTimedOut++;
      s.heavyActive--;
      wake();
    };
    if (o.heavyHoldMs > 0) {
      holdTimer = setTimeout(() => releaseHeavy(true), o.heavyHoldMs);
      if (holdTimer.unref) holdTimer.unref();
    }
    const release = () => { releaseHeavy(false); endReq(); };
    release.releaseHeavy = () => releaseHeavy(false);
    return release;
  }

  function decide(url, headers) {
    const cls = routeClass(url);
    if (!cls) { s.stats.pass++; return { action: 'pass', release: begin() }; }
    tick();
    if (cls === 'result') {
      const key = clientKey(headers);
      if (key) {
        const n = (s.perClient.get(key) || 0) + 1;
        if (s.perClient.size < o.maxClients || s.perClient.has(key)) s.perClient.set(key, n);
        if (n > o.resultPerMin) { s.stats.limited++; return { action: 'limit' }; }
      }
      if (heapNow() >= o.heapShed) { s.stats.shedHeap++; return { action: 'shed' }; }
      if (s.inflight >= o.maxInflight) { s.stats.shedInflight++; return { action: 'shed' }; }
      s.stats.pass++;
      return { action: 'pass', release: begin() };
    }
    // heavy
    if (s.heavyActive < o.heavySlots && s.heavyWaiting.length === 0 && heapNow() < o.heapShed) {
      return { action: 'pass', release: acquireHeavy() };
    }
    if (s.heavyWaiting.length >= o.heavyQueue) { s.stats.heavyShed++; return { action: 'shed' }; }
    s.stats.heavyQueued++;
    return { action: 'queue' };
  }

  /** Queue a heavy request; `go(release)` runs when a slot frees, `giveUp()` after heavyWaitMs. */
  function enqueue(go, giveUp) {
    const item = { go, giveUp, timer: null };
    item.timer = setTimeout(() => { const i = s.heavyWaiting.indexOf(item); if (i >= 0) { s.heavyWaiting.splice(i, 1); s.stats.heavyShed++; giveUp(); } }, o.heavyWaitMs);
    if (item.timer.unref) item.timer.unref();
    s.heavyWaiting.push(item);
    return () => { const i = s.heavyWaiting.indexOf(item); if (i >= 0) { s.heavyWaiting.splice(i, 1); clearTimeout(item.timer); } };
  }

  function wake() {
    while (s.heavyActive < o.heavySlots && s.heavyWaiting.length > 0 && heapNow() < o.heapShed) {
      const item = s.heavyWaiting.shift(); clearTimeout(item.timer);
      item.go(acquireHeavy());
    }
  }
  // A queue blocked only by heap pressure must still drain once GC has freed memory.
  const poll = setInterval(wake, 500); if (poll.unref) poll.unref();

  /** Aggregate counters since the last call, plus the client concentration of /benchmarks/result this minute. */
  function report() {
    const counts = [...s.perClient.values()].sort((a, b) => b - a);
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    const out = { ...s.stats, maxHeap: Math.round(s.stats.maxHeap * 1000) / 1000, inflight: s.inflight, heavyActive: s.heavyActive,
      heavyWaiting: s.heavyWaiting.length, resultClients: counts.length,
      resultTop1Share: Math.round((counts[0] || 0) / total * 1000) / 1000,
      resultTop10Share: Math.round(counts.slice(0, 10).reduce((a, b) => a + b, 0) / total * 1000) / 1000,
      clientsOverLimit: counts.filter((n) => n > o.resultPerMin).length };
    s.stats = { pass: 0, limited: 0, shedHeap: 0, shedInflight: 0, heavyQueued: 0, heavyShed: 0, heavyTimedOut: 0, maxInflight: s.inflight, maxHeap: 0 };
    return out;
  }

  return { decide, enqueue, report, state: s, options: o };
}

function reject(res, status, retryAfter) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Retry-After', String(retryAfter));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(status === 429 ? 'Too many requests for benchmark result pages. Please retry later.\n' : 'Busy. Please retry shortly.\n');
}

function bindRelease(res, release) {
  if (typeof release.releaseHeavy === 'function') res.once('finish', release.releaseHeavy);
  res.once('close', release);
}

function install(guard = createGuard()) {
  const proto = http.Server.prototype;
  if (proto.__bhLoadGuard) return guard;
  const orig = proto.emit;
  proto.emit = function loadGuardEmit(ev, req, res) {
    if (ev !== 'request' || !req || !res || req.__bhGuard) return orig.apply(this, arguments);
    req.__bhGuard = true;
    let d;
    try { d = guard.decide(req.url, req.headers); } catch (_) { return orig.apply(this, arguments); }
    if (d.action === 'limit') { reject(res, 429, 60); return true; }
    if (d.action === 'shed') { reject(res, 503, 30); return true; }
    const args = arguments, self = this;
    if (d.action === 'queue') {
      let cancel = () => {};
      const onClose = () => cancel();
      res.once('close', onClose);
      cancel = guard.enqueue((release) => {
        res.removeListener('close', onClose);
        if (res.destroyed || res.writableEnded) { release(); return; }
        bindRelease(res, release);
        orig.apply(self, args);
      }, () => { res.removeListener('close', onClose); reject(res, 503, 30); });
      return true;
    }
    bindRelease(res, d.release);
    return orig.apply(this, arguments);
  };
  proto.__bhLoadGuard = true;
  // Process figures for the same minute: CPU share of one core, event-loop utilisation, heap/RSS/external MB.
  const { performance } = require('perf_hooks');
  let cpuPrev = process.cpuUsage(), eluPrev = performance.eventLoopUtilization(), tPrev = Date.now();
  const every = setInterval(() => {
    try {
      const cpu = process.cpuUsage(cpuPrev), elu = performance.eventLoopUtilization(eluPrev), t = Date.now(), m = process.memoryUsage();
      const proc = { cpuPct: Math.round((cpu.user + cpu.system) / 10 / Math.max(1, t - tPrev)), elu: Math.round(elu.utilization * 1000) / 1000,
        heapMB: Math.round(m.heapUsed / 1048576), rssMB: Math.round(m.rss / 1048576), extMB: Math.round(m.external / 1048576) };
      cpuPrev = process.cpuUsage(); eluPrev = performance.eventLoopUtilization(); tPrev = t;
      process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: 'info', app: 'benchmark-heaven', msg: 'load_guard', ...guard.report(), ...proc }) + '\n');
    } catch (_) { /* never break */ }
  }, 60000);
  if (every.unref) every.unref();
  return guard;
}

module.exports = { createGuard, routeClass, clientKey, install, DEFAULTS };
