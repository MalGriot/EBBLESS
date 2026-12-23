#!/usr/bin/env node
// #825: on desktop the Home pages (Add songs, browse, Radio, a station, Import, Music map, artists window) open in the middle pane, with the
// library and queue still there and in use; below 1150px they cover the screen as before. #821: the footer player still closes them.
// Drives real headless Chrome with a seeded library (skipped, loudly, if Chrome is missing). Usage: node scripts/test-hub-panes.js [--shots DIR]
const path = require('path');
const assert = require('assert');
const { launch, chromePath } = require('./lib/headless');
const seed = require('./lib/seed-library');
if (!chromePath()) { console.log('SKIP: no Chrome found (set CHROME=/path)'); process.exit(0); }
const args = process.argv.slice(2), shotDir = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
const st = (id, name) => [id, name, 'https://stream.example.com/' + id, null, null, 'Lagos', 'Nigeria', 'NG', 'afrobeat', 128, 10, '', '', 'english', 'MP3'];
const extra = "localStorage.setItem('ebbless:radio:saved'," + JSON.stringify(JSON.stringify([st('aaa-1', 'Test Radio One'), st('bbb-2', 'Test Radio Two')])) + ');';
let pass = 0;
const check = async (name, fn) => { await fn(); pass++; console.log('ok  ' + name); };

(async () => {
  const b = await launch();
  const open = async (w, h, mobile) => {
    const p = await b.page({ width: w, height: h, mobile, init: seed({ extra }), blockHosts: ['*/beta/*', '*accounts.google.com*'] });
    await p.goto('/');
    assert.ok(await p.waitFor(`document.getElementById('splash').classList.contains('is-choice')`, 30000), 'splash never offered Go');
    await p.sleep(1000);
    await p.eval(`document.getElementById('splashSkipTutorial').click(); true`);
    assert.ok(await p.waitFor(`document.getElementById('splash').classList.contains('is-hidden')`, 20000), 'splash never cleared');
    await p.sleep(800);
    return p;
  };
  const shot = async (p, n) => { if (shotDir) await p.shot(path.join(shotDir, n)); };
  const box = `(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; })`;
  // what a person sees: the page boxes, and which pane really is on top at its own middle
  const look = p => p.eval(`(() => { const box = ${box}, at = s => { const r = box(s); if (!r) return ''; const e = document.elementFromPoint((r.l + r.r) / 2, (r.t + r.b) / 2 + 40); const o = e && e.closest('.hub-page,#view-library,#libpl-panel,#queue-panel,#view-home,#view-player'); return o ? o.id : ''; };
    const open = [...document.querySelectorAll('#app>.hub-page:not([hidden])')]; const top = open.length ? at('#' + open[0].id) : '';
    return { open: open.map(e => e.id), top, page: top && box('#' + top), lib: box('#view-library'), queue: box('#queue-panel'), bar: box('#topbar'), mini: box('#mini-bar'), libTop: at('#view-library'), queueTop: at('#queue-panel'),
      modal: top && document.getElementById(top).getAttribute('aria-modal'), over: top && [...document.querySelectorAll('#' + top + ' :is(.bp-scroll,.fm-scroll,.bm-scroll,.rs-scroll)')].some(e => e.scrollWidth > e.clientWidth + 1),
      covered: ['#view-player', '#view-home'].every(s => { const c = getComputedStyle(document.querySelector(s)); return c.visibility === 'hidden' || c.display === 'none'; }), explore: document.body.classList.contains('lib-appx-on') }; })()`);
  const inPane = (v, id) => {   // an open playlist (libpl-panel) is part of the library pane
    assert.strictEqual(v.top, id); assert.ok(/^(view-library|libpl-panel)$/.test(v.libTop), 'library covered by ' + v.libTop); assert.strictEqual(v.queueTop, 'queue-panel');
    assert.ok(v.page.l >= v.lib.r && v.page.r <= v.queue.l, 'not between the panes ' + JSON.stringify(v));
    assert.ok(v.page.t >= v.bar.b && v.page.b === v.lib.b && v.page.b === v.queue.b, 'not as tall as the panes ' + JSON.stringify(v));
    assert.ok(!v.over, 'scrolls sideways'); assert.ok(v.covered, 'the view underneath is still drawn');
  };
  const chip = (p, k) => p.click(`.hub-page:not([hidden]) .hub-chip[data-hub="${k}"]`);
  const PAGES = [['genre', 'browsePage'], ['region', 'browsePage'], ['vibe', 'browsePage'], ['radio', 'browsePage'], ['import', 'bringMusic'], ['map', 'musicMap'], ['add', 'addSongsPage']];

  for (const [w, h, wide] of [[1440, 900], [1160, 800], [1440, 900, true]]) {
    const p = await open(w, h, false);
    if (wide) { await p.eval(`document.getElementById('libWideBtn').click(); true`); await p.sleep(400); }
    await p.eval(`document.querySelector('#navHomeBtn[data-view="home"]').click(); true`); await p.sleep(500);
    await check(`#825 ${w}px${wide ? ', library expanded' : ''}: every page sits between the library and the queue`, async () => {
      await p.eval(`[...document.querySelectorAll('#view-home button')].find(b => b.textContent === 'Genre').click(); true`);
      for (const [k, id] of PAGES) {
        if (k !== 'genre') await chip(p, k);
        await p.sleep(700);
        const v = await look(p); inPane(v, id);
        assert.notStrictEqual(v.modal, 'true', k); assert.strictEqual(v.explore, false, 'the library is not showing beside ' + k);
        await shot(p, `${w}${wide ? 'w' : ''}-${k}.jpg`);
      }
    });
    await p.close();
  }

  let p = await open(1440, 900, false);
  await p.eval(`document.querySelector('#navHomeBtn[data-view="home"]').click(); true`); await p.sleep(500);
  await check('#825 Back returns to Home with focus on the tile that opened the page', async () => {
    await p.eval(`(() => { const b = document.getElementById('homeRadioBtn'); b.focus(); b.click(); return true; })()`); await p.sleep(500);
    inPane(await look(p), 'browsePage');
    await p.eval(`document.getElementById('bpBack').click(); true`); await p.sleep(200);
    assert.deepStrictEqual((await look(p)).open, []);
    assert.strictEqual(await p.eval(`document.activeElement.id`), 'homeRadioBtn');
  });
  await check('#825 a station opened from the library shows on top of an artists window, and Back goes to the browse page', async () => {
    await p.eval(`[...document.querySelectorAll('#view-home button')].find(b => b.textContent === 'Region').click(); true`); await p.sleep(400);
    await p.click('#bpList .bp-card'); await p.sleep(200); await p.click('#bpList .bp-sub'); await p.sleep(500);
    inPane(await look(p), 'findMusic');
    await p.click('.lib-radio-open'); await p.sleep(500);
    inPane(await look(p), 'rsPage');
    await p.eval(`document.getElementById('rsBack').click(); true`); await p.sleep(200);
    inPane(await look(p), 'browsePage');
  });
  await check('#825 the library stays in use: a playlist opens beside the page, Explore can be picked', async () => {
    await p.click('#libraryListWrap .lib-card[data-pl-id="pl-0"] .art');
    assert.ok(await p.waitFor(`document.getElementById('libpl-panel').classList.contains('is-open')`, 3000));
    assert.deepStrictEqual((await look(p)).open, ['browsePage']);
    await p.eval(`document.getElementById('libplCloseBtn').click(); true`); await p.sleep(500);
    await p.click('#libAppxBar [data-lx="tools"]'); assert.strictEqual((await look(p)).explore, true);
    await p.click('#libAppxBar [data-lx="lib"]'); assert.strictEqual((await look(p)).explore, false);
  });
  await check('#825 Esc closes a library menu first, then the page', async () => {
    const esc = () => p.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
    const menu = `!!document.querySelector('.lib-ctx-menu.is-open')`;
    await p.eval(`document.querySelector('#libraryListWrap .lib-card[data-pl-id="pl-2"] :is(.menu-btn,.row-menu)').click(); true`);
    assert.ok(await p.waitFor(menu, 2000), 'the menu did not open');
    await esc(); await p.sleep(200);
    assert.strictEqual(await p.eval(menu), false); assert.deepStrictEqual((await look(p)).open, ['browsePage']);
    await esc(); await p.sleep(200); assert.deepStrictEqual((await look(p)).open, []);
    await p.eval(`document.querySelector('#navHomeBtn[data-view="home"]') && document.querySelector('#navHomeBtn[data-view="home"]').click(); true`); await p.sleep(400);
    await p.eval(`[...document.querySelectorAll('#view-home button')].find(b => b.textContent === 'Region').click(); true`); await p.sleep(400);
  });
  await check('#821 playing from the library keeps the page; the footer player is there, clear of the panes, and a tap on it goes to the player', async () => {
    await p.sleep(400);
    await p.dblclick('#libraryListWrap .lib-card[data-pl-id="pl-0"] .art');
    assert.ok(await p.waitFor(`document.querySelectorAll('.q-row').length > 0`, 6000), 'nothing was queued');
    assert.ok(await p.waitFor(`!document.getElementById('mini-bar').hidden`, 6000), 'no footer player');   // it comes with the loaded song
    await p.sleep(400);
    const v = await look(p); inPane(v, 'browsePage');
    assert.ok(v.mini.b - v.mini.t > 40 && v.page.b <= v.mini.t, 'footer player ' + JSON.stringify(v));
    await shot(p, 'footer.jpg');
    await p.eval(`document.getElementById('mini-bar').click(); true`); await p.sleep(500);
    assert.deepStrictEqual((await look(p)).open, []);
    assert.ok(await p.eval(`document.body.classList.contains('view-player-active') && getComputedStyle(document.getElementById('view-player')).visibility === 'visible' && document.getElementById('view-player').offsetWidth > 300`));
  });
  await check('#825 from the player: Import opens in the pane with the footer player, and the search bar closes it for Home', async () => {
    await p.click('#libBringBtn'); await p.sleep(500);
    const v = await look(p); inPane(v, 'bringMusic'); assert.ok(v.mini.b - v.mini.t > 40, 'no footer player');
    // a passing toast can lie over the top bar for a few seconds
    const under = `(() => { const r = document.getElementById('urlInput').getBoundingClientRect(), e = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return e ? (e.id || e.className) : ''; })()`;
    const first = await p.eval(under);
    assert.ok(await p.waitFor(under + ` === 'urlInput'`, 15000), 'the search bar stayed covered by ' + first);
    await p.click('#urlInput'); await p.sleep(500);
    assert.deepStrictEqual((await look(p)).open, []);
    assert.ok(await p.eval(`document.body.classList.contains('view-home-active')`));
  });
  await p.close();

  for (const [w, h, mobile] of [[390, 844, true], [1000, 800, false]]) {
    p = await open(w, h, mobile);
    await check(`${w}px: pages still cover the screen above the footer`, async () => {
      await p.eval(`[...document.querySelectorAll('#bottom-nav [data-view="home"],#topnav [data-view="home"]')].find(e => e.offsetWidth).click(); true`); await p.sleep(500);
      await p.eval(`[...document.querySelectorAll('#view-home button')].find(b => b.textContent === 'Genre').click(); true`);
      for (const [k, id] of PAGES) {
        if (k !== 'genre') await chip(p, k);
        await p.sleep(400);
        const v = await p.eval(`(() => { const e = document.getElementById('${id}'), r = e.getBoundingClientRect(), n = document.getElementById('bottom-nav').getBoundingClientRect(); return { pos: getComputedStyle(e).position, l: r.left, t: r.top, w: r.width, b: r.bottom, floor: n.height ? n.top : innerHeight, modal: e.getAttribute('aria-modal') }; })()`);
        assert.strictEqual(v.pos, 'fixed'); assert.ok(v.l === 0 && v.t === 0 && v.w === w && Math.abs(v.b - v.floor) <= 1, k + ' ' + JSON.stringify(v)); assert.notStrictEqual(v.modal, 'false');
      }
      await shot(p, w + '-add.jpg');
    });
    await p.close();
  }
  await b.close();
  console.log(pass + ' passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
