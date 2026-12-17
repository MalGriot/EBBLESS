# Playback feel (lane `playback-feel`), 2026-11

Backlog entries: `art-fade-and-color` (#853, #837, #845, #899), `prev-song-delay` (#846), `desktop-mouse-freeze-887` (#887).
App only (`index.html`). No `sw.js` or WHATS_NEW bump in this lane.

## Acceptance criteria (what a person sees)

### art-fade-and-color (#853, #837, #899; #845 closed in release 568)
1. Press Next while a song plays: the player art dissolves from the old cover into the new one (no hard cut), on every skip.
2. Press Next twice quickly (under half a second apart): the art still dissolves into the last song's cover; the visible cover is never swapped in place.
3. Same for Previous, for a song picked from the queue, and with the record or cassette art style (the label dissolves too).
4. On desktop, the background (blurred art behind everything) and the accent color (play button, seek bar, highlights) blend into the new song's colors over about half a second, never snap.
5. The fades animate only opacity/transform (GPU budget) and add no `[gpu-watchdog]` warnings.

### prev-song-delay (#846)
1. Previous (pressed within 3 s of a song starting, or twice) starts the previous song from 0:00.
2. The previous song is heard within about 2 s when it was just played (warm), and the old song never keeps playing at full volume for long while it loads (cold): it starts fading out right away.
3. The clock reads 0:00 until the previous song really sounds, then counts up with no jump.

### desktop-mouse-freeze-887 (#887)
1. On desktop, moving the mouse during normal playback shows no visible pointer stalls (no main-thread task over ~100 ms that the app causes while idle-playing).
2. The cause is named with a measurement (CPU profile), not guessed.

## Status: BUILT 2026-12-17 (see IMPROVEMENTS.md notes); original pause notes below

Done: art swapper fix + label fades, keepAsPrev after forward skip + early fade-out on cold Previous, real cursor shown during song changes and after late pointer events, fLUX repeat variety (#909). #910 not reproduced. Colors (#899) already fade.

Nothing in `index.html` is changed yet. Findings so far, all measured on localhost in headless Chromium (the app pane was hidden, which throttles animations, so headless was used instead):

- **Art, warm single Next: already fades.** Sampled every 100 ms: art crossfades over ~1 s, accent (`--player-accent`, `--clock-accent`) fades over ~0.5 s, ambient background layers fade over ~0.8 s.
- **Art, double Next 150 ms apart: SNAPS (bug found).** The visible art element stayed at opacity 1.00 the whole time while its picture was replaced. Cause: `makeArtSwapper()` (index.html ~line 14930) flips its `active` side on every call, before the new image has loaded. A second skip before the first image loads points the swap at the element that is still showing, so its `src` changes in place. Fix planned: only flip `active` in the `onload`, and retarget the still-loading element on a repeat skip.
- **Record/cassette label: snaps on non-faded track changes.** `reflectCurrentTrackUI()` calls `swapAltArt()` (instant) when it is not a skip crossfade; planned: use `crossfadeAltArt(t, 500)` there and pass `skipLabelArt: true` to `cassetteUpdateTrack`.
- **Colors (#899):** the fade machinery (`@property` + `html` transition) works in headless. Not yet reproduced as a snap; suspicion is that on a busy main thread the `@property` color transitions (main-thread, whole-document restyle) step instead of fading. Not confirmed.
- **Previous (#846):** release 568 already cut the cold wait to 8 s (`SKIP_WAIT_MAX_MS`) and seeks the incoming song to 0:00. Remaining gaps found by reading code: (a) `startSkipCrossfade()` ends with `resetDeck(old)` instead of `keepAsPrev(old)`, so right after a manual Next the previous song is cold for ~6 s (until `schedulePrevWarm`); (b) while a cold song loads, the old song is held at full volume until the new one sounds (up to 8 s), which is the "fades out, but not soon enough" part. Planned: keep the outgoing deck warm as prev on a forward skip, and start fading the old song out right away on a cold Previous.
- **Pointer freeze (#887):** CPU profile (Playwright + DevTools Profiler, 84 s: mouse moving, 3 Nexts, 1 Previous) saved by the script below. Clockwork 300-400 ms long tasks every 4 s are the **dev-only localhost GPU watchdog** (`scan()`, last `<script>` in index.html: `getAnimations` + `getComputedStyle` up the tree + `querySelectorAll('body *')`). It does not run in production, but it makes localhost freeze checks useless; it should be made cheaper or skipped while measuring. Excluding it, the app's own busy stretches during skips were 0.5-3.7 s total per skip, mostly YouTube iframe API work (`getPlayerSize`, base.js), `crossfadeAltArt`, `updatePlayerAccentColor` (canvas color sampling), `cassetteApplyRotation`, `getBoundingClientRect`. The custom cursor (#484) is drawn on the main thread, so any of these stalls freezes the visible pointer while the native cursor is hidden. Root cause not yet pinned to one function.

## Paused, next steps
Done: acceptance criteria above; the double-skip art snap reproduced with its cause; Previous gaps found in code; a profiling harness and first profile.
Left:
1. Art: fix `makeArtSwapper` (flip on load, retarget pending), fade record/cassette labels in `reflectCurrentTrackUI`. Re-run the double-skip sampler (expect a dissolve).
2. Colors: reproduce #899 on a real desktop Chrome (visible window), check frame times during an accent fade.
3. Previous: `keepAsPrev(old)` at the end of a forward skip crossfade; fade the old song out at once on a cold Previous; time it (clock count-up after press).
4. Pointer: re-profile with the watchdog off (or throttled), then fix the biggest app stall during skips; consider showing the native cursor while the main thread is busy.
5. Tests where a harness exists, independent QA subagent, `scripts/check.sh`, fill this doc.

Tools used (scratch, not committed): `/tmp/claude-501/pf/prof.cjs` (load the test playlist, mouse + skips under the Profiler), `ana.cjs` (self time and busy segments), `samp.js` (art opacity and accent sampler around a skip).
