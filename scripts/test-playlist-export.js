#!/usr/bin/env node
// #903: playlist export formats. Runs the real plx* functions from index.html.
// Usage: node scripts/test-playlist-export.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('/* playlist-export:start */');
const end = html.indexOf('/* playlist-export:end */', start);
if (start < 0 || end < 0) { console.error('playlist export block not found in index.html'); process.exit(1); }
const { plxText, plxCsv, plxM3u, plxFileName } = new Function(html.slice(start, end) + '\nreturn { plxText, plxCsv, plxM3u, plxFileName };')();

let pass = 0;
const check = (name, fn) => { fn(); pass++; console.log('ok  ' + name); };
const pl = { name: 'Road: "mix"/1', tracks: [
  { title: 'Plain Song', artist: 'Some Artist', videoId: 'dQw4w9WgXcQ', duration: 213 },
  { title: 'Comma, "Quote" Song', artist: 'A, B', videoId: 'not an id', srcDuration: 100 },
  { title: '=HYPERLINK("http://x")', artist: '@evil', videoId: null },
  { title: 'Line\nBreak\r\n#EXTINF:1,Injected', artist: '', videoId: 'abcdefghijk' },
  { title: '', artist: 'No title', videoId: 'abcdefghijk' },
] };

check('text: one "Artist - Title" line per song, untitled songs skipped, newlines flattened', () => {
  assert.strictEqual(plxText(pl), 'Some Artist - Plain Song\nA, B - Comma, "Quote" Song\n@evil - =HYPERLINK("http://x")\nLine Break #EXTINF:1,Injected\n');
});
check('csv: header, every field quoted, quotes doubled, formulas defused, CRLF rows', () => {
  const lines = plxCsv(pl).split('\r\n');
  assert.strictEqual(lines[0], '"Title","Artist","Seconds"');
  assert.strictEqual(lines[1], '"Plain Song","Some Artist",213');
  assert.strictEqual(lines[2], '"Comma, ""Quote"" Song","A, B",100');
  assert.strictEqual(lines[3], '"\'=HYPERLINK(""http://x"")","\'@evil",');
  assert.strictEqual(lines.length, 6);
});
check('m3u: header, one EXTINF per song, no injected tag lines, URL only for real 11-char ids', () => {
  const lines = plxM3u(pl).split('\n');
  assert.strictEqual(lines[0], '#EXTM3U');
  assert.strictEqual(lines[1], '#PLAYLIST:Road: "mix"/1');
  assert.strictEqual(lines[2], '#EXTINF:213,Some Artist - Plain Song');
  assert.strictEqual(lines[3], 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.strictEqual(lines[4], '#EXTINF:100,A, B - Comma, "Quote" Song');
  assert.strictEqual(lines[5], '#EXTINF:-1,@evil - =HYPERLINK("http://x")');
  assert.strictEqual(lines[6], '#EXTINF:-1,Line Break #EXTINF:1,Injected');
  assert.strictEqual(lines.filter(l => l.indexOf('#EXTINF') === 0).length, 4);
});
check('file name: no path or reserved characters, falls back to "playlist"', () => {
  assert.strictEqual(plxFileName(pl, 'csv'), 'Road mix1.csv');
  assert.strictEqual(plxFileName({ name: '../..' }, 'm3u'), 'playlist.m3u');
  assert.strictEqual(plxFileName({}, 'm3u'), 'playlist.m3u');
});
console.log(pass + ' passed');
