#!/usr/bin/env node
// #928: lyrics a listener types in. Runs the real parse/save helpers from index.html against a fake store.
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const a = html.indexOf("const LS_USER_LYRICS ="), b = html.indexOf('async function fetchLyrics(t){');
if (a < 0 || b < a) { console.error('user lyrics block not found'); process.exit(1); }
let store = null; const cache = new Map([['v1', 'old']]);
const env = { lsGet: (k, f) => store === null ? f : store, lsSet: (k, v) => { store = JSON.parse(JSON.stringify(v)); }, lyricsCache: cache };
const m = new Function(...Object.keys(env), html.slice(a, b) + '\nreturn { userLyricsText, userLyricsSave, userLyricsParse, userLyricsStamp, USER_LYRICS_MAX_CHARS, USER_LYRICS_MAX_SONGS };')(...Object.values(env));
assert.strictEqual(m.userLyricsStamp(65.34), '[1:05.3]'); assert.strictEqual(m.userLyricsStamp(9), '[0:09.0]');
let p = m.userLyricsParse('[0:10.0] one\ntwo\n\n[1:05.3] three\n[0:02] early');
assert.strictEqual(p.synced, true);
assert.deepStrictEqual(p.lines.map(l => [l.t, l.text]), [[10, 'one'], [10, 'two'], [10, ''], [65.3, 'three'], [65.3, 'early']]);   // unstamped follow the row above, never go backwards
p = m.userLyricsParse('just\nwords\n');
assert.strictEqual(p.synced, false); assert.deepStrictEqual(p.lines.map(l => l.t), [null, null]);
assert.strictEqual(m.userLyricsParse('[0:01] only one stamp').synced, false);
m.userLyricsSave('v1', 'hello\r\nworld');
assert.strictEqual(m.userLyricsText('v1'), 'hello\nworld'); assert.ok(!cache.has('v1'), 'cache dropped');
m.userLyricsSave('v1', '   '); assert.strictEqual(m.userLyricsText('v1'), '');
m.userLyricsSave('v2', 'x'.repeat(m.USER_LYRICS_MAX_CHARS + 50)); assert.strictEqual(m.userLyricsText('v2').length, m.USER_LYRICS_MAX_CHARS);
for (let i = 0; i < m.USER_LYRICS_MAX_SONGS + 5; i++) m.userLyricsSave('s' + i, 'a');
assert.ok(Object.keys(store).length <= m.USER_LYRICS_MAX_SONGS);
console.log('ok  user lyrics');
