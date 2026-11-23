// EBBLESS beta - Google Apps Script bound to the beta Google Sheet.
//
// The Sheet is the source of truth for the beta:
//   Applicants   everyone who filled out the signup form (one row each)
//   Testers      only people you accepted; references applicant_id
//   Feedback     what active testers said (references tester_id)
//   Bug Reports  problems active testers reported (references tester_id)
//   Analytics    anonymous app usage, one row per tester (no names/emails,
//                no track or playlist names - counts and dates only)
//   Dashboard    counts, activity and 7-day return
//   Settings     next_round (number) and next_round_start (the date it opens)
//
// Day to day you never touch code: set an applicant's applicant_status to
// Accepted and this script creates their Tester row (next tester number,
// private token, access link) and emails the invite. Set a tester's
// tester_status to Inactive and their link stops working. A round-1 tester accepted
// on or after SHORT_ROUND1_FROM gets a 7-day window (emails at 24 hours and 7
// days); round 2+ testers, and round-1 testers accepted before that date, get 14
// days (emails at 24 hours, 7 days and 14 days). feedback_request_sent is the
// first email. The window runs from acceptance (me_ sends window_days, the
// worker works out the end; the app shows a recap when it's over).
//
// Rejoining needs feedback first: a Feedback row from that tester with
// source "feedback survey", "feedback page" or "in-app feedback" (the app's
// Send feedback), submitted since their current round started (window_start,
// else accepted_timestamp). Plain "in-app" rows (thumbs checks, the ads
// button, older rows) don't count. Then "Join the next beta" on that recap puts the tester's own
// Applicants row back to Pending (rejoin_requested stamped, note added) and
// stamps rejoin_requested on their Testers row. No new person, no new tester
// number: accept it like any signup and their Testers row gets window_start
// = the later of now and Settings next_round_start, round = next_round, and
// they're emailed. From
// window_start they get a fresh 2 weeks (and the feedback email again 7 days
// later, which sets the window like a new tester's). Same token, so their
// history is untouched.
//
// Auto rejoin (issue #663): by default the rejoin is accepted on the spot, so
// a tester who sends feedback and taps "Join the next beta" gets a fresh 2
// weeks starting now, again and again. Settings auto_rejoin = off stops it
// (rejoins queue as Pending for you to accept by hand, as described above).
//
// Testers.round is the beta round each tester is in (blank = 1, and setup
// fills blanks with 1). New acceptances get the current round: next_round
// once its start date has passed, else the one before it.
//
// The 50 cap counts
// Active testers only and closes public signups (they still land as Pending);
// you can accept past it by hand. Tester numbers are never reused.
//
// The worker (worker/src/beta.js) calls this as a web app with a shared
// secret: signup, status, me (token check), report, activity and rejoin, plus
// admin_list / admin_update for the owner-only admin page (beta/admin.html,
// worker/src/admin.js). Columns are found by
// header name, so you can add your own columns or reorder them freely
// (re-run setup afterwards so the Dashboard formulas follow).
//
// Setup (one time, signed in as the Gmail account emails should come from):
//   1. Create a blank Google Sheet. Extensions > Apps Script, replace Code.gs
//      with this file, save.
//   2. Reload the Sheet. Menu "EBBLESS Beta" > "Set up / repair sheet".
//      Authorize when asked. It creates the tabs, dropdowns, Dashboard and
//      the edit trigger, and shows the shared secret.
//   3. In Apps Script: Deploy > New deployment > type: Web app.
//        Execute as: Me    Who has access: Anyone
//      Copy the Web app URL.
//   4. In worker/:  npx wrangler secret put SHEET_URL      (the Web app URL)
//                   npx wrangler secret put SHEET_SECRET   (the secret from step 2)
//
// After editing this script later: Deploy > Manage deployments > edit >
// Version: New version, so the web app picks up the change (same URL).

const CAP = 50;
const SITE_URL = 'https://malgriot.github.io/EBBLESS/beta/';
// The app itself: its beta lock takes ?t=<token>, so the invite link opens
// EBBLESS already unlocked (no tester page in between).
const APP_URL = 'https://malgriot.github.io/EBBLESS/';
const SENDER_NAME = 'EBBLESS BETA';
const SHOTS_FOLDER = 'EBBLESS Beta Screenshots';

const APPLICANTS = 'Applicants', TESTERS = 'Testers', FEEDBACK = 'Feedback', BUGS = 'Bug Reports', DASHBOARD = 'Dashboard', ANALYTICS = 'Analytics', SETTINGS = 'Settings';
const APPLICANT_STATUSES = ['Pending', 'Accepted', 'Waitlisted', 'Rejected'];
const TESTER_STATUSES = ['Active', 'Inactive'];
const HEADERS = {};
HEADERS[APPLICANTS] = ['applicant_id', 'name', 'email', 'Instagram', 'device', 'device_model', 'operating_system', 'browser',
  'technical_comfort', 'music_platform', 'music_preferences', 'Spotify_playlist', 'why_they_want_to_test',
  'what_they_want_EBBLESS_to_do', 'signup_timestamp', 'applicant_status', 'notes', 'ok_to_contact_later', 'user_agent',
  'rejoin_requested', 'google_email'];
HEADERS[TESTERS] = ['tester_id', 'tester_number', 'applicant_id', 'name', 'email', 'accepted_timestamp',
  'access_token', 'access_link', 'tester_status', 'notes', 'feedback_request_sent', 'exclude_from_analytics',
  'rejoin_requested', 'window_start', 'round', 'google_email', 'reminder_sent', 'feedback_request_last', 'feedback_request_count',
  'comeback_sent', 'do_not_email'];   // comeback_sent: stamp of the one-off come-back newsletter; do_not_email: tick (or type yes) for anyone who replied "stop"
HEADERS[FEEDBACK] = ['feedback_id', 'tester_id', 'tester_number', 'submitted_timestamp', 'source', 'category', 'feeling',
  'what_happened', 'what_they_expected', 'anything_else', 'keep_using', 'screenshot',
  'device', 'operating_system', 'browser', 'viewport', 'user_agent',
  // feedback survey (beta/feedback.html); keep_using / feeling above are shared
  'first_impression', 'what_they_tried', 'enjoyed_most', 'could_be_better', 'favorite_visual_mode',
  'changes_music_experience', 'would_bring_them_back', 'bug_report', 'one_change',
  // owner-curated testimonials (admin page): only ticked rows with a quote go public
  'publish', 'public_quote'];
HEADERS[BUGS] = ['bug_id', 'tester_id', 'tester_number', 'submitted_timestamp', 'area', 'what_went_wrong',
  'expected', 'actual', 'steps', 'screenshot', 'device', 'operating_system', 'browser', 'viewport', 'user_agent'];
// Feature names the app reports (worker/src/beta.js FEATURES). uses_<name>
// counts sessions in which the tester used it.
const FEATURES = ['lyrics', 'cymatics', 'lp', 'cassette', 'youtube_video', 'fullscreen', 'discover', 'podcast',
  'soundcloud', 'cast', 'vibe_search', 'share'];
HEADERS[ANALYTICS] = ['tester_number', 'tester_id', 'first_active', 'last_active', 'days_since_active', 'sessions',
  'listening_minutes', 'songs_played', 'playlists_played', 'playlists_added', 'days_active', 'returned_within_7d',
  'active_days'].concat(FEATURES.map(function (f) { return 'uses_' + f; }), ['plays_tapped', 'plays_started', 'plays_failed']);   // new columns go last: ensureHeaders_ appends, never moves

// ---------- sheet helpers ----------

function ss_() {
  return SpreadsheetApp.getActive() || SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
}
function sheet_(name) { return ss_().getSheetByName(name); }
// Read-only check of the 7/14-day rule: run it from the Apps Script editor and
// read View > Logs. One line per Active tester: round, accepted date, window
// length, when their window ends and which feedback email is next. Sends
// nothing and writes nothing.
function previewWindows() {
  const now = Date.now(), tz = Session.getScriptTimeZone();
  const fmtD = function (ms) { return ms ? Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd HH:mm') : '-'; };
  records_(sheet_(TESTERS)).forEach(function (t) {
    if (t.tester_status !== 'Active') return;
    const base = feedbackBase_(t), days = windowDays_(t), due = feedbackDue_(t, now);
    Logger.log(t.tester_number + ' | round ' + roundOf_(t) + ' | accepted ' + fmtD(ms_(t.accepted_timestamp)) +
      ' | window ' + days + ' days | ends ' + fmtD(base ? base + days * DAY_MS : 0) +
      ' | next email ' + (due ? (due.skip ? 'skip (feedback given)' : (due.closing ? 'round over' : 'feedback request')) : 'none due'));
  });
}

function cols_(sh) {
  const m = {};
  sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].forEach(function (h, i) { if (h) m[String(h).trim()] = i; });
  return m;
}
// Rows as objects keyed by header, each with its 1-based sheet row in _row.
function records_(sh) {
  const n = sh.getLastRow();
  if (n < 2) return [];
  const c = cols_(sh);
  return sh.getRange(2, 1, n - 1, sh.getLastColumn()).getValues().map(function (row, i) {
    const o = { _row: i + 2 };
    Object.keys(c).forEach(function (k) { o[k] = row[c[k]]; });
    return o;
  });
}
// Leading = + - @ would make Sheets treat a tester's text as a formula.
function safe_(v) { return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v; }
function append_(sh, obj) {
  const c = cols_(sh);
  const row = new Array(sh.getLastColumn()).fill('');
  Object.keys(obj).forEach(function (k) { if (k in c) row[c[k]] = safe_(obj[k]); });
  // Not appendRow: the Testers checkbox column (exclude_from_analytics) is
  // filled down to the sheet's last row, so appendRow thinks the tab is full
  // and lands new testers a thousand rows down, out of sight. Write to the
  // first row below the last one that has a value in column A instead.
  const colA = sh.getRange(1, 1, sh.getMaxRows(), 1).getValues();
  let last = 1;
  for (let i = colA.length - 1; i >= 1; i--) { if (colA[i][0] !== '') { last = i + 1; break; } }
  if (last + 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 1);
  sh.getRange(last + 1, 1, 1, row.length).setValues([row]);
  return last + 1;
}
// Adds any of `headers` the tab is missing, after its last column.
function ensureHeaders_(sh, headers) {
  const have = cols_(sh);
  const missing = headers.filter(function (h) { return !(h in have); });
  if (missing.length) sh.getRange(1, Object.keys(have).length ? sh.getLastColumn() + 1 : 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
}
function setCell_(sh, rowNum, header, value) {
  const c = cols_(sh);
  if (header in c) sh.getRange(rowNum, c[header] + 1).setValue(value);
}
function ms_(v) { const t = v instanceof Date ? v.getTime() : Date.parse(v); return isNaN(t) ? 0 : t; }
function numFrom_(v) { const m = /(\d+)\s*$/.exec(String(v || '')); return m ? parseInt(m[1], 10) : 0; }
function pad_(n, w) { return String(n).padStart(w, '0'); }
function testerLabel_(n) { return 'EBBLESS TESTER #' + pad_(n, 3); }
function nextId_(sh, header, prefix, width) {
  const max = records_(sh).reduce(function (m, r) { return Math.max(m, numFrom_(r[header])); }, 0);
  return prefix + pad_(max + 1, width);
}
function hex_(n) { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, n); }
function activeCount_() { return records_(sheet_(TESTERS)).filter(function (t) { return t.tester_status === 'Active'; }).length; }
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
// No-op when there's no Sheet UI (web app calls from the admin page).
function toast_(msg) { try { ss_().toast(msg, 'EBBLESS Beta', 10); } catch (err) {} }

// ---------- email ----------

function accessLink_(token) { return APP_URL + '?t=' + encodeURIComponent(token); }

function inviteText_(t) {
  const tok = encodeURIComponent(t.access_token);
  return 'Peace. You\'re one of the 50 people testing EBBLESS. You\'re ' + t.tester_number + '.\n\n' +
    'Your tester link. Tap it on each device you use, it ties your feedback to you:\n' + accessLink_(t.access_token) + '\n\n' +
    'iPhone: once it opens in Safari, tap Share, then Add to Home Screen.\n' +
    'Android: tap Install.\n' +
    'Or sign in with Google in EBBLESS (Settings) with the account you signed up with.\n\n' +
    'Throw one of your playlists into it (Spotify, YouTube, Apple Music, SoundCloud) and fuck around with it.\n' +
    'Try the different visual modes, lyrics, YouTube, etc.\n\n' +
    'The point of this beta isn\'t to be nice to me. If something is confusing, broken, slow, ugly, unnecessary, or just doesn\'t make sense, tell me.\n\n' +
    'Feedback:\n' + SITE_URL + 'feedback.html?t=' + tok + '\n\n' +
    'If something is seriously broken, use Report a Bug:\n' + SITE_URL + 'bug.html?t=' + tok + '\n\n' +
    'Have fun with it.';
}

// Emails go out from FROM_EMAIL. Apps Script can only send as the account
// running it, so: if that account IS FROM_EMAIL (script owned by it), MailApp
// as usual; else if FROM_EMAIL is a "Send mail as" alias on the running
// account, send through GmailApp with from:; else fall back to the running
// account with Reply-To set to FROM_EMAIL (replies still land there).
const FROM_EMAIL = 'ebbless.music@gmail.com';
function sendMail_(to, subject, text, html) {
  try {
    const opts = { to: to, subject: subject, body: text, htmlBody: html || undefined, name: SENDER_NAME };
    // Asking who we run as needs the userinfo.email permission, which a deployed web app may not have: then
    // skip the check and send as the running account with Reply-To set (still works, replies land in FROM_EMAIL).
    let me = '';
    try { me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); } catch (err) {}
    if (me === FROM_EMAIL) { MailApp.sendEmail(opts); return ''; }
    let alias = false;
    try { alias = GmailApp.getAliases().map(function (x) { return x.toLowerCase(); }).indexOf(FROM_EMAIL) >= 0; } catch (err) {}
    if (alias) GmailApp.sendEmail(to, subject, text, { htmlBody: html || undefined, name: SENDER_NAME, from: FROM_EMAIL, replyTo: FROM_EMAIL });
    else { opts.replyTo = FROM_EMAIL; MailApp.sendEmail(opts); }
    return '';
  } catch (err) { return String(err); }
}

// ---------- tester window length ----------

// Round 1 testers accepted on or after this moment get 7 days; everyone who
// was already in (accepted earlier) keeps 14, and so does every later round.
// Keep in step with nothing else: the worker just reads window_days from me_.
const SHORT_ROUND1_FROM = Date.UTC(2026, 9, 14);   // 2026-10-14 00:00 UTC
const DAY_MS = 24 * 3600 * 1000;
function windowDays_(t) {
  if (roundOf_(t) > 1) return 14;
  const accepted = ms_(t.accepted_timestamp);
  return accepted && accepted >= SHORT_ROUND1_FROM ? 7 : 14;
}
function windowMs_(t) { return windowDays_(t) * DAY_MS; }
function windowLabel_(t) { return windowDays_(t) === 7 ? '7 days' : '2 weeks'; }

// ---------- feedback emails (24h, 7 days and, in a 14-day window, 14 days) ----------

// Feedback emails go out 24 hours after a tester got access (window_start for
// a rejoin, else accepted_timestamp), and at the end of the window: 7 days in
// a 7-day window, otherwise 7 days (mid-window) and 14 days (end). The last
// one closes the round. feedback_request_sent is the FIRST send (24h email)
// and feedback_request_last / _count track the rest. The window itself runs
// from access, not from any email.
function feedbackMilestones_(t) {
  return (windowDays_(t) === 7 ? [1, 7] : [1, 7, 14]).map(function (d) { return d * DAY_MS; });
}

// Whole days since this tester's access started, from their own record
// (window_start for a rejoin, else accepted_timestamp). Never a fixed number.
function daysWithAccess_(t, now) {
  const from = ms_(t.window_start) || ms_(t.accepted_timestamp);
  return from ? Math.max(0, Math.floor((now - from) / 86400000)) : null;
}
function haveHadText_(days) {
  if (days === null) return 'a little time';
  return days === 0 ? 'a little time (you got access today)' : days === 1 ? '1 day' : days + ' days';
}

function untilText_(ms) { return Utilities.formatDate(new Date(ms), Session.getScriptTimeZone(), 'MMMM d'); }

function feedbackRequestText_(first, link, days, until) {
  return 'Peace and love, ' + first + '.\n\n' +
    'Just checking in now that you\u2019ve had ' + haveHadText_(days) + ' with EBBLESS. I\u2019m really curious what you\u2019ve made of it so far.\n\n' +
    'What did you love? What confused you? What broke? What would make you want to come back?\n\n' +
    'Take a few minutes and tell me here:\n\n' + link + '\n\n' +
    'The feedback window is open until ' + untilText_(until) + '. After that, I\u2019ll close this round of beta feedback and start going through everything everyone has sent in.\n\n' +
    'Your feedback is also what unlocks the next beta round for you.\n\n' +
    'No rush. Take some time to actually play with it first. And please be honest. \u2764\uFE0F\n\n' +
    'Mal';
}
function feedbackRequestHtml_(first, link, days, until) {
  const esc = function (v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  const p = function (h) { return '<p style="margin:0 0 16px">' + h + '</p>'; };
  return '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;font-size:15px;line-height:1.5;color:#121212">' +
    p('Peace and love, ' + esc(first) + '.') +
    p('Just checking in now that you\u2019ve had ' + haveHadText_(days) + ' with EBBLESS. I\u2019m really curious what you\u2019ve made of it so far.') +
    p('What did you love? What confused you? What broke? What would make you want to come back?') +
    p('Take a few minutes and tell me here:') +
    p('<a href="' + esc(link) + '">' + esc(link) + '</a>') +
    p('<b>The feedback window is open until ' + untilText_(until) + '. After that, I\u2019ll close this round of beta feedback and start going through everything everyone has sent in.</b>') +
    p('Your feedback is also what unlocks the next beta round for you.') +
    p('No rush. Take some time to actually play with it first. And please be honest. \u2764\uFE0F') +
    p('Mal') + '</div>';
}

// Hourly time trigger (created by installTriggers). Each Active tester gets
// the 24h, 7-day and 14-day emails once each. If several are overdue at once
// (a tester already past day 7) only the latest goes out and the earlier ones
// are skipped. The 24h and 7-day emails are skipped once the tester has sent
// feedback; the 14-day round-over email always goes. A failed send leaves the
// stamp alone (retried next hour) and notes why.
function feedbackBase_(t) { return ms_(t.window_start) || ms_(t.accepted_timestamp); }
function feedbackSentCount_(t) {
  const start = ms_(t.window_start);
  let n = Number(t.feedback_request_count) || 0;
  const last = ms_(t.feedback_request_last) || ms_(t.feedback_request_sent);
  if (start && last && last < start) return 0;               // sends from before a rejoin
  if (!n && ms_(t.feedback_request_sent)) n = 1;             // old 24h-era stamp counts as the first
  return n;
}
function feedbackDue_(t, now) {
  if (t.tester_status !== 'Active' || !t.access_token || !t.email || comebackOptedOut_(t.do_not_email)) return null;
  const base = feedbackBase_(t);
  if (!base) return null;
  const sentCount = feedbackSentCount_(t);
  let reached = 0;
  const miles = feedbackMilestones_(t);
  miles.forEach(function (ms, i) { if (now - base >= ms) reached = i + 1; });
  if (reached <= sentCount) return null;
  const idx = reached - 1;                                   // 0 = 24h; the last one closes the round
  const closing = idx === miles.length - 1;
  if (!closing && feedbackGiven_(t)) return { skip: true, count: reached };
  return { idx: idx, count: reached, base: base, closing: closing };
}
function mailFeedbackRequest_(sh, t, now, due) {
  const first = String(t.name || '').split(/\s+/)[0] || 'friend';
  const link = SITE_URL + 'feedback.html?t=' + encodeURIComponent(t.access_token);
  const days = daysWithAccess_(t, now), until = due.base + windowMs_(t), span = windowLabel_(t);
  const text = due.closing ? roundOverText_(first, link, feedbackGiven_(t), span) : feedbackRequestText_(first, link, days, until);
  const html = due.closing ? roundOverHtml_(first, link, feedbackGiven_(t), span) : feedbackRequestHtml_(first, link, days, until);
  const err = sendMail_(t.email, due.closing ? 'EBBLESS BETA: your ' + span + ' are up' : 'EBBLESS BETA: tell me what you think', text, html);
  if (err) {
    const note = 'Feedback request NOT emailed: ' + err;
    if (String(t.notes || '').indexOf(note) < 0) setCell_(sh, t._row, 'notes', (t.notes ? t.notes + '\n' : '') + note);
    return false;
  }
  stampFeedback_(sh, t, now, due.count);
  return true;
}
function stampFeedback_(sh, t, now, count) {
  const stamp = new Date(now), start = ms_(t.window_start);
  const first = ms_(t.feedback_request_sent);
  if (!first || (start && first < start)) setCell_(sh, t._row, 'feedback_request_sent', stamp);
  setCell_(sh, t._row, 'feedback_request_last', stamp);
  setCell_(sh, t._row, 'feedback_request_count', count);
}
function roundOverText_(first, link, gave, span) {
  return 'Peace and love, ' + first + '.\n\n' +
    'Your ' + span + ' with EBBLESS are up, and this beta round is closed for you. Thank you for being in it.\n\n' +
    (gave
      ? 'I\u2019ve got your feedback. If you want in on the next round, open EBBLESS and tap the join-next-round button. I go through every request by hand.\n\n'
      : 'Want in on the next round? It starts with your feedback. Tell me what you made of it here:\n\n' + link + '\n\nThen open EBBLESS and tap the join-next-round button. I go through every request by hand.\n\n') +
    'If EBBLESS earned a spot in your day, you can help keep it ad-free: https://www.patreon.com/cw/EBBLESS\n\n' +
    'Mal';
}
function roundOverHtml_(first, link, gave, span) {
  const esc = function (v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  const p = function (h) { return '<p style="margin:0 0 16px">' + h + '</p>'; };
  return '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;font-size:15px;line-height:1.5;color:#121212">' +
    p('Peace and love, ' + esc(first) + '.') +
    p('Your ' + esc(span) + ' with EBBLESS are up, and this beta round is closed for you. Thank you for being in it.') +
    (gave
      ? p('I\u2019ve got your feedback. If you want in on the next round, open EBBLESS and tap the join-next-round button. I go through every request by hand.')
      : p('Want in on the next round? It starts with your feedback. Tell me what you made of it here:') + p('<a href="' + esc(link) + '">' + esc(link) + '</a>') + p('Then open EBBLESS and tap the join-next-round button. I go through every request by hand.')) +
    p('If EBBLESS earned a spot in your day, you can help keep it ad-free: <a href="https://www.patreon.com/cw/EBBLESS">patreon.com/cw/EBBLESS</a>') +
    p('Mal') + '</div>';
}
function sendFeedbackRequests() {
  const sh = sheet_(TESTERS);
  withLock_(function () {
    ensureHeaders_(sh, HEADERS[TESTERS]);
    const now = Date.now();
    records_(sh).forEach(function (t) {
      const due = feedbackDue_(t, now);
      if (!due) return;
      if (due.skip) stampFeedback_(sh, t, now, due.count);   // already gave feedback: just record the step
      else mailFeedbackRequest_(sh, t, now, due);
    });
  });
  sendInactivityReminders_();
}

// TEST: sends the real feedback email to the owner's own tester row only,
// ignoring the wait, and stamps that row so you can see it on the
// Testers sheet (feedback_request_last / feedback_request_count). Matches by the
// account running the script, then by TEST_EMAIL below if set.
const TEST_EMAIL = '';
function sendFeedbackTestToMe() {
  const sh = sheet_(TESTERS);
  const me = [Session.getEffectiveUser().getEmail(), TEST_EMAIL].map(function (v) { return String(v || '').trim().toLowerCase(); }).filter(Boolean);
  withLock_(function () {
    ensureHeaders_(sh, HEADERS[TESTERS]);
    const now = Date.now();
    const t = records_(sh).filter(function (r) {
      return r.tester_status === 'Active' && r.access_token && me.indexOf(String(r.email).trim().toLowerCase()) >= 0;
    })[0];
    if (!t) { toast_('No Active tester row with token for: ' + me.join(', ') + '. Set TEST_EMAIL.'); return; }
    const due = { idx: 0, count: Math.max(1, feedbackSentCount_(t)), base: feedbackBase_(t) || now };
    const ok = mailFeedbackRequest_(sh, t, now, due);
    toast_(ok ? 'Test feedback email sent to ' + t.email : 'Send failed, see notes column');
  });
}

// ---------- inactivity reminder (48h without opening the app) ----------

const INACTIVE_AFTER_MS = 48 * 3600 * 1000;

function reminderText_(first, link) {
  return 'Peace, ' + first + '.\n\n' +
    'Haven\u2019t seen you in EBBLESS for a couple of days. Your tester spot is still open and your library is right where you left it.\n\n' +
    'Pop back in, throw on a playlist, and see what you think:\n\n' + link + '\n\n' +
    'If something kept you away (confusing, broken, boring), that\u2019s exactly what I want to hear. Just reply to this email.\n\n' +
    'Mal';
}

// Called at the end of the hourly trigger. Emails each Active tester once per
// quiet stretch: 48h+ since last_active (Analytics tab), or since access if
// they've never opened it. reminder_sent is stamped so it doesn't repeat until
// they've been active again and gone quiet again. Skips testers excluded from
// analytics (no activity data) and anyone whose window (7 or 14 days) has ended.
function sendInactivityReminders_() {
  const sh = sheet_(TESTERS), ash = sheet_(ANALYTICS);
  withLock_(function () {
    ensureHeaders_(sh, HEADERS[TESTERS]);
    const last = {};
    if (ash) records_(ash).forEach(function (r) { if (r.tester_id) last[r.tester_id] = ms_(r.last_active); });
    const now = Date.now();
    records_(sh).forEach(function (t) {
      if (t.tester_status !== 'Active' || !t.access_token || !t.email || t.exclude_from_analytics === true || comebackOptedOut_(t.do_not_email)) return;
      const base = ms_(t.window_start) || ms_(t.accepted_timestamp);
      if (!base) return;
      const ref = Math.max(base, last[t.tester_id] || 0);
      if (now - ref < INACTIVE_AFTER_MS) return;
      const sent = ms_(t.reminder_sent);
      if (sent && sent >= ref) return;
      if (now > base + windowMs_(t)) return;
      const first = String(t.name || '').split(/\s+/)[0] || 'friend';
      const err = sendMail_(t.email, 'EBBLESS BETA: still around?', reminderText_(first, accessLink_(t.access_token)));
      if (err) {
        const note = 'Inactivity reminder NOT emailed: ' + err;
        if (String(t.notes || '').indexOf(note) < 0) setCell_(sh, t._row, 'notes', (t.notes ? t.notes + '\n' : '') + note);
      }
      else setCell_(sh, t._row, 'reminder_sent', new Date());
    });
  });
}

// ---------- come-back newsletter (one-off, 2026-11, HQ task T-0013) ----------
// Sends the approved "EBBLESS has changed a lot since October" email to a small
// list of testers chosen BY NUMBER. Run it from the sheet menu "EBBLESS Beta".
// Runbook: docs/comeback-email-2026-11.md. Nothing here runs on a trigger.
//
// Two versions, picked from Analytics songs_played: 0 = A (never played: opening
// about the Start here tile, plus the Start here card), 1 or more = B (played).
//
// DRY RUN is the default and the safe state. It sends only two test emails
// ("[TEST]" subject, one per version) to the owner's own address and writes
// NOTHING to the Testers sheet. If you give it tester numbers it also logs, per
// number, what a real send would do. A real send needs the menu's "SEND" item
// and a typed confirmation.
//
// Test address: Settings tab row comeback_test_email (setting | value), else the
// account running the script. Never hard-coded here.
//
// Safe to run twice: a real send stamps Testers.comeback_sent (under the lock,
// right after the send succeeds) and any stamped tester is skipped next time.
// Opt-out: Testers.do_not_email (tick it or type yes) for anyone who replied
// "stop". Also skipped: Inactive, exclude_from_analytics, no token, bad email.
// Logs and reports carry tester numbers and counts only, never addresses.
//
// QUOTAS (Google's Apps Script quotas page, check it again before a big send):
//   - Mail recipients per day: 100 on a consumer Gmail account (ebbless.music@
//     gmail.com), 1,500 on Google Workspace. The automatic reminder and feedback
//     emails use the same daily quota. MailApp.getRemainingDailyQuota() is the
//     live number: a real send refuses unless it covers the batch plus
//     COMEBACK_QUOTA_RESERVE spare.
//   - Script run time: 6 minutes. At COMEBACK_GAP_MS between sends the hard
//     batch cap (COMEBACK_MAX_BATCH) takes about a minute, far inside that.
const COMEBACK_SUBJECT = 'EBBLESS has changed a lot since October';
const COMEBACK_IMG = APP_URL + 'newsletter/2026-11/';   // hosted by GitHub Pages: must be live before a real send
const COMEBACK_MAX_BATCH = 25;
const COMEBACK_GAP_MS = 2000;
const COMEBACK_QUOTA_RESERVE = 30;

// ---- template (pure functions, tested by scripts/test-comeback-email.js) ----
function comebackEsc_(v) {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
// First word of the name, control characters removed, 40 characters at most; 'friend' when empty (as the other emails).
function comebackFirst_(name) {
  const w = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().split(/\s+/)[0] || '';
  return w.slice(0, 40) || 'friend';
}
// 'A' = never played, 'B' = has played, '' = unknown (no Analytics number): never guess.
function comebackVersion_(songsPlayed) {
  if (songsPlayed === '' || songsPlayed === null || songsPlayed === undefined) return '';
  const n = Number(songsPlayed);
  if (isNaN(n) || n < 0) return '';
  return n === 0 ? 'A' : 'B';
}
const COMEBACK_INTRO_B = 'You tested EBBLESS back in October. Thank you for that. What testers told me went straight into the app, and it has had over a thousand updates since.';
const COMEBACK_INTRO_A = 'You opened EBBLESS in October but never got as far as a song. That\'s on me: it wasn\'t clear where to start. Now the first thing you see is a Start here tile.';
const COMEBACK_CARD1 = 'Tap Enter, then tap the Start here tile at the top of Home and a song starts. Nothing plays until you tap. No sign-in and no setup first. Sign in later if you want your library on every device.';

function comebackText_(first, link, version) {
  const a = version === 'A';
  return 'Peace, ' + comebackFirst_(first) + '.\n\n' +
    (a ? COMEBACK_INTRO_A : COMEBACK_INTRO_B) + '\n\n' +
    'What\'s different:\n\n' +
    (a ? '- Tap Enter, then tap Start here at the top of Home and a song starts. Nothing plays until you tap. No sign-in and no setup first.\n' : '') +
    '- Search and Home are one page: your recent songs, artists and playlists, plus ways to browse by genre, region or vibe.\n' +
    '- A world map of radio stations and music by place. Zoom in on a city and hear what comes from there.\n' +
    '- Type a vibe like "just chilling", "afterglow" or "sexy time" and get music for it.\n\n' +
    'Your tester spot is still yours:\n\n' + link + '\n\n' +
    'Give it five minutes. If something gets in your way or still breaks, reply to this email and tell me what. That is the most useful thing you can send me.\n\n' +
    'Mal\n\n' +
    'You\'re getting this because you joined the EBBLESS beta. Rather not hear about it again? Reply "stop" and you won\'t.';
}

function comebackHtml_(first, link, version) {
  const e = comebackEsc_, f = e(comebackFirst_(first)), l = e(link), a = version === 'A';
  const img = function (name) { return e(COMEBACK_IMG + name); };
  const FONT = '-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif';
  const button = function (label, pad) {
    return '<tr><td align="center" class="pad" style="padding:' + pad + ';"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
      '<td align="center" bgcolor="#e0b26a" style="border-radius:999px;"><a href="' + l + '" style="display:inline-block;padding:16px 40px;font-size:17px;font-weight:700;color:#121212;text-decoration:none;border-radius:999px;">' + label + '</a></td>' +
      '</tr></table></td></tr>';
  };
  const card = function (file, alt, title, body, top) {
    return '<tr><td class="pad" style="padding:' + top + ' 32px 0 32px;">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#1c1a17;border-radius:16px;">' +
      '<tr><td align="center" style="padding:28px 24px 8px 24px;"><img class="shot" src="' + img(file) + '" width="280" alt="' + alt + '" style="display:block;width:280px;height:auto;border:0;border-radius:12px;"></td></tr>' +
      '<tr><td style="padding:16px 28px 28px 28px;"><h2 style="margin:0 0 8px 0;font-size:22px;line-height:28px;color:#ffffff;">' + title + '</h2>' +
      '<p style="margin:0;font-size:16px;line-height:25px;color:#d8d3ca;">' + body + '</p></td></tr></table></td></tr>';
  };
  const p = function (h) { return '<p style="margin:0 0 16px 0;font-size:16px;line-height:25px;">' + h + '</p>'; };
  const pre = a ? 'Tap Enter, then tap Start here and a song starts. No sign-in, no setup. Your tester spot is still yours.'
    : 'Say a vibe, get the music. Hear the world, place by place. Your tester spot is still yours.';
  return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>' + COMEBACK_SUBJECT + '</title>' +
    '<style>@media (max-width: 620px) {.wrap { width: 100% !important; }.pad { padding-left: 20px !important; padding-right: 20px !important; }' +
    '.h1 { font-size: 30px !important; line-height: 36px !important; }.shot { width: 100% !important; max-width: 300px !important; height: auto !important; }}</style></head>\n' +
    '<body style="margin:0;padding:0;background:#121212;">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#121212;">' + pre + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#121212;"><tr><td align="center" style="padding:24px 0;">' +
    '<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#121212;font-family:' + FONT + ';color:#f2efe9;">' +
    '<tr><td class="pad" style="padding:0 32px 16px 32px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#e0b26a;">EBBLESS beta &middot; November update</td></tr>' +
    '<tr><td style="padding:0;"><a href="' + l + '" style="text-decoration:none;"><img src="' + img('hero-enter.jpg') + '" width="600" alt="The EBBLESS logo over moving particles" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:16px;"></a></td></tr>' +
    '<tr><td class="pad" style="padding:32px 32px 8px 32px;"><h1 class="h1" style="margin:0 0 16px 0;font-size:36px;line-height:42px;font-weight:800;color:#ffffff;">A lot has changed since October</h1>' +
    p('Peace, ' + f + '.') +
    p(a ? 'You opened EBBLESS in October but never got as far as a song. That&rsquo;s on me: it wasn&rsquo;t clear where to start. Now the first thing you see is a Start here tile.'
        : 'You tested EBBLESS back in October. Thank you for that. What testers told me went straight into the app, and it has had over a thousand updates since.') +
    '</td></tr>' +
    button('Open EBBLESS', '8px 32px 40px 32px') +
    '<tr><td class="pad" style="padding:0 32px 8px 32px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#e0b26a;">What&rsquo;s different</td></tr>' +
    (a ? card('start-here.jpg', 'The EBBLESS Home page with a Start here tile showing the breathe love deep album and a play button', 'One tap to your first song', COMEBACK_CARD1, '8px') : '') +
    card('vibe-window.jpg', 'The EBBLESS vibe page for the words sexy time, with the vibe name, tags and a Save and play button', 'Say a vibe, get the music',
      'Type how you feel, like &ldquo;just chilling&rdquo;, &ldquo;afterglow&rdquo; or &ldquo;sexy time&rdquo;, and EBBLESS puts the songs together for it on one clean page.', a ? '16px' : '8px') +
    card('radio-map.jpg', 'The EBBLESS world map of radio stations and artists', 'Hear the world, place by place',
      'A world map of radio stations and artists. Zoom in on a city and hear what comes from there.', '16px') +
    '<tr><td class="pad" style="padding:20px 32px 0 32px;"><p style="margin:0;font-size:15px;line-height:24px;color:#a9a399;">Also new: Search and Home are one page, with your recent songs, artists and playlists right at the top.</p></td></tr>' +
    '<tr><td class="pad" style="padding:36px 32px 8px 32px;"><h2 style="margin:0 0 8px 0;font-size:22px;line-height:28px;color:#ffffff;">Your tester spot is still yours</h2>' +
    '<p style="margin:0 0 20px 0;font-size:16px;line-height:25px;">Give it five minutes.</p></td></tr>' +
    button('Come back to EBBLESS', '0 32px 36px 32px') +
    '<tr><td class="pad" style="padding:0 32px 32px 32px;">' +
    p('If something gets in your way or still breaks, reply to this email and tell me what. That is the most useful thing you can send me.') +
    '<p style="margin:0;font-size:16px;line-height:25px;">Mal</p></td></tr>' +
    '<tr><td class="pad" style="padding:24px 32px 8px 32px;border-top:1px solid #2a2724;font-size:12px;line-height:19px;color:#7d776e;">' +
    'You&rsquo;re getting this because you joined the EBBLESS beta. Rather not hear about it again? Reply &ldquo;stop&rdquo; and you won&rsquo;t.<br>' +
    'If the button doesn&rsquo;t work, copy this link into your browser: <a href="' + l + '" style="color:#e0b26a;">' + l + '</a></td></tr>' +
    '</table></td></tr></table></body></html>';
}

// ---- who gets it ----
// "12, 15 EBBLESS TESTER #019" -> [12, 15, 19]: positive whole numbers, no repeats, order kept.
function comebackNumbers_(input) {
  const seen = {}, out = [];
  (String(input || '').match(/\d+/g) || []).forEach(function (d) {
    const n = parseInt(d, 10);
    if (n > 0 && n < 100000 && !seen[n]) { seen[n] = 1; out.push(n); }
  });
  return out;
}
function comebackValidEmail_(v) {
  const s = String(v || '').trim();
  return s.length <= 254 && /^[^\s@<>,;"'()\\]+@[^\s@<>,;"'()\\]+\.[^\s@<>,;"'()\\]+$/.test(s);
}
// Anything typed or ticked counts as "do not email", except a plain no/false/0.
function comebackOptedOut_(v) {
  if (v === true) return true;
  const s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  return s !== '' && ['no', 'false', 'n', '0'].indexOf(s) < 0;
}
// One decision per tester number: {n, row, version} when sendable, {n, skip: reason} when not.
// Reasons: not_found, duplicate_number, inactive, excluded, no_token, bad_email, opted_out, already_sent, no_analytics.
function comebackDecide_(n, testers, analytics) {
  const hits = testers.filter(function (t) { return numFrom_(t.tester_number) === n; });
  if (!hits.length) return { n: n, skip: 'not_found' };
  if (hits.length > 1) return { n: n, skip: 'duplicate_number' };
  const t = hits[0];
  if (t.tester_status !== 'Active') return { n: n, skip: 'inactive' };
  if (t.exclude_from_analytics === true) return { n: n, skip: 'excluded' };
  if (comebackOptedOut_(t.do_not_email)) return { n: n, skip: 'opted_out' };
  if (String(t.comeback_sent || '').trim()) return { n: n, skip: 'already_sent' };
  if (!t.access_token) return { n: n, skip: 'no_token' };
  if (!comebackValidEmail_(t.email)) return { n: n, skip: 'bad_email' };
  const a = analytics.filter(function (r) { return (r.tester_id && r.tester_id === t.tester_id) || (!r.tester_id && numFrom_(r.tester_number) === n); })[0];
  const version = a ? comebackVersion_(a.songs_played) : '';
  if (!version) return { n: n, skip: 'no_analytics' };
  return { n: n, row: t._row, version: version };
}
function comebackPlan_(numbers) {
  const tsh = sheet_(TESTERS), ash = sheet_(ANALYTICS);
  const testers = records_(tsh), analytics = ash ? records_(ash) : [];
  return numbers.map(function (n) { return comebackDecide_(n, testers, analytics); });
}

// ---- running it ----
function comebackTestAddress_() {
  const s = String(settingVal_('comeback_test_email') || '').trim();
  if (comebackValidEmail_(s)) return s;
  let me = '';
  try { me = String(Session.getEffectiveUser().getEmail() || '').trim(); } catch (err) {}
  return comebackValidEmail_(me) ? me : '';
}
function comebackSummary_(r) {
  const bySkip = {};
  (r.plan || []).forEach(function (d) { if (d.skip) (bySkip[d.skip] = bySkip[d.skip] || []).push(d.n); });
  const list = function (arr) { return arr.length ? ' #' + arr.join(', #') : ' none'; };
  const lines = [(r.live ? 'REAL SEND' : 'DRY RUN') + (r.live ? '' : ' (nothing written to the Testers sheet)')];
  if (!r.live) lines.push('Test emails sent to the owner address: ' + r.testsSent + ' of 2' + (r.testErrors.length ? ' (failed: ' + r.testErrors.join(', ') + ')' : ''));
  if (r.plan && r.plan.length) {
    const a = r.plan.filter(function (d) { return d.version === 'A'; }).map(function (d) { return d.n; });
    const b = r.plan.filter(function (d) { return d.version === 'B'; }).map(function (d) { return d.n; });
    lines.push((r.live ? 'Planned' : 'Would go to') + ' version A (never played):' + list(a));
    lines.push((r.live ? 'Planned' : 'Would go to') + ' version B (has played):' + list(b));
    Object.keys(bySkip).forEach(function (k) { lines.push('Skipped, ' + k + ':' + list(bySkip[k])); });
  }
  if (r.live) {
    lines.push('Sent:' + list(r.sent));
    lines.push('Failed, not stamped (safe to run again):' + list(r.failed));
    if (r.unstamped.length) lines.push('SENT BUT NOT STAMPED, do not send these again, tick comeback_sent by hand:' + list(r.unstamped));
    lines.push('Mail quota left today: ' + r.quotaLeft);
  }
  if (r.error) lines.push('Stopped: ' + r.error);
  return lines.join('\n');
}

// numbers: tester numbers. live: true only from the confirmed menu path.
function comebackRun_(numbers, live) {
  const r = { live: !!live, plan: [], sent: [], failed: [], unstamped: [], testsSent: 0, testErrors: [], quotaLeft: '', error: '' };
  if (!live) {
    r.plan = comebackPlan_(numbers);
    const to = comebackTestAddress_();
    if (!to) { r.error = 'No test address: set Settings comeback_test_email.'; Logger.log(comebackSummary_(r)); return r; }
    const link = accessLink_('TEST-LINK-NOT-A-REAL-TESTER');
    ['A', 'B'].forEach(function (v) {
      const err = sendMail_(to, '[TEST] ' + COMEBACK_SUBJECT + ' (version ' + v + ')', comebackText_('Mal', link, v), comebackHtml_('Mal', link, v));
      if (err) r.testErrors.push(v); else r.testsSent++;
    });
    Logger.log(comebackSummary_(r));
    return r;
  }
  if (!numbers.length) { r.error = 'No tester numbers given.'; return r; }
  if (numbers.length > COMEBACK_MAX_BATCH) { r.error = 'Too many testers (' + numbers.length + '), the cap is ' + COMEBACK_MAX_BATCH + ' per run.'; return r; }
  const tsh = sheet_(TESTERS);
  withLock_(function () { ensureHeaders_(tsh, HEADERS[TESTERS]); });
  if (!('comeback_sent' in cols_(tsh))) { r.error = 'The comeback_sent column is missing and could not be added.'; return r; }
  r.plan = comebackPlan_(numbers);
  const eligible = r.plan.filter(function (d) { return !d.skip; }).length;
  r.quotaLeft = MailApp.getRemainingDailyQuota();
  if (r.quotaLeft < eligible + COMEBACK_QUOTA_RESERVE) { r.error = 'Not enough mail quota left today (' + r.quotaLeft + ' left, need ' + eligible + ' plus ' + COMEBACK_QUOTA_RESERVE + ' spare).'; Logger.log(comebackSummary_(r)); return r; }
  numbers.forEach(function (n) {
    let sentNow = false;
    try {
      // One tester at a time under the lock: re-read, check the stamp again, send, stamp. Two runs at once cannot both send.
      withLock_(function () {
        const d = comebackDecide_(n, records_(tsh), sheet_(ANALYTICS) ? records_(sheet_(ANALYTICS)) : []);
        if (d.skip) { r.plan.forEach(function (p) { if (p.n === n) { delete p.version; p.skip = d.skip; } }); return; }
        const t = records_(tsh).filter(function (x) { return x._row === d.row; })[0];
        const link = accessLink_(t.access_token);
        const err = sendMail_(String(t.email).trim(), COMEBACK_SUBJECT, comebackText_(comebackFirst_(t.name), link, d.version), comebackHtml_(comebackFirst_(t.name), link, d.version));
        if (err) { r.failed.push(n); return; }
        sentNow = true;
        try { setCell_(tsh, d.row, 'comeback_sent', d.version + ' ' + new Date().toISOString()); r.sent.push(n); }
        catch (e2) { r.unstamped.push(n); }
      });
    } catch (e) { r.failed.push(n); }   // lock timeout or a sheet error: nothing was sent unless sentNow
    if (sentNow) Utilities.sleep(COMEBACK_GAP_MS);
  });
  r.quotaLeft = MailApp.getRemainingDailyQuota();
  Logger.log(comebackSummary_(r));
  return r;
}

// ---- menu entry points ----
function comebackAsk_(title, text) {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt(title, text, ui.ButtonSet.OK_CANCEL);
  return res.getSelectedButton() === ui.Button.OK ? res.getResponseText() : null;
}
// Safe: two test emails to you, nothing written. Optionally preview what a real send would do for some numbers.
function comebackDryRun() {
  const ans = comebackAsk_('Come-back email: dry run', 'Tester numbers to preview (optional, e.g. 12, 15, 19). Only two test emails go out, to you. Nothing is written to the sheet.');
  if (ans === null) return;
  SpreadsheetApp.getUi().alert(comebackSummary_(comebackRun_(comebackNumbers_(ans), false)));
}
// The real thing: asks for numbers, shows who gets what, then needs the word SEND.
function comebackSendReal() {
  const ui = SpreadsheetApp.getUi();
  const ans = comebackAsk_('Come-back email: SEND for real', 'Tester numbers to email (up to ' + COMEBACK_MAX_BATCH + '), e.g. 12, 15, 19. Run the dry run first.');
  if (ans === null) return;
  const numbers = comebackNumbers_(ans);
  if (!numbers.length) { ui.alert('No tester numbers found. Nothing sent.'); return; }
  if (numbers.length > COMEBACK_MAX_BATCH) { ui.alert('Too many testers (' + numbers.length + '). The cap is ' + COMEBACK_MAX_BATCH + '. Nothing sent.'); return; }
  const preview = comebackPlan_(numbers);
  const going = preview.filter(function (d) { return !d.skip; });
  const text = comebackSummary_({ live: false, plan: preview, testsSent: 0, testErrors: [] }).split('\n').slice(2).join('\n');
  if (!going.length) { ui.alert('Nobody on that list can be emailed.\n' + text); return; }
  const confirm = comebackAsk_('Real emails to ' + going.length + ' people. Type SEND to go.', text + '\n\nType SEND (capitals) to email them now. Anything else cancels.');
  if (confirm === null || String(confirm).trim() !== 'SEND') { ui.alert('Cancelled. Nothing sent.'); return; }
  ui.alert(comebackSummary_(comebackRun_(numbers, true)));
}

// ---------- Patreon thank-you (called by the worker on each paid month) ----------
// Fixed template on purpose: the worker only supplies the address, tier, code and app URL, so
// the shared secret can't be used to send arbitrary mail. Mail quota applies (about 100 a day
// on a free Google account, 1500 on Workspace).
function patronThanks_(b) {
  const to = String(b.to || '').trim(), tier = String(b.tier || ''), code = String(b.code || ''), app = String(b.app || '');
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(to)) return { ok: false, error: 'bad address' };
  if (['flow', 'deep', 'horizon'].indexOf(tier) < 0) return { ok: false, error: 'bad tier' };
  if (!/^[A-Z0-9-]{8,24}$/.test(code)) return { ok: false, error: 'bad code' };
  if (!/^https:\/\/[^\s?#]+$/.test(app)) return { ok: false, error: 'bad app url' };
  const base = app + (app.indexOf('?') >= 0 ? '&' : '?');
  const text = 'Peace and love,\n\n' +
    'Thank you for backing EBBLESS this month. Your ' + ({ flow: 'flowwww', deep: 'deeeep', horizon: 'horizonnn' }[tier]) + ' plan is yours.\n\n' +
    'Tap to activate it (sign in first if asked):\n' + base + 'redeem=' + code + '\n\n' +
    'Or type this code in EBBLESS: ' + code + '\n' +
    'It works once and is just for you. If you already connected Patreon inside EBBLESS you do not need it.\n\n' +
    'MAL GRIOT';
  const err = sendMail_(to, 'Thank you for backing EBBLESS', text, '');
  return err ? { ok: false, error: err } : { ok: true };
}

// ---------- web app (called by the worker) ----------

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'bad json' }); }
  const secret = PropertiesService.getScriptProperties().getProperty('SHEET_SECRET');
  if (!secret || b.secret !== secret) return out_({ ok: false, error: 'unauthorized' });
  try {
    if (b.action === 'status') return out_({ ok: true, active: activeCount_(), cap: CAP });
    if (b.action === 'signup') return out_(signup_(b.applicant || {}));
    if (b.action === 'me') return out_(me_(b.token, b.playlist === true, b.music === true));
    if (b.action === 'token_by_email') return out_(tokenByEmail_(b.email, b.playlist === true, b.music === true));
    if (b.action === 'report') return out_(report_(b));
    if (b.action === 'activity') return out_(activity_(b));
    if (b.action === 'rejoin') return out_(rejoin_(b.token));
    if (b.action === 'admin_list') return out_(adminList_());
    if (b.action === 'admin_update') return out_(adminUpdate_(b));
    if (b.action === 'testimonials') return out_(testimonials_());
    if (b.action === 'patron_thanks') return out_(patronThanks_(b));
    return out_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// google_email: the verified Google account they signed up with (the worker
// checks the ID token), blank for an email-only signup. Once accepted it
// rides onto Testers and is their access (tokenByEmail_).
function signup_(a) {
  const email = String(a.email || '').toLowerCase();
  const gmail = String(a.google_email || '').trim().toLowerCase();
  const res = withLock_(function () {
    const sh = sheet_(APPLICANTS);
    ensureHeaders_(sh, HEADERS[APPLICANTS]);   // google_email lands without re-running setup
    const existing = records_(sh).filter(function (r) {
      return String(r.email).toLowerCase() === email || (gmail && String(r.google_email || '').trim().toLowerCase() === gmail);
    })[0];
    if (existing) return { ok: true, already: true, status: existing.applicant_status === 'Rejected' ? 'Pending' : String(existing.applicant_status || 'Pending') };
    const rec = {};
    HEADERS[APPLICANTS].forEach(function (h) { if (h in a) rec[h] = a[h]; });
    rec.email = email;
    rec.applicant_id = nextId_(sh, 'applicant_id', 'APP-', 4);
    rec.signup_timestamp = new Date();
    rec.applicant_status = 'Pending';
    append_(sh, rec);
    return { ok: true, status: 'Pending' };
  });
  if (res.already) return res;
  res.full = activeCount_() >= CAP;
  const first = String(a.name || '').split(/\s+/)[0];
  if (res.full) {
    sendMail_(email, 'EBBLESS BETA: you\'re on the waitlist', 'Peace ' + first + ',\n\nThanks for wanting to help shape EBBLESS. This feedback round is full right now, so you\'re first in line for the next one. You\'ll hear from me here.\n\nEBBLESS is open to everyone in the meantime, no link needed:\n' + APP_URL + '\n\nMAL GRIOT');
  } else {
    sendMail_(email, 'EBBLESS BETA: you\'re on the list', 'Peace ' + first + ',\n\nGot your signup for the EBBLESS beta community. I\'m going through everyone by hand, so give me a little time. Your tester link comes to this address.\n\nEBBLESS is open to everyone in the meantime, no link needed:\n' + APP_URL + '\n\nMAL GRIOT');
  }
  return res;
}

// Only Active rows in Testers have working access.
function activeTester_(token) {
  token = String(token || '');
  if (!token) return null;
  return records_(sheet_(TESTERS)).filter(function (t) {
    return t.tester_status === 'Active' && String(t.access_token) === token;
  })[0] || null;
}

// wantPlaylist: also return the playlist link they put in the signup form
// (Applicants.Spotify_playlist), for the app to load on first login. Only
// asked for until the app has imported it, so the usual call stays one read.
function me_(token, wantPlaylist, wantMusic) {
  const t = activeTester_(token);
  if (!t) return { ok: true, tester: null };
  // feedback_request_sent (ms epoch, or null if not emailed yet): the worker
  // derives the tester's window end from it (the email says so), using
  // window_days (7 or 14), and from window_start once they've rejoined for a new round.
  const sent = t.feedback_request_sent instanceof Date ? t.feedback_request_sent.getTime() : Date.parse(t.feedback_request_sent);
  const round = nextRound_();
  let signupPlaylist = '', signupMusic = '';
  if ((wantPlaylist || wantMusic) && t.applicant_id) {
    const a = records_(sheet_(APPLICANTS)).filter(function (r) { return r.applicant_id === t.applicant_id; })[0];
    if (a && wantPlaylist) signupPlaylist = String(a.Spotify_playlist || '').trim();
    if (a && wantMusic) signupMusic = String(a.music_preferences || '').trim();
  }
  return { ok: true, tester: { signup_playlist: signupPlaylist, signup_music: signupMusic, id: t.tester_id, number: numFrom_(t.tester_number), label: String(t.tester_number), name: String(t.name).split(/\s+/)[0], feedback_request_sent: sent || null, window_anchor: sent ? (feedbackBase_(t) || null) : null, window_days: windowDays_(t),
    window_start: ms_(t.window_start) || null, rejoin_pending: rejoinOpen_(t), next_round_start: round.at || null, next_round_label: round.label,
    round: roundOf_(t), next_round: nextRoundFor_(t, round), feedback_given: feedbackGiven_(t) } };
}

// The worker's /beta/claim fallback: a Google account whose verified email
// is an Active tester's google_email (the account they signed up with) or
// invite address gets that tester's token (the same thing the invite email
// already gave that inbox). Never called without SHEET_SECRET.
function tokenByEmail_(email, wantPlaylist, wantMusic) {
  email = String(email || '').trim().toLowerCase();
  const same = function (v) { return String(v || '').trim().toLowerCase() === email; };
  const t = email ? records_(sheet_(TESTERS)).filter(function (r) {
    return r.tester_status === 'Active' && r.access_token && (same(r.google_email) || same(r.email));
  })[0] : null;
  if (!t) return { ok: true, tester: null };
  const out = me_(t.access_token, wantPlaylist, wantMusic);
  out.token = String(t.access_token);
  return out;
}

// ---------- rejoining (the "Join the next beta" button on the recap) ----------

// Settings tab: next_round (number, blank = 2) and next_round_start (the
// date it opens, blank = no date yet). {number, at, label}.
function settingVal_(k) {
  const sh = sheet_(SETTINGS);
  const r = (sh ? records_(sh) : []).filter(function (x) { return String(x.setting).trim() === k; })[0];
  return r ? r.value : '';
}
// Settings auto_rejoin (issue #663): anything but off/no/false/stop/0 (a
// blank or missing row too) means a tester whose rejoin passes the feedback
// check is accepted on the spot with a fresh 2 weeks, every round, until the
// owner sets it to off.
function autoRejoin_() {
  return ['off', 'no', 'false', 'stop', '0'].indexOf(String(settingVal_('auto_rejoin')).trim().toLowerCase()) < 0;
}
function nextRound_() {
  const val = settingVal_;
  const at = ms_(val('next_round_start'));
  return { number: parseInt(val('next_round'), 10) || 2, at: at, label: at ? Utilities.formatDate(new Date(at), Session.getScriptTimeZone(), 'MMM d') : '' };
}
// Round a newly accepted applicant joins: next_round once it has opened.
function currentRound_() {
  const r = nextRound_();
  return r.at && r.at <= Date.now() ? r.number : Math.max(1, r.number - 1);
}

function roundOf_(t) { return parseInt(t.round, 10) || 1; }
// The round a rejoin moves this tester into (same rule as acceptRow_).
function nextRoundFor_(t, round) { return Math.max((round || nextRound_()).number, roundOf_(t) + 1); }

// Feedback that unlocks the next round: a beta feedback form (survey or
// feedback page) or the app's Send feedback, sent since this tester's
// current round started. Not thumbs checks or "Ads playing?" ("in-app").
const UNLOCK_SOURCES = ['feedback survey', 'feedback page', 'in-app feedback'];
function feedbackGiven_(t) {
  const sh = sheet_(FEEDBACK);
  if (!sh) return false;
  const since = ms_(t.window_start) || ms_(t.accepted_timestamp);
  return records_(sh).some(function (f) {
    return f.tester_id === t.tester_id && UNLOCK_SOURCES.indexOf(String(f.source)) >= 0 && ms_(f.submitted_timestamp) >= since;
  });
}

// A rejoin request nobody has accepted yet (accepting sets window_start).
function rejoinOpen_(t) {
  const req = ms_(t.rejoin_requested);
  return !!req && req > ms_(t.window_start);
}

// One tap from the recap. Reuses the tester's Applicants row: back to
// Pending, so it sits in the same review queue as new signups. Tapping again
// (any device) while it's open changes nothing.
function rejoin_(token) {
  const t0 = activeTester_(token);
  if (!t0) return { ok: true, tester: null };
  const ash = sheet_(APPLICANTS), tsh = sheet_(TESTERS);
  const res = withLock_(function () {
    ensureHeaders_(ash, HEADERS[APPLICANTS]);
    ensureHeaders_(tsh, HEADERS[TESTERS]);
    const t = records_(tsh).filter(function (x) { return x.tester_id === t0.tester_id; })[0];
    if (!t) return { gone: true };
    if (rejoinOpen_(t)) return { already: true, t: t };
    if (!feedbackGiven_(t)) return { needsFeedback: true, t: t };
    const now = new Date(), stamp = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    const note = 'Rejoin request from ' + t.tester_number + ' ' + stamp + ' (accept to give them a fresh 2 weeks)';
    const a = records_(ash).filter(function (x) { return x.applicant_id && x.applicant_id === t.applicant_id; })[0];
    if (a) {
      setCell_(ash, a._row, 'applicant_status', 'Pending');
      setCell_(ash, a._row, 'rejoin_requested', now);
      setCell_(ash, a._row, 'notes', (a.notes ? a.notes + '\n' : '') + note);
    } else {
      // No Applicants row to reuse (added by hand): give them one, pointed at this tester.
      const id = nextId_(ash, 'applicant_id', 'APP-', 4);
      append_(ash, { applicant_id: id, name: t.name, email: t.email, google_email: t.google_email || '', signup_timestamp: now, applicant_status: 'Pending', rejoin_requested: now, notes: note });
      setCell_(tsh, t._row, 'applicant_id', id);
    }
    setCell_(tsh, t._row, 'rejoin_requested', now);
    return { t: t };
  });
  if (res.gone) return { ok: true, tester: null };
  const round = nextRound_();
  if (res.needsFeedback) return { ok: true, needs_feedback: true, tester: { id: res.t.tester_id }, next_round: nextRoundFor_(res.t, round) };
  if (!res.already && autoRejoin_()) {
    // Auto-accept: same path as setting the applicant to Accepted by hand.
    const t = records_(tsh).filter(function (x) { return x.tester_id === res.t.tester_id; })[0];
    const a = t && records_(ash).filter(function (x) { return x.applicant_id && x.applicant_id === t.applicant_id; })[0];
    if (a) {
      setCell_(ash, a._row, 'applicant_status', 'Accepted');
      acceptRow_(a._row, 'Pending', true);
      const me = me_(token, false, false);
      return { ok: true, already: false, rejoined: true, tester: me.tester || { id: res.t.tester_id }, next_round_start: round.at || null, next_round_label: round.label, next_round: nextRoundFor_(res.t, round) };
    }
  }
  if (!res.already) {
    const first = String(res.t.name || '').split(/\s+/)[0];
    sendMail_(res.t.email, 'EBBLESS BETA: you\'re on the list for the next round', 'Peace ' + first + ',\n\nThanks for the feedback. Got it, you want in on the next EBBLESS beta round' +
      (round.at > Date.now() ? ' (it starts ' + round.label + ')' : '') + '. I\'m going through everyone by hand. If you\'re in, you\'ll hear from me here, and your library and history will be waiting.\n\nMAL GRIOT');
  }
  return { ok: true, already: !!res.already, tester: { id: res.t.tester_id }, next_round_start: round.at || null, next_round_label: round.label, next_round: nextRoundFor_(res.t, round) };
}

function saveShot_(dataUrl, name) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return '';
  const props = PropertiesService.getScriptProperties();
  let folder;
  try { folder = DriveApp.getFolderById(props.getProperty('SHOTS_FOLDER_ID')); } catch (err) { folder = null; }
  if (!folder) { folder = DriveApp.createFolder(SHOTS_FOLDER); props.setProperty('SHOTS_FOLDER_ID', folder.getId()); }
  const ext = m[1].split('/')[1].replace('jpeg', 'jpg');
  return folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name + '.' + ext)).getUrl();
}

function report_(b) {
  const t = activeTester_(b.token);
  if (!t) return { ok: true, tester: null };
  const bug = b.kind === 'bug';
  const f = b.fields || {};
  const id = withLock_(function () {
    const sh = sheet_(bug ? BUGS : FEEDBACK);
    ensureHeaders_(sh, HEADERS[bug ? BUGS : FEEDBACK]);   // new columns land without re-running setup
    const id = bug ? nextId_(sh, 'bug_id', 'EBB-TEST-', 4) : nextId_(sh, 'feedback_id', 'EBB-FB-', 4);
    const rec = {};
    HEADERS[bug ? BUGS : FEEDBACK].forEach(function (h) { if (h in f) rec[h] = f[h]; });
    rec[bug ? 'bug_id' : 'feedback_id'] = id;
    rec.tester_id = t.tester_id;
    rec.tester_number = t.tester_number;
    rec.submitted_timestamp = new Date();
    append_(sh, rec);
    return id;
  });
  if (b.screenshot) {
    const url = saveShot_(b.screenshot, id);
    if (url) {
      const sh = sheet_(bug ? BUGS : FEEDBACK);
      const row = records_(sh).filter(function (r) { return r[bug ? 'bug_id' : 'feedback_id'] === id; })[0];
      if (row) setCell_(sh, row._row, 'screenshot', url);
    }
  }
  return { ok: true, id: id, tester: { id: t.tester_id, number: numFrom_(t.tester_number) } };
}

// ---------- admin page (worker/src/admin.js, behind ADMIN_TOKEN) ----------

// What the admin page may change, by tab. Everything else is read-only there.
// Keep in sync with ADMIN_EDITABLE in worker/src/admin.js.
const ADMIN_EDITABLE = {};
ADMIN_EDITABLE[TESTERS] = { key: 'tester_id', cols: {
  tester_status: { options: TESTER_STATUSES }, notes: { max: 5000 }, name: { max: 80 }, email: { email: true },
  exclude_from_analytics: { bool: true } } };
ADMIN_EDITABLE[APPLICANTS] = { key: 'applicant_id', cols: {
  applicant_status: { options: APPLICANT_STATUSES }, notes: { max: 5000 } } };
ADMIN_EDITABLE[FEEDBACK] = { key: 'feedback_id', cols: {
  publish: { bool: true }, public_quote: { max: 400 } } };
// Never sent to the admin page: tester link tokens (and the links that carry them).
const ADMIN_HIDDEN = { access_token: true, access_link: true };
const ADMIN_TABS = [TESTERS, APPLICANTS, ANALYTICS, FEEDBACK, BUGS];

function plain_(v) { return v instanceof Date ? v.toISOString() : v; }
function adminRecord_(r) {
  const o = {};
  Object.keys(r).forEach(function (k) { if (k !== '_row' && !ADMIN_HIDDEN[k]) o[k] = plain_(r[k]); });
  return o;
}

// Every admin tab as { headers (sheet order), rows }.
function adminList_() {
  const tabs = {};
  ADMIN_TABS.forEach(function (name) {
    const sh = sheet_(name);
    if (!sh) { tabs[name] = { headers: [], rows: [] }; return; }
    const c = cols_(sh);
    const headers = Object.keys(c).filter(function (h) { return !ADMIN_HIDDEN[h]; }).sort(function (a, b) { return c[a] - c[b]; });
    tabs[name] = { headers: headers, rows: records_(sh).filter(function (r) { return r[headers[0]] !== ''; }).map(adminRecord_) };
  });
  return { ok: true, tabs: tabs, cap: CAP };
}

// One cell, found by the row's id (not row number, rows can move). `prev` is
// the value the admin page last saw; if the Sheet has changed since, nothing
// is written. Setting an applicant to Accepted or a tester back to Active runs
// the same flow as editing the Sheet by hand (script edits don't fire
// onBetaEdit).
function adminUpdate_(b) {
  const spec = ADMIN_EDITABLE[b.tab];
  const col = spec && spec.cols[b.column];
  if (!col) return { ok: true, updated: false, reason: 'not_editable' };
  let value = b.value;
  if (col.options && col.options.indexOf(value) < 0) return { ok: true, updated: false, reason: 'bad_value' };
  if (col.bool) { if (typeof value !== 'boolean') return { ok: true, updated: false, reason: 'bad_value' }; }
  else if (!col.options) {
    value = String(value == null ? '' : value).slice(0, col.max || 200);
    if (col.email && value && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return { ok: true, updated: false, reason: 'bad_value' };
  }
  const sh = sheet_(b.tab);
  const res = withLock_(function () {
    const r = records_(sh).filter(function (x) { return String(x[spec.key]) === String(b.id) && String(b.id) !== ''; })[0];
    if (!r) return { reason: 'not_found' };
    if ('prev' in b && String(plain_(r[b.column])) !== String(b.prev == null ? '' : b.prev)) return { reason: 'conflict', current: plain_(r[b.column]) };
    setCell_(sh, r._row, b.column, safe_(value));
    return { row: r._row, previous: String(r[b.column]) };
  });
  if (res.reason) return { ok: true, updated: false, reason: res.reason, current: res.current };
  let message = '';
  if (b.tab === APPLICANTS && b.column === 'applicant_status' && value === 'Accepted' && res.previous !== 'Accepted') message = acceptRow_(res.row, res.previous) || '';
  if (b.tab === TESTERS && b.column === 'tester_status' && value === 'Active' && res.previous !== 'Active') message = reactivateRow_(res.row, res.previous) || '';
  const rec = records_(sh).filter(function (x) { return x._row === res.row; })[0];
  return { ok: true, updated: true, record: rec ? adminRecord_(rec) : null, message: message };
}

// ---------- testimonials (public, GET /beta/testimonials) ----------

// Feedback the owner ticked `publish` on and wrote a `public_quote` for,
// newest first. Only the quote and the tester's number ever leave the Sheet.
function testimonials_() {
  const sh = sheet_(FEEDBACK);
  if (!sh) return { ok: true, items: [] };
  const time = function (v) { const t = v instanceof Date ? v.getTime() : Date.parse(v); return isNaN(t) ? 0 : t; };
  const items = records_(sh)
    .filter(function (r) { return (r.publish === true || String(r.publish).toUpperCase() === 'TRUE') && String(r.public_quote || '').trim(); })
    .sort(function (a, b) { return time(b.submitted_timestamp) - time(a.submitted_timestamp); })
    .slice(0, 30)
    .map(function (r) { return { quote: String(r.public_quote).trim().slice(0, 400), number: numFrom_(r.tester_number) }; });
  return { ok: true, items: items };
}

// ---------- analytics ----------

function day_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function dayDiff_(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }

// One batched usage ping from the app (worker already validated and clamped
// it): adds the counts to the tester's Analytics row, creating it on first use.
function activity_(b) {
  const t = activeTester_(b.token);
  if (!t) return { ok: true, tester: null };
  // Ticked on the Testers tab (e.g. your own devices): accepted, not recorded.
  if (t.exclude_from_analytics === true) return { ok: true, tester: { id: t.tester_id } };
  const d = b.delta || {}, now = new Date(), today = day_(now);
  withLock_(function () {
    const ss = ss_();
    const sh = ss.getSheetByName(ANALYTICS) || ss.insertSheet(ANALYTICS);
    ensureHeaders_(sh, HEADERS[ANALYTICS]);
    const c = cols_(sh);
    let r = records_(sh).filter(function (x) { return x.tester_id === t.tester_id; })[0];
    if (!r) {
      append_(sh, { tester_number: t.tester_number, tester_id: t.tester_id, first_active: now });
      r = records_(sh).filter(function (x) { return x.tester_id === t.tester_id; })[0];
    }
    const add = function (h, v) { r[h] = (Number(r[h]) || 0) + (Number(v) || 0); };
    add('sessions', d.sessions);
    r.listening_minutes = Math.round(((Number(r.listening_minutes) || 0) + (Number(d.listenSec) || 0) / 60) * 10) / 10;
    add('songs_played', d.songs);
    add('playlists_played', d.playlists);
    add('playlists_added', d.imports);
    add('plays_tapped', d.playTapped);
    add('plays_started', d.playStarted);
    add('plays_failed', d.playFailed);
    FEATURES.forEach(function (f) { if (d.features && d.features[f]) add('uses_' + f, d.features[f]); });
    const days = String(r.active_days || '').split(',').filter(Boolean);
    if (days.indexOf(today) < 0) days.push(today);
    const first = r.first_active instanceof Date ? day_(r.first_active) : days[0];
    r.active_days = "'" + days.slice(-120).join(',');   // ' keeps a lone date as text
    r.days_active = days.length;
    // Came back on a later day within a week of their first day.
    r.returned_within_7d = days.some(function (x) { const n = dayDiff_(first, x); return n >= 1 && n <= 7; }) ? 'Yes' : 'No';
    r.last_active = now;
    const row = sh.getRange(r._row, 1, 1, sh.getLastColumn()).getValues()[0];
    Object.keys(c).forEach(function (h) { if (h !== 'days_since_active' && h in r && h !== '_row') row[c[h]] = r[h]; });
    sh.getRange(r._row, 1, 1, row.length).setValues([row]);
    sh.getRange(r._row, c.days_since_active + 1).setFormulaR1C1('=IF(RC' + (c.last_active + 1) + '="","",ROUND(NOW()-RC' + (c.last_active + 1) + ',1))');
  });
  return { ok: true, tester: { id: t.tester_id } };
}

// ---------- accepting applicants ----------

// Applicant row -> Tester row. Called when applicant_status becomes Accepted.
// The cap only closes public signups; accepting by hand can go over it.
function acceptRow_(rowNum, previous, auto) {
  const ash = sheet_(APPLICANTS), tsh = sheet_(TESTERS);
  const result = withLock_(function () {
    const a = records_(ash).filter(function (r) { return r._row === rowNum; })[0];
    if (!a || !a.applicant_id) return { msg: 'Row ' + rowNum + ' has no applicant_id, nothing done.' };
    const testers = records_(tsh);
    const existing = testers.filter(function (t) { return t.applicant_id === a.applicant_id; })[0];
    if (existing && rejoinOpen_(existing)) {
      // A rejoin: same tester row, number and token (history stays), fresh 7
      // days from window_start, never before the next round opens.
      const round = nextRound_();
      // auto (auto_rejoin): the window opens now, not at next_round_start.
      const start = new Date(auto ? Date.now() : Math.max(Date.now(), round.at));
      setCell_(tsh, existing._row, 'window_start', start);
      // Never backwards, in case next_round wasn't bumped after a round opened.
      setCell_(tsh, existing._row, 'round', Math.max(round.number, (parseInt(existing.round, 10) || 1) + 1));
      if (existing.tester_status !== 'Active') setCell_(tsh, existing._row, 'tester_status', 'Active');
      return { rejoined: existing, start: start, row: existing._row };
    }
    if (existing) return { msg: a.name + ' is already ' + existing.tester_number + ' (' + existing.tester_status + ').' };
    const active = testers.filter(function (t) { return t.tester_status === 'Active'; }).length;
    // Numbers are never reused: next after the highest ever handed out.
    const n = testers.reduce(function (m, t) { return Math.max(m, numFrom_(t.tester_number)); }, 0) + 1;
    const id = 't' + hex_(12);
    const t = {
      tester_id: id, tester_number: testerLabel_(n), applicant_id: a.applicant_id, name: a.name, email: a.email, google_email: a.google_email || '',
      accepted_timestamp: new Date(), access_token: id + '-' + hex_(32), tester_status: 'Active', round: currentRound_(),
    };
    t.access_link = accessLink_(t.access_token);
    ensureHeaders_(tsh, HEADERS[TESTERS]);   // google_email lands without re-running setup
    const newRow = append_(tsh, t);
    return { tester: t, row: newRow, over: active >= CAP ? active + 1 : 0 };
  });
  if (result.rejoined) return rejoinAccepted_(result);
  if (!result.tester) { toast_(result.msg); return result.msg; }
  const t = result.tester;
  const err = sendMail_(t.email, 'You\'re in: ' + t.tester_number, inviteText_(t));
  setCell_(tsh, result.row, 'notes', err ? 'Invite NOT emailed: ' + err : 'Invite emailed ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'));
  const msg = t.name + ' is ' + t.tester_number + (err ? '. Invite email failed, see notes.' : '. Invite emailed.')
    + (result.over ? ' That makes ' + result.over + ' active, over the ' + CAP + ' cap.' : '');
  toast_(msg);
  return msg;
}

function rejoinAccepted_(result) {
  const t = result.rejoined, tsh = sheet_(TESTERS);
  const later = result.start.getTime() > Date.now() + 60000;
  const when = Utilities.formatDate(result.start, Session.getScriptTimeZone(), 'MMM d');
  const first = String(t.name || '').split(/\s+/)[0];
  const err = sendMail_(t.email, 'You\'re back in: ' + t.tester_number, 'Peace ' + first + ',\n\nYou\'re in for the next EBBLESS beta round. ' +
    (later ? 'It opens ' + when + ', and your 2 weeks start then.' : 'Your fresh 2 weeks start now.') +
    ' Same link as before, and your library and history are right where you left them:\n' + accessLink_(t.access_token) + '\n\nMAL GRIOT');
  const note = (err ? 'Rejoin email NOT sent: ' + err : 'Rejoin accepted, emailed') + ' ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') + ', window starts ' + when;
  setCell_(tsh, result.row, 'notes', (t.notes ? t.notes + '\n' : '') + note);
  const msg = t.name + ' (' + t.tester_number + ') rejoined for the next round. Fresh 2 weeks from ' + when + (err ? '. Email failed, see notes.' : '. Emailed.');
  toast_(msg);
  return msg;
}

// Inactive -> Active again. Allowed over the cap (it only closes public
// signups); just say so.
function reactivateRow_(rowNum, previous) {
  const tsh = sheet_(TESTERS);
  return withLock_(function () {
    const testers = records_(tsh);
    const t = testers.filter(function (r) { return r._row === rowNum; })[0];
    if (!t || !t.tester_id) return '';
    const active = testers.filter(function (r) { return r.tester_status === 'Active'; }).length;
    if (active > CAP) {
      const msg = t.tester_number + ' is Active again. That makes ' + active + ' active, over the ' + CAP + ' cap.';
      toast_(msg);
      return msg;
    }
    return '';
  });
}

// Installable on-edit trigger (created by setup). Simple onEdit can't send
// mail, which is why this isn't named onEdit.
function onBetaEdit(e) {
  const sh = e.range.getSheet(), name = sh.getName();
  if (name !== APPLICANTS && name !== TESTERS) return;
  const c = cols_(sh);
  const col = name === APPLICANTS ? c.applicant_status : c.tester_status;
  if (col == null) return;
  const c0 = e.range.getColumn(), r0 = e.range.getRow(), nr = e.range.getNumRows();
  if (col + 1 < c0 || col + 1 > c0 + e.range.getNumColumns() - 1) return;
  const single = nr === 1 && e.range.getNumColumns() === 1;
  for (let r = Math.max(2, r0); r < r0 + nr; r++) {
    const val = String(sh.getRange(r, col + 1).getValue()).trim();
    if (name === APPLICANTS && val === 'Accepted') acceptRow_(r, single ? e.oldValue : '');
    if (name === TESTERS && val === 'Active') reactivateRow_(r, single ? e.oldValue : '');
  }
}

// ---------- menu ----------

function onOpen() {
  SpreadsheetApp.getUi().createMenu('EBBLESS Beta')
    .addItem('Accept selected applicants', 'acceptSelected')
    .addItem('Resend invite to selected testers', 'resendSelected')
    .addSeparator()
    .addItem('Come-back email: dry run (tests to me only)', 'comebackDryRun')
    .addItem('Come-back email: SEND real batch...', 'comebackSendReal')
    .addSeparator()
    .addItem('Set up / repair sheet', 'setup')
    .addToUi();
}

function selectedRows_(name) {
  const sh = ss_().getActiveSheet();
  if (sh.getName() !== name) { SpreadsheetApp.getUi().alert('Select rows on the ' + name + ' tab first.'); return []; }
  const rows = [];
  sh.getActiveRangeList().getRanges().forEach(function (rg) {
    for (let r = rg.getRow(); r < rg.getRow() + rg.getNumRows(); r++) if (r >= 2) rows.push(r);
  });
  return rows;
}

function acceptSelected() {
  const sh = sheet_(APPLICANTS), c = cols_(sh);
  selectedRows_(APPLICANTS).forEach(function (r) {
    const prev = String(sh.getRange(r, c.applicant_status + 1).getValue());
    sh.getRange(r, c.applicant_status + 1).setValue('Accepted');
    acceptRow_(r, prev);
  });
}

function resendSelected() {
  const sh = sheet_(TESTERS);
  const recs = records_(sh);
  selectedRows_(TESTERS).forEach(function (r) {
    const t = recs.filter(function (x) { return x._row === r; })[0];
    if (!t || !t.access_token) return;
    if (t.tester_status !== 'Active') { toast_(t.tester_number + ' is Inactive, invite not sent.'); return; }
    const err = sendMail_(t.email, 'You\'re in: ' + t.tester_number, inviteText_(t));
    toast_(err ? 'Email to ' + t.name + ' failed: ' + err : 'Invite re-sent to ' + t.name + '.');
  });
}

// ---------- setup ----------

// Installs just the two triggers. The hourly feedback-email trigger exists
// only if setup() ran after that feature shipped; if it never did, no tester
// ever gets the feedback email, so their window never starts and nothing
// deactivates. Run this once from the Apps Script editor (approve the prompt).
function installTriggers() {
  const ss = ss_();
  ScriptApp.getProjectTriggers().forEach(function (tr) {
    if (tr.getHandlerFunction() === 'onBetaEdit' || tr.getHandlerFunction() === 'sendFeedbackRequests') ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger('onBetaEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('sendFeedbackRequests').timeBased().everyHours(1).create();
}

function colLetter_(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

function setup() {
  const ss = ss_(), props = PropertiesService.getScriptProperties();
  props.setProperty('SHEET_ID', ss.getId());
  [APPLICANTS, TESTERS, FEEDBACK, BUGS, ANALYTICS].forEach(function (name) {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    ensureHeaders_(sh, HEADERS[name]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold');
  });
  const ash = ss.getSheetByName(APPLICANTS), tsh = ss.getSheetByName(TESTERS);
  const dv = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };
  ash.getRange(2, cols_(ash).applicant_status + 1, ash.getMaxRows() - 1, 1).setDataValidation(dv(APPLICANT_STATUSES));
  tsh.getRange(2, cols_(tsh).tester_status + 1, tsh.getMaxRows() - 1, 1).setDataValidation(dv(TESTER_STATUSES));
  tsh.getRange(2, cols_(tsh).exclude_from_analytics + 1, tsh.getMaxRows() - 1, 1).insertCheckboxes();
  // Existing rows only: blank checkboxes count as content, and new feedback is appended after the last row.
  const fsh = ss.getSheetByName(FEEDBACK);
  if (fsh.getLastRow() > 1) fsh.getRange(2, cols_(fsh).publish + 1, fsh.getLastRow() - 1, 1).insertCheckboxes();

  const dash = ss.getSheetByName(DASHBOARD) || ss.insertSheet(DASHBOARD);
  const aS = colLetter_(cols_(ash).applicant_status), tS = colLetter_(cols_(tsh).tester_status);
  const A = "'" + APPLICANTS + "'!", T = "'" + TESTERS + "'!";
  const nsh = ss.getSheetByName(ANALYTICS), nc = cols_(nsh), N = "'" + ANALYTICS + "'!";
  const nCol = function (h) { const l = colLetter_(nc[h]); return N + l + '2:' + l; };
  const week = 'NOW()-7';
  const rows = [
    ['APPLICANTS', ''],
    ['Total applicants', '=COUNTA(' + A + 'A2:A)'],
    ['Pending', '=COUNTIF(' + A + aS + '2:' + aS + ',"Pending")'],
    ['Waitlisted', '=COUNTIF(' + A + aS + '2:' + aS + ',"Waitlisted")'],
    ['Accepted', '=COUNTIF(' + A + aS + '2:' + aS + ',"Accepted")'],
    ['Rejected', '=COUNTIF(' + A + aS + '2:' + aS + ',"Rejected")'],
    ['', ''],
    ['TESTERS', ''],
    ['Active testers', '=COUNTIF(' + T + tS + '2:' + tS + ',"Active")'],
    ['Inactive testers', '=COUNTIF(' + T + tS + '2:' + tS + ',"Inactive")'],
    ['Active tester capacity', '=B9&" / ' + CAP + '"'],
    ['Spots remaining', '=MAX(0,' + CAP + '-B9)'],
    ['', ''],
    ['FEEDBACK', ''],
    ['Total feedback submissions', "=COUNTA('" + FEEDBACK + "'!A2:A)"],
    ['', ''],
    ['BUGS', ''],
    ['Total bug reports', "=COUNTA('" + BUGS + "'!A2:A)"],
    ['', ''],
    ['ACTIVITY (Analytics tab, anonymous)', ''],
    ['Testers who opened the app', '=COUNTA(' + nCol('tester_id') + ')'],
    ['Active in the last 24 hours', '=COUNTIF(' + nCol('last_active') + ',">="&(NOW()-1))'],
    ['Active in the last 7 days', '=COUNTIF(' + nCol('last_active') + ',">="&(' + week + '))'],
    ['Total listening hours', '=ROUND(SUM(' + nCol('listening_minutes') + ')/60,1)'],
    ['Avg sessions per tester', '=IFERROR(ROUND(AVERAGE(' + nCol('sessions') + '),1),0)'],
    ['Songs played', '=SUM(' + nCol('songs_played') + ')'],
    ['Playlists played', '=SUM(' + nCol('playlists_played') + ')'],
    // Cohort: testers whose first day is at least 7 days back, so everyone
    // counted has had the full week to come back.
    ['7-day return (eligible testers)', '=COUNTIF(' + nCol('first_active') + ',"<="&(' + week + '))'],
    ['7-day return (came back)', '=COUNTIFS(' + nCol('first_active') + ',"<="&(' + week + '),' + nCol('returned_within_7d') + ',"Yes")'],
    ['7-day return rate', '=IFERROR(TEXT(B29/B28,"0%"),"-")'],
    // First play (added after the rows above so none of them move). A tester's plays_* cells stay blank
    // until their first ping from the new app build, then hold a number (0 included), so every row below
    // counts only testers seen since the Sheet and worker shipped (one still on the old app build shows 0 until it updates); testers not seen since are blank and count in none.
    ['', ''],
    ['FIRST PLAY (Analytics tab, anonymous)', ''],
    ['Testers who tapped play', '=COUNTIF(' + nCol('plays_tapped') + ',">0")'],
    ['Testers whose play started', '=COUNTIF(' + nCol('plays_started') + ',">0")'],
    ['Opened, tapped play, never started', '=COUNTIF(' + nCol('plays_tapped') + ',">0")-COUNTIFS(' + nCol('plays_tapped') + ',">0",' + nCol('plays_started') + ',">0")'],
    ['Opened since release, never tapped play', '=COUNTIF(' + nCol('plays_tapped') + ',"=0")'],
    ['Play timeouts or errors', '=SUM(' + nCol('plays_failed') + ')'],
  ];
  dash.clear();
  dash.getRange(1, 1, rows.length, 2).setValues(rows);
  [1, 8, 14, 17, 20, 32].forEach(function (r) { dash.getRange(r, 1).setFontWeight('bold'); });
  // Feature usage: sessions using each feature, summed across testers.
  const fRows = [['FEATURE USAGE (sessions)', '']].concat(FEATURES.map(function (f) { return [f.replace(/_/g, ' '), '=SUM(' + nCol('uses_' + f) + ')']; }));
  dash.getRange(1, 4, fRows.length, 2).setValues(fRows);
  dash.getRange(1, 4).setFontWeight('bold');
  dash.setColumnWidth(4, 200);
  ss.setRecalculationInterval(SpreadsheetApp.RecalculationInterval.HOUR);   // keeps NOW()-based counts fresh
  nsh.hideColumns(nc.active_days + 1);
  dash.setColumnWidth(1, 220);
  ss.setActiveSheet(dash);
  ss.moveActiveSheet(1);
  // Settings: one row per setting. next_round_start is the date the next beta
  // round opens (blank = no date yet; rejoins still queue up).
  const set = ss.getSheetByName(SETTINGS) || ss.insertSheet(SETTINGS);
  ensureHeaders_(set, ['setting', 'value', 'about']);
  set.setFrozenRows(1);
  [['next_round', 2, 'Round number accepted rejoins move into (Testers.round). Bump it once that round has opened, before the next one.'],
   ['next_round_start', '', 'Date that round opens. Accepted rejoins get a fresh 2 weeks from this date (or from when you accept, if later). Testers see it on the Join the next beta button.'],
   ['auto_rejoin', 'on', 'on = a tester who rejoins (after sending feedback) is accepted automatically with a fresh 2 weeks, every round, until you stop it. Set to off to go back to accepting rejoins by hand.']]
    .forEach(function (d) {
      if (!records_(set).some(function (r) { return String(r.setting).trim() === d[0]; })) append_(set, { setting: d[0], value: d[1], about: d[2] });
    });
  const dateRow = records_(set).filter(function (r) { return String(r.setting).trim() === 'next_round_start'; })[0];
  if (dateRow) set.getRange(dateRow._row, cols_(set).value + 1).setNumberFormat('yyyy-mm-dd');
  // Everyone from before rounds existed is round 1.
  records_(tsh).forEach(function (t) { if (t.tester_id && t.round === '') setCell_(tsh, t._row, 'round', 1); });
  const def = ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0) ss.deleteSheet(def);

  ScriptApp.getProjectTriggers().forEach(function (tr) {
    if (tr.getHandlerFunction() === 'onBetaEdit' || tr.getHandlerFunction() === 'sendFeedbackRequests') ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger('onBetaEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('sendFeedbackRequests').timeBased().everyHours(1).create();

  let secret = props.getProperty('SHEET_SECRET');
  if (!secret) { secret = hex_(48); props.setProperty('SHEET_SECRET', secret); }
  SpreadsheetApp.getUi().alert('EBBLESS Beta is set up.\n\nShared secret for the worker (SHEET_SECRET):\n\n' + secret +
    '\n\nNext: Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone), then set SHEET_URL and SHEET_SECRET on the worker.');
}
