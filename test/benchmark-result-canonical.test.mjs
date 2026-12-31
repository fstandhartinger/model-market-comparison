import test from 'node:test';
import assert from 'node:assert/strict';
import { latestSnapshotAxisId, canonicalAxisId } from '../lib/benchmark-view.mjs';

const ids = ['eci::snapshot-2026-12-18', 'eci::snapshot-2026-12-19', 'eci_software::snapshot-2026-12-19', 'exam::0.1'];

test('canonical axis of the newest snapshot has no day and resolves back to it', () => {
  assert.equal(canonicalAxisId('eci::snapshot-2026-12-19', ids), 'eci');
  assert.equal(latestSnapshotAxisId('eci', ids), 'eci::snapshot-2026-12-19');
});

test('older snapshots and versioned ids keep their own address', () => {
  assert.equal(canonicalAxisId('eci::snapshot-2026-12-18', ids), 'eci::snapshot-2026-12-18');
  assert.equal(canonicalAxisId('exam::0.1', ids), 'exam::0.1');
  assert.equal(latestSnapshotAxisId('exam', ids), null);
  assert.equal(latestSnapshotAxisId('exam::0.1', ids), null);
  assert.equal(latestSnapshotAxisId('', ids), null);
});
