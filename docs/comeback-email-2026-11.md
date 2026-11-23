# Come-back email, November 2026: runbook

Sends "EBBLESS has changed a lot since October" to a small chosen batch of beta
testers, one email each, from the beta address. Built for HQ task T-0013. The code is
in `tools/beta-sheet.gs` (section "come-back newsletter"). It has never run in Apps
Script yet: the dry run below is how you find out. Security result:
`docs/SECURITY-REVIEW-comeback-email-2026-11.md`.

## Two versions, picked for you

The sender reads `songs_played` from the Analytics tab for each tester number.

- **A** (`songs_played` is 0): opening "You opened EBBLESS in October but never got as far as a song...", plus the "One tap to your first song" Start here card.
- **B** (1 or more): opening "You tested EBBLESS back in October...", no Start here card (it would be wrong for them).
- No Analytics row for a tester: skipped (`no_analytics`). It never guesses.

Subject for both: `EBBLESS has changed a lot since October`. Each email has the tester's
own first name and their own link (same link as the reminder emails).

## Before anything real: the images must be live

The email loads its four pictures from
`https://malgriot.github.io/EBBLESS/newsletter/2026-11/` (`hero-enter.jpg`,
`start-here.jpg`, `vibe-window.jpg`, `radio-map.jpg`). They are committed in this repo
but **pushing them is a CEO step**. Until they are pushed and GitHub Pages has
published, a real send would go out with broken pictures. Check by opening one of those
URLs in a browser. The dry run emails show the pictures too, so they are also the test.

## 1. Paste the script

1. Open the beta Sheet, Extensions > Apps Script.
2. Replace the whole contents of the script file with the new `tools/beta-sheet.gs`. Save.
3. Reload the Sheet. A new pair of items appears in the **EBBLESS Beta** menu:
   "Come-back email: dry run (tests to me only)" and "Come-back email: SEND real batch...".
4. The first time you use it Google asks to approve permissions (mail, spreadsheet). Approve.
5. The web app deployment does not need a new version for this: the menu runs the saved code.
   (The hourly reminder and feedback emails also pick the new code up on their own. The only
   change to them is that a tester marked `do_not_email` is now skipped.)

Optional: add a row to the **Settings** tab, `comeback_test_email` in the setting column and
your own address in the value column. Without it, test emails go to the account running the
script. If that account is the beta address itself, set the row so the tests reach you.

## 2. Dry run (default, safe)

Menu > **Come-back email: dry run**. It asks for tester numbers (optional). Then:

- Two emails arrive at your test address: `[TEST] EBBLESS has changed a lot since October (version A)` and `(version B)`. Check the pictures, the first name ("Mal"), the buttons and the footer. The test links carry a fake token, so they open the app but do not unlock a tester.
- Nothing is written to the Testers or Analytics tab, ever, in a dry run.
- If you typed tester numbers, the answer lists, per number only, who would get A, who would get B, and who would be skipped and why.

### Reading the log and the answer

Numbers and counts only, no addresses. Skip reasons:

| reason | meaning |
| --- | --- |
| `not_found` | no such tester number |
| `duplicate_number` | two Testers rows share the number: fix the sheet |
| `inactive` | tester_status is Inactive |
| `excluded` | exclude_from_analytics is ticked |
| `opted_out` | do_not_email is set |
| `already_sent` | comeback_sent already has a stamp |
| `no_token` | no access token |
| `bad_email` | email is empty or not an email |
| `no_analytics` | no Analytics row, so A or B can't be chosen |

The full log is in Apps Script: Executions, or View > Logs.

## 3. The first real batch: six testers

Read from the Analytics tab on 2026-11-23 (numbers only, no emails read). All six have
been quiet 7 or more days:

- **Version A (never played):** 31, 14, 29 (each opened the app two or three times but played nothing).
- **Version B (has played):** 2, 10, 8 (12, 18 and 22 songs played in October).
- Spares if the dry run shows a skip: A: 27, 32. B: 28, 15.

I could not see Testers-tab status, opt-out or email validity from Analytics, so the dry
run with `31, 14, 29, 2, 10, 8` is what confirms each of them can be emailed. Change the
numbers if you like.

1. Dry run with those six numbers. Check the plan says three A and three B and nobody skipped.
2. Make sure the images are live (above).
3. Menu > **Come-back email: SEND real batch...**, enter `31, 14, 29, 2, 10, 8`.
4. It shows who gets what and asks you to type `SEND` (capitals). Anything else cancels and sends nothing.
5. It sends one email at a time, about 2 seconds apart, and then shows: Sent, Failed, quota left.

The Testers tab gets a new column `comeback_sent` (added on the first real run) and
each sent tester gets `A 2026-11-24T...` or `B 2026-11-24T...`.

## Stop, double runs, failures

- **Stop:** close the prompt or type anything but `SEND` to cancel. A running batch is at most 25 testers and about a minute: to cut it short press Stop in the Apps Script editor Executions view. Anyone already sent stays stamped.
- **Run it twice:** safe. Stamped testers are skipped (`already_sent`). Stamping happens right after each successful send, under the script lock, so two runs at once cannot both send to the same person.
- **Failed send:** reported as `Failed, not stamped` by tester number. Run the real batch again with just those numbers.
- **SENT BUT NOT STAMPED** (rare: the email left but the sheet write failed): the log tells you the numbers. Type a stamp into `comeback_sent` for them by hand (`A` or `B` and the date) before any further run, or they would get a second email.

## Honoring "stop" replies

The footer promises that replying "stop" ends these emails. When someone replies stop:

1. On the Testers tab, in the `do_not_email` column of their row, type `yes` (or tick it).
2. That tester is skipped by this sender and also by the automatic reminder and feedback emails.

Nothing watches the inbox for you: check replies by hand before every batch. The column
appears after the first real run, or run **Set up / repair sheet** from the menu to add it now.

## Quotas

- Mail: Google lists 100 recipients per day for a consumer Gmail account, 1,500 for Google Workspace. The beta address is a consumer Gmail address, so 100. The automatic reminder and feedback emails share the same quota. The sender checks `MailApp.getRemainingDailyQuota()` and refuses to send unless it covers the batch plus 30 spare. The number left is in the answer and the log. These figures are from Google's quotas page as I know it, not checked live: the quota-left number in the log is the real one.
- Run time: Apps Script allows 6 minutes per run. The cap is 25 testers per run at 2 seconds apart, about a minute.
- A batch of six uses 6 of the day's mail quota, plus 2 for each dry run.

## Rollback: what the stamps mean

An email cannot be recalled once sent. What you can undo is the record:

- `comeback_sent` filled: this tester was sent version A or B at that time and will be skipped.
- To allow a resend to one tester (for example after a bounce you fixed), clear their `comeback_sent` cell, then send to just that number.
- To pull the feature: delete the two menu items from `onOpen`, or just don't run it. Nothing runs on a timer. The `comeback_sent` and `do_not_email` columns are harmless to leave.
