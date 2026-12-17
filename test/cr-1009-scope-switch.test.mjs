// CR-1009 (Florian 17 Dec 2026): restore the three-way JevBench scope switch on the unified Epoch 1 board:
// All (/jev-models, default; /jev-models/all keeps working), Open weights (/jev-models/open-weights), API-hosted (/jev-models/api).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readUnifiedJevbench, scopeUnifiedJevbench, UNIFIED_BOARD_VERSION } from '../lib/jevbench-unified.mjs';
import { isJevApiOffering } from '../lib/jevbench-scope.mjs';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { startNextServer } from './helpers/next-server.mjs';

const require = createRequire(import.meta.url);
const { routeClass } = require('../ops/load-guard/load-guard.cjs');
register('./tsx-loader-hooks.mjs', import.meta.url);
const { JevBoardScopeSwitch } = await import('../components/JevBoardScopeSwitch.tsx');

const unified = await readUnifiedJevbench();

test('CR-1009: scopeUnifiedJevbench partitions all systems cleanly and preserves every score and conversion', () => {
  assert.ok(unified, 'unified JevBench board is available');
  assert.equal(scopeUnifiedJevbench(unified, 'all'), unified);

  const open = scopeUnifiedJevbench(unified, 'open');
  const api = scopeUnifiedJevbench(unified, 'api');
  const allByKey = new Map(unified.artifact.systems.map((row) => [row.key, row]));

  assert.ok(open.artifact.systems.length > 0 && api.artifact.systems.length > 0);
  assert.equal(open.artifact.systems.length + api.artifact.systems.length, unified.artifact.systems.length);
  assert.ok(open.artifact.systems.every((row) => !isJevApiOffering(row)), 'open scope contains only open-weight models');
  assert.ok(api.artifact.systems.every((row) => isJevApiOffering(row)), 'api scope contains only API-hosted models');
  assert.ok(api.artifact.systems.every((row) => !row.alt), 'api scope drops open-weight base-model price alternatives');
  assert.ok(open.carry.rows.every((row) => !isJevApiOffering(row)));
  assert.ok(api.carry.rows.every((row) => isJevApiOffering(row)));
  assert.ok(open.artifact.not_measured.every((row) => !isJevApiOffering(row)));
  assert.ok(api.artifact.not_measured.every((row) => isJevApiOffering(row)));

  const openKeys = new Set(open.artifact.systems.map((row) => row.key));
  for (const row of api.artifact.systems) assert.ok(!openKeys.has(row.key), `no overlap for ${row.key}`);

  for (const [label, scoped] of [['open', open], ['api', api]]) {
    assert.equal(scoped.artifact.pool_epoch, 'unified');
    assert.equal(scoped.artifact.revision, unified.artifact.revision);
    assert.equal(scoped.artifact.scope, label);
    assert.deepEqual(scoped.shift, unified.shift);
    assert.deepEqual(scoped.references, unified.references);

    for (const row of scoped.artifact.systems) {
      const orig = allByKey.get(row.key);
      for (const field of ['axes', 'scores', 'capability', 'cost', 'speed', 'epoch_conversion', 'scale_estimate', 'rank_note']) {
        assert.deepEqual(row[field], orig[field], `${label}:${row.key}.${field} must stay unchanged`);
      }
    }

    for (const metric of ['A', 'B', 'C', 'capability']) {
      const order = scoped.artifact.board[metric].order;
      assert.ok(order.length > 0, `${label} has ranked rows for ${metric}`);
      const scopedByKey = new Map(scoped.artifact.systems.map((row) => [row.key, row]));
      const firstRow = scopedByKey.get(order[0]);
      assert.equal(firstRow.ranks[metric], 1, `${label} ${metric} starts at rank 1`);
      assert.equal(firstRow.shared_ranks[metric], 1, `${label} ${metric} starts at shared rank 1`);
      const sharedSeq = order.map((key) => scopedByKey.get(key).shared_ranks[metric]);
      assert.ok(sharedSeq.every((rank, i) => rank >= 1 && rank <= i + 1 && rank >= (sharedSeq[i - 1] ?? 1)), `${label} ${metric} shared ranks are monotone`);
      const orderSet = new Set(order);
      for (const row of scoped.artifact.systems) {
        if (row.epoch_ties?.[metric]) assert.ok(orderSet.has(row.epoch_ties[metric]), `${label} ${metric} tie stays within scope`);
      }
    }

    const scopedKeys = new Set(scoped.artifact.systems.map((row) => row.key));
    assert.deepEqual(
      new Set(Object.keys(scoped.categoryView.systems)),
      new Set(Object.keys(unified.categoryView.systems).filter((key) => scopedKeys.has(key))),
      `${label} categoryView follows scoped systems`,
    );
  }
});

test('CR-1009: scoped all-data inputs match the three unified views', async () => {
  const [allData, openData, apiData] = await Promise.all([
    readJevAllDataInput(UNIFIED_BOARD_VERSION),
    readJevAllDataInput(`${UNIFIED_BOARD_VERSION}-open`),
    readJevAllDataInput(`${UNIFIED_BOARD_VERSION}-api`),
  ]);
  assert.ok(allData && openData && apiData);
  assert.equal(openData.artifact.systems.length + apiData.artifact.systems.length, allData.artifact.systems.length);
  assert.ok(openData.artifact.systems.every((row) => !isJevApiOffering(row)));
  assert.ok(apiData.artifact.systems.every((row) => isJevApiOffering(row)));
  assert.equal(openData.artifact.systems.find((row) => row.key === openData.artifact.board.A.order[0]).shared_ranks.A, 1);
  assert.equal(apiData.artifact.systems.find((row) => row.key === apiData.artifact.board.A.order[0]).shared_ranks.A, 1);
});

test('CR-1009: scope switch renders all three options and marks only the active tab', () => {
  for (const active of ['all', 'open', 'api']) {
    const html = renderToStaticMarkup(React.createElement(JevBoardScopeSwitch, { scope: active }));
    assert.match(html, new RegExp(`data-bh-jev-board-filter="${active}"`));
    assert.match(html, /href="\/jev-models"[^>]*data-bh-jev-board-filter-option="all">All<\/a>/);
    assert.match(html, /href="\/jev-models\/open-weights"[^>]*data-bh-jev-board-filter-option="open">Open weights<\/a>/);
    assert.match(html, /href="\/jev-models\/api"[^>]*data-bh-jev-board-filter-option="api">API-hosted<\/a>/);
    const activeLinks = html.match(/aria-current="page"[^>]*data-bh-jev-board-filter-option="([^"]+)"/g) ?? [];
    assert.equal(activeLinks.length, 1, `exactly one active option for ${active}`);
    assert.match(activeLinks[0], new RegExp(`data-bh-jev-board-filter-option="${active}"`));
  }
});

test('CR-1009: sitemap, canonical tags and load guard cover /jev-models/open-weights', () => {
  const openPage = readFileSync(new URL('../app/jev-models/open-weights/page.tsx', import.meta.url), 'utf8');
  assert.match(openPage, /canonical:\s*'\/jev-models\/open-weights'/);
  const sitemap = readFileSync(new URL('../app/sitemap.ts', import.meta.url), 'utf8');
  assert.match(sitemap, /"\/jev-models\/open-weights"/);
  assert.equal(routeClass('/jev-models/open-weights'), 'heavy');
});

test('CR-1009: production routes /jev-models, /jev-models/all, /jev-models/open-weights and /jev-models/api serve 200 with switch, scope and rank 1', { timeout: 90000, skip: !existsSync('.next/BUILD_ID') }, async () => {
  const { base, server, log, firstResponse } = await startNextServer('/jev-models');
  try {
    assert.ok(firstResponse?.ok, `Production server failed to answer /jev-models: ${log()}`);
    const openBoard = scopeUnifiedJevbench(unified, 'open');
    const apiBoard = scopeUnifiedJevbench(unified, 'api');
    const sampleOpenKey = openBoard.artifact.board.capability.order[0];
    const sampleApiKey = apiBoard.artifact.board.capability.order[0];

    const cases = [
      { path: '/jev-models', scope: 'all', canonical: 'https://benchmarkheaven.com/jev-models', mustHave: [sampleOpenKey, sampleApiKey], mustLack: [], topCap: unified.artifact.board.capability.order[0], topComp: unified.artifact.board.A.order[0] },
      { path: '/jev-models/all', scope: 'all', canonical: 'https://benchmarkheaven.com/jev-models/all', mustHave: [sampleOpenKey, sampleApiKey], mustLack: [], topCap: unified.artifact.board.capability.order[0], topComp: unified.artifact.board.A.order[0] },
      { path: '/jev-models/open-weights', scope: 'open', canonical: 'https://benchmarkheaven.com/jev-models/open-weights', mustHave: [sampleOpenKey], mustLack: [sampleApiKey], topCap: openBoard.artifact.board.capability.order[0], topComp: openBoard.artifact.board.A.order[0] },
      { path: '/jev-models/api', scope: 'api', canonical: 'https://benchmarkheaven.com/jev-models/api', mustHave: [sampleApiKey], mustLack: [sampleOpenKey], topCap: apiBoard.artifact.board.capability.order[0], topComp: apiBoard.artifact.board.A.order[0] },
    ];

    for (const c of cases) {
      const response = await fetch(`${base}${c.path}`);
      assert.equal(response.status, 200, `${c.path} HTTP status`);
      const html = (await response.text()).replace(/<!--[\s\S]*?-->/g, '');
      assert.match(html, new RegExp(`<link rel="canonical" href="${c.canonical.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), `${c.path} canonical`);
      assert.match(html, new RegExp(`data-bh-jev-board-scope="${c.scope}"`), `${c.path} header scope`);
      assert.match(html, new RegExp(`data-bh-jev-scope="${c.scope}"`), `${c.path} board scope`);
      assert.match(html, new RegExp(`data-bh-jev-board-filter="${c.scope}"`), `${c.path} switch container`);

      for (const opt of ['all', 'open', 'api']) {
        assert.match(html, new RegExp(`data-bh-jev-board-filter-option="${opt}"`), `${c.path} switch option ${opt}`);
      }
      assert.match(html, new RegExp(`aria-current="page"[^>]*data-bh-jev-board-filter-option="${c.scope}"`), `${c.path} active switch option`);

      const capRow = html.match(new RegExp(`<li[^>]*data-bh-jev14-capability-row="${c.topCap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>[\\s\\S]*?<\\/li>`))?.[0];
      assert.ok(capRow, `${c.path} renders top Capability row ${c.topCap}`);
      assert.match(capRow, />1<\/span>/, `${c.path} top Capability row has rank 1`);

      const compRow = html.match(new RegExp(`<li[^>]*data-bh-jev14-bar="${c.topComp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>[\\s\\S]*?<\\/li>`))?.[0];
      assert.ok(compRow, `${c.path} renders top Composite row ${c.topComp}`);
      assert.match(compRow, />1<\/span>/, `${c.path} top Composite row has rank 1`);

      for (const key of c.mustHave) {
        assert.match(html, new RegExp(`data-bh-jev14-bar="${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), `${c.path} includes ${key}`);
      }
      for (const key of c.mustLack) {
        assert.doesNotMatch(html, new RegExp(`data-bh-jev14-bar="${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), `${c.path} excludes ${key}`);
      }
    }

    const sitemapRes = await fetch(`${base}/sitemap.xml`);
    assert.equal(sitemapRes.status, 200);
    const sitemapXml = await sitemapRes.text();
    assert.match(sitemapXml, /<loc>https:\/\/benchmarkheaven\.com\/jev-models\/open-weights<\/loc>/);
  } finally {
    server.kill('SIGTERM');
    if (server.exitCode === null) await new Promise((resolve) => server.once('exit', resolve));
  }
});
