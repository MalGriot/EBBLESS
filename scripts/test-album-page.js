// Source checks for the album page lane (#895-#898, #832, #907, #908): routing and wiring that must not silently disappear.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
let bad = 0;
const must = (name, ok) => { if (!ok){ bad++; console.error('FAIL: ' + name); } };
must('Play and Shuffle go through libplPlayOpen (fade over, #896)', /function libplPlayOpen\(shuffle\)/.test(html) && /libplPlayBtn\.addEventListener\('click'[^\n]*libplPlayOpen\(false\)/.test(html));
must('player cover tap falls back to an album lookup (#895)', /#895: a song that isn't on a library album/.test(html));
must('album Info section builder exists (#898)', /function fetchAlbumInfo\(/.test(html) && /function mbAlbumRoles\(/.test(html) && /function mergeAlbumInfo\(/.test(html));
must('Apple label takes the licensee', /licen\[cs\]e\\s\+to/.test(html));
must('song page length and plays sit in the meta line (#832)', /Played once/.test(html) && !/class="song-page-stat/.test(html));
must('radio dice skips talk stations (#907)', /const musicOnly = withPin\.filter\(rmIsMusicStation\)/.test(html) && /function rmIsMusicStation/.test(html));
must('episode show notes shown on the song page (#908)', /podEpisodeNotes\(t\)/.test(html) && /pod-ep-notes/.test(html));
// the talk filter, run on its own
const re = html.match(/const RM_TALK_RE = (\/.*\/i);/);
must('talk regex found', !!re);
if (re){
  const T = eval(re[1]);
  must('talk tag matches', T.test('talk radio') && T.test('news') && T.test('sports'));
  must('music tag does not match', !T.test('jazz') && !T.test('hip hop') && !T.test('classic rock'));
}
// the Apple label rule, run on its own
const lab = (c) => { let label = String(c || '').replace(/^\s*(?:℗|©|\(p\)|\(c\))?\s*(?:\d{4})?[\s,]*/i, '').trim(); const l = label.match(/under\s+(?:exclusive\s+)?licen[cs]e\s+to\s+(.+)$/i); if (l) label = l[1].trim(); return label.replace(/\.$/, ''); };
must('label from licence line', lab('℗ 2007 XL Recordings Ltd under exclusive license to Domino Recording Co.') === 'Domino Recording Co');
must('plain label kept', lab('℗ 2020 Sony Music Entertainment') === 'Sony Music Entertainment');
if (bad) process.exit(1);
console.log('album page checks ok');
