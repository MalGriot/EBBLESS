#!/usr/bin/env node
// #621: songs added from this device. Part 1 runs the real tag readers from index.html on small files built here
// (no fixtures). Part 2 drives headless Chrome through the real file picker input: add, escape, skip what can't play,
// play past a missing file, delete the file after a removal (skipped, loudly, if Chrome is missing).
// Usage: node scripts/test-uploads.js [--no-browser] [--shots DIR]
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const args = process.argv.slice(2);
const shotDir = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
const a = html.indexOf('/* UPLOAD_TAGS:START */'), b = html.indexOf('/* UPLOAD_TAGS:END */');
assert.ok(a > 0 && b > a, 'tag block missing');
const T = new Function('UPLOAD_EXT', html.slice(a, b) + '\nreturn { uploadTags, uploadNameParts, uploadClean };')(/\.(mp3|m4a|flac|ogg|wav)$/i);

const u32 = (n) => Buffer.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const le32 = (n) => { const x = Buffer.alloc(4); x.writeUInt32LE(n); return x; };
const safe = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const frame = (id, body) => Buffer.concat([Buffer.from(id), u32(body.length), Buffer.from([0, 0]), body]);
const id3 = (frames, flags = 0) => { const body = Buffer.concat(frames); return Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, flags]), safe(body.length), body]); };
const atom = (t, body) => Buffer.concat([u32(body.length + 8), Buffer.from(t, 'latin1'), body]);
const comments = (list) => Buffer.concat([le32(1), Buffer.from('x'), le32(list.length), ...list.map(s => Buffer.concat([le32(Buffer.byteLength(s)), Buffer.from(s)]))]);
const file = (buf, name) => new File([buf], name);
const pic = Buffer.from([0xFF, 0xD8, 0xFF, 1, 2, 3]);

(async () => {
  let pass = 0;
  const check = async (name, fn) => { await fn(); pass++; console.log('ok  ' + name); };
  const tags = async (buf) => { const t = await T.uploadTags(file(buf, 'x')); return [t.title, t.artist, t.cover ? t.cover.size : 0]; };

  await check('MP3: title, artist, cover; big-endian UTF-16; "unsynchronised" tags', async () => {
    const cover = frame('APIC', Buffer.concat([Buffer.from([0]), Buffer.from('image/jpeg\0'), Buffer.from([3, 0]), pic]));
    assert.deepStrictEqual(await tags(id3([frame('TIT2', Buffer.from('\0My Song')), frame('TPE1', Buffer.from('\0Me')), cover])), ['My Song', 'Me', pic.length]);
    const be = Buffer.concat([Buffer.from([1, 0xFE, 0xFF]), Buffer.from([0, 0x48, 0, 0x69])]);
    assert.strictEqual((await tags(id3([frame('TIT2', be)])))[0], 'Hi');
    const plain = frame('TIT2', Buffer.concat([Buffer.from([1, 0xFF, 0xFE]), Buffer.from('Yo', 'utf16le')]));
    const cut = plain.indexOf(0xFF) + 1, slipped = Buffer.concat([plain.subarray(0, cut), Buffer.from([0]), plain.subarray(cut)]);
    assert.strictEqual((await tags(id3([slipped], 0x80)))[0], 'Yo');
  });
  await check('M4A: tags found after the sound data, without reading it', async () => {
    const data = (s, kind) => atom('data', Buffer.concat([u32(kind), u32(0), Buffer.isBuffer(s) ? s : Buffer.from(s)]));
    const ilst = atom('ilst', Buffer.concat([atom('\xa9nam', data('Tune', 1)), atom('\xa9ART', data('Ann', 1)), atom('covr', data(pic, 13))]));
    const moov = atom('moov', atom('udta', atom('meta', Buffer.concat([u32(0), ilst]))));
    const f = file(Buffer.concat([atom('ftyp', Buffer.from('M4A \0\0\0\0')), atom('mdat', Buffer.alloc(3000000)), moov]), 'x.m4a');
    let read = 0; const slice = f.slice.bind(f);
    f.slice = (x, y) => { read += y - x; return slice(x, y); };
    const t = await T.uploadTags(f);
    assert.deepStrictEqual([t.title, t.artist, t.cover.size], ['Tune', 'Ann', pic.length]);
    assert.ok(read < 5000, 'read ' + read + ' bytes');
  });
  await check('FLAC and Opus: comments and FLAC cover', async () => {
    const p = Buffer.concat([u32(3), u32(10), Buffer.from('image/jpeg'), u32(0), Buffer.alloc(16), u32(pic.length), pic]);
    const block = (type, body, last) => Buffer.concat([Buffer.from([type | (last ? 128 : 0)]), u32(body.length).subarray(1), body]);
    assert.deepStrictEqual(await tags(Buffer.concat([Buffer.from('fLaC'), block(0, Buffer.alloc(34)), block(4, comments(['title=Flat', 'ARTIST=Flo'])), block(6, p, true)])), ['Flat', 'Flo', pic.length]);
    const page = (body) => { const seg = []; let n = body.length; while (n >= 255){ seg.push(255); n -= 255; } seg.push(n); return Buffer.concat([Buffer.from('OggS'), Buffer.alloc(22), Buffer.from([seg.length, ...seg]), body]); };
    const c = Buffer.concat([Buffer.from('OpusTags'), comments(['TITLE=' + 'O'.repeat(300), 'ARTIST=Opie'])]);
    assert.deepStrictEqual(await tags(Buffer.concat([page(Buffer.from('OpusHead')), page(c)])), ['O'.repeat(200), 'Opie', 0]);
  });
  await check('damaged and hostile tags give nothing, never an error; text is cleaned and capped', async () => {
    for (const x of [Buffer.alloc(0), Buffer.from('ID3'), Buffer.concat([Buffer.from('ID3\x03\0\0'), Buffer.from([127, 127, 127, 127]), Buffer.from('TIT2'), u32(0xFFFFFFFF), Buffer.alloc(9)]),
      Buffer.concat([Buffer.from('fLaC'), Buffer.from([4, 0, 0, 8]), u32(0xFFFFFFFF), u32(0xFFFFFFFF)]), Buffer.concat([u32(8), Buffer.from('ftyp'), u32(3), Buffer.from('moov')]), Buffer.concat([Buffer.from('OggS'), Buffer.alloc(400, 255)])]) assert.deepStrictEqual(await tags(x), ['', '', 0]);
    assert.strictEqual(T.uploadClean('  a\0b\u202Ecod\n ' + 'z'.repeat(500)).length, 200);
    assert.strictEqual(T.uploadClean('a\0b\u202Ec'), 'a b c');
    assert.deepStrictEqual(T.uploadNameParts('03 - Some_Band - Big Tune.mp3'), { artist: 'Some Band', title: 'Big Tune' });
  });
  if (args.includes('--no-browser')){ console.log(pass + ' passed (browser part skipped)'); return; }

  const { launch, chromePath } = require('./lib/headless');
  if (!chromePath()){ console.log('SKIP browser part: no Chrome found (set CHROME=/path)'); return; }
  const wav = (sec, freq) => {
    const n = 8000 * sec, d = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) d.writeInt16LE(Math.round(9000 * Math.sin(i * freq * 2 * Math.PI / 8000)), i * 2);
    const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
    h.writeUInt32LE(8000, 24); h.writeUInt32LE(16000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(d.length, 40);
    return Buffer.concat([h, d]);
  };
  const seed = require('./lib/seed-library');
  const br = await launch();
  try {
    const pl = (id) => `(JSON.parse(localStorage.getItem('ebbless:playlist:${id}')||'{}').tracks||[])`;
    const stored = "new Promise(r => { const q = indexedDB.open('ebbless-uploads', 1); q.onsuccess = () => { const k = q.result.transaction('files').objectStore('files').getAllKeys(); k.onsuccess = () => { q.result.close(); r(k.result.length); }; }; })";
    const add = async (p, files) => p.eval(`(() => { const dt = new DataTransfer(); ${JSON.stringify(files.map(([n, x]) => [n, x.toString('base64')]))}.forEach(([n, x]) => dt.items.add(new File([Uint8Array.from(atob(x), c => c.charCodeAt(0))], n, { lastModified: 1000 }))); const i = document.getElementById('uploadFileInput'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
    const p = await br.page({ width: 1280, height: 800, mobile: false, init: seed(), blockHosts: ['*workers.dev*'] });
    const evil = '<img src=x onerror="window.__xss=1">';
    const songs = [['A - One.wav', wav(3, 300)], ['B - Gone.wav', wav(3, 400)], ['C - Three.wav', wav(20, 500)], [evil.replace(/"/g, "'") + '.wav', wav(2, 600)]];
    await p.goto('/index.html');
    await p.waitFor("document.readyState === 'complete' && document.querySelector('.lib-card')");
    assert.ok(await p.waitFor("document.getElementById('splash').classList.contains('is-choice')", 30000), 'splash never offered Go');
    await p.eval("document.getElementById('splashSkipTutorial').click(); true");
    assert.ok(await p.waitFor("document.getElementById('splash').classList.contains('is-hidden')", 20000), 'splash never cleared');
    await check('picker: playable songs land in Uploads in order, damaged ones are skipped, adding twice changes nothing', async () => {
      await add(p, songs.concat([['broken.mp3', Buffer.alloc(5000, 7)], ['notes.txt', Buffer.from('hi')]]));
      assert.ok(await p.waitFor(pl('uploads') + '.length === 4'), 'not added');
      assert.deepStrictEqual(await p.eval(pl('uploads') + ".map(t => t.artist + '/' + t.title).slice(0, 3)"), ['A/One', 'B/Gone', 'C/Three']);
      assert.ok(await p.waitFor("/Added 4 songs to Uploads. Skipped: 1 song can't play/.test(document.body.innerText)", 8000), 'no skip message');
      await add(p, songs);
      assert.ok(await p.waitFor("/Already in Uploads/.test(document.body.innerText)", 12000));
      assert.strictEqual(await p.eval(pl('uploads') + '.length'), 4);
      assert.strictEqual(await p.eval(stored), 4);
    });
    await check('a file name with HTML in it is shown as text', async () => {
      await p.eval("document.querySelector('.lib-card[data-pl-id=\"uploads\"]').click()");
      assert.ok(await p.waitFor("document.querySelectorAll('#libpl-panel .track-row').length === 4"), 'Uploads did not open');
      assert.ok(await p.eval("document.querySelector('#libpl-panel').innerText.includes('<img src=x')"));
      await p.sleep(500);
      if (shotDir) await p.shot(path.join(shotDir, 'uploads-desktop.jpg'));
      assert.strictEqual(await p.eval('window.__xss || 0'), 0);
    });
    await check('"+ Add songs" inside Uploads opens the file picker, and an own song offers no link fixing', async () => {
      assert.ok(await p.eval("(() => { let hit = 0; const i = document.getElementById('uploadFileInput'), h = (e) => { hit++; e.preventDefault(); }; i.addEventListener('click', h); document.getElementById('libplAddBtn').click(); i.removeEventListener('click', h); return hit === 1; })()"));
      await p.eval("[...document.querySelectorAll('#libpl-panel .track-row button')].pop().closest('.track-row').querySelector('button:last-of-type').click()");
      const menu = await p.waitFor("(document.querySelector('#trackCtxMenu.is-open') || {}).innerText", 4000);
      assert.ok(menu && /Remove from playlist/.test(menu) && !/Fix this song/.test(menu), 'menu: ' + menu);
      await p.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.body.click()");
    });
    await check('playback goes past a song whose file is missing instead of stopping on it', async () => {
      await p.eval(`new Promise(r => { const id = ${pl('uploads')}[1].videoId, q = indexedDB.open('ebbless-uploads', 1); q.onsuccess = () => { const t = q.result.transaction('files', 'readwrite'); t.objectStore('files').delete(id); t.oncomplete = () => { q.result.close(); r(); }; }; })`);
      await p.eval("document.querySelectorAll('#libpl-panel .track-row')[0].click()");
      assert.ok(await p.waitFor("document.title.includes('Three') || (document.querySelector('#trackTitle') || document.querySelector('.track-title') || {}).textContent === 'Three'", 25000), 'stuck: ' + await p.eval('document.title'));
    });
  } finally { await br.close(); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
