#!/usr/bin/env node
// Library, Home and queue polish (HQ lane library-home-queue). Part 1 reads index.html. Part 2 drives real headless Chrome with a
// seeded library (scripts/lib/seed-library.js), desktop 1440 px and phone 390 px (skipped, loudly, if Chrome is missing; set
// CHROME=/path to override; --shots DIR writes screenshots). It never touches the network for audio: the seeded songs are fake ids.
// Usage: node scripts/test-library-home-queue.js [--no-browser] [--shots DIR]
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const args = process.argv.slice(2);
const shotDir = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;

let pass = 0;
const check = async (name, fn) => { await fn(); pass++; console.log('ok  ' + name); };

(async () => {
  // ---------- Part 1: source checks ----------
  await check('#880 a pasted playlist asks "Add playlist", an album keeps "Add to playlist" (real functions from index.html)', () => {
    const a = html.indexOf('function linkAddLabel(section)'), b = html.indexOf('/* LINK-COLLECTION:END */');
    assert.ok(a > 0 && b > a, 'link block missing');
    const { linkAddLabel, linkCollectionActions } = new Function(html.slice(a, b) + '\nreturn { linkAddLabel, linkCollectionActions };')();
    assert.strictEqual(linkAddLabel('playlist'), 'Add playlist');
    assert.strictEqual(linkAddLabel('album'), 'Add to playlist');
    assert.strictEqual(linkCollectionActions(5, 'playlist').pop().label, 'Add playlist');
    assert.strictEqual(linkCollectionActions(5, 'album').pop().label, 'Add to playlist');
    assert.deepStrictEqual(linkCollectionActions(0, 'playlist'), []);
  });
  await check('#880 the toast and the sheet both use the section label and the same action', () => {
    assert.ok(/label: linkAddLabel\(libSectionOf\(pl\)\), run: \(\) => collectionAddAction\(pl\)/.test(html));
    assert.ok(/on\('playlist', \(\) => collectionAddAction\(pl\)\)/.test(html));
  });
  await check('#884 the Unliked card is only built once something is thumbed down', () => {
    assert.ok(/if \(showPlaylists && !searchQ && hasUnliked\(\)\) try\{ libraryGrid\.appendChild\(buildUnlikedCard\(\)\)/.test(html));
    assert.ok(/function hasUnliked\(\)\{ try \{ return unlikedPlaylist\(\)\.tracks\.length > 0 \|\| unlikedArtists\(\)\.length > 0;/.test(html));
  });
  await check('#875 Home "Recently played" reads the song history, not the playlists', () => {
    const a = html.indexOf('// #875: the songs you played last'), b = html.indexOf('// the artists you play, plus one CuRRentSSsss', a);
    const part = html.slice(a, b);
    assert.ok(/listenSeedHistory\(\)/.test(part) && !/getLastPlayed/.test(part));
  });
  await check('#863 library thumbs queue up: two at a time, on screen first', () => {
    assert.ok(/const ART_PARALLEL = 2/.test(html) && /new IntersectionObserver/.test(html) && /function attachQueuedCardArt\(img, track\)/.test(html));
    assert.ok(!/attachCardArt\(img, (t|gridArt\[0\]|\{ art: pl\.image \}|pl\.tracks\.find\(t => t\.art\) \|\| withArt\[0\])\); gridFace/.test(html), 'a library tile still loads its thumbs at once');
  });
  await check('#827 a double-click on a library thumb plays it (mouse only, ignores buttons and modifier clicks)', () => {
    assert.ok(/let libDblPending = null;/.test(html) && /e\.detail >= 2 && libDblPending/.test(html));
    assert.ok(/matchMedia\('\(hover:hover\)'\)/.test(html));
  });
  await check('already on main (release 568): #826 cmd/ctrl-click plays next, #824 queue slides to Now, #822 unheart keeps the queue, #866 no extra info on thumbs, #839 add-to-playlist A to Z, #848 artist photos on Home', () => {
    assert.ok(/#826: Cmd-click \(Mac\) or Ctrl-click \(PC\)/.test(html));
    assert.ok(/#824: Now sits at the top of the queue view/.test(html));
    assert.ok(/#822: videoIds unhearted while queued from the Liked playlist/.test(html));
    assert.ok(/#866: no song count, runtime or last-played on the thumb/.test(html));
    assert.ok(/sortEl\.value = 'alpha';   \/\/ #839/.test(html));
    assert.ok(/#848: an artist tile shows the artist's own photo/.test(html));
  });

  if (args.includes('--no-browser')) { console.log(pass + ' passed (browser part skipped)'); return; }

  // ---------- Part 2: real browser ----------
  const { launch, chromePath } = require('./lib/headless');
  if (!chromePath()) { console.log('SKIP browser part: no Chrome found (set CHROME=/path)'); console.log(pass + ' passed'); return; }
  const seed = require('./lib/seed-library');
  const b = await launch();
  const hist = (n) => "localStorage.setItem('ebbless:playHistory', JSON.stringify([" + Array.from({ length: n }, (_, i) => "{v:'hv" + i + "xxxxxxxx',t:'History Song " + i + "',a:'History Artist',ts:" + (Date.now() - i * 60000) + '}').join(',') + ']));';
  const declined = "localStorage.setItem('ebbless:declined', JSON.stringify({v:{'vidDeclined1':{t:'Gone Song',a:'Gone Artist',k:'gone|gone',g:[],ts:1}},a:{},g:{}}));";
  const open = async (opts, w, h, mobile) => {
    const p = await b.page({ width: w, height: h, mobile, init: seed(opts), blockHosts: ['*/beta/*'] });
    await p.goto('/');
    assert.ok(await p.waitFor(`document.querySelectorAll('#libraryListWrap .lib-card').length > 5`, 20000), 'library never drew');
    assert.ok(await p.waitFor(`document.getElementById('splash').classList.contains('is-hidden') || getComputedStyle(document.getElementById('splash')).display === 'none'`, 60000), 'splash never cleared');
    await p.sleep(500);
    return p;
  };
  const shot = async (p, name) => { if (shotDir) await p.shot(path.join(shotDir, name)); };
  const goHome = (p) => p.eval(`(() => { const h = [...document.querySelectorAll('#topbar *')].find(e => /^Home$/.test(e.textContent.trim()) && e.children.length < 3); if (h) h.click(); return !!h; })()`);

  // desktop, a returning person with no thumbs-down
  let p = await open({}, 1440, 900, false);
  await check('#884 desktop: no Unliked card in the library before the first thumbs-down', async () => {
    assert.strictEqual(await p.eval(`!!document.querySelector('.lib-card[data-pl-id="unliked"]')`), false);
  });
  await check('#883 desktop: the Library title starts at the same left edge as the pills and thumbs', async () => {
    const r = await p.eval(`(() => { const t = document.getElementById('libTitleBtn').getBoundingClientRect().left, f = document.querySelector('.lib-filter-btn').getBoundingClientRect().left, c = document.querySelector('#libraryListWrap .lib-card').getBoundingClientRect().left; return [t, f, c]; })()`);
    assert.ok(Math.abs(r[0] - r[1]) <= 1.5 && Math.abs(r[0] - r[2]) <= 1.5, 'title ' + r[0] + ' pills ' + r[1] + ' thumbs ' + r[2]);
  });
  await check('#882/#867 desktop: every filter word sits inside its pill (Playlists tab active)', async () => {
    const bad = await p.eval(`(() => [...document.querySelectorAll('.lib-filter-btn:not(.hidden)')].filter(b => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), o = b.getBoundingClientRect(); return t.left < o.left - 0.5 || t.right > o.right + 0.5; }).map(b => b.textContent))()`);
    assert.deepStrictEqual(bad, []);
    assert.ok(await p.eval(`document.getElementById('libFilterPlaylists').classList.contains('is-active')`));
    const inBox = await p.eval(`(() => { const f = document.querySelector('.lib-filter').getBoundingClientRect(); return [...document.querySelectorAll('.lib-filter-btn:not(.hidden)')].every(b => b.getBoundingClientRect().right <= f.right + 0.5); })()`);
    assert.ok(inBox, 'a pill sticks out of the filter row');
  });
  await shot(p, 'library-desktop.jpg');
  const panelOpen = `document.getElementById('libpl-panel').classList.contains('is-open')`;
  await check('#827 desktop: a single click opens a playlist page and plays nothing', async () => {
    await p.click('#libraryListWrap .lib-card[data-pl-id="pl-0"] .art');
    assert.ok(await p.waitFor(panelOpen, 3000), 'single click did not open the page');
    assert.strictEqual(await p.eval(`document.querySelectorAll('.q-row').length`), 0, 'a single click queued songs');
    await p.eval(`document.getElementById('libplCloseBtn').click(); true`);
    assert.ok(await p.waitFor(`!(${panelOpen})`, 3000));
  });
  await check('#827 desktop: double-click on a thumb starts it (queue fills, its page is closed)', async () => {
    await p.sleep(500);
    await p.dblclick('#libraryListWrap .lib-card[data-pl-id="pl-0"] .art');
    assert.ok(await p.waitFor(`document.querySelectorAll('.q-row').length > 0`, 6000), 'nothing was queued');
    await p.sleep(600);
    assert.strictEqual(await p.eval(panelOpen), false, 'the playlist page was left open');
  });
  await check('#827 desktop: a double-click on a button inside a thumb (its menu) does not play it', async () => {
    await p.eval(`(() => { document.querySelector('.q-row') && 0; return 1; })()`);
    const before = await p.eval(`document.querySelectorAll('.q-row').length`);
    await p.dblclick('#libraryListWrap .lib-card[data-pl-id="pl-2"] .menu-btn, #libraryListWrap .lib-card[data-pl-id="pl-2"] .row-menu');
    await p.sleep(800);
    assert.strictEqual(await p.eval(`document.querySelectorAll('.q-row').length`), before, 'the menu double-click changed the queue');
  });
  // desktop with the library expanded: Home fits the narrow pane
  p = await open({ extra: hist(4) }, 1440, 900, false);
  await check('#872 desktop, library expanded: Home fits the slimmer pane (one-line chips, no sideways overflow)', async () => {
    await p.eval(`document.getElementById('libWideBtn').click(); true`);
    await p.sleep(600);
    assert.ok(await goHome(p));
    assert.ok(await p.waitFor(`document.querySelector('#view-home .hm-card')`, 8000));
    const r = await p.eval(`(() => { const v = document.querySelector('#view-home .view-scroll'), ch = [...document.querySelectorAll('#view-home .st-type')].map(e => e.offsetTop); const card = document.querySelector('#view-home .hm-card').getBoundingClientRect().width; return { over: v.scrollWidth - v.clientWidth, oneRow: new Set(ch).size === 1, card, lib: document.body.classList.contains('lib-wide') }; })()`);
    assert.ok(r.lib, 'library did not expand');
    assert.ok(r.over <= 1, 'Home scrolls sideways by ' + r.over);
    assert.ok(r.oneRow, 'type chips wrap onto two rows');
    assert.strictEqual(r.card, 96);
  });
  await shot(p, 'home-library-expanded.jpg');
  await check('#875 Home: Recently played lists songs (newest first), not playlists', async () => {
    const names = await p.eval(`(() => { const h = [...document.querySelectorAll('#view-home .hm-sec')].find(s => /Recently played/.test(s.querySelector('h2').textContent)); return h ? [...h.querySelectorAll('.hm-n')].map(e => e.textContent) : null; })()`);
    assert.ok(names, 'no Recently played section');
    assert.deepStrictEqual(names.slice(0, 4), ['History Song 0', 'History Song 1', 'History Song 2', 'History Song 3']);
    assert.ok(!names.includes('Zebra Mix'));
  });

  // desktop, after a thumbs-down
  p = await open({ extra: declined }, 1440, 900, false);
  await check('#884 desktop: the Unliked card shows once a song has been thumbed down, with its count', async () => {
    const t = await p.eval(`(() => { const c = document.querySelector('.lib-card[data-pl-id="unliked"]'); return c ? c.querySelector('.count').textContent : null; })()`);
    assert.strictEqual(t, '1 song');
  });

  // thumbs load a few at a time
  const b2 = await launch(); // its own Chrome: after the other pages this one loads thumbs far too slowly to judge
  p = await b2.page({ width: 1440, height: 900, mobile: false, init: seed({ playlists: 60 }), blockHosts: ['*/beta/*'] });
  await p.goto('/');
  await check('#863 a 60-playlist library (first page of 24): thumbs fill in a few at a time, none are left empty on screen, off-screen ones wait', async () => {
    assert.ok(await p.waitFor(`document.querySelectorAll('#libraryListWrap .lib-card').length >= 24`, 20000));
    assert.ok(await p.waitFor(`document.getElementById('splash').classList.contains('is-hidden') || getComputedStyle(document.getElementById('splash')).display === 'none'`, 60000), 'splash never cleared');
    const early = await p.eval(`(() => { const all = [...document.querySelectorAll('#libraryListWrap .lib-card .art img')]; return { total: all.length, loaded: all.filter(i => i.getAttribute('src')).length }; })()`);
    // the library redraws a few times while it settles, which resets thumbs; wait for a moment when a screenful has filled in
    assert.ok(await p.waitFor(`[...document.querySelectorAll('#libraryListWrap .lib-card .art img')].filter(i => i.getAttribute('src') && i.naturalWidth > 0).length >= 20`, 60000), 'thumbs never filled in');
    const late = await p.eval(`(() => { const all = [...document.querySelectorAll('#libraryListWrap .lib-card .art img')]; const vis = all.filter(i => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; }); const far = all.filter(i => i.getBoundingClientRect().top > innerHeight + 1500); return { total: all.length, loaded: all.filter(i => i.getAttribute('src')).length, visTotal: vis.length, visLoaded: vis.filter(i => i.getAttribute('src') && i.naturalWidth > 0).length, farTotal: far.length, farLoaded: far.filter(i => i.getAttribute('src')).length }; })()`);
    assert.ok(late.visTotal > 5 && late.visLoaded >= 20, 'visible thumbs: ' + JSON.stringify(late));
    assert.ok(late.farTotal === 0 || late.farLoaded === 0, 'far off-screen thumbs loaded early: ' + JSON.stringify(late));
    assert.ok(early.loaded < early.total, 'every thumb asked for its image in the first frame: ' + JSON.stringify(early));
  });

  await b2.close();

  // phone
  p = await open({ extra: hist(3) }, 390, 844, true);
  await check('#884 phone: no Unliked card, and the Library page has no sideways overflow', async () => {
    assert.strictEqual(await p.eval(`!!document.querySelector('.lib-card[data-pl-id="unliked"]')`), false);
    assert.ok(await p.eval(`document.documentElement.scrollWidth <= innerWidth + 1`));
  });
  await shot(p, 'library-phone.jpg');
  await check('#875 phone: Home shows songs under Recently played', async () => {
    await p.eval(`(() => { const b = [...document.querySelectorAll('nav button, .bottom-nav button, #bottomNav *')].find(e => /home|search/i.test(e.textContent || e.getAttribute('aria-label') || '')); if (b) b.click(); return !!b; })()`);
    assert.ok(await p.waitFor(`[...document.querySelectorAll('#view-home .hm-sec h2')].some(h => /Recently played/.test(h.textContent))`, 8000));
    const first = await p.eval(`(() => { const h = [...document.querySelectorAll('#view-home .hm-sec')].find(s => /Recently played/.test(s.querySelector('h2').textContent)); return h.querySelector('.hm-n').textContent; })()`);
    assert.strictEqual(first, 'History Song 0');
  });
  await shot(p, 'home-phone.jpg');
  await b.close();
  console.log(pass + ' passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
