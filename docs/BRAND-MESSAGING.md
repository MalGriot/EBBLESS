# EBBLESS brand messaging and positioning

One source of truth for what EBBLESS says about itself. Written 2026-12-12 for backlog `brand-messaging-892` (Geethub #892).
Status: owner answers to section 11 applied 2026-12-18. Nothing here is wired into the content engine yet (see section 10).

How to read the tags:
- **[repo]** comes from a file already in this repo (README, `brand/BRAND.md`, `welcome/index.html`, `privacy.html`, `docs/`).
- **[owner]** comes from the owner's own words: the mission statement, or the brief in issue #892.
- **[question]** could not be sourced. Do not use it in public copy until the owner answers.

Nothing here states unapproved facts about MAL GRIOT. The professional name is MAL GRIOT; the only biography lines are the options in section 13, for the owner to pick.

## 1. Mission and core line

**Mission [owner, README]:** EBBLESS exists to make listening feel like listening again. We bring your music together, keep it moving,
and make discovery feel effortless. Simple but layered. Music, visuals, nostalgia, curiosity, and the freedom to wander.
We believe music should be something you flow through, not something trying to own you.

**Core line [owner, kept as brand line and campaign sign-off; no longer the welcome page headline, see section 5]:** Music deserves your attention. Not your attention span.

Check every feature and every line of copy against the mission. Anything that adds friction, forces an account, feels like an ad, or
tries to trap attention is off brand.

## 2. What EBBLESS is

**Positioning [owner, #892]:** one listening and discovery player that brings YouTube and SoundCloud together, so you can find more
versions of the music you love: official releases, remixes, bootlegs, live recordings, slowed and reverb edits, alternate versions,
independent music, and demos where they are legitimately available.

**What the product does today [repo]:** you paste a link or type a search. It plays playlists, albums, songs, artist pages and podcast
shows from Spotify, Apple Music, YouTube and SoundCloud links. Songs play through YouTube, so a version can differ from the one you
know (welcome page). It has one queue, background playback, audio controls, fLUX visuals, and discovery that picks up when the queue ends.
Artist search with SoundCloud, Live and Remixes tabs is `unified-search-891`, and a remix list is `remix-mode-890`. Both show `merged` in
`IMPROVEMENTS.md` on 2026-12-12. Merged is not deployed: confirm with the manager that they are live before putting them in copy.

**Before using a feature in copy, check its status in `IMPROVEMENTS.md`.** Planned is not shipped. Downloads for horizonnn are planned,
not shipped, so never promise them.

## 3. Differentiators and the claim each one can carry

| Differentiator | What we can say | What we must not say |
|---|---|---|
| One player across sources [repo] | All your sources, one player. One queue. | That every song or version exists on it. Availability depends on YouTube and SoundCloud. |
| Alternate versions [owner, repo] | Find remixes, live recordings and edits next to the official song. | That bootlegs or demos are cleared to share. We do not own or license any of it. |
| Background playback, audio controls [repo] | Say what each control does, once, plainly. | Anything about a feature that has not shipped on that platform. |
| No account needed [repo, privacy.html] | No account needed. Just press play. | "No sign-up ever". Google sign-in is optional and exists for cloud sync. |
| No advertising from EBBLESS [repo, privacy.html] | EBBLESS has no ads of its own and no tracking pixels. | "Ad-free", "no ads", "ads blocked". YouTube serves ads inside its own player. EBBLESS tries to route around them (`docs/YT-ADS-STATE-OF-PLAY.md`) and cannot promise it. |
| Lightweight, privacy-conscious [repo] | No third-party analytics code. Beta testers who chose to join are counted, everyone else is not. | "We collect nothing". Read `privacy.html` first and quote it. |
| Direct installation [owner] | See section 6. | That it bypasses any YouTube or SoundCloud rule. |

## 4. Audiences

Order and weighting come from the owner's brief in #892.

1. **Primary:** music diggers, DJs, collectors, remix hunters, and technically curious listeners who want more control.
2. **Secondary:** everyday listeners who want a more flexible, more enjoyable way to listen.
3. **Long term:** anyone who thinks listening should be about the music, not the platform.

Marketing weighting [owner]: 80% listener acquisition and retention, 20% business narrative. **The business narrative is PARKED** [owner,
2026-12-18]: do not write it until the owner supplies real facts (traction, retention, consent wording).

## 5. Messaging

### Hero [owner-approved 2026-12-18, live on the welcome page]
All your music, including the versions you can't find anywhere else, brought together in one place. Listen your way.

Supporting line: YouTube, SoundCloud, underground edits, live sets, remixes and everything in between. One queue. Your rules.

**Always pair with the honest limit** (the welcome page does): "Songs play through YouTube and SoundCloud, so what you find depends on
what is there." "All your music" and "everything in between" read as a promise of full coverage, so the limit line stays next to them.
The old headline ("Music deserves your attention. Not your attention span.") moves to a brand line and campaign sign-off.

### Campaign taglines [owner, proposed]
- **Preferred: Go beyond the version you know.**
- If it exists, there's a version of it. **[owner-approved 2026-12-18, "peaceful"]**
- Your music. Your rules. No gatekeepers. **[owner-approved 2026-12-18]**

Caution kept for "If it exists, there's a version of it": it is a playful line, never a fact. Do not use it where it could read as a
promise that a given song is available. "No gatekeepers" stays about listener freedom, never about the platforms we play from.

### Landing page feature lines [owner, proposed, not final UI copy]
1. One queue. Every rabbit hole.
2. Every song has another side.
3. Your music. Your rules.
4. Less baggage. More music.

### Tier rule [owner, 2026-12-18]
Never say or imply "everything is open" or "everything is free". Features outside a user's plan tier stay hidden until an upgrade funnel
exists that offers the upgrade when they try a feature outside their tier. Until then, copy names only what the free plan does.
Backlog: `upgrade-funnel-tier-gated-features` (draft, not built).

### Brand campaign text [owner]
GO BEYOND THE VERSION YOU KNOW. Your music has more to offer. Official releases. Underground remixes. Live recordings. Lost edits.
All flowing together. EBBLESS. Music deserves your attention. Not your attention span.

### Older lines in the repo
`brand/BRAND.md` taglines ("Music without the ebb.", "Keep listening.") and the descriptor "a continuous player for your playlists" are
from when EBBLESS only played Spotify playlists. They stay as optional secondary lines. Name story to keep [repo]: EBBLESS means
without ebb. The one-liner "EBBLESS plays your playlist straight through, without the gaps" is still true and still usable.

## 6. Distribution

[owner] EBBLESS is distributed directly, by installing it yourself, instead of through an app store. Say it positively: direct install,
more control, faster development, a community-first approach. Sideloading is a supporting point, not the identity of the product.

Never call sideloading illegal, unsafe or sketchy. Never imply it removes YouTube or SoundCloud restrictions, copyright duties, API
terms or third-party ads. Play Store listing for the native Android app is skipped [repo memory, `docs/ANDROID-PLAY-STORE.md`].
The Mac and web paths are not "sideloading" in the same sense, so say "install directly" or "open it in your browser" per platform.

**Install wording [owner, 2026-12-18]:** platform-specific, short, not technical. Android: "Install the app (sideload)". Mac and PC:
"Download for Mac / Windows". One "How to install" link or fold-out. Applied in `welcome/index.html` and `welcome/download.js`.

Platforms in scope [repo]: Android, Mac, PC, and the web app. iPhone and iOS are out of scope. Do not market to iPhone users.

## 7. Voice

Keep the existing voice. `brand/BRAND.md` section 8 is binding on tone: short declarative sentences, exact about limits, no spin.
[owner, #892] adds the personality: independent, curious, playful, culturally aware, slightly rebellious, music-obsessed, technically
capable without sounding technical, human, never corporate. Social captions follow `EBBLESS-CONTENT/docs/VOICE.md` (hosted, people
first, one clear ask), and that file defers to this one on claims.

Formatting rules for every channel:
- Say "songs", never "tracks". Applies to captions, release notes and the app.
- No en dashes. Avoid em dashes. Use commas, periods, colons or parentheses.
- No "Hey" or "Hello" in anything written for MAL GRIOT. "Peace" or "Peace and love" fits.
- Banned words: seamless, revolutionary, next-generation, ecosystem, unlock, journey, experience the future of.
- Do not personify the product ("EBBLESS loves music"). Speak as the people building it.
- Not every post needs to mention a feature. The personality should be recognisable without constant advertising.
- Plan names as shown: discover (free), flowwww, deeeep, horizonnn. Use the names from `PLAN_NAMES` in `index.html`.

## 8. Claims that must never appear

Carried from `brand/BRAND.md` section 9 and issue #892 section 7.

- EBBLESS blocks, skips, detects or removes ads. (It tries to route around them. Say "tries".)
- Every song or version is available.
- EBBLESS owns, licenses or hosts YouTube or SoundCloud content.
- Every bootleg, demo or unofficial recording can be legally shared.
- Zero customer acquisition cost, retention numbers, traction, or network effects, stated as fact.
- Listening data is collected or used to profile people. (The shared tag pool is anonymous, see `privacy.html`. Quote that, not more.)
- Any link to, endorsement by, or replacement of Spotify, YouTube or SoundCloud. Not an ad blocker, downloader or converter.
- A feature that is planned but not shipped.

## 9. Conflicts found in the repo, and how this file settles them

| Where | Says | Resolution |
|---|---|---|
| `brand/BRAND.md` section 1 | EBBLESS "takes a Spotify playlist" and matches to YouTube | Out of date. EBBLESS now plays links from four sources plus search. This file wins on positioning. |
| `brand/BRAND.md` sections 10 and 11 | Uses "track" everywhere | Owner rule: always "songs". Update BRAND.md in a later pass. |
| README mission | "No ads" | Keep the mission wording as the owner's, but in outward copy use "no ads from EBBLESS", because YouTube ads can still appear. |
| `welcome/index.html` | "Everything in the player is open." | Untrue with plan tiers. Replaced 2026-12-18 with "Press play, search and queue songs with no account and no fee." See the tier rule in section 5. |
| `brand/BRAND.md` section 12 | No stock imagery of headphones, DJs, concerts | Unchanged. Visual identity is not touched by #892. |
| #892 "No advertising inserted by EBBLESS" | | Matches `privacy.html`. Adopted. |
| #892 "Direct installation outside app stores" | | New. Added in section 6. Old copy never mentioned distribution. |

Historical decisions in the old docs are kept, not deleted.

## 10. How the content engine should use this (not built)

The content engine lives in a separate repo (`EBBLESS-CONTENT`), where captions already follow `docs/VOICE.md`. This file is the new
claims source. Not yet done, and it is a separate lane because it changes the engine:
1. Point `VOICE.md` and the caption linter at section 8 here (add the banned claims to `src/captions/lint.mjs`).
2. Split what the engine reads into: evergreen messaging (sections 1 and 5), product facts (section 3, checked against shipped features), temporary campaigns, topical content, and the business narrative kept apart.
3. Read this file from the sibling checkout at generation time so a change here flows through with no copy-paste and no model calls.
Until then, the engine's captions do not use the new hero or taglines.

## 11. Owner decisions (answered 2026-12-18)

1. **Hero:** switched to the new hero, paired with the honest limit. Owner-approved. Done on the welcome page.
2. **"If it exists, there's a version of it" and "No gatekeepers":** approved ("peaceful"). First stays a playful line, not a fact.
3. **"Everything in the player is open":** untrue. Replaced. Tier rule recorded in section 5. Funnel is draft backlog `upgrade-funnel-tier-gated-features`.
4. **Business narrative:** PARKED until the owner supplies real facts (traction, retention, consent wording). Not written.
5. **Privacy audit:** done, see `docs/PRIVACY-AUDIT-2026-12.md`. `privacy.html` is unchanged; edits are proposed in the audit. Any
   "consented taste signals" copy stays unused until the owner has decided the audit's open items and `privacy.html` is updated.
6. **Biography:** options in section 13, owner to pick.
7. **Facebook voice split:** recorded in section 14.
8. **Install wording:** applied, see section 6.

## 12. Changing messaging later

Edit this file only. Change a line, mark its tag, and date the change at the top. Then update `welcome/index.html` or captions to match,
never the reverse. Anything new that makes a claim needs a source tag and a row in section 3 or 8.

## 13. "About MAL GRIOT" one-line options (owner to pick, nothing else is approved)

Built only from the owner's workspace description. No dates, places of performance, credits, awards or numbers.
1. MAL GRIOT is a Queens-born vocalist, spoken-word artist, live host and voice actor based in India, and the person who built EBBLESS.
2. Vocalist, spoken-word artist and MC from Queens, New York, now based in India. Builds EBBLESS.
3. MAL GRIOT: voice, words and live hosting from Queens to India, with a hand in creative technology.

Option 1 says "built EBBLESS", which the repo supports. Drop that clause where the profile is not about the app.

## 14. Voice split: the Facebook Page and the personal profile [owner, 2026-12-18]

The Page is the commercial brand voice. The personal profile (MAL GRIOT) is the first power user. The profile cannot be renamed to ebbless.

**EBBLESS Page (the brand):**
- Signs as the EBBLESS crew ("we"), never as MAL GRIOT.
- Follows sections 7 and 8: claims only from this file, nothing about unshipped features, no personifying the product.
- Carries announcements, releases, install links, plan information and support replies.
- Never shares testimonials as if from a stranger. Reposts of MAL GRIOT's posts are labeled as his.

**MAL GRIOT profile (the first power user):**
- Speaks in first person as a listener who uses EBBLESS: the testimonial, the talking head, the dig through remixes and live sets.
- Says what he found and how he uses it. Does not speak as the product, does not announce plans or pricing, and does not make claims section 8 forbids.
- Names that he builds it where the post is about the app, so the relationship is never hidden.
- Peace and love sign-offs fit here. No "Hey" or "Hello".

The separate `EBBLESS-CONTENT` repo is not touched by this change; point it at these rules in the engine lane (section 10).
