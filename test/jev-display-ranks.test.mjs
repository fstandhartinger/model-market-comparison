import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayRanks } from '../lib/jev-display-ranks.mjs';
const row = (key, score, extra = {}) => ({ key, display: key, jevbench_score: score, ranked: true, listing: 'ranked', cost: { usd_per_1000: .1 }, ...extra });
test('display ranks preserve shared rank groups and frozen scores without chaining gaps', () => {
  const rows = [row('a',95,{shared_ranks:{A:1}}),row('b',94,{shared_ranks:{A:1}}),row('c',93,{shared_ranks:{A:3}})];
  const before=JSON.stringify(rows);
  assert.deepEqual([...displayRanks(rows,r=>r.jevbench_score).ranks.values()],['1','1','3']);
  assert.equal(JSON.stringify(rows),before);
});
test('wrappers, missing scores and missing prices follow comparable scored rows', () => {
  const rows=[row('unknown',100,{cost:{usd_per_1000:null}}),row('wrapper',99,{listing:'wrapper'}),row('no-score',null),row('normal',50),row('zero',40,{cost:{usd_per_1000:0}})];
  const result=displayRanks(rows,r=>r.jevbench_score);
  assert.deepEqual(result.ordered.map(r=>r.key),['normal','zero','unknown','wrapper','no-score']);
  assert.ok([...result.ranks.values()].every(r=>/^\d+$/.test(r)));
});
test('exact score ties share a fallback position', () => {
  assert.deepEqual([...displayRanks([row('a',80),row('b',80),row('c',60)],r=>r.jevbench_score).ranks.values()],['1','1','3']);
});
