import assert from 'node:assert/strict';
import test from 'node:test';
import { readJevbenchV1825ForBoard, v1825BoardInput } from '../lib/jevbench-v1825-release.mjs';
import { applyV1826Copy, readJevbenchV1826ForBoard, v1826PublicationFrom, withV1826Copy } from '../lib/jevbench-v1826-release.mjs';
import publication from '../lib/jevbench-v1826-copy.json' with { type: 'json' };

const previous = await readJevbenchV1825ForBoard();
const candidate = v1826PublicationFrom(previous, { candidate: true });

test('copy release edits exactly the twelve approved strings and preserves ranks and scores', () => {
  const restored = structuredClone(candidate.artifact);
  assert.equal(restored.revision, 'v1.8.26');
  restored.revision = previous.artifact.revision;
  for (const { key, path, before, after } of publication.changes) {
    const row = restored.systems.find(row => row.key === key);
    const [name, child] = path.split('.');
    const parent = child === undefined ? row : row[name];
    const field = child ?? name;
    assert.equal(parent[field], after);
    assert.notEqual(after, before);
    parent[field] = before;
  }
  assert.equal(publication.changes.length, 12);
  assert.deepEqual(restored, previous.artifact);
  assert.equal(candidate.categories, previous.categories);
  assert.equal(candidate.carry, previous.carry);
});

test('copy rejects missing edits, scope expansion, stale predecessors and altered text', () => {
  const [first, ...others] = publication.changes;
  assert.throws(() => applyV1826Copy(previous.artifact, others), /Incomplete/);
  assert.throws(() => applyV1826Copy(previous.artifact, [{...first, path: 'rank'}, ...others]), /copy field/);
  assert.throws(() => applyV1826Copy(previous.artifact, [{...first, after: 'altered'}, ...others]), /copy text/);
  assert.throws(() => v1826PublicationFrom({...previous, sha256: 'wrong'}, {candidate: true}), /predecessor/);
});

test('live input inherits the 30-item projection and publication waits for independent PASS', async () => {
  const projected = v1825BoardInput(previous).artifact;
  const live = withV1826Copy({ published: projected, merged: projected }, candidate);
  assert.deepEqual(live.published.systems, v1825BoardInput(candidate).artifact.systems);
  assert.deepEqual(live.published.board, projected.board);
  assert.equal(Boolean(await readJevbenchV1826ForBoard()), publication.review.verdict === 'PASS');
});
