import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import nextConfig from '../next.config.mjs';
import { jevSystemSlug, jevSystemKeyFromSlug, jevSystemPath, JEV_SYSTEM_SLUG_REDIRECTS, JEV_COMPARISON_SLUG_REDIRECTS, isRedirectedJevPath } from '../lib/jev-system-slug.mjs';
import { readUnifiedJevbench, scopeUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { readJevbenchAgentFeed } from '../lib/jevbench-agent-feed.mjs';
import { readJevbenchSeoData, readJevbenchSeoUrls } from '../lib/jevbench-seo.mjs';
import { readJevAllDataInput } from '../lib/jevbench-alldata-input.mjs';
import { readJevbenchV1834ForBoard } from '../lib/jevbench-v1834-release.mjs';
import { readJevbenchV1836ForBoard } from '../lib/jevbench-v1836-release.mjs';

const RENAMED = [
  {
    key: 'starlord-27b-v2.4',
    slug: 'qoder-decision-1',
    display: 'Qoder Decision 1 (formerly Starlord-27B-v2.4)',
    oldDisplay: 'Starlord-27B-v2.4',
    repo: 'https://huggingface.co/xsdfasfgsa/Qoder-Decision-1',
    pin: 'xsdfasfgsa/Starlord-27B-v2.4@c4829ff3d1ef22447505613e2a508c215a9d41e9',
  },
  {
    key: 'starlord-4b-v2.4',
    slug: 'qoder-decision-lite-1',
    display: 'Qoder Decision Lite 1 (formerly Starlord-4B-v2.4)',
    oldDisplay: 'Starlord-4B-v2.4',
    repo: 'https://huggingface.co/xsdfasfgsa/Qoder-Decision-Lite-1',
    pin: 'xsdfasfgsa/Starlord-4B-v2.4@4dcd0af990d59ec19960b92a847839d2b4df24fb',
  },
];

test('CR-1102 live unified board, open board, feed, SEO and all-data use Qoder Decision 1 / Lite 1 while preserving scores, ranks and pins', async () => {
  const unified = await readUnifiedJevbench();
  const open = scopeUnifiedJevbench(unified, 'open');
  const { feed } = await readJevbenchAgentFeed();
  const seo = await readJevbenchSeoData();
  const alldata = await readJevAllDataInput('board-unified');

  for (const item of RENAMED) {
    const uRow = unified.artifact.systems.find((r) => r.key === item.key);
    const oRow = open.artifact.systems.find((r) => r.key === item.key);
    const fRow = feed.systems.find((r) => r.key === item.key);
    const sRow = seo.systems.find((r) => r.key === item.key);
    const aRow = alldata.artifact.systems.find((r) => r.key === item.key);
    for (const row of [uRow, oRow, sRow, aRow]) {
      assert.equal(row.display, item.display);
      assert.equal(row.repo, item.repo);
      assert.equal(row.model_pin, item.pin);
      assert.equal(row.paid_fast_lane, true);
      assert.match(row.rename_note, /2026-12-24/);
      assert.match(row.disclosure, new RegExp(item.oldDisplay.replace(/\./g, '\\.')));
    }
    assert.equal(fRow.name, item.display);
    assert.equal(fRow.source_url, item.repo);
  }

  // Leader wording reflects the new names on live unified and open boards.
  assert.ok(unified.artifact.board.capability.leader_wording.includes('Qoder Decision 1 (formerly Starlord-27B-v2.4)'));
  assert.ok(unified.artifact.board.A.leader_wording.includes('Qoder Decision Lite 1 (formerly Starlord-4B-v2.4)'));
  assert.ok(open.artifact.board.capability.leader_wording.includes('Qoder Decision 1 (formerly Starlord-27B-v2.4)'));
  assert.ok(open.artifact.board.A.leader_wording.includes('Qoder Decision Lite 1 (formerly Starlord-4B-v2.4)'));

  // Other Starlord entries remain untouched.
  for (const otherKey of ['starlord-27b-v2.5', 'starlord-4b-v2.5', 'starlord-27b-v2.6', 'starlord-27b-v2.7', 'starlord-27b-v2.8']) {
    const row = unified.artifact.systems.find((r) => r.key === otherKey);
    assert.ok(row, otherKey);
    assert.match(row.display, /^Starlord-/);
    assert.equal(row.rename_note, undefined);
  }
});

test('CR-1102 archived release snapshots keep their original published Starlord v2.4 records', async () => {
  const v1834 = await readJevbenchV1834ForBoard();
  const v1836 = await readJevbenchV1836ForBoard();
  const row27 = v1834.epoch2.systems.find((r) => r.key === 'starlord-27b-v2.4');
  const row4 = v1836.epoch2.systems.find((r) => r.key === 'starlord-4b-v2.4');
  assert.equal(row27.display, 'Starlord-27B-v2.4');
  assert.equal(row27.repo, 'https://huggingface.co/xsdfasfgsa/Starlord-27B-v2.4');
  assert.equal(row4.display, 'Starlord-4B-v2.4');
  assert.equal(row4.repo, 'https://huggingface.co/xsdfasfgsa/Starlord-4B-v2.4');
});

test('CR-1102 slugs, permanent redirects, comparison redirect and sitemap exclusion are wired end-to-end', async () => {
  const redirects = await nextConfig.redirects();
  for (const [oldSlug, newSlug] of [
    ['/jev-models/starlord-27b-v2.4', '/jev-models/qoder-decision-1'],
    ['/jev-models/starlord-4b-v2.4', '/jev-models/qoder-decision-lite-1'],
    ['/jev-models/jev-vs-starlord-27b-v2.4', '/jev-models/jev-vs-qoder-decision-1'],
  ]) {
    assert.ok(redirects.some((r) => r.source === oldSlug && r.destination === newSlug && r.permanent === true), oldSlug);
    assert.ok(isRedirectedJevPath(oldSlug), oldSlug);
  }
  assert.equal(jevSystemPath('starlord-27b-v2.4'), '/jev-models/qoder-decision-1');
  assert.equal(jevSystemPath('starlord-4b-v2.4'), '/jev-models/qoder-decision-lite-1');
  assert.equal(jevSystemSlug('starlord-27b-v2.4'), 'qoder-decision-1');
  assert.equal(jevSystemKeyFromSlug('qoder-decision-1'), 'starlord-27b-v2.4');
  assert.equal(jevSystemSlug('starlord-4b-v2.4'), 'qoder-decision-lite-1');
  assert.equal(jevSystemKeyFromSlug('qoder-decision-lite-1'), 'starlord-4b-v2.4');
  assert.ok(JEV_SYSTEM_SLUG_REDIRECTS.some((r) => r.source === '/jev-models/starlord-27b-v2.4'));
  assert.ok(JEV_COMPARISON_SLUG_REDIRECTS.some((r) => r.source === '/jev-models/jev-vs-starlord-27b-v2.4'));

  const { urls } = await readJevbenchSeoUrls();
  assert.ok(urls.includes('/jev-models/qoder-decision-1'));
  assert.ok(urls.includes('/jev-models/qoder-decision-lite-1'));
  assert.ok(urls.includes('/jev-models/jev-vs-qoder-decision-1'));
  assert.ok(!urls.includes('/jev-models/starlord-27b-v2.4'));
  assert.ok(!urls.includes('/jev-models/starlord-4b-v2.4'));
  assert.ok(!urls.includes('/jev-models/jev-vs-starlord-27b-v2.4'));

  // System page renders rename_note when present.
  const pageSrc = await readFile(new URL('../app/jev-models/[system]/page.tsx', import.meta.url), 'utf8');
  assert.match(pageSrc, /data-bh-jev-rename-note/);
});
