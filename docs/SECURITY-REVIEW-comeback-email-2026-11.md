# Security review: come-back email sender (T-0013, 2026-11-23)

Change: `tools/beta-sheet.gs` (come-back newsletter section, menu items, two new Testers
columns, `do_not_email` check in the two automatic emails), `newsletter/2026-11/` images,
`scripts/test-comeback-email.js`. Checklist: `docs/SECURITY-REVIEW.md`, plus the workspace
rules in `../CLAUDE.md`. Result: no open findings. Never run in Apps Script (see the last section).

| Check | Result |
| --- | --- |
| Secrets in code or logs | None added. The test address comes from the Settings tab or the account running the script, never the repo. The log holds tester numbers and counts only (test asserts no `@` in the log). |
| Input validation | Tester numbers parsed to positive whole numbers, de-duplicated, capped at 25 per run. Emails checked with a strict pattern and 254 characters before sending. First name: first word, control characters stripped, 40 characters. |
| Escaping in HTML | First name, link and image URLs go through `comebackEsc_` (& < > " '). Everything else in the HTML is fixed copy. Tests: `<img onerror>`, `"><script>`, quotes in the name and link. |
| No eval or document.write | None. |
| Authorization | Not a web route. It only runs from the Sheet menu by someone who can open the Sheet. No new doPost action, nothing reachable from the worker or the admin page. |
| Tester link | Built by the existing `accessLink_` (token through `encodeURIComponent`). The token in the link is the same as the reminder emails; the email goes only to the address on that tester's row. |
| Idempotence | Stamp `comeback_sent` written under `withLock_` per tester, right after a successful send; re-checked inside the lock; stamped testers skipped. Failed sends not stamped. Sent-but-not-stamped is reported loudly. Tests cover a second run and a failed send. |
| Abuse and cost | 25-per-run cap, 2 s gap, quota check with 30 spare. No anonymous entry point. |
| Real send guard | Dry run is the default; the real path needs the separate menu item and the typed word SEND; there is no editor function that sends for real without that prompt. |
| Opt-out | `do_not_email` (new column) skips the tester here and in the automatic reminder and feedback emails. Honoring replies is by hand. |
| Errors | Send errors are never put in the log or the answer; only the tester number is. (`sendMail_` returns the error text; it is discarded here.) |
| Dependencies | None added. |
| Privacy | Same audience and sender as the existing beta emails. Images are public files on the existing Pages site. No new personal data stored beyond a send stamp. |
| Dashes and voice | No en or em dashes (test). "Peace", never "Hey". Approved copy unchanged; the only new text is the B preheader, built from card headings (see the runbook note below). |

Notes
- The B version's hidden inbox preview line is new text, because the approved preheader mentions the Start here tile, which B testers don't see: "Say a vibe, get the music. Hear the world, place by place. Your tester spot is still yours."
- `scripts/check-security.js` passes with no new baseline entries.

Not verified: it has never run in Apps Script. The tests use a fake Sheet and fake mail
services, so real Apps Script behavior (permission prompt, alias sending, quota number) is
only confirmed by the CEO's dry run.
