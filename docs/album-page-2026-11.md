# Album page and song page (lane `album-page`), November 2026

App only (`index.html`). No worker change, no `sw.js` or WHATS_NEW bump (the release step numbers it).
Backlog entries: `album-page-rework` (Geethub #869, #857, #856, #807, #898, #897, #896, #895) and
`song-page-duration` (#832). Built on local `main` at ba667f3 (release 581).

## Where things stood on main (release 581)
Release 568 already shipped part of this; checked in the code and in the browser before building:
- #807 (closed): the song menu has an **Album** item that opens the album page (`openSongAlbumPage`). Done on main.
- #856 (closed): the art on the **Song page** opens the album page. Done on main.
- #869 (closed): the album page for an album not in the library got Play, Shuffle, Play next, Add to queue. It is
  still a different page from the library one (#897 is the owner asking again, more precisely).
- #832 (closed): length and plays moved into two stat tiles ("1:12 Length", "1 Play") under the album line. On screen
  the "1 Play" tile sits right above the "Play" button and the two boxes push the actions down. The owner queued the
  entry again in this batch, so it gets one more, small pass (below).

Still open: #857, #898, #897, #896, #895.

## Acceptance criteria (written before building)
A "library album" is one saved in the library. An "album not in the library" opens from an artist page's album list,
the song menu's Album item, the song page's art or album link, or the player cover.

**#897 / #869: one album page.**
1. An album not in the library opens in the same layout as a library album: the big cover with the title and a meta
   line ("2007 · 10 songs · 42 min") over it, the round Play button and the Shuffle button on the cover, the artist
   name under it, a row of round icon buttons, then the numbered song list (01, 02, ...) with each song's artist and
   length. No grey text block of plain buttons.
2. The one thing it adds: an **Add to library** round button in that icon row. Tapping it saves the album and the page
   becomes the library album page.
3. Opening an album that is already in the library by any route (song menu, song page art, player cover, artist page)
   shows the library album page, not a second copy.

**#857: play any song or the whole album in one tap.**
4. On an album not in the library, tapping a song plays the album starting from that song (the songs after it follow
   in the queue), not that song alone.
5. Tapping the cover's Play plays the album from song 1; Shuffle plays it shuffled. One tap each, no menu.

**#896: play starts at once and fades in.**
6. On an album not in the library (not matched yet), the first song starts after about one song lookup (a couple of
   seconds), not after every song on the album is matched. The rest of the album fills into the queue while it plays;
   the queue shows the existing "loading" line while it does.
7. Whatever was playing keeps playing until the new song is ready, then fades over into it; the new song starts at
   0:00. This holds for Play, Shuffle and a song tap on album pages (library or not).
8. Shuffle starts on a random song of the album, not always song 1.

**#898: album info like the song page.**
9. Both album pages (library and not) show an **Info** section under the songs, in the song page's format: Released,
   Label, Genre, the album's credits (Produced by, Written by, ... with each name opening that artist), Trivia, and a
   "From MusicBrainz, Wikipedia" line. Lines with no data are left out; if nothing is found it says
   "No extra info found." It never blocks the page or the songs from showing.
10. If the album had no year in its meta line, the year from the info fills it in when it arrives.

**#895 (and #856): album art opens the album.**
11. A single tap on the player's cover art opens the playing song's album page, also when the song is not on a library
    album (it is looked up, like the song menu's Album item). Double tap and the other art gestures work as before.
12. The song page art and the song menu's Album item keep working (regression check).

**#832: song page length and plays.**
13. The song page's length and plays sit in the meta line over the cover, the way an album shows its song count and
    length: "Song · 3:21 · Played 4 times" ("Played once" for 1; no plays part for 0). No stat boxes; nothing says
    "Play" except the Play button.

**Everywhere.**
14. Desktop (1280 wide) and phone (390 wide) both look right; no new `[gpu-watchdog]` warnings; `scripts/check.sh` passes.

## Paused, next steps (2026-11-30)
The lane was paused by the owner's call before QA. State of the work on this branch:

**Built and checked in the browser (localhost, 1280 wide only):**
- #897/#869: an album not in the library opens in the library album layout (hero cover with meta "2007 · 10 songs · 43 min",
  Play and Shuffle on the cover, artist, round icons: Add to library, Add to queue, Play next, numbered songs with length).
  Seen on In Rainbows. An album already in the library opens as its library page (`libraryAlbumFor`), not checked in the browser.
- #895: a single tap on the player cover opens the album also when the song is not on a library album (Videotape opened
  In Rainbows). On a library album it opens the library page (checked).
- #896: the cover's Play on a not-in-library album started song 1 after about 3.4 s (one lookup) while Videotape kept
  playing, then faded over; the rest of the album filled the queue behind it (Next went straight to Bodysnatchers).
  The brief is-playing UI flicker during the fade is the existing queue-tap fade's behavior too (measured), not new.
- #898: an Info section under both album pages (Apple catalog, Wikipedia, MusicBrainz). In Rainbows showed Released,
  Label, Genre, Trivia. MusicBrainz times out from this machine, so the credits part is not verified live; MusicBrainz
  requests now give up after 15 s so a stuck one can't block song or album Info.
- #832: the song page shows "Song · 1:12 · Played once" over the cover; the two stat tiles are gone (checked).

**Left to do:**
1. Label from Apple's copyright line: take the licensee from "... under exclusive license to X" (In Rainbows showed the raw line).
2. Check in the browser: song tap on a not-in-library album (plays the album from that song), Shuffle (random first song),
   Add to library turning the page into the library page, Add to queue / Play next, the back button, phone width (390),
   `[gpu-watchdog]` console warnings.
3. Library album page: song tap and cover Play fade over (code done, not checked).
4. Tests: a node test for `mbAlbumRoles` and `mergeAlbumInfo` with a fixture, and source checks for the routing
   (`libplPlayOpen`, `openPlayingAlbum` fallback), in the style of scripts/test-first-timer-start.js part 1.
5. Independent QA subagent, then `scripts/check.sh` and a clean commit replacing this WIP.
