#!/usr/bin/env node
// Come-back newsletter sender (T-0013) in tools/beta-sheet.gs. Loads the real script into a vm with
// fake Apps Script services and an in-memory Sheet. Nothing is sent anywhere.
// Usage: node scripts/test-comeback-email.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'beta-sheet.gs'), 'utf8');

// ---- fake Sheet: a tab is a 2D array, first row = headers ----
function fakeSheet(rows) {
  const sh = {
    rows, writes: 0,
    getLastRow: () => sh.rows.length,
    getLastColumn: () => Math.max(...sh.rows.map(r => r.length)),
    getMaxRows: () => sh.rows.length + 5,
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push((sh.rows[r - 1 + i] || [])[c - 1 + j] ?? ''); out.push(row); } return out; },
        setValue: (v) => { sh.writes++; sh.rows[r - 1] = sh.rows[r - 1] || []; sh.rows[r - 1][c - 1] = v; },
        setValues: (vals) => { sh.writes++; vals.forEach((row, i) => row.forEach((v, j) => { sh.rows[r - 1 + i] = sh.rows[r - 1 + i] || []; sh.rows[r - 1 + i][c - 1 + j] = v; })); return { setFontWeight() {} }; },
        setFontWeight() {},
      };
    },
  };
  return sh;
}
const TH = ['tester_id', 'tester_number', 'name', 'email', 'access_token', 'tester_status', 'exclude_from_analytics'];
const AH = ['tester_number', 'tester_id', 'songs_played'];
function world(opts = {}) {
  const t = (n, o = {}) => [`T${n}`, 'EBBLESS TESTER #' + String(n).padStart(3, '0'), o.name ?? 'Ana Lee', o.email ?? `t${n}@example.com`, o.token ?? `tok${n}`, o.status ?? 'Active', o.excl ?? false];
  const testers = fakeSheet([TH.slice(),
    t(1), t(2, { name: '<b>"Bo"&\'s</b> Smith' }), t(3, { status: 'Inactive' }), t(4, { excl: true }), t(5, { email: 'not an email' }),
    t(6), t(7, { token: '' }), t(8), t(9)]);
  const analytics = fakeSheet([AH.slice(), ['EBBLESS TESTER #001', 'T1', 0], ['EBBLESS TESTER #002', 'T2', 12], ['EBBLESS TESTER #003', 'T3', 0], ['EBBLESS TESTER #004', 'T4', 0],
    ['EBBLESS TESTER #005', 'T5', 0], ['EBBLESS TESTER #006', 'T6', 3], ['EBBLESS TESTER #007', 'T7', 0], ['EBBLESS TESTER #009', 'T9', 0]]);   // 8 has no analytics row
  const settings = fakeSheet([['setting', 'value'], ['comeback_test_email', opts.testEmail ?? 'ceo@example.com']]);
  const tabs = { Testers: testers, Analytics: analytics, Settings: settings };
  const sent = [], logs = [];
  const failFor = opts.failFor || [];
  const ctx = {
    SpreadsheetApp: { getActive: () => ({ getSheetByName: n => tabs[n] || null, toast() {}, getId: () => 'x' }), getUi() { throw new Error('no ui in tests'); } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    MailApp: { getRemainingDailyQuota: () => opts.quota ?? 100, sendEmail(o) { if (failFor.includes(o.to)) throw new Error('boom'); sent.push(o); } },
    GmailApp: { getAliases: () => [], sendEmail() { throw new Error('unexpected'); } },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }), getScriptTimeZone: () => 'UTC' },
    Utilities: { sleep() {}, getUuid: () => 'u-u', formatDate: () => '' },
    Logger: { log: m => logs.push(m) },
    PropertiesService: {}, ScriptApp: {}, ContentService: {}, DriveApp: {}, console,
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  // sendMail_ checks who we run as; make the fake account the sender so MailApp is used
  vm.runInContext('Session.getEffectiveUser = () => ({ getEmail: () => FROM_EMAIL });', ctx);
  return { ctx, tabs, sent, logs, run: code => vm.runInContext(code, ctx) };
}
const snapshot = w => JSON.stringify([w.tabs.Testers.rows, w.tabs.Analytics.rows]);

let pass = 0;
const check = (name, fn) => { fn(); pass++; console.log('ok  ' + name); };
const html = (w, f, l, v) => w.ctx.comebackHtml_(f, l, v);

// ---- template ----
check('version choice: 0 is A, 1+ is B, blank or odd is unknown', () => {
  const w = world();
  assert.strictEqual(w.ctx.comebackVersion_(0), 'A');
  assert.strictEqual(w.ctx.comebackVersion_('0'), 'A');
  assert.strictEqual(w.ctx.comebackVersion_(1), 'B');
  assert.strictEqual(w.ctx.comebackVersion_(250), 'B');
  ['', null, undefined, 'abc', -1].forEach(v => assert.strictEqual(w.ctx.comebackVersion_(v), '', String(v)));
});
check('A has the Start here card and the never-played opening; B does not', () => {
  const w = world(), L = 'https://x.test/?t=abc';
  const a = html(w, 'Ana', L, 'A'), b = html(w, 'Ana', L, 'B');
  assert(a.includes('One tap to your first song') && a.includes('start-here.jpg') && a.includes('never got as far as a song'));
  assert(!b.includes('One tap to your first song') && !b.includes('start-here.jpg') && !b.includes('Start here') && b.includes('You tested EBBLESS back in October'));
  const ta = w.ctx.comebackText_('Ana', L, 'A'), tb = w.ctx.comebackText_('Ana', L, 'B');
  assert(ta.includes('Tap Enter, then tap Start here') && ta.includes('never got as far as a song'));
  assert(!tb.includes('Start here') && tb.includes('You tested EBBLESS back in October'));
  [a, b, ta, tb].forEach(x => assert(x.includes('Peace, Ana.') && !/\bHey\b/.test(x)));
  assert(ta.includes(L) && tb.includes(L));
});
check('every placeholder is filled, images are absolute, no stray braces', () => {
  const w = world(), L = 'https://x.test/?t=abc';
  ['A', 'B'].forEach(v => {
    const h = html(w, 'Ana', L, v), t = w.ctx.comebackText_('Ana', L, v);
    assert(!/\{first\}|\{link\}|undefined|\[object/.test(h + t));
    const srcs = [...h.matchAll(/<img[^>]* src="([^"]+)"/g)].map(m => m[1]);
    assert(srcs.length === (v === 'A' ? 4 : 3));
    srcs.forEach(s => { assert(s.startsWith('https://malgriot.github.io/EBBLESS/newsletter/2026-11/'), s); assert(fs.existsSync(path.join(__dirname, '..', 'newsletter', '2026-11', s.split('/').pop())), s); });
    assert.strictEqual((h.match(/href="https:\/\/x\.test\/\?t=abc"/g) || []).length, 4);
  });
});
check('a name with HTML characters and quotes is escaped everywhere in the HTML', () => {
  const w = world();
  const h = html(w, '<img src=x onerror=alert(1)>', 'https://x.test/', 'B');
  assert(!h.includes('<img src=x') && !h.includes('onerror=alert(1)>') && h.includes('Peace, &lt;img'));
  const h2 = html(w, '"><script>alert(1)</script>', 'https://x.test/', 'A');
  assert(!h2.includes('<script') && h2.includes('&quot;&gt;&lt;script&gt;'));
  assert(h2.includes('Peace, &quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;.'));
  assert.strictEqual(w.ctx.comebackEsc_(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
});
check('the link is escaped in href and text, even with quotes', () => {
  const w = world();
  const h = html(w, 'Ana', 'https://x.test/?t=a"b<c>&d', 'B');
  assert(!h.includes('a"b<c>') && h.includes('?t=a&quot;b&lt;c&gt;&amp;d'));
});
check('empty, blank or odd first names fall back to friend; long ones are capped', () => {
  const w = world();
  ['', '   ', null, undefined, '\n\t'].forEach(n => assert.strictEqual(w.ctx.comebackFirst_(n), 'friend'));
  assert.strictEqual(w.ctx.comebackFirst_('  Mary Jane Watson'), 'Mary');
  assert.strictEqual(w.ctx.comebackFirst_('x'.repeat(100)).length, 40);
  assert(html(w, '', 'https://x.test/', 'A').includes('Peace, friend.'));
  assert(w.ctx.comebackText_('', 'https://x.test/', 'B').startsWith('Peace, friend.'));
});
check('no en or em dashes in the script, the emails or the test list', () => {
  const w = world();
  const all = src + html(w, 'Ana', 'https://x.test/', 'A') + html(w, 'Ana', 'https://x.test/', 'B') + w.ctx.comebackText_('Ana', 'l', 'A');
  assert(!/[\u2013\u2014]/.test(all) && !/\\u201[34]/.test(all));
});
check('number list parsing', () => {
  const w = world();
  assert.deepStrictEqual([...w.ctx.comebackNumbers_('12, 15 EBBLESS TESTER #019; 12 0 x')], [12, 15, 19]);
  assert.deepStrictEqual([...w.ctx.comebackNumbers_('')], []);
  assert.deepStrictEqual([...w.ctx.comebackNumbers_(null)], []);
});

// ---- decisions ----
check('skip reasons by tester number, version from Analytics', () => {
  const w = world();
  const d = n => w.run(`comebackPlan_([${n}])[0]`);
  assert.strictEqual(d(1).version, 'A');
  assert.strictEqual(d(2).version, 'B');
  assert.strictEqual(d(3).skip, 'inactive');
  assert.strictEqual(d(4).skip, 'excluded');
  assert.strictEqual(d(5).skip, 'bad_email');
  assert.strictEqual(d(7).skip, 'no_token');
  assert.strictEqual(d(8).skip, 'no_analytics');
  assert.strictEqual(d(99).skip, 'not_found');
});
check('opt-out values', () => {
  const w = world();
  [true, 'yes', 'x', 'STOP'].forEach(v => assert.strictEqual(w.ctx.comebackOptedOut_(v), true, String(v)));
  [false, '', 'no', 'FALSE', '0', null, undefined].forEach(v => assert.strictEqual(w.ctx.comebackOptedOut_(v), false, String(v)));
});

// ---- dry run ----
check('dry run: two [TEST] emails to the settings address, Testers and Analytics untouched', () => {
  const w = world();
  const before = snapshot(w);
  const r = w.run('comebackRun_([1, 2, 3], false)');
  assert.strictEqual(r.testsSent, 2);
  assert.strictEqual(w.sent.length, 2);
  w.sent.forEach(o => { assert.strictEqual(o.to, 'ceo@example.com'); assert(o.subject.startsWith('[TEST] EBBLESS has changed a lot since October')); assert(o.htmlBody && o.body); });
  assert(w.sent[0].subject.includes('version A') && w.sent[1].subject.includes('version B'));
  assert.strictEqual(snapshot(w), before);
  assert.strictEqual(w.tabs.Testers.writes, 0);
  assert.strictEqual(w.tabs.Testers.rows[0].includes('comeback_sent'), false);
  const log = w.logs.join('\n');
  assert(log.includes('DRY RUN') && !/@/.test(log), 'log has counts and numbers, no addresses');
});
check('dry run falls back to the account running the script when no setting', () => {
  const w = world({ testEmail: '' });
  w.run('comebackRun_([], false)');
  assert.strictEqual(w.sent.length, 2);
  w.sent.forEach(o => assert.strictEqual(o.to, 'ebbless.music@gmail.com'));
});

// ---- real run ----
check('real run: sends to the right testers, stamps them, skips the rest, nothing leaks into the log', () => {
  const w = world();
  const r = w.run('comebackRun_([1, 2, 3, 4, 5, 7, 8, 99], true)');
  assert.deepStrictEqual([...r.sent].sort(), [1, 2]);
  assert.strictEqual(w.sent.length, 2);
  const one = w.sent.find(o => o.to === 't1@example.com'), two = w.sent.find(o => o.to === 't2@example.com');
  assert(one.body.includes('never got as far as a song') && one.htmlBody.includes('One tap to your first song') && one.body.includes('?t=tok1'));
  assert(two.body.includes('You tested EBBLESS') && !two.htmlBody.includes('One tap to your first song'));
  assert(!two.htmlBody.includes('<b>"Bo"') && two.htmlBody.includes('Peace, &lt;b&gt;&quot;Bo&quot;&amp;&#39;s&lt;/b&gt;.'));
  assert.strictEqual(two.subject, 'EBBLESS has changed a lot since October');
  const col = w.tabs.Testers.rows[0].indexOf('comeback_sent');
  assert(col > 0);
  assert(/^A \d{4}-/.test(w.tabs.Testers.rows[1][col]) && /^B \d{4}-/.test(w.tabs.Testers.rows[2][col]));
  [3, 4, 5, 6, 7, 8, 9].forEach(i => assert(!w.tabs.Testers.rows[i][col]));
  const log = w.logs.join('\n');
  assert(!/@/.test(log) && log.includes('Sent: #1, #2'));
});
check('second run is a no-op: stamped testers are skipped, nobody gets two emails', () => {
  const w = world();
  w.run('comebackRun_([1, 2], true)');
  const r = w.run('comebackRun_([1, 2, 6], true)');
  assert.deepStrictEqual([...r.sent], [6]);
  assert.strictEqual(w.sent.length, 3);
  assert(r.plan.filter(d => d.skip === 'already_sent').length === 2);
});
check('failed send is not stamped, is reported by number, and can be retried', () => {
  const w = world({ failFor: ['t1@example.com'] });
  const r = w.run('comebackRun_([1, 2], true)');
  assert.deepStrictEqual([...r.failed], [1]);
  assert.deepStrictEqual([...r.sent], [2]);
  const col = w.tabs.Testers.rows[0].indexOf('comeback_sent');
  assert(!w.tabs.Testers.rows[1][col]);
  const log = w.logs.join('\n');
  assert(log.includes('Failed, not stamped (safe to run again): #1') && !/@/.test(log));
});
check('opted-out testers are skipped by the come-back and by the existing automatic emails', () => {
  const w = world();
  w.run(`ensureHeaders_(sheet_(TESTERS), HEADERS[TESTERS])`);
  const col = w.tabs.Testers.rows[0].indexOf('do_not_email');
  w.tabs.Testers.rows[1][col] = 'yes';
  const r = w.run('comebackRun_([1, 2], true)');
  assert.deepStrictEqual([...r.sent], [2]);
  assert(r.plan.some(d => d.n === 1 && d.skip === 'opted_out'));
  assert(src.includes('comebackOptedOut_(t.do_not_email)') && (src.match(/comebackOptedOut_\(t\.do_not_email\)/g) || []).length >= 3);
});
check('real run refuses: no numbers, over the cap, low quota', () => {
  let w = world();
  assert(w.run('comebackRun_([], true)').error);
  assert(w.run('comebackRun_(Array.from({length: 26}, (_, i) => i + 1), true)').error.includes('cap'));
  assert.strictEqual(w.sent.length, 0);
  w = world({ quota: 20 });
  const r = w.run('comebackRun_([1, 2], true)');
  assert(r.error.includes('quota'));
  assert.strictEqual(w.sent.length, 0);
});

console.log(`\n${pass} checks passed`);
