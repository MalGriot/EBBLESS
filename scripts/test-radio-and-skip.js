#!/usr/bin/env node
// Live radio and song skips. Runs the real functions from index.html on a fake clock with fake players:
//  #849 a station keeps playing over a paused song (the stall skip used to end it after about 15 s)
//  #846/#745 the old song sounds until the new one is ready, and a player that never started is reloaded, not queued later
//  #823 the UI color follows the station and goes back to the song; #826 Cmd/Ctrl-click asks first
// Usage: node scripts/test-radio-and-skip.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (from, to) => {
  const a = html.indexOf(from), b = html.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, 'not found in index.html: ' + from);
  return html.slice(a, b);
};
// setTimeout/setInterval/Date on a clock the test moves by hand
function clock() {
  let now = 1e6, id = 0; const jobs = new Map();
  const add = (fn, ms, every) => { jobs.set(++id, { fn, at: now + ms, every: every ? ms : 0 }); return id; };
  return {
    Date: { now: () => now },
    setTimeout: (fn, ms) => add(fn, ms || 0), setInterval: (fn, ms) => add(fn, ms, true),
    clearTimeout: i => jobs.delete(i), clearInterval: i => jobs.delete(i),
    run(ms, each) {
      const end = now + ms;
      while (now < end) {
        now += 50;
        for (const [i, j] of [...jobs]) if (jobs.has(i) && j.at <= now) { if (j.every) j.at += j.every; else jobs.delete(i); j.fn(); }
        if (each) each();
      }
    },
  };
}
const build = (src, env, ret) => new Function(...Object.keys(env), src + '\nreturn ' + ret + ';')(...Object.values(env));
let pass = 0;
const check = (name, fn) => { fn(); pass++; console.log('ok  ' + name); };

/* ---------- #849 ---------- */
function radio(live) {
  const c = clock(), log = [];
  const st = { live };
  const deck = { videoId: 'a', player: { getCurrentTime: () => 42 }, confirmed: true };   // the song under the radio: paused, clock still
  const src = cut('const STALL_SKIP_MS = 10000', 'function updateSeekUI(){') + cut('function updateSeekUI(){', '  adWaitTick(ad);') + '}';
  const tick = build(src, {
    ...c, state: { queuePos: 0 }, document: { hidden: false }, seekDrag: false, swapInProgress: false,
    artworkWrap: { classList: { contains: () => true } }, liveActive: () => st.live, activeDeck: () => deck,
    releaseSoundGates() {}, updateAdLoadingIcon() {}, iosLockedStallCheck() {}, maybeDodgeAd: () => log.push('dodge'),
    showToast: () => log.push('prompt'), toastUpdate() {}, toastClose: () => log.push('close'), adLog() {}, playNext: () => log.push('next'),
  }, 'updateSeekUI');
  c.setInterval(tick, 250);
  return { c, log, st };
}
check('#849 a station plays on over a paused song: no skip prompt, no ad dodge, no next song', () => {
  const r = radio(true); r.c.run(60000);
  assert.deepStrictEqual(r.log, []);
});
check('#849 a song that really is stuck still skips', () => {
  const r = radio(false); r.c.run(17000);
  assert.ok(r.log.includes('prompt') && r.log.includes('next'));
});
check('#849 tuning in while the countdown runs drops the countdown', () => {
  const r = radio(false); r.c.run(12000); assert.ok(r.log.includes('prompt'));
  r.st.live = true; r.c.run(20000);
  assert.ok(r.log.includes('close') && !r.log.includes('next'));
});

/* ---------- #846 / #745 ---------- */
function skip({ incoming, warm }) {
  const c = clock(), log = [];
  const mk = (id, o) => { const d = { id, kind: 'yt', ready: true, confirmed: true, adMutedAt: 0, gateHeld: 0, pos: -1, videoId: id, vol: 100, state: 1, muted: false, t: 0, ...o };
    d.player = { getPlayerState: () => d.state, getCurrentTime: () => d.t, getDuration: () => 200, setVolume: v => { d.vol = v; }, unMute: () => { d.muted = false; }, mute: () => { d.muted = true; }, playVideo() {}, pauseVideo: () => { d.state = 2; }, seekTo: t => { d.t = t; } };
    return d; };
  const old = mk('old', { pos: 1, t: 60 }), nd = mk('new', { vol: 0, muted: true, ...(warm ? { pos: 0 } : { pos: -1, videoId: null, confirmed: false }), ...incoming });
  const src = `let skipFade = null, swapInProgress = false, activeIdx = 0, lastTrackStartTs = 0, crossfadeTriggered = false, skipFadeOverrideMs = 0, djSwap = null;
    const decks = [old, nd], activeDeck = () => decks[activeIdx], standbyDeck = () => decks[1 - activeIdx];
    const UNMUTE_MAX_WAIT_MS = 20000, UNMUTE_DELAY_MS = 5000;\n` +
    cut('const SKIP_FADE_MS = 1000;', '// #745: paused while a skip still has the old song sounding');
  const api = build(src, {
    ...c, old, nd, state: { queuePos: 1 }, crossfadePrefs: { on: false, ms: 0 }, isIOS: false,
    isFadingOut: () => false, routeLocked: () => false, isSoundCloudVideoId: () => false, effectiveVolume: () => 100, blendStyle: () => 'x', blendGains: p => [1 - p, p],
    cancelCrossfade() {}, resetDeck: d => { d.videoId = null; d.state = 2; }, loadIntoDeck: (d, v) => { log.push('load ' + v); d.videoId = v; d.state = 1; d.onLoad && d.onLoad(); },
    vibeOnTrackLoad() {}, scPromoted() {}, rewindPromotedDeck() {}, reflectCurrentTrackUI() {}, swapPlayerArt() {}, swapFlowArt() {}, crossfadeAltArt() {}, setPlayingUI() {},
    ytFadeStart() {}, ytFade: null, ytPanelOpen: () => false, ytPanelSync() {}, ytFadeEnd() {}, castActive: () => false, keepAsPrev() {}, schedulePreload() {}, adLog() {},
    deckAdReason: d => d.reason || '',
  }, '{ start: startSkipCrossfade, busy: () => swapInProgress }');
  assert.strictEqual(api.start(0, { videoId: 'new' }), true);
  const heard = d => d.state === 1 && !d.muted && d.vol > 0;
  let silence = 0;
  return { old, nd, log, c, api, heard, silence: () => silence, run: ms => c.run(ms, () => { if (!heard(old) && !heard(nd)) silence += 50; }) };
}
check('#846 Previous to a cold song: the old one holds full volume, then they fade across with no silence', () => {
  const s = skip({ warm: false });
  s.run(6000); assert.strictEqual(s.old.vol, 100);
  // confirmed on the ad check, but marked held because its clock had not moved yet right after the snap to 0:00
  s.nd.confirmed = true; s.nd.adMutedAt = 1; s.nd.reason = 'not-moving';
  s.run(500); assert.strictEqual(s.old.vol, 100); assert.ok(!s.heard(s.nd));
  s.nd.reason = ''; s.run(1500);
  assert.ok(s.heard(s.nd) && !s.api.busy(), 'the new song took over');
  assert.strictEqual(s.silence(), 0);
});
check('#846 an ad on the new song stays silent and the old song covers for it', () => {
  const s = skip({ warm: true, incoming: { adMutedAt: 1, reason: 'duration' } });
  s.run(15000);
  assert.ok(!s.heard(s.nd), 'ad never heard'); assert.strictEqual(s.old.vol, 100); assert.strictEqual(s.silence(), 0);
});
check('#846 a preloaded player stuck unstarted (-1) is loaded again once, then takes over', () => {
  const s = skip({ warm: true, incoming: { state: -1, gateHeld: 1 } });
  s.nd.onLoad = () => { s.nd.state = 1; s.nd.muted = false; };
  s.run(5000);
  assert.deepStrictEqual(s.log, ['load new']);
  assert.ok(s.heard(s.nd)); assert.strictEqual(s.silence(), 0);
});
check('#846 a stuck song keeps its place in the queue: the ad hand-off reloads it before any swap', () => {
  assert.ok(/^function skipHeldAd\(ad, reason\)\{\n  if \(reviveStuckDeck\(ad\)\) return;/m.test(html));
});

/* ---------- #823 ---------- */
check('#823 the UI color follows the station logo, and the song\'s art and color come back after', () => {
  const art = cut('function liveArt(){', 'document.addEventListener(');
  assert.ok(/const own = u === st\.favicon \? t : \{\}; setAmbient\(own\); updatePlayerAccentColor\(own\); liveTinted = true;/.test(art));
  assert.ok(/if \(tinted\) repaintNowPlayingArt\(t\);/.test(cut('function liveStop(quiet){', 'ADD SONGS:')));
  assert.ok(/if \(liveActive\(\)\) return;/.test(cut('function repaintNowPlayingArt(cur){', 'swapPlayerArt(cur);')));
});

/* ---------- #826 ---------- */
check('#826 Cmd/Ctrl-click asks, and only the answer queues the song or list', () => {
  let handler; const log = [], asks = [];
  const pl = { id: 'p', name: 'Mix', tracks: [{ videoId: 'v0', title: 'One' }, { videoId: 'v1', title: 'Two' }] };
  build(cut('document.addEventListener(\'click\', (e) => {\n  if (!(e.metaKey', '// #827:'), {
    document: { addEventListener: (t, f) => { handler = f; } }, playlistById: () => pl, validIndices: p => p.tracks.map((_, i) => i),
    isArtistEntry: () => false, isPodcastEntry: () => false, toastClose() {}, showToast: (msg, action) => { log.push(msg); if (action) asks.push(action); },
    queuePlayNext: i => log.push('queue ' + i), queuePlayNextCollection: () => { log.push('queue all'); return 2; },
  }, '0');
  const click = row => handler({ metaKey: true, target: { closest: s => (row ? /track-row/.test(s) : /lib-card/.test(s)) ? { dataset: { plId: 'p', idx: '1' } } : null }, preventDefault() {}, stopPropagation() {} });
  click(true);
  assert.deepStrictEqual(log, ['Play \u201CTwo\u201D next?']);
  pl.tracks.unshift({ videoId: 'vx', title: 'New' });   // the list moved while the question was up
  asks[0].run(); assert.ok(log.includes('queue 2'));
  log.length = 0; click(false);
  assert.deepStrictEqual(log, ['Play \u201CMix\u201D next? (3 songs)']);
  asks[1].run(); assert.ok(log.includes('queue all'));
});
check('Play button keeps its round shape when the player column is narrow', () => {
  assert.ok(/\.controls-row \.ctl-btn\.main\{width:60px;height:60px;flex-shrink:0\}/.test(html));
});

console.log(pass + ' passed');
