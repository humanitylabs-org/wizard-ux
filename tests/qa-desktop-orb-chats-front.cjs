'use strict';
// wizard-ux issue 2657 (James, 9 Dec 2026): "What is with this giant hideous floating orb in the center of desktop?" On
// the AI apps desktop, Chats in front with a thread open, the orb sat full size on bare desktop at the bottom instead of
// in the thread's message box. One way there: a reload painted the thread before the layout had loaded, so the view the
// thread's last reply links to docked beside the chat inside the Chats window (saved with the desk, back on every
// reload); the chat was squeezed until its message box had no room for the orb. Real browser, the synthetic box of
// tests/qa-desktop-dials.cjs (no owner reads or writes reach a real one), Apps column on the left, 1440x900 and 1180x800.
// Each path ends with Chats in front and a thread open; there the orb must be in the thread's message box
// (html[data-vc-orb="composer"], its box 40 px within 2), inside a window, and the Chats desk holds no other window.
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts some path breaks, for the baseline. Screenshots in QA_OUT.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-desktop-orb-chats-front.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-desktop-dials.cjs');
const out = process.env.QA_OUT || path.join(__dirname, '..', 'desktop-orb-chats-front-evidence');
const BROKEN = process.env.QA_EXPECT === 'broken';
const SIZES = (process.env.QA_SIZES || '1440x900,1180x800').split(',').map(s => s.split('x').map(Number));
fs.mkdirSync(out, { recursive: true });

// the orb, the windows on screen and the Chats desk's own windows (qa-1's last reply links to Notes)
const measure = page => page.evaluate(() => {
  const r = document.documentElement.dataset, o = document.querySelector('.aad-orb'), b = o.getBoundingClientRect(), cs = getComputedStyle(o);
  const box = n => { const q = n.getBoundingClientRect(); return { x: Math.round(q.x), y: Math.round(q.y), r: Math.round(q.right), b: Math.round(q.bottom) }; };
  const shown = n => !!n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden' && n.getBoundingClientRect().width > 0;
  const wins = [...document.querySelectorAll('#stage > .wsp, #stage > .wsp > .win, .aad-side, .aad-panel')].filter(shown).map(box);
  const host = window.WizDesktop.host, chatsDesk = host.windows().find(w => w.kind === 'chats')?.desk;
  return { vcOrb: r.vcOrb || '', front: r.aiFront || '', one: r.aadOne || '', rail: r.appRailChats || '', shown: cs.visibility !== 'hidden' && cs.opacity !== '0',
    orb: { ...box(o), w: Math.round(b.width) }, wins, docked: host.windows().filter(w => w.desk === chatsDesk && w.kind !== 'chats').map(w => w.appId || w.kind) };
});
const inside = (o, w) => o.x >= w.x - 2 && o.y >= w.y - 2 && o.r <= w.r + 2 && o.b <= w.b + 2;
const app = id => p => p.evaluate(i => window.__wux.openApp(window.WizCore.apps('desktop').APP[i]), id);
const chats = p => p.evaluate(() => document.querySelector('.aad-vt .aad-vchats').click());
const thread = id => p => p.evaluate(i => window.__wux.openThread(i), id);
const reload = async p => { await p.reload(); await p.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(3500); };
const split = p => p.evaluate(() => window.WosAppRail.openSplit('notes'));
// each path ends with Chats in front and a thread open
const PATHS = [
  ['app-then-chats', [thread('qa-2'), app('notes'), chats, thread('qa-2')]],
  ['linked-reply-reload', [thread('qa-1'), app('messenger'), chats, reload, chats]],
  ['split-reload', [thread('qa-2'), app('notes'), chats, thread('qa-2'), split, thread('qa-1'), reload]],
  ['split-reload-twice', [thread('qa-2'), app('notes'), chats, thread('qa-2'), split, thread('qa-1'), reload, reload]],
];
const report = { expect: BROKEN ? 'broken' : 'fixed', cases: [] };

// owner-correction: humanitylabs-org/wizard-ux#2657 · 2026-12-09 · "What is with this giant hideous floating orb in the center of desktop?"
(async () => {
  const browser = await chromium.launch();
  const fails = [];
  try {
    for (const [W, H] of SIZES) for (const [name, steps] of PATHS) {
      const stem = `${W}-${name}`, entry = { stem }; report.cases.push(entry);
      const b = await boot(browser, { view: 'ai-apps', on: false, width: W, height: H });
      try {
        for (const step of steps) { await step(b.page); await nap(1500); }
        await nap(800);
        const m = await measure(b.page); Object.assign(entry, m);
        await b.page.screenshot({ path: path.join(out, stem + '.png') });
        assert.equal(m.front, 'chat', stem + ': Chats is in front ' + JSON.stringify(m));
        const why = [];
        if (m.vcOrb !== 'composer') why.push('the orb is not in the message box');
        if (Math.abs(m.orb.w - 40) > 2) why.push('the orb is ' + m.orb.w + ' px, not 40');
        if (m.shown && !m.wins.some(w => inside(m.orb, w))) why.push('the orb lies outside every window');
        if (m.docked.length) why.push('a window is docked beside the chat: ' + m.docked.join(','));
        entry.why = why;
        if (why.length) fails.push(stem + ': ' + why.join('; ') + ' ' + JSON.stringify(m));
        assert.deepEqual(b.entry.errors.filter(e => !/serviceWorker/.test(e)), [], stem + ': no page errors');
      } finally { await b.context.close(); }
    }
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close();
  }
  console.log(JSON.stringify(report.cases.map(c => ({ stem: c.stem, vcOrb: c.vcOrb, w: c.orb?.w, docked: c.docked, why: c.why }))));
  if (BROKEN) { assert.ok(fails.length, 'expected the orb out of the message box on this build'); console.log('PASS (broken as expected)\n' + fails.join('\n')); return; }
  assert.deepEqual(fails, [], 'the orb sits in the message box of the chat in front');
  console.log('PASS orb in the chat\'s message box with Chats in front (' + SIZES.map(s => s.join('x')).join(',') + ')');
})().catch(e => { console.error(e); process.exit(1); });
