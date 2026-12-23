// GET /radionow?id=<Radio Browser station id>  (#817)
// What a live station says it is playing: the title the station itself puts in
// its stream (ICY StreamTitle). Browsers can't read it (no CORS, and the title
// sits between audio bytes), so the worker opens the stream, reads up to the
// first title and hangs up. No song recognition, no key, nothing stored.
//
// The caller only names a station. The address comes from the station directory,
// which anyone can edit, so it is still untrusted: https only, public hosts only,
// re-checked on every redirect (public-url.js), with byte and time caps.
//
// Answers { now, meta }. now: the title or ''. meta: false means this station
// sends no titles at all, so the app stops asking.
//
// Cost (free tier): 1 worker request per ask, at most one ask per 45 s per
// listener with the app on screen (80 an hour, so 100,000 requests a day is
// about 1,250 listening hours). A miss adds 1 to 4 stream subrequests, plus 1 to
// 3 directory ones once a day per station. No KV, no AI. Waiting on a stream is
// not CPU time.
import { fetchPublic, isPublicUrl } from './public-url.js';

const DIRECTORY = ['de1', 'de2', 'fi1'].map(h => 'https://' + h + '.api.radio-browser.info');
export const MAX_BYTES = 160 * 1024;   // audio plus titles read from one stream
const MAX_METAINT = 64 * 1024;         // a station with titles further apart than this counts as having none
const DIRECTORY_MS = 4000, STREAM_MS = 7000;
const TITLE_MAX = 160;
const TTL = { title: 30, quiet: 90, none: 600, station: 86400, unknown: 3600 };
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const plain = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// The text of one ICY block, as UTF-8 or (older encoders) Windows-1252.
export function decodeIcy(bytes) {
  let end = bytes.length;
  while (end && bytes[end - 1] === 0) end--;
  const b = bytes.subarray(0, end);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch (e) { return new TextDecoder('windows-1252').decode(b); }
}

// "StreamTitle='Artist - Song';StreamUrl='...';" -> "Artist - Song", or '' when
// the station left it blank, repeats its own name, or is naming an ad break.
export function titleFrom(block, stationName) {
  const s = String(block || '');
  const m = /StreamTitle='([\s\S]*?)'\s*;\s*(?=[A-Za-z_]+=|$)/.exec(s) || /StreamTitle='([\s\S]*?)'?;?\s*$/.exec(s);
  if (!m) return '';
  let t = m[1];
  // iHeart style: Artist - text="Song" song_spot="M" ... (M and F are music, the rest are ads and talk breaks)
  const ih = /^([\s\S]*?)\s*-?\s*text=\\?"([^"\\]*)\\?"/.exec(t);
  if (ih) {
    const spot = /song_spot=\\?"(\w)/.exec(t);
    if (spot && !/[MF]/.test(spot[1])) return '';
    t = [ih[1], ih[2]].map(x => x.trim()).filter(Boolean).join(' - ');
  }
  t = t.replace(/&amp;/g, '&').replace(/&(?:#0?39|apos);/g, "'").replace(/&quot;/g, '"')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ')
    .replace(/^[\s\-|]+|[\s\-|]+$/g, '');
  const k = plain(t);
  if (!k || k === plain(stationName)) return '';
  if (/^(unknown|untitled|notitle|noname|undefined|null|na|live|onair|streamtitle|unknownartistunknowntitle|adverts?|advertisements?|adbreak|commercialbreak|spotblock)$/.test(k)) return '';
  if (/^(https?:\/\/|www\.)\S+$/i.test(t) || /azuracast is live|adw_ad=/i.test(t)) return '';
  return [...t].slice(0, TITLE_MAX).join('').trim();
}

// Reads a stream body until it holds a non-empty title block, the byte cap, or the end.
export async function readIcy(body, metaint, maxBytes = MAX_BYTES) {
  const reader = body.getReader();
  let skip = metaint, need = -1, got = null, filled = 0, total = 0;   // need: -1 = the next byte after the audio is a length
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return '';
      let i = 0;
      const end = Math.min(value.length, maxBytes - total);
      while (i < end) {
        if (skip > 0) { const n = Math.min(skip, end - i); skip -= n; i += n; continue; }
        if (need < 0) {
          need = value[i++] * 16; filled = 0; got = new Uint8Array(need);
          if (!need) { skip = metaint; need = -1; }
          continue;
        }
        const n = Math.min(need - filled, end - i);
        got.set(value.subarray(i, i + n), filled); filled += n; i += n;
        if (filled === need) return decodeIcy(got);
      }
      total += value.length;
      if (total >= maxBytes) return '';
    }
  } finally { reader.cancel().catch(() => {}); }
}

async function findStation(id) {
  for (const host of DIRECTORY) {
    try {
      const r = await fetch(host + '/json/stations/byuuid/' + id, {
        headers: { 'User-Agent': 'EBBLESS/1.0', Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(DIRECTORY_MS),
      });
      if (!r.ok) continue;
      const rows = await r.json();
      const s = Array.isArray(rows) ? rows[0] : null;
      if (!s) return { url: '' };   // the directory answered: no such station
      const url = [s.url_resolved, s.url].map(u => String(u || '').trim()).find(u => u.length <= 1000 && isPublicUrl(u, { httpsOnly: true })) || '';
      return { url, name: String(s.name || '').slice(0, 200) };
    } catch (e) { /* next mirror */ }
  }
  return null;
}

export async function readStation(st) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), STREAM_MS);
  try {
    const res = await fetchPublic(st.url, { headers: { 'Icy-MetaData': '1', 'User-Agent': 'EBBLESS/1.0' }, signal: ctl.signal }, { httpsOnly: true });
    if (!res.ok || !res.body) return { now: '', meta: true };   // off air for a moment: worth asking again
    const every = Number(res.headers.get('icy-metaint'));
    if (!Number.isInteger(every) || every < 1 || every > MAX_METAINT) return { now: '', meta: false };
    return { now: titleFrom(await readIcy(res.body, every), st.name), meta: true };
  } catch (e) {
    return { now: '', meta: e && e.message !== 'blocked host' };
  } finally { clearTimeout(t); ctl.abort(); }   // hang up: a live stream never ends by itself
}

export async function handleRadioNow(request, url, ctx, { json, envCache, overIpLimit }) {
  if (request.method !== 'GET') return json({ error: 'GET only' }, 405);
  const id = (url.searchParams.get('id') || '').toLowerCase();
  if (!ID_RE.test(id)) return json({ error: 'invalid station id' }, 400);
  // the window is part of the name: overIpLimit restarts its clock on every hit, which would lock out someone who just keeps listening
  if (await overIpLimit(request, ctx, 'radionow-' + Math.floor(Date.now() / 600000), 60, 600)) return json({ error: 'too many, try later' }, 429);
  const nowKey = new Request('https://radionow.internal/now/' + id), stKey = new Request('https://radionow.internal/station/' + id);
  const hit = await envCache.match(nowKey);
  if (hit) return json(await hit.json());
  const keep = (key, data, ttl) => ctx.waitUntil(envCache.put(key, new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=' + ttl } })));
  const known = await envCache.match(stKey);
  let st = known ? await known.json() : null;
  if (!st) {
    st = await findStation(id);
    if (!st) return json({ error: 'station directory unavailable' }, 502);
    keep(stKey, st, st.url ? TTL.station : TTL.unknown);
  }
  const out = st.url ? await readStation(st) : { now: '', meta: false };
  keep(nowKey, out, !out.meta ? TTL.none : out.now ? TTL.title : TTL.quiet);
  return json(out);
}
