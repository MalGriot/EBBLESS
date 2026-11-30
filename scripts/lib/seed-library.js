// Builds a page init script that seeds a returning person's library (10 playlists + Liked Songs, three recently played) so a
// headless page opens on a populated Library. opts.extra is more JS that runs after seeding. Used by scripts/test-library-home-queue.js.
module.exports = function seed(opts = {}) {
  const count = opts.playlists || 10;
  const now = Date.now();
  const mk = (n, artist, i, plays) => ({ videoId: 'vid' + (i * 100 + n).toString().padStart(8, 'x'), title: 'Song ' + n + ' of ' + artist, artist, art: 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="hsl(${(i*53+n*17)%360},60%,40%)"/><text x="20" y="160" fill="white" font-size="40">${artist[0]}${n}</text></svg>`), plays: plays || 0, durationSec: 200 });
  const pls = {};
  const base = ['Zebra Mix', 'alpha Vibes', 'Morning Run', 'Beta Beats', 'Focus', 'Cooking', 'Road Trip', 'Gym', 'Late Night', 'Study'];
  const names = Array.from({ length: count }, (_, i) => i < base.length ? base[i] : 'List ' + i);
  const lib = [];
  names.forEach((nm, i) => { const id = 'pl-' + i; lib.push(id); pls[id] = { id, type: 'custom', name: nm, image: null, tracks: [1,2,3,4].map(n => mk(n, 'Artist' + (i % 4), i, i === 0 ? 5 : 0)), ts: now - i * 1000 }; });
  const liked = { id: 'liked', type: 'custom', name: 'Liked Songs', image: null, tracks: [mk(1, 'ArtistL', 99, 2), mk(2, 'ArtistL', 99, 1)], ts: now };
  lib.push('liked'); pls.liked = liked;
  const lines = [
    "try{",
    "localStorage.setItem('ebbless_onboarding_complete','true');localStorage.setItem('ebbless:tutorialWatched','true');localStorage.setItem('ebbless:firstPlayed','1');",
    "localStorage.setItem('ebbless:betaToken','t0123456789ab-0123456789abcdef0123456789abcdef');",
    "if(!localStorage.getItem('ebbless:library')){",
    "localStorage.setItem('ebbless:library'," + JSON.stringify(JSON.stringify(lib)) + ");",
    ...Object.keys(pls).map(id => "localStorage.setItem('ebbless:playlist:" + id + "'," + JSON.stringify(JSON.stringify(pls[id])) + ");"),
    ...Object.keys(pls).slice(0, 3).map((id, i) => "localStorage.setItem('ebbless:lastplayed:" + id + "'," + (now - (i + 1) * 3600000) + ");"),
    opts.extra || '',
    "}",
    "}catch(e){}",
  ];
  return lines.join('\n');
};
