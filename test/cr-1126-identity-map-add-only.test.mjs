// CR-1126 (2026-12-24): the add-only mode of the identity-map builder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const BUILDER = resolve('ops/benchmark-table-2026-09-15/build-identity-map.mjs');
const RAW = 'data/raw/benchmarks';
const board = 'vulcanbench-frontier::4';
const row = (source_id, model_id = null, extra = {}) => ({ benchmark_id: board, basis: 'measured', protocol: '',
  subject: { source_id, name: source_id, model_id }, ...extra });

function run(observations, entries) {
  const dir = mkdtempSync(join(tmpdir(), 'identity-add-'));
  try {
    mkdirSync(join(dir, RAW), { recursive: true });
    const put = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value));
    put('data/dataset.json', { models: ['gpt-6.1-sol::high', 'gpt-6.1-sol::low', 'claude-opus-5.5::max']
      .map((id) => ({ id, family_key: id.split('::')[0], variant: id.split('::')[1] })) });
    put(`${RAW}/public-observations.json`, { observations: observations.map((o) => ({ ...o, subject: { ...o.subject, model_id: null } })) });
    put(`${RAW}/scores.json`, { observations });
    put(`${RAW}/public-withdrawals.json`, { withdrawals: [] });
    put(`${RAW}/identity-map.json`, { schema_version: 1, reviewed_at: '2026-09-16', policy: 'p', entries });
    const before = readFileSync(join(dir, RAW, 'identity-map.json'), 'utf8');
    const out = JSON.parse(execFileSync(process.execPath, [BUILDER, '--add-unjoined'], { cwd: dir, encoding: 'utf8' }));
    const after = readFileSync(join(dir, RAW, 'identity-map.json'), 'utf8');
    return { out, before, after, map: JSON.parse(after) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const gone = { benchmark_id: board, source_id: 'Opus 5.5 [low]', model_id: 'claude-opus-5.5::low', rule: 'r', reviewed_at: '2026-11-01' };

test('adds an exact join for an unjoined measured row and keeps every existing entry', () => {
  const { out, map } = run([row('GPT-6.1 Sol [high]'), row('Opus 5.5 [low]')], [gone]);
  assert.deepEqual(out, { added: 1 });
  assert.deepEqual(map.entries[0], gone, 'an entry whose configuration left the catalog stays unchanged');
  assert.equal(map.entries[1].source_id, 'GPT-6.1 Sol [high]');
  assert.equal(map.entries[1].model_id, 'gpt-6.1-sol::high');
  assert.match(map.entries[1].reviewed_at, /^\d{4}-\d\d-\d\d$/);
  assert.equal(map.reviewed_at, '2026-09-16');
});

test('leaves joined, self-reported, unknown and already mapped rows alone and then writes nothing', () => {
  const { out, before, after } = run([row('GPT-6.1 Sol [high]', 'gpt-6.1-sol::low'), row('Opus 5.5 [max]', null, { basis: 'self_reported' }),
    row('Some New Model [max]'), row('GPT-6.1 Sol [medium]'), row('Opus 5.5 [low]')], [gone]);
  assert.deepEqual(out, { added: 0 });
  assert.equal(after, before);
});
