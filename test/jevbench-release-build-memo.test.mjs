import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { releaseBuildMemo } from '../lib/jevbench-release-build-memo.mjs';

// The release readers v1.7.0 to v1.8.7 validate once per root inside `next build` and on every call outside it.
async function withPhase(phase, run) {
  const before = process.env.NEXT_PHASE;
  if (phase === undefined) delete process.env.NEXT_PHASE; else process.env.NEXT_PHASE = phase;
  try { return await run(); } finally { if (before === undefined) delete process.env.NEXT_PHASE; else process.env.NEXT_PHASE = before; }
}

test('outside next build every call reads and validates again', () => withPhase(undefined, async () => {
  let calls = 0; const read = releaseBuildMemo(async () => ({ bytes: Buffer.from('x'), n: ++calls }));
  assert.equal((await read('/a')).n, 1); assert.equal((await read('/a')).n, 2);
}));

test('inside next build one validated release per root; callers get independent deep copies with the raw bytes', () => withPhase('phase-production-build', async () => {
  let calls = 0; const read = releaseBuildMemo(async (root) => { calls++; return { bytes: Buffer.from(root), artifact: { rows: [1] }, gone: undefined }; });
  const [a, b] = await Promise.all([read('/a'), read('/a')]);
  assert.equal(calls, 1); assert.deepEqual(a, b); assert.deepEqual(Object.keys(a), ['bytes', 'artifact', 'gone']); assert.ok(Buffer.isBuffer(a.bytes));
  a.artifact.rows.push(2); assert.deepEqual((await read('/a')).artifact.rows, [1]);
  assert.equal((await read('/b')).bytes.toString(), '/b'); assert.equal(calls, 2);
}));

test('a failed validation is thrown to the caller and never cached; an absent release stays null', () => withPhase('phase-production-build', async () => {
  let calls = 0; const read = releaseBuildMemo(async () => { if (++calls === 1) throw new Error('bytes hash'); return null; });
  await assert.rejects(read('/a'), /bytes hash/); assert.equal(await read('/a'), null); assert.equal(calls, 2);
}));

test('every v1.7.0 to v1.8.7 reader goes through the memo', () => {
  const dir = new URL('../lib/', import.meta.url);
  const files = readdirSync(dir).filter((f) => /^jevbench-v(17\d{1,2}|18[0-7])-release\.mjs$/.test(f));
  assert.equal(files.length, 32);
  for (const f of files) assert.match(readFileSync(new URL(f, dir), 'utf8'), /= releaseBuildMemo\(readJevbenchV\d+ReleaseUncached\);/, f);
});
