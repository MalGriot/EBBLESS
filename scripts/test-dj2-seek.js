#!/usr/bin/env node
// #931: deck 2 seek flood. Runs the real dj2SeekGate / dj2Frozen from index.html, then drives the real dj2Seek and dj2Toggle against a fake player.
// A flood of seeks (jog, key repeat, drag) must reach the player at most once per gap with the last target winning, and Play must always recover.
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const grab = (name, endMark) => { const s = html.indexOf(name); if (s < 0) { console.error(name + ' not found'); process.exit(1); } return html.slice(s, html.indexOf(endMark, s) + endMark.length); };
const gate = grab('function dj2SeekGate(', '\n'), frozen = grab('function dj2Frozen(', '\n');
const { dj2SeekGate, dj2Frozen } = new Function(gate + frozen + '\nreturn { dj2SeekGate, dj2Frozen };')();
let pass = 0; const check = (n, fn) => { fn(); pass++; console.log('ok  ' + n); };

check('gate lets the first seek through and holds a second one inside the gap', () => {
  assert.strictEqual(dj2SeekGate(0, 1000, 120), 0);
  assert.strictEqual(dj2SeekGate(1000, 1050, 120), 70);
  assert.strictEqual(dj2SeekGate(1000, 1120, 120), 0);
});
check('frozen needs a previous sample, a still position and the full wait', () => {
  assert.strictEqual(dj2Frozen(null, 5, 9000, 4000), false);
  assert.strictEqual(dj2Frozen({ pos: 5, at: 1000 }, 5.01, 4000, 4000), false);
  assert.strictEqual(dj2Frozen({ pos: 5, at: 1000 }, 5.01, 5000, 4000), true);
  assert.strictEqual(dj2Frozen({ pos: 5, at: 1000 }, 6, 9000, 4000), false);
});

// the real dj2Seek, dj2SeekSend, dj2RealPlaying and dj2Toggle on a fake deck and fake clock
const code = grab('var DJ2_SEEK_GAP', "\n}\n$('dj2Play')").replace(/\n\$\('dj2Play'\)$/, '');
let now = 100000, timers = [], sent = [], cmds = [];
const dj2 = { player: null, ready: true, dur: 250, pos: 0, kind: 'yt', yt: null, wantPlay: false, playing: false, gen: 1, hold: false, seekT: 0, seekAt: 0, seekWant: null };
let ytState = 1;
dj2.yt = { getPlayerState: () => ytState };
dj2.player = { seek: (s) => sent.push(s), play: () => cmds.push('play'), pause: () => cmds.push('pause') };
const fakeDate = { now: () => now };
const api = new Function('dj2', 'Date', 'setTimeout', 'clearTimeout', 'djRecEv', 'dj2Render', 'dj2Loop', 'dj2LoopStop', 'showToast',
  code + '\nreturn { dj2Seek, dj2Toggle };')(dj2, fakeDate, (fn, ms) => { timers.push({ fn, at: now + ms }); return timers.length; }, () => {}, () => {}, () => {}, null, () => {}, () => {});
const run = (to) => { now = to; timers.filter(t => t.at <= now && !t.done).forEach(t => { t.done = true; t.fn(); }); };

check('300 seeks in 3 s send far fewer than 300 and the last target wins', () => {
  for (let i = 0; i < 300; i++) { run(100000 + i * 10); api.dj2Seek(10 + i % 50); }
  api.dj2Seek(123); run(105000);
  assert.ok(sent.length <= 3000 / 120 + 3, 'sent ' + sent.length);
  assert.strictEqual(sent[sent.length - 1], 123);
});
check('Play recovers: a deck the player says is not playing gets play even if our flag said playing', () => {
  cmds.length = 0; sent.length = 0; dj2.playing = true; dj2.wantPlay = false; ytState = 2;
  api.dj2Toggle();
  assert.deepStrictEqual(cmds, ['play']);
  ytState = 2; run(now + 1600);
  assert.deepStrictEqual(cmds, ['play', 'play']);
  assert.strictEqual(sent.length, 1);
});
check('Pause works while buffering after a flood', () => {
  cmds.length = 0; dj2.wantPlay = true; dj2.playing = true; ytState = 3;
  api.dj2Toggle();
  assert.deepStrictEqual(cmds, ['pause']);
});

// deck 2 level: trim x crossfader x the same loudness leveling as the main deck, silent at app volume 0
const volSrc = grab('function dj2VolNow(', '\n');
const mk = (voiceVolPct, gain) => new Function('dj2', 'voiceVolPct', 'levelGainFor', volSrc + '\nreturn dj2VolNow;');
check('deck 2 level follows leveling, trim, crossfader and Mute', () => {
  const lv = () => 0.56;
  const f = (d, pct) => mk()(d, pct, lv)();
  assert.strictEqual(f({ vol: 100, g: 1, videoId: 'a' }, 100), 56);
  assert.strictEqual(f({ vol: 100, g: 0.5, videoId: 'a' }, 100), 28);
  assert.strictEqual(f({ vol: 50, g: 1, videoId: 'a' }, 100), 28);
  assert.strictEqual(f({ vol: 100, g: 0, videoId: 'a' }, 100), 0);
  assert.strictEqual(f({ vol: 100, g: 1, videoId: 'a' }, 0), 0);
});
console.log(pass + ' passed');
