#!/usr/bin/env node
// #817 the song or show on a live station: runs the real LIVE-NOW block from index.html on a fake clock and a fake worker.
// Usage: node scripts/test-radio-now.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = /\/\* LIVE-NOW:BEGIN[\s\S]*?\/\* LIVE-NOW:END \*\//.exec(html);
assert.ok(m, 'LIVE-NOW block missing');

function rig(answer) {
  const x = { doc: { hidden: false }, asks: [], timers: new Map(), id: 0, shown: 0 };
  x.api = new Function('document', 'fetch', 'setTimeout', 'clearTimeout', 'BACKEND', 'liveMeta', 'rmSheetSync',
    'var liveSt = null, liveMode = "idle";\n' + m[0] + '\nreturn { sync: liveNowSync, set: (s, md) => { liveSt = s; liveMode = md; liveNowSync(); }, now: () => liveNow };')(
    x.doc, async u => { x.asks.push(u); return answer(u, x.asks.length); }, (fn, ms) => { x.timers.set(++x.id, { fn, ms }); return x.id; }, i => x.timers.delete(i), 'https://w', () => { x.shown++; }, () => {});
  x.tick = async () => { const [[i, t]] = [...x.timers]; x.timers.delete(i); t.fn(); await settle(); return t.ms; };
  return x;
}
const settle = () => new Promise(r => setImmediate(r));
const ok = d => ({ ok: true, json: async () => d });
let pass = 0;
const check = async (name, fn) => { await fn(); pass++; console.log('ok  ' + name); };
const A = { id: 'a' }, B = { id: 'b' };

(async () => {
  await check('a playing station is asked about once, then every 45 s, and the title shows', async () => {
    const x = rig((u, n) => ok({ now: 'Song ' + n, meta: true }));
    x.api.set(A, 'loading'); assert.strictEqual(x.asks.length, 0);
    x.api.set(A, 'playing'); x.api.sync(); x.api.set(A, 'loading'); x.api.set(A, 'playing'); await settle();
    assert.deepStrictEqual(x.asks, ['https://w/radionow?id=a']);
    assert.strictEqual(x.api.now(), 'Song 1'); assert.ok(x.shown);
    assert.strictEqual(await x.tick(), 45000); assert.strictEqual(x.api.now(), 'Song 2');
  });
  await check('a station that sends no titles is never asked again and keeps Live now', async () => {
    const x = rig(() => ok({ now: '', meta: false }));
    x.api.set(A, 'playing'); await settle(); x.api.set(A, 'loading'); x.api.set(A, 'playing'); await settle();
    assert.strictEqual(x.asks.length, 1); assert.strictEqual(x.timers.size, 0); assert.strictEqual(x.api.now(), '');
  });
  await check('a blank title or a failing worker is asked less often', async () => {
    for (const a of [() => ok({ now: '', meta: true }), () => ({ ok: false }), () => { throw new Error('offline'); }]) {
      const x = rig(a); x.api.set(A, 'playing'); await settle();
      assert.strictEqual(x.api.now(), ''); assert.strictEqual(await x.tick(), 120000);
    }
  });
  await check('pause, stop and a hidden app stop the asking and drop the title', async () => {
    for (const end of [x => x.api.set(A, 'paused'), x => x.api.set(null, 'idle'), x => { x.doc.hidden = true; x.api.sync(); }]) {
      const x = rig(() => ok({ now: 'Song', meta: true })); x.api.set(A, 'playing'); await settle(); end(x);
      assert.strictEqual(x.timers.size, 0); assert.strictEqual(x.api.now(), '');
    }
  });
  await check('a late answer for the station you left is thrown away', async () => {
    let free; const x = rig(u => /id=a/.test(u) ? new Promise(r => { free = () => r(ok({ now: 'Old', meta: true })); }) : ok({ now: 'New', meta: true }));
    x.api.set(A, 'playing'); x.api.set(B, 'playing'); await settle(); free(); await settle();
    assert.strictEqual(x.api.now(), 'New');
  });
  await check('the station page says Live now, with the title when there is one', () => {
    assert.ok(html.includes("mode === 'playing' ? (liveNow ? 'Live now: ' + liveNow : 'Live now.')"));
  });
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
