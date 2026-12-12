// Saved radio stations sync through the cloud profile (profile.rs). The client
// (index.html) and the Worker each merge on their own and must agree, so this
// runs BOTH real merge blocks against the same cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const client = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');

function load(src) {
  const a = src.indexOf('const PROFILE_SCHEMA = 2;');
  const b = src.indexOf('// ---- end profile merge ----');
  assert.ok(a > 0 && b > a, 'merge block not found');
  return new Function(src.slice(a, b) + '\nreturn { mergeProfiles, normalizeProfile };')();
}
const W = load(worker), C = load(client);
const row = (id, name) => [id, name, 'https://x.test/' + id, 1.5, 2.5, 'S', 'C', 'cc', 'jazz', 128, 3, '', '', '', ''];
const live = (id, at) => ({ at, d: row(id, 'N' + id) });
const NOW = 2_000_000_000_000;
const P = rs => ({ v: 2, rs });
const ids = p => Object.keys(p.rs).filter(k => !p.rs[k].del).sort();

for (const [name, M] of [['Worker', W], ['client', C]]) {
  test(name + ': two devices saving different stations keep both', () => {
    const m = M.mergeProfiles(P({ a: live('a', 10) }), P({ b: live('b', 20) }), NOW);
    assert.deepEqual(ids(m), ['a', 'b']);
  });
  test(name + ': an unsave (tombstone) beats the older save and survives re-merge', () => {
    const m = M.mergeProfiles(P({ a: live('a', NOW - 2000) }), P({ a: { at: NOW - 1000, del: 1 } }), NOW);
    assert.deepEqual(ids(m), []);
    assert.deepEqual(ids(M.mergeProfiles(m, P({ a: live('a', NOW - 2000) }), NOW)), []);
  });
  test(name + ': saving again after an unsave wins', () => {
    const m = M.mergeProfiles(P({ a: { at: NOW - 2000, del: 1 } }), P({ a: live('a', NOW - 1000) }), NOW);
    assert.deepEqual(ids(m), ['a']);
  });
  test(name + ': symmetric, junk dropped, capped at 300', () => {
    const big = {}; for (let i = 0; i < 320; i++) big['s' + i] = live('s' + i, i + 1);
    const x = P(Object.assign({ 'bad id!': live('x', 1), z: { at: 5, d: 'nope' } }, big)), y = P({ q: live('q', 999) });
    const ab = M.mergeProfiles(x, y, NOW), ba = M.mergeProfiles(y, x, NOW);
    assert.deepEqual(ab, ba);
    assert.equal(ids(ab).length, 300);
    assert.ok(ids(ab).includes('q'));
    assert.ok(!ab.rs['bad id!'] && !ab.rs.z);
  });
  test(name + ': an old profile without rs normalizes to an empty list', () => {
    assert.deepEqual(M.normalizeProfile({ v: 2 }).rs, {});
    assert.deepEqual(M.normalizeProfile({ lib: [], pinned: [] }).rs, {});
  });
}

test('client and Worker merge to the same profile', () => {
  const a = P({ a: live('a', 10), c: { at: NOW - 100, del: 1 } }), b = P({ b: live('b', 20), c: live('c', NOW - 500) });
  assert.deepEqual(W.mergeProfiles(a, b, NOW), C.mergeProfiles(a, b, NOW));
});
