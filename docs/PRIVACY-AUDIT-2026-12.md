# Privacy audit, December 2026

Audit of what EBBLESS collects, stores and sends about listening and taste, checked against `privacy.html` (last updated 2026-11-10).
Done 2026-12-18 for backlog `brand-messaging-892`. `privacy.html` is NOT changed here. Proposed edits are in section 5.

**Standard [owner]:** other apps are spooky and ask people to accept violations with a smile. EBBLESS states its limits plainly and can smile
because it keeps them. No filler like "we value your privacy". Every line below is a fact, a gap, or a decision.

**How this was checked:** read `privacy.html` in full, then the code: `index.html` (every `fetch(BACKEND + ...)`, the beta analytics block,
`personalizeOn()` gating, profile sync keys, now-playing), and `worker/src/` (`index.js` routes, `beta.js`, `waves.js`, `nowplaying.js`,
`patreon.js`, `codes.js`, `session.js`). Not verified: the Apps Script (`tools/beta-sheet.gs`) as deployed, what Cloudflare retains,
the Android and desktop wrappers (`android/`, `desktop/`), and every call site of `/similar`, `/tags` and `/metrics` (see 3.1).

## 1. What privacy.html says and the code confirms

- No ad code, no third-party analytics SDK, no tracking pixels. Confirmed: no analytics scripts in any page. Only Google sign-in, jsDelivr
  and cdnjs libraries load, and the map tiles come from openfreemap (see 2.3).
- Beta usage counts go only for people holding a tester token, never on localhost, counts only (`index.html` BETA ANALYTICS block,
  worker `/beta/activity`, keys: sessions, listenSec, songs, playlists, imports, play funnel counts, feature names). Confirmed.
- Taste learning runs on the device and stops when "Personalized listening" is off (`personalizeOn()` gates recording, graph scoring,
  pool signals, pool reads). Confirmed at the call sites listed in the code (`recordPlay`, `postPoolSignal`, `fetchPoolAffinity`, graph scoring).
- Shared tag pool sends up to 8 tags and a weight only, no ids (`postPoolSignal` and worker `handlePoolSignal`), stored as pair counters.
  Confirmed. It is throttled per IP.
- Taste data, genre links, play history, recent-plays seeds and the wrong-song log are not synced (`index.html` sync comment, `PROFILE_SETTING_KEYS`).
- Login session stored as a hash, 90-day expiry (`worker/src/session.js`). Cloud profile holds the email next to the library (`handleProfileSync`).

## 2. What privacy.html fails to say, or says too weakly

### 2.1 Things the app stores or sends that the policy never names
| What | Where | Detail | Risk |
|---|---|---|---|
| Shared waveforms | `worker/src/waves.js`, POST `/waves`, PROFILES KV `wave:v1:<videoId>` | Signed-in users post a song's 64 loudness peaks, keyed by YouTube video id. First post wins. The poster's identity is checked but not stored. | Low. Not personal data, but "stored on our server" is a claim the policy should include. |
| Patreon link | `worker/src/patreon.js` | Patreon id mapped to your Google account id, and a sealed Patreon token, plus your plan (`ent:<sub>`). | Medium. Billing-adjacent data, not mentioned at all. |
| Access codes | `worker/src/codes.js` | A redeemed code stores your Google account id in the code's `used` list, and your plan. | Low to medium. Not mentioned. |
| Tester report details | `/tester-report` | Stores user agent, viewport, view, app version, the current song, the optional name and contact you type, and for the "Ads playing?" button the video id and recent ad-detection log. Linked to your tester number if you are a tester. | Medium. Policy says "technical details", which undersells the ad log and the song. |
| Wrong-song reports | `/report` | Sent with the whole local report entry (`detail`), including song, matched video, channel. Sent when you tap the report button. | Low. Policy covers it loosely. |
| Owner "On air" broadcast | `/nowplaying` | Only the owner's own signed-in app posts the song they are playing. Public to everyone. | Low. It is the owner's own listening, but the policy's "now playing" line is about handoff and could confuse. |
| Cloudflare rate-limit keys | `overIpLimit` and friends | IP address used as a cache key for a short window. Policy mentions this for pictures only. | Low. |
| Map tiles | `openfreemap` style URL (Browse by region) | Your IP and the map area you view go to openfreemap, and the station list comes from Radio Browser. Neither is in the "Other services" table. | Low, but it is an undeclared third party. |

### 2.2 Overstated or ambiguous
1. **"Not synced and never stored by us: ... play history ..." and "Turning it off does not stop ... the listening recap log."** True, but the
   recap log (`ebbless:playLog`) IS synced to the cloud profile when you sign in, and the Personalized listening switch does not stop it.
   A reader can finish section 5 believing the switch stops every listening record. It stops taste learning only. The recap log is per
   song, playlist, podcast and feature, with time and days listened. This is the biggest gap against the owner's standard.
2. **Beta usage counts have no off switch.** The policy says so honestly ("not good enough"). The code has `ebblessStats.off()` as a console
   command only. The beta is voluntary, but anyone with a tester token is counted from the first minute.
3. **"Only people who chose to join the beta community ... have their usage counted."** Accurate, but section 1 of the doc and welcome copy
   must not say "we never track you". Say what is counted and for whom.
4. **Song and artist names are sent to our server for lookups** (`/similar`, `/tags`, `/metrics`, `/lyrics`, `/artistinfo`), then on to
   Last.fm, MusicBrainz and others. The policy says this for genre tags and in the services table, but not that Discover's seed songs,
   which come from your recent plays, are sent in batches of up to 12 (`fetchTrackMetrics`). With the switch off, the seed history is
   empty (`listenSeedHistory`), so Discover seeds stop. Other call sites (artist pages, song menu) send the song you opened, regardless of the switch.
   That is normal lookup behavior, but the policy should say the switch does not stop lookups of songs you open.
5. **"No account ID, device ID or song name is sent with" pool signals** is true. The IP reaches the worker like any request, and the
   rate-limit cache holds it briefly. Say so once.
6. **Tag pool "cannot be deleted individually"** is true and the policy says it. Good. Keep it.
7. **Cloudflare retention is "not verified".** Honest. It remains an open item.
8. **Operator identity.** Section 1 says legal name, address and country are missing. Not a code problem; the owner must supply them or
   the policy stays incomplete for a public release.

### 2.3 Collection that is fine but should be named plainly
Google sign-in sends the account id and email; sessions hash; Last.fm usernames; Spotify tokens kept on the device. All covered.

## 3. Risky or ambiguous collection (decisions for the owner)

1. **Recap log sync (2.2 item 1).** Either (a) keep syncing it and say so in the Settings switch text and the policy, or (b) stop syncing it
   when Personalized listening is off, or (c) stop syncing it at all unless you are a tester (it exists for the tester recap). Option (c) fits
   "other apps are spooky" best, and costs nothing for non-testers. Needs an app change, not a copy change.
2. **Beta counts switch.** Add a visible "Share usage counts with the beta team" switch in Settings, on for testers, off for everyone else.
3. **Tester reports and the ad log.** The ad log and song go along with a tester report. Either name them in the report dialog ("this
   includes the song and recent ad checks") or drop the log from reports that are not the "Ads playing?" button.
4. **Patreon and access codes.** Add them to the policy (section 4 table) and the retention note: the link is removed when you disconnect
   (`patreon.js` deletes `patid:` on disconnect). `worker/src/profile-delete.js` does not reference the Patreon link, plan record, access-code use or session keys, so Delete cloud data appears to leave them. Confirm by reading it in full before wording the policy.
5. **Open items already in the policy.** Legal operator name, address, age gate, whether YouTube and Spotify terms need specific consent
   text. These stay with the owner and a lawyer.

## 4. "Consented taste signals" copy

Not used anywhere. Do not use it until the owner has decided items 1 to 3 above and `privacy.html` is updated. Today's honest description is:
"EBBLESS learns your taste on your device. It stops when you turn Personalized listening off. A short list of genre tags, with no name and
no account, can go to a shared pool." Nothing stronger is accurate.

## 5. Proposed wording (plain, not yet applied to privacy.html)

**Short version, replace bullet 2 and 3:**
> EBBLESS learns your taste on your device from what you play, finish, skip and like. Switch it off in Settings under Privacy & data and it stops. Turning it off does not stop the listening recap (what you played and for how long), which is kept to run the tester recap, and which syncs to your account if you sign in.
> There are no ads of our own, no tracking pixels and no third-party analytics. If you joined the beta community as a tester, we count your sessions, listening time and the features you use. We do not count anyone else.

**Add to section 4 table:**
> Plan and Patreon link | If you connect Patreon or redeem a code | Your Google account ID, your plan, and a sealed Patreon token. Removed when you disconnect.
> Song loudness shapes | If you are signed in and play a song | 64 loudness numbers for that song, keyed by video, with nothing about you. Shared with everyone who plays that song.

**Add to section 5, after the switch description:**
> The switch does not stop lookups of songs you open (lyrics, artist info, genre tags). Those send the song and artist name to our server, which asks other services.

**Add to section 6:**
> Your IP address reaches our server with every request. We use it for short rate limits (minutes), not to build a profile of you.

**Add to the services table:**
> OpenFreeMap, Radio Browser | The map and station list in Browse by region. They see your IP and the area you view.

**Tester reports, section 3:**
> A report includes your device details and the song that was playing. The "Ads playing?" button also sends the app's recent ad checks and the video id.

## 6. What the owner must decide

1. Recap log sync: keep and disclose, tie to the switch, or tester-only (3.1). Recommended: tester-only.
2. A visible off switch for beta usage counts (3.2).
3. Whether tester reports keep the ad log by default (3.3).
4. Who the operator is on the policy (legal name, address, country, privacy email).
5. Approve the wording in section 5 so it can go into `privacy.html` and the in-app Settings text in the same change, as the policy's own section 10 requires.

No code was changed in this audit. Items 1 to 3 would be app changes and should become their own backlog entries once decided.

## 7. Owner decisions and what is done (2026-12-18, release 599)

| # | Decision | Status |
|---|---|---|
| 1 | Learning from listening patterns for vibe curation stays (essential). The Personalized listening switch turns the recap log OFF: not recorded, not synced, not uploaded, and no taste collection. On = unchanged. | Done. Switch text and policy say it. Existing cloud copy of the log stays until Delete cloud data. |
| 2 | One Incognito switch (Settings > Privacy & data, off by default) stops all tracking. | Done. Stops beta usage counts (pending counts dropped), recap log and its sync, taste learning, tag pool (send and read), shared song shapes, podcast ad marks. Playback, search, lyrics, artist info, sign-in and library sync are untouched. |
| 3 | Say exactly what a tester report sends. | Done in privacy.html section 3. |
| 4 | Mention Patreon link, access codes, shared waveforms and plan record briefly, without implementation detail. Delete cloud data must cover them. | Done. Worker profile delete now removes the Patreon link, plan record and the account's id in code records, with tests. Worker deploy is NOT done. |
| 5 | Declare all third parties. | Done in the services table (OpenFreeMap, Radio Browser, Open-Meteo, Photon, Nominatim, Audius, Google Cast, Patreon, Sheets and Apps Script, cdnjs, and the rest). |
| 6 | Operator identity. | Placeholders for legal name, contact email and country (India, to confirm). The owner must fill them. Cloudflare retention is marked to confirm. |

Not done and still open: lookups of songs you open still send the song and artist (stated in the policy); song loudness shapes and the tag pool cannot be removed per person; the age gate and legal review flags remain; no data export button; the backlog entry `my-data-and-averages-page` is drafted, not built.
