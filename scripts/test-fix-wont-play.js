#!/usr/bin/env node
// #948: "Fix songs that won't play" must only re-link songs that can't play
// (no link, failed this session, or dead per YouTube), search around the dead
// video, leave working songs alone, and save once. Runs the real
// fixSongsThatWontPlay() from index.html. Usage: node scripts/test-fix-wont-play.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('const RELINK_FIX_PARALLEL');
const end = html.indexOf('function manualRelinkPlaylist(', start);
if (start < 0 || end < 0) { console.error('fixSongsThatWontPlay not found in index.html'); process.exit(1); }

const run = async () => {
  const pl = { id: 'p', type: 'playlist', tracks: [
    { title: 'Good', artist: 'A', videoId: 'good' },
    { title: 'Dead', artist: 'A', videoId: 'dead' },
    { title: 'None', artist: 'A', videoId: null },
    { title: 'Failed', artist: 'A', videoId: 'failed' },
  ] };
  const searched = [], saved = [], matchCache = [];
  const brokenLinkTried = new Set(['failed']);
  const fetch = async (url) => ({ status: /watch%3Fv%3Ddead$/.test(url) ? 401 : 200 });
  const searchYouTube = async (title) => ({ candidates: [{ videoId: 'dead', title }, { videoId: 'failed', title }, { videoId: 'new-' + title, title }] });
  const make = new Function('fetch', 'getCachedPlaylist', 'isNativeVideoId', 'brokenLinkTried', 'searchYouTube', 'RELINK_CANDIDATE_COUNT',
    'resolvingTracks', 'cacheTrackMatch', 'persistPlaylistObj', 'state', 'renderLibrary', 'refreshMatchSummary', 'loadIndex',
    html.slice(start, end) + '\nreturn fixSongsThatWontPlay;');
  const fix = make(fetch, () => pl, () => false, brokenLinkTried, async (t, ...r) => { searched.push(t); return searchYouTube(t); }, 15,
    new Map(), (t, a, m) => matchCache.push(m.videoId), (p) => saved.push(p), { playlist: null, queue: [], queuePos: -1 },
    () => {}, () => {}, () => {});
  const r = await fix('p');
  assert.deepStrictEqual(searched.sort(), ['Dead', 'Failed', 'None']);   // 'Good' is never searched
  assert.strictEqual(r.fixed, 3);
  assert.deepStrictEqual(pl.tracks.map(t => t.videoId), ['good', 'new-Dead', 'new-None', 'new-Failed']);
  assert.strictEqual(saved.length, 1);                                   // one save, not one per song
  assert.ok(brokenLinkTried.has('dead'));
  console.log('ok  fixes only the songs that cannot play, around the dead link, one save');
};
run().catch(e => { console.error(e); process.exit(1); });
