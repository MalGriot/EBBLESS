#!/usr/bin/env node
// #864: the "Paste a link" box in the fix-this-song picker only accepts a single
// YouTube video or SoundCloud track on an allowlisted host. Runs the real
// parseRelinkPaste() from index.html. Usage: node scripts/test-relink-paste.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const a = html.indexOf('// RELINK_PASTE_START'), b = html.indexOf('// RELINK_PASTE_END');
if (a < 0 || b < 0) { console.error('parseRelinkPaste not found'); process.exit(1); }
const parse = new Function(html.slice(a, b) + '\nreturn parseRelinkPaste;')();
const yt = (id) => ({ kind: 'youtube', id });
const ID = 'dQw4w9WgXcQ';
[['https://www.youtube.com/watch?v=' + ID, yt(ID)], ['youtu.be/' + ID + '?t=4', yt(ID)],
 ['https://music.youtube.com/watch?v=' + ID + '&list=RDx', yt(ID)], ['https://m.youtube.com/shorts/' + ID, yt(ID)],
 ['https://soundcloud.com/artist/song-name', { kind: 'soundcloud', url: 'https://soundcloud.com/artist/song-name' }],
 ['soundcloud.com/artist/song?si=abc', { kind: 'soundcloud', url: 'https://soundcloud.com/artist/song' }],
].forEach(([i, o]) => assert.deepStrictEqual(parse(i), o, i));
['', null, undefined, 'hello', 'http://youtube.com/watch?v=' + ID, 'https://evil.com/watch?v=' + ID,
 'https://youtube.com.evil.com/watch?v=' + ID, 'https://evil.com/?u=youtube.com/watch?v=' + ID,
 'https://user@youtube.com/watch?v=' + ID, 'https://youtube.com:8080/watch?v=' + ID,
 'https://www.youtube.com/playlist?list=PLabc', 'https://www.youtube.com/@someone', 'https://www.youtube.com/watch?v=short',
 'https://soundcloud.com/artist', 'https://soundcloud.com/artist/sets/mix', 'https://soundcloud.com/you/library',
 'https://on.soundcloud.com/abcd', 'javascript:alert(1)', 'https://youtu.be/' + ID + ' x',
 'https://www.youtube.com/watch?v=' + ID + '&x=' + 'a'.repeat(400),
].forEach(i => assert.strictEqual(parse(i), null, String(i)));
console.log('ok  paste allowlist accepts one YouTube video / SoundCloud track, rejects everything else');
