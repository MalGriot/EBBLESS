# Library, Home and queue polish (HQ lane `library-home-queue`)

Branch `claude/library-home-queue-0349a9`, built on main (release 581). App only: `index.html` plus a test. No `sw.js` or WHATS_NEW bump, nothing pushed.

## Paused, next steps
The owner paused this lane to save tokens. Code is written for every entry; the browser run, the independent QA and the final write-up are not done.

Done (code in `index.html`, source checks in `scripts/test-library-home-queue.js`):
- #883 Library title lines up with the pills and thumbs (`.lib-top>.queue-head` padding 0). Browser-checked on desktop.
- #882, #867 desktop filter pills keep their words inside (natural width, wrap to a second row in the narrow library). Browser-checked on desktop.
- #872 Home fits the narrow pane when the library is expanded (96 px tiles, one-line type chips). Seen in a screenshot; the test for it has not run yet.
- #884 Unliked card hidden until a song or artist is thumbed down (`hasUnliked()`). Browser-checked on desktop.
- #875 Home "Recently played" lists songs from the play history. Source-checked only.
- #863 library thumbs load two at a time, visible first (`attachQueuedCardArt`). Source-checked only; the 60-playlist test has not run.
- #827 double-click on a library thumb plays it (capture-phase click pair, mouse only). Source-checked only; the browser test was mid-fix (the test clicked `.info`, which has zero height, so it must click `.art`; the sed that fixes it was interrupted).
- #880 a pasted playlist link asks "Add playlist" (toast and sheet), albums keep "Add to playlist". Source-checked. Assumption: the playlist is already saved when the prompt shows, so "Add playlist" confirms it is in the Library and offers Open.

Already on main (release 568), code present, not re-verified in the browser: #866, #843, #842, #840, #839, #826, #824, #822, #848. #836: the worker excludes trailers (deployed 2026-11-17, unit test in `worker/test/match-scoring.test.mjs`); no app change.

Not done: #865 (art does not fade when the library is expanded). It runs through the same art swapper as `playback-feel`'s #853/#837 and I could not reproduce it without a playing song. Recheck after that lane merges.

Left to do:
1. Fix the test's click target (`.art`), run `node scripts/test-library-home-queue.js --shots docs/library-home-queue-evidence`, fix what fails (#872, #875, #863, #827, phone checks are unrun).
2. Check the console for `[gpu-watchdog]` warnings on localhost at desktop and 390 px; clear the service worker and caches first.
3. Add the test to `scripts/check.sh` with `--no-browser`; run `scripts/check.sh`.
4. Independent QA by a subagent that did not build it, then fix FAIL/PARTIAL.
5. Fill this doc: acceptance criteria per issue, evidence, QA result.

## Acceptance criteria (a person sees)
- #872: with the library expanded, Home in the middle pane has no sideways scroll, type chips on one line, tiles three across.
- #865: with the library expanded, the song art fades to the next song's art on a skip.
- #867, #882: desktop filter pills (Playlists, Artists, ...) keep every word inside their pill, Playlists tab active or not.
- #883: "Library" starts at the same left edge as the lists below it.
- #863: opening a big library does not freeze the app; thumbs fill in a few at a time, on-screen first.
- #866: no song count, length or last-played on library thumbs (on main).
- #843, #842, #840: Home top-song artist spacing, top-artist names centered, hover not clipped (on main).
- #841: Songs/Artists/Albums/Moods chips only; Podcasts, radio and YouTube chips are separate work (stays open).
- #839: Add to playlist list A to Z, Liked Songs first (on main).
- #875: Home "Recently played" shows songs, newest first.
- #836: no trailer is matched as a song (worker, on main).
- #827: double-click a thumb plays it; a single click still opens it; a double-click on a button inside a thumb does nothing extra.
- #826, #824, #822: Cmd/Ctrl-click plays next; queue slides to Now with played songs above; unhearting keeps the song in the queue (on main).
- #848: Top artists show the artist's photo (on main).
- #884: no Unliked card until a song is thumbed down; it appears with the count after.
- #880: a pasted playlist link prompts "Add playlist".
