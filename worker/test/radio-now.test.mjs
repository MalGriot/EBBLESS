import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleFrom, decodeIcy, readIcy, readStation, handleRadioNow, MAX_BYTES } from '../src/radio-now.js';

const ID = '0a1b2c3d-1111-2222-3333-444455556666';
const enc = new TextEncoder();
// one ICY interval: `every` audio bytes, a length byte, the padded text
function icy(every, text) {
  const t = enc.encode(text), n = Math.ceil(t.length / 16), b = new Uint8Array(every + 1 + n * 16);
  b.fill(7, 0, every); b[every] = n; b.set(t, every + 1);
  return b;
}
// a live stream: never ends by itself; cut into `size` byte pieces
function stream(chunks, size, state = {}) {
  const all = Buffer.concat(chunks); let i = 0;
  return new ReadableStream({
    pull(c) { state.read = i; if (i < all.length) { c.enqueue(new Uint8Array(all.subarray(i, i += size))); return; } return new Promise(() => {}); },
    cancel() { state.cancelled = true; },
  });
}
async function withFetch(fn, run) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (u, init) => { calls.push(String(u)); return fn(String(u), init); };
  try { return await run(calls); } finally { globalThis.fetch = real; }
}
function deps(limited = false) {
  const store = new Map();
  return { store,
    ctx: { waitUntil() {} },
    d: { json: (o, status = 200) => new Response(JSON.stringify(o), { status }), overIpLimit: async () => limited,
      envCache: { match: async r => store.has(r.url) ? store.get(r.url).clone() : undefined, put: async (r, res) => { store.set(r.url, res); } } } };
}
const ask = (x, q, method = 'GET') => { const u = new URL('https://w.example.com/radionow' + q); return handleRadioNow(new Request(u, { method }), u, x.ctx, x.d); };
const row = url => new Response(JSON.stringify([{ url_resolved: url, url, name: 'Test FM' }]));

test('titles come out clean, apostrophes and extra fields included', () => {
  assert.equal(titleFrom("StreamTitle='Visage - Look What They've Done';StreamUrl='https://x.example/a.jpg';"), "Visage - Look What They've Done");
  assert.equal(titleFrom("StreamTitle='Cat Stevens - Wild World ';"), 'Cat Stevens - Wild World');
  assert.equal(titleFrom("StreamTitle='Simon &amp; Garfunkel - America';json='{}';"), 'Simon & Garfunkel - America');
  assert.equal(titleFrom('StreamTitle=\'Sade - text="Smooth Operator" song_spot="M" MediaBaseId="1"\';'), 'Sade - Smooth Operator');
  assert.equal(titleFrom("StreamTitle='Robbie Williams - Advertising Space';"), 'Robbie Williams - Advertising Space');
  assert.equal(titleFrom("StreamTitle='a\u0000b\u202e  c';"), 'a b c');
  assert.equal(titleFrom("StreamTitle='" + 'x'.repeat(900) + "';").length, 160);
});
test('blank, placeholder, ad and own-name titles count as nothing', () => {
  for (const t of ['', '-', ' - ', 'Unknown', 'Test FM', 'test fm!', 'Advertisement', 'Commercial Break', 'AzuraCast.com - AzuraCast is Live!', 'https://station.example', "x - text=\"Spot\" song_spot=\"T\""])
    assert.equal(titleFrom("StreamTitle='" + t + "';", 'Test FM'), '', t);
  assert.equal(titleFrom('', 'Test FM'), '');
});
test('old encoders: Windows-1252 bytes still read', () => {
  assert.equal(decodeIcy(Uint8Array.from([0x52, 0xf6, 0x79, 0, 0])), 'R\u00f6y');
  assert.equal(decodeIcy(enc.encode('Не Поспішай')), 'Не Поспішай');
});
test('the title is found whatever the chunk size, and the stream is hung up', async () => {
  for (const size of [1, 7, 100, 5000]) {
    const st = {};
    assert.match(await readIcy(stream([icy(100, "StreamTitle='A - B';"), icy(100, '')], size, st), 100), /A - B/, String(size));
    assert.ok(st.cancelled);
  }
});
test('an empty first block is skipped for the next one', async () => {
  assert.match(await readIcy(stream([icy(50, ''), icy(50, "StreamTitle='A - B';")], 33), 50), /A - B/);
});
test('reading stops at the byte cap', async () => {
  const st = {}, empties = Array.from({ length: 400 }, () => icy(1024, ''));
  assert.equal(await readIcy(stream(empties, 4096, st), 1024), '');
  assert.ok(st.cancelled && st.read <= MAX_BYTES + 8192, 'read ' + st.read);
});
test('a station that sends no titles says so', async () => {
  await withFetch(() => new Response('audio'), async () => assert.deepEqual(await readStation({ url: 'https://s.example.com/a' }), { now: '', meta: false }));
});
test('a stream redirecting to an internal host is never followed', async () => {
  await withFetch(() => new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest' } }), async calls => {
    assert.deepEqual(await readStation({ url: 'https://s.example.com/a' }), { now: '', meta: false });
    assert.deepEqual(calls, ['https://s.example.com/a']);
  });
});
test('only a station id is accepted: no address, no other method', async () => {
  await withFetch(() => { throw new Error('must not fetch'); }, async calls => {
    const x = deps();
    for (const q of ['', '?id=', '?id=https://evil.example', '?url=https://evil.example/s', '?id=' + ID + '/../x']) assert.equal((await ask(x, q)).status, 400, q);
    assert.equal((await ask(x, '?id=' + ID, 'POST')).status, 405);
    assert.equal(calls.length, 0);
  });
});
test('a directory entry pointing inside is not fetched', async () => {
  for (const bad of ['https://127.0.0.1/s', 'https://10.0.0.8:8000/s', 'http://plain.example.com/s', 'https://box.internal/s']) {
    await withFetch(() => row(bad), async calls => {
      assert.deepEqual(await (await ask(deps(), '?id=' + ID)).json(), { now: '', meta: false });
      assert.equal(calls.length, 1, bad);
    });
  }
});
test('one ask: directory, stream with the ICY header, then the cache answers', async () => {
  const x = deps(); let icyHeader = '';
  await withFetch((u, init) => {
    if (/radio-browser/.test(u)) return row('https://s.example.com/live');
    icyHeader = init.headers['Icy-MetaData'];
    return new Response(stream([icy(64, "StreamTitle='A - B';")], 20), { headers: { 'icy-metaint': '64' } });
  }, async calls => {
    assert.deepEqual(await (await ask(x, '?id=' + ID)).json(), { now: 'A - B', meta: true });
    assert.equal(icyHeader, '1');
    assert.deepEqual(await (await ask(x, '?id=' + ID)).json(), { now: 'A - B', meta: true });
    assert.equal(calls.length, 2);
  });
});
test('a dead directory mirror falls through to the next, all dead is a plain 502', async () => {
  let n = 0;
  await withFetch(u => { if (/radio-browser/.test(u)) { if (!n++) throw new Error('down'); return row(''); } }, async () => assert.equal((await ask(deps(), '?id=' + ID)).status, 200));
  await withFetch(() => { throw new Error('secret detail'); }, async () => {
    const r = await ask(deps(), '?id=' + ID);
    assert.equal(r.status, 502); assert.ok(!/secret/.test(await r.text()));
  });
});
test('over the per-IP limit nothing is fetched', async () => {
  await withFetch(() => { throw new Error('must not fetch'); }, async calls => { assert.equal((await ask(deps(true), '?id=' + ID)).status, 429); assert.equal(calls.length, 0); });
});
