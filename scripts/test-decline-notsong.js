#!/usr/bin/env node
// #919: the "Not a song" thumbs-down reason takes the artist and genre counts back out, and undoing it leaves no leftovers.
// Runs the real addDecline / setDeclineReason / removeDecline from index.html against a fake store.
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const a = html.indexOf('function addDecline(t, tags){'), b = html.indexOf('\n/* ---------- Unliked (GitHub #739)');
if (a < 0 || b < 0) { console.error('decline block not found'); process.exit(1); }
let store = null, signals = [];
const env = {
  declinedStore: () => { const d = store || {}; return { v: d.v || {}, a: d.a || {}, g: d.g || {} }; },
  lsSet: (k, v) => { store = JSON.parse(JSON.stringify(v)); }, LS_DECLINED: 'x', DECLINED_MAX: 500, DISCOVER_TAG_BLACKLIST: new Set(),
  primaryArtistKey: (x) => String(x || '').toLowerCase(), tagNameList: (g) => g, tagCacheKey: (t) => t.title + '|' + t.artist,
  tasteMemo: null, recordListenSignal: (t, w) => signals.push([t.videoId, w]), showToast() {}, document: {}, setTimeout() {}, clearTimeout() {},
};
const names = Object.keys(env);
const src = html.slice(a, b).replace(/\bconst DECLINE_REASONS\b/, 'DECLINE_REASONS').replace(/\blet declineWhyEl = null, declineWhyTimer = 0;/, '');
const f = new Function(...names, 'let DECLINE_REASONS; let declineWhyEl, declineWhyTimer;\n' + src + '\nreturn { addDecline, setDeclineReason, removeDecline, DECLINE_REASONS };');
const m = f(...names.map(n => env[n]));
const t = { videoId: 'v1', title: 'Some Podcast', artist: 'Host' };
assert.ok(m.DECLINE_REASONS.some(r => r[0] === 'notsong' && r[1] === 'Not a song'), 'reason listed');
m.addDecline(t, ['talk', 'spoken']);
assert.strictEqual(store.a.host, 1); assert.strictEqual(store.g.talk, 1);
m.setDeclineReason('v1', 'notsong');
assert.strictEqual(store.v.v1.r, 'notsong'); assert.ok(store.v.v1, 'still declined');
assert.deepStrictEqual(store.a, {}); assert.deepStrictEqual(store.g, {});
assert.deepStrictEqual(signals, [['v1', 3]]);
m.removeDecline('v1');
assert.deepStrictEqual(store, { v: {}, a: {}, g: {} });
// an ordinary reason still counts
m.addDecline(t, ['rock']); m.setDeclineReason('v1', 'artist'); assert.strictEqual(store.a.host, 2);
m.removeDecline('v1'); assert.deepStrictEqual(store.a, {});
console.log('ok  not-a-song reason');
