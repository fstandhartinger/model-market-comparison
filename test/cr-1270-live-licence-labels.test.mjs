import test from 'node:test';
import assert from 'node:assert/strict';
import { applyJevLiveLicenceLabels, JEV_LIVE_LICENCE_LABELS } from '../lib/jev-live-licence-labels.mjs';
import { applyJevLiveRenames } from '../lib/jev-system-renames.mjs';
import { buildUnifiedJevbench, readUnifiedJevbench } from '../lib/jevbench-unified.mjs';
import { withPublicAdapterIds } from '../lib/jevbench-v15-release.mjs';
import { readJevbenchAgentFeed } from '../lib/jevbench-agent-feed.mjs';
import { readJevbenchSeoData } from '../lib/jevbench-seo.mjs';
import { readJevbenchV18185ForBoard } from '../lib/jevbench-v18185-release.mjs';

const KEY = 'lp-decision-31b';
const PIN = '3127381cbc6299d4079c7cd786d2af12ecf477a1';
const REPO = `https://huggingface.co/listeningpost/LP-Decision-31B/tree/${PIN}`;
const LICENCE = 'Apache-2.0 at the evaluated revision 3127381c; the repository changed to MITNC-1.0 on 20 Dec 2026';
const byKey = systems => systems.find(row => row.key === KEY);

test('CR-1270 the live board, feed and system page data name the licence at the evaluated revision and link it', async () => {
  const unified = await readUnifiedJevbench();
  const row = byKey(unified.artifact.systems);
  assert.equal(row.licence, LICENCE);
  assert.equal(row.repo, REPO);
  assert.equal(row.model_pin, `listeningpost/LP-Decision-31B@${PIN}`);
  assert.equal(row.ranked, true);
  const seo = byKey((await readJevbenchSeoData()).systems);
  assert.deepEqual([seo.licence, seo.repo], [LICENCE, REPO]);
  assert.equal(byKey((await readJevbenchAgentFeed()).feed.systems).source_url, REPO);
});

test('CR-1270 nothing but the two label fields of the listed rows changes, and the archived release keeps its record', async () => {
  const release = await readJevbenchV18185ForBoard();
  const old = byKey(release.epoch2.systems);
  assert.deepEqual([old.licence, old.repo], ['Apache-2.0', 'https://huggingface.co/listeningpost/LP-Decision-31B']);
  const before = applyJevLiveRenames(withPublicAdapterIds(buildUnifiedJevbench(release.boardArtifact, release.epoch2).artifact));
  const after = applyJevLiveLicenceLabels(before);
  assert.deepEqual({ ...after, systems: after.systems.map(row => row.key in JEV_LIVE_LICENCE_LABELS
    ? { ...row, licence: byKey(before.systems).licence, repo: byKey(before.systems).repo } : row) }, before);
  assert.deepEqual(Object.keys(JEV_LIVE_LICENCE_LABELS), [KEY]);
});

test('CR-1270 a row measured at another revision keeps its own label', () => {
  const artifact = { systems: [{ key: KEY, model_pin: 'listeningpost/LP-Decision-31B@6695d55f', licence: 'MITNC-1.0', repo: 'x' }] };
  assert.deepEqual(applyJevLiveLicenceLabels(artifact), artifact);
});
