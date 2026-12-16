// Branded share page (Phase 5, branded-share-links): GET /s?import=<link>&track=<n>&t=<title>&a=<artist>&i=<art url>
// Returns a tiny HTML page with per-song Open Graph tags, so a link dropped in a chat previews as EBBLESS with the
// song's art, title and artist, then sends the visitor to the app. Pure functions only (no worker imports) so node:test
// can load it. Nothing is stored. Every value from the query is length-capped, allowlisted or HTML-escaped.

export const APP_URL = 'https://ebbless.space/';
export const DEFAULT_IMAGE = APP_URL + 'brand/assets/og-image.png';

// the only hosts a shared source link may point at (the same services the app imports from)
const LINK_HOSTS = new Set(['open.spotify.com', 'music.apple.com', 'itunes.apple.com', 'www.youtube.com', 'youtube.com', 'm.youtube.com',
  'music.youtube.com', 'youtu.be', 'soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com']);
// cover art hosts the app itself shows (Spotify, Apple, YouTube, SoundCloud CDNs)
const ART_HOST_SUFFIXES = ['.spotifycdn.com', '.scdn.co', '.mzstatic.com', '.ytimg.com', '.sndcdn.com'];

export function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// one line of plain text, no control characters, capped
export function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
// a source link we may redirect into the app with: https, an allowed host, no credentials, short; else ''
export function cleanLink(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s.length > 500) return '';
  let u;
  try { u = new URL(s); } catch (e) { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password || !LINK_HOSTS.has(u.hostname.toLowerCase())) return '';
  return u.toString();
}
// cover art: https, no credentials, a known image CDN; else ''
export function cleanArt(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s.length > 500) return '';
  let u;
  try { u = new URL(s); } catch (e) { return ''; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password) return '';
  if (!ART_HOST_SUFFIXES.some(suf => h.endsWith(suf))) return '';
  return u.toString();
}
export function cleanTrack(raw) {
  const n = parseInt(String(raw == null ? '' : raw), 10);
  return Number.isFinite(n) && n > 0 && n < 5000 ? n : 0;
}
// where the visitor is sent: the app, importing the same link (and song position) the share was made from
export function appTarget(link, track) {
  if (!link) return APP_URL;
  return APP_URL + '?import=' + encodeURIComponent(link) + (track ? '&track=' + track : '');
}

// What kind of thing is shared decides the wording. The app sends k; older links without it are guessed from the source link.
const KINDS = new Set(['song', 'episode', 'show', 'album', 'playlist', 'artist', 'video', 'station', 'mix', 'region']);
export function cleanKind(raw, link) {
  const k = String(raw == null ? '' : raw).trim().toLowerCase();
  if (KINDS.has(k)) return k;
  if (/open\.spotify\.com\/(episode)\b/.test(link)) return 'episode';
  if (/open\.spotify\.com\/show\b/.test(link)) return 'show';
  if (/(open\.spotify\.com|music\.apple\.com|itunes\.apple\.com)\/(?:[a-z]{2}\/)?album\b/.test(link)) return 'album';
  if (/playlist\b/.test(link)) return 'playlist';
  if (/\/artist\b/.test(link)) return 'artist';
  if (/youtube\.com\/watch|youtu\.be\//.test(link)) return 'video';
  return 'song';
}
// a whole number in 1..max, else 0
export function cleanCount(raw, max) {
  const n = parseInt(String(raw == null ? '' : raw), 10);
  return Number.isFinite(n) && n > 0 && n <= max ? n : 0;
}
// 222 -> "3:42" (songs, videos); 7500 -> "2 hr 5 min" (playlists, episodes); under a minute -> "1 min"
export function formatClock(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + String(s).padStart(2, '0');
}
export function formatLong(sec) {
  const mins = Math.max(1, Math.round(sec / 60));
  if (mins < 60) return mins + ' min';
  const h = Math.floor(mins / 60), r = mins % 60;
  return h + ' hr' + (r ? ' ' + r + ' min' : '');
}
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

// The preview text, one template for every type:
//   [Title] (bold) / [faded detail line] / Listen to this ... on EBBLESS / Join the Patreon / ebbless.space
// Chats show og:title bold and og:description under it, so the detail line leads the description.
export function previewText(kind, f) {
  const { title, artist, count, dur, num } = f;
  let head = title, detail = '', call = 'Listen on EBBLESS 🌊';
  const withBy = title && artist ? title + ' by ' + artist : title;
  if (kind === 'song') { head = withBy; call = 'Listen to this song on EBBLESS 🌊'; }
  else if (kind === 'episode') {
    head = artist || title;
    detail = [artist ? title : '', num ? 'Episode #' + num : '', dur ? formatLong(dur) : ''].filter(Boolean).join(' ◦ ');
    call = 'Listen to this episode on EBBLESS 🌊';
  } else if (kind === 'show') {
    head = title; detail = ['Podcast', count ? plural(count, 'episode', 'episodes') : ''].filter(Boolean).join(' ◦ ');
    call = 'Listen to this podcast on EBBLESS 🌊';
  } else if (kind === 'album') {
    head = withBy; detail = ['Album', count ? plural(count, 'song', 'songs') : '', dur ? formatLong(dur) : ''].filter(Boolean).join(' ◦ ');
    call = 'Listen to this album on EBBLESS 🌊';
  } else if (kind === 'playlist') {
    head = title; detail = ['Playlist', count ? plural(count, 'song', 'songs') : '', dur ? formatLong(dur) : ''].filter(Boolean).join(' ◦ ');
    call = 'Listen to this playlist on EBBLESS 🌊';
  } else if (kind === 'artist') {
    head = title; detail = 'Artist ◦ Songs, albums and more'; call = 'Listen to this artist on EBBLESS 🌊';
  } else if (kind === 'video') {
    head = withBy; detail = ['Video', dur ? formatClock(dur) : ''].filter(Boolean).join(' ◦ '); call = 'Watch this video on EBBLESS 🌊';
  } else if (kind === 'station') {
    head = title; detail = ['Live radio', artist].filter(Boolean).join(' ◦ '); call = 'Tune in to this station on EBBLESS 🌊';
  } else if (kind === 'mix') {
    head = title; detail = ['Made for you', count ? plural(count, 'song', 'songs') : ''].filter(Boolean).join(' ◦ '); call = 'Listen to this mix on EBBLESS 🌊';
  } else if (kind === 'region') {
    head = title; detail = ['Browse by region', count ? plural(count, 'song', 'songs') : ''].filter(Boolean).join(' ◦ '); call = 'Explore this on EBBLESS 🌊';
  }
  head = head || 'EBBLESS';
  const lines = [detail, call, 'Join the Patreon for exclusive features 🌬️', '🔗 ebbless.space'].filter(Boolean);
  return { head, desc: lines.join('\n') };
}

// params: URLSearchParams. Returns { redirect } (nothing usable to preview) or { html, ... }
// Query: import (source link, required except for station/mix/region), track, t (title), a (artist, show or place), i (art),
// k (kind), c (count of songs or episodes), d (duration in seconds), n (episode number).
export function buildSharePage(params) {
  const link = cleanLink(params.get('import'));
  const kind = cleanKind(params.get('k'), link);
  const linkless = kind === 'station' || kind === 'mix' || kind === 'region';
  if (!link && !linkless) return { redirect: APP_URL };
  const track = link ? cleanTrack(params.get('track')) : 0;
  const title = cleanText(params.get('t'), 120), artist = cleanText(params.get('a'), 120);
  const art = cleanArt(params.get('i'));
  const target = appTarget(link, track);
  const text = previewText(kind, { title, artist, count: cleanCount(params.get('c'), 9999), dur: cleanCount(params.get('d'), 360000), num: cleanCount(params.get('n'), 99999) });
  // The logo cannot be drawn onto the art for free (rendering costs CPU the free plan does not have), so EBBLESS is named in
  // the preview text instead: chats show this title and description right beside the art, and the site name and icons too.
  const ogTitle = text.head, desc = text.desc, heading = text.head;
  const image = art || DEFAULT_IMAGE;
  const e = escapeHtml;
  const html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + e(heading) + ' | EBBLESS</title>' +
    '<meta name="description" content="' + e(desc) + '">' +
    '<meta property="og:site_name" content="EBBLESS">' +
    '<meta property="og:type" content="website">' +
    '<meta property="og:title" content="' + e(ogTitle) + '">' +
    '<meta property="og:description" content="' + e(desc) + '">' +
    '<meta property="og:image" content="' + e(image) + '">' +
    '<meta name="twitter:card" content="summary_large_image">' +
    '<meta name="twitter:title" content="' + e(ogTitle) + '">' +
    '<meta name="twitter:description" content="' + e(desc) + '">' +
    '<meta name="twitter:image" content="' + e(image) + '">' +
    '<link rel="icon" href="' + APP_URL + 'brand/assets/icons/favicon-32.png">' +
    '<link rel="apple-touch-icon" href="' + APP_URL + 'brand/assets/icons/apple-touch-icon.png">' +
    '<meta name="referrer" content="no-referrer">' +
    '<meta http-equiv="refresh" content="0;url=' + e(target) + '">' +
    '<link rel="canonical" href="' + e(target) + '">' +
    '<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#0e0e0e;color:#f3f3f3;font:16px system-ui,sans-serif;text-align:center;padding:24px}a{color:#e0b26a}img{width:min(280px,70vw);border-radius:12px}</style>' +
    '</head><body>' +
    '<img src="' + APP_URL + 'brand/assets/mark-white.png" alt="EBBLESS" style="width:56px;border-radius:0">' +
    (art ? '<img src="' + e(art) + '" alt="">' : '') +
    '<div><strong>' + e(heading) + '</strong></div>' +
    '<a href="' + e(target) + '">Open in EBBLESS</a>' +
    '</body></html>';
  return { html, target, heading: ogTitle, image };
}
