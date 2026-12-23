#!/usr/bin/env node
// The upgrade prompt for features outside a plan. Part 1 runs the real block from index.html. Part 2 drives headless Chrome with the
// paywall flag on: locked fLUX moods, the 7-minute taste running out, a repeat, and paywall off (skipped, loudly, if Chrome is missing).
// Usage: node scripts/test-upgrade-prompt.js [--no-browser] [--shots DIR]
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const args = process.argv.slice(2);
const shotDir = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a > 0 && b > a, 'missing: ' + from); return html.slice(a, b); };
const block = cut('/* UPGRADE_PROMPT:START */', '/* UPGRADE_PROMPT:END */');
const planFor = cut('const PLAN_FOR = {', 'function can('), names = cut('const PLAN_NAMES = {', '\n'), links = cut('const SUPPORT_LINKS = [', 'function supportLinksHtml');

function load({ store = {}, token = 'x', android = false, storageThrows = false } = {}) {
  const toasts = [], opened = [];
  const env = {
    sessionStorage: { getItem: k => { if (storageThrows) throw new Error('no'); return store[k] || null; }, setItem: (k, v) => { if (storageThrows) throw new Error('no'); store[k] = v; } },
    showToast: (msg, action, key) => toasts.push({ msg, action, key }), window: { open: (...a) => opened.push(a) }, profileIdToken: token, IS_ANDROID_APP: android,
  };
  const m = new Function(...Object.keys(env), planFor + names + '\n' + links + block + '\nreturn { upgradePrompt, UPGRADE_COPY, PLAN_FOR, PLAN_NAMES };')(...Object.values(env));
  return { ...m, toasts, opened, store };
}

let pass = 0;
const ok = (name) => { pass++; console.log('ok  ' + name); };
{
  const m = load();
  for (const k of Object.keys(m.UPGRADE_COPY)) {
    const plan = m.PLAN_NAMES[m.PLAN_FOR[k]];
    assert.ok(plan, k + ' has no plan');
    m.upgradePrompt(k); m.upgradePrompt(k);
    const [offer, later] = m.toasts.splice(0);
    assert.ok(offer.msg.includes(plan), k + ' offer must name its plan'); assert.strictEqual(offer.action.label, 'Get ' + plan);
    assert.ok(!later.action, k + ' must not offer twice in a session');
    for (const t of [offer.msg, later.msg]) assert.ok(!/everything|unlock|download|offline|\u2013|\u2014|\btracks?\b/i.test(t), 'copy rule: ' + t);
    offer.action.run();
    assert.deepStrictEqual(m.opened.pop(), ['https://www.patreon.com/cw/EBBLESS', '_blank', 'noopener']);
  }
  ok('each prompt names its plan, opens Patreon in one tap, and offers once per session');
  const again = load({ store: m.store }); again.upgradePrompt('flux'); assert.ok(!again.toasts[0].action);
  ok('a reload does not bring the offer back');
  m.upgradePrompt('offline'); m.upgradePrompt('nope'); assert.strictEqual(m.toasts.length, 0);
  ok('planned or unknown features never prompt');
}
{
  let m = load({ token: null }); m.upgradePrompt('flux'); assert.ok(/Already on it\? Sign in\.$/.test(m.toasts[0].msg));
  m = load({ android: true }); m.upgradePrompt('flux'); assert.strictEqual(m.toasts[0].action, null);
  for (const bad of ['{', '{}', 'null']) { m = load({ store: { 'ebbless:upgradeSeen': bad } }); m.upgradePrompt('flux'); assert.ok(m.toasts[0].action); }
  m = load({ storageThrows: true }); m.upgradePrompt('flux'); m.upgradePrompt('flux'); assert.ok(m.toasts[0].action && !m.toasts[1].action);
  ok('signed out points to sign in, no button in the Android app, broken storage is survived');
}

// the voice route: the worker's answer decides
(async () => {
  const src = cut('async function voiceLlm(said, want){', '\n}\n') + '\n}';
  const run = async (data) => {
    const said = [], ups = [];
    await new Function('showToast', 'fetchVoicePlan', 'beginConversationalVibe', 'voiceRunPlan', 'upgradePrompt', 'setTimeout', src + '\nreturn voiceLlm;')(m => said.push(m), async () => data, () => {}, () => true, k => ups.push(k), f => f())('x');
    return { said: said.slice(1), ups };
  };
  assert.deepStrictEqual(await run({ capped: true, reason: 'user', tier: 'free', limit: 7 }), { said: [], ups: ['voicePlus'] });
  assert.deepStrictEqual(await run({ capped: true, reason: 'user', tier: 'paid', limit: 100 }), { said: ["You've used your 100 voice requests today"], ups: [] });
  assert.deepStrictEqual((await run({ capped: true, reason: 'global', tier: 'free' })).ups, []);
  assert.deepStrictEqual((await run({ plan: {}, upsell: 'sets' })).ups, ['voiceSets']);
  assert.deepStrictEqual((await run({ plan: {} })).ups, []);
  ok('voice: only the free cap and a refused set prompt; a paying listener or the shared limit does not');
  if (args.includes('--no-browser')) { console.log(pass + ' passed (browser part skipped)'); return; }

  const { launch, chromePath } = require('./lib/headless');
  if (!chromePath()) { console.log('SKIP browser part: no Chrome found (set CHROME=/path)'); return; }
  const seed = require('./lib/seed-library');
  const br = await launch();
  // no worker calls leave the page; /flags stays pending until the test answers it (window.__flags). window.open is recorded, not followed.
  const init = (paywall) => seed() + `;try{ ${paywall ? "localStorage.setItem('ebbless:paywall','1')" : "localStorage.removeItem('ebbless:paywall')"}; }catch(e){}
    window.__opened = []; window.open = (...a) => { window.__opened.push(a[0]); return null; };
    const __f = window.fetch; window.fetch = (u, o) => /\\/flags$/.test(String(u && u.url || u)) ? new Promise(r => { window.__flags = d => r(new Response(JSON.stringify(d))); }) : __f(u, o);`;
  const toast = "document.querySelector('#toast.is-open') && document.querySelector('#toast .toast-txt').textContent";
  const isOpen = "document.getElementById('milkLayer').classList.contains('is-open')";
  const btn = "document.querySelector('#toast .toast-action')";
  const open = async (paywall, size) => {
    const p = await br.page({ ...size, init: init(paywall), blockHosts: ['*workers.dev*'] });
    await p.goto('/index.html');
    assert.ok(await p.waitFor("document.getElementById('splash').classList.contains('is-choice')", 30000), 'splash never offered Go');
    await p.eval("document.getElementById('splashSkipTutorial').click(); true");
    assert.ok(await p.waitFor("document.getElementById('splash').classList.contains('is-hidden')", 20000), 'splash never cleared');
    return p;
  };
  const shot = async (p, n) => { if (shotDir) { await p.sleep(400); await p.shot(path.join(shotDir, n + '.jpg')); } };
  const openPanel = async (p) => {
    await p.eval("document.getElementById('milkTabBtn').click()");
    assert.ok(await p.waitFor(isOpen, 5000), 'fLUX did not open: ' + await p.eval(toast));
    await p.eval("document.getElementById('milkFsBtn').click()");   // from the art box to the full layer
    assert.ok(await p.waitFor("/^[1-9]/.test(document.getElementById('milkMoodCount').textContent)", 30000), 'looks did not load: ' + await p.eval(toast));
    await p.eval("document.getElementById('milkMoodBtn').click()");
    await p.sleep(1500);   // the layer fades in
  };
  try {
    for (const [name, size] of [['phone', { width: 375, height: 812 }], ['desktop', { width: 1280, height: 800, mobile: false }]]) {
      const p = await open(true, size);
      await openPanel(p);
      assert.strictEqual(await p.eval("document.querySelectorAll('.milk-chip.is-locked').length"), 4);
      const before = await p.eval("localStorage.getItem('ebbless:milk')");
      await p.eval("document.querySelector('.milk-chip.is-locked').click()");
      assert.strictEqual(await p.waitFor(toast, 8000), 'fLUX moods come with flowwww. Already on it? Sign in.');
      assert.strictEqual(await p.eval(btn + '.textContent'), 'Get flowwww');
      assert.strictEqual(await p.eval("localStorage.getItem('ebbless:milk')"), before, 'a locked mood must change nothing');
      const box = await p.eval("(() => { const b = document.querySelector('#toast .toast-action').getBoundingClientRect(); const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return [b.left >= 0 && b.right <= innerWidth, top.className]; })()");
      assert.deepStrictEqual(box, [true, 'toast-action'], 'the button must be on screen and on top of fLUX');
      assert.ok(await p.eval(btn + '.getBoundingClientRect().height') < 34, 'the button label must stay on one line');
      const mq = await p.eval("(() => { const t = document.querySelector('#toast .toast-txt'); return t.classList.contains('is-marquee') ? getComputedStyle(t).animationPlayState : 'fits'; })()");
      assert.ok(mq === 'running' || mq === 'fits', 'long prompt stuck over fLUX: ' + mq);
      await shot(p, name + '-mood');
      await p.eval("document.querySelector('#toast .toast-x').click()");
      assert.ok(await p.waitFor("!document.querySelector('#toast.is-open')", 3000), 'x must dismiss');
      await p.sleep(400);
      await p.eval("document.querySelector('.milk-chip.is-locked').click()");
      assert.strictEqual(await p.waitFor(toast, 8000), 'fLUX moods come with flowwww.');
      assert.ok(!await p.eval(btn), 'no second offer');
      await p.eval("document.querySelector('#toast .toast-x').click()"); await p.sleep(400);
      // the taste runs out while watching
      await p.eval("localStorage.setItem('ebbless:fluxtaste', JSON.stringify({ d: new Date().toDateString(), ms: 7 * 60000 - 500 })); true");
      assert.ok(await p.waitFor("!document.getElementById('milkLayer').classList.contains('is-open') && /^That's today's 7 minutes of fLUX\\. flowwww keeps it on all day\\./.test(document.querySelector('#toast .toast-txt')?.textContent || '')", 10000), 'taste end: ' + await p.eval(toast));
      await shot(p, name + '-taste');
      await p.eval(btn + '.click()');
      assert.deepStrictEqual(await p.eval('window.__opened'), ['https://www.patreon.com/cw/EBBLESS']);
      await p.sleep(400);
      await p.eval("document.getElementById('milkTabBtn').click()");
      assert.strictEqual(await p.waitFor(toast, 8000), "That's today's 7 minutes of fLUX. It's back tomorrow.");
      assert.ok(!await p.eval(isOpen) && !await p.eval(btn));
      await p.close();
      ok('paywall on, ' + name + ': locked moods and the end of the fLUX taste prompt once, then only explain');
    }
    const p = await open(false, { width: 1280, height: 800, mobile: false });
    await p.eval("localStorage.setItem('ebbless:fluxtaste', JSON.stringify({ d: new Date().toDateString(), ms: 7 * 60000 })); true");
    await openPanel(p);
    assert.deepStrictEqual(await p.eval("[document.querySelectorAll('.milk-chip.is-locked').length, document.querySelectorAll('.milk-chip[data-mood]').length]"), [0, 5]);
    await p.eval("document.querySelector('.milk-chip[data-mood=\"ember\"]').click()"); await p.sleep(600);
    assert.ok(!/flowwww/.test(await p.eval("document.querySelector('#toast .toast-txt')?.textContent || ''")));
    // the switch flips while fLUX is open: moods lock at once
    await p.eval("localStorage.removeItem('ebbless:fluxtaste'); window.__flags({ adblock: true, paywall: true }); true");
    assert.ok(await p.waitFor("document.querySelectorAll('.milk-chip.is-locked').length === 4", 5000), 'moods did not lock');
    ok('paywall off: no locks, no prompt; turning it on locks the moods at once');
  } finally { await br.close(); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
