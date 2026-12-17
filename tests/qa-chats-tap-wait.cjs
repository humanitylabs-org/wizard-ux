'use strict';
// A single tap on AI chats waits out the double-tap window (humanitylabs-org/wizard-ux#3082, on for everyone), in a
// real browser, disposable synthetic box only (tests/qa-cool-chat-icons.cjs boot). With Chats in front:
//   one tap        the views menu opens once, after the bar's double-tap window (WizCore.phoneBar.DBL_MS, <= ~450 ms);
//   two quick taps Inbox, and the menu never paints (every frame is watched, and a MutationObserver counts its opens);
//   three          New chat with its field focused; neither the menu nor an Inbox switch ever paints first.
// Also: a hold still opens the menu at once, a tap with the menu up closes it at once. Layouts (QA_LAYOUTS): phone
// 390x844 (touch, real taps) and the desktop's narrow window 900x800 (its phone bar, mouse). QA_EXPECT=broken: the
// same walk must find the flash (for a tree before the fix, QA_WEB=<that web/>). Shots and report.json in QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-cool-chat-icons.cjs');
const fs = require('node:fs'), path = require('node:path');
const out = process.env.QA_OUT || path.join(__dirname, '..', 'chats-tap-wait-evidence');
const LAYOUTS = (process.env.QA_LAYOUTS || 'phone,narrow').split(',').filter(Boolean);
const VP = { phone: { width: 390, height: 844 }, narrow: { width: 900, height: 800 } };
const BROKEN = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });

// Every frame: is the menu up, which view, which chat. Opens counted as the menu element turns visible.
const WATCH = () => {
  if (window.__tw) return;
  const seen = n => !!n && !n.hidden && n.getClientRects().length > 0;
  const tw = window.__tw = { frames: [], opens: 0, on: false };
  const view = () => { try { return WizCore.chatsSwitcher?.view?.() || ''; } catch (_) { return ''; } };
  const sel = '.ch-list .ch-tbar-pick, .ch-list .ch-tbar-t';
  const state = () => {
    const w = Object.values(window.__wos?.wins || {}).find(x => x.app === 'chats' && !x.agent);
    const ta = [...document.querySelectorAll('.ch-compose textarea')].find(seen);
    const t = [...document.querySelectorAll(sel)].find(seen);
    return { menu: seen(document.getElementById('chatsSwitch')), view: view(), thread: w ? w.thread || null : undefined,
      title: t ? t.textContent.replace(/\s+/g, ' ').trim() : '', compose: !!ta, focused: !!ta && document.activeElement === ta };
  };
  let was = false;
  // (when each finger went down and each click came, on the tile, and when the menu came up or went: page time)
  const onTile = e => !!e.target.closest?.('.sec-tile[data-sec="chats"]');
  for (const type of ['pointerdown', 'click']) addEventListener(type, e => { if (tw.on && onTile(e)) tw.log.push({ t: performance.now(), type }); }, true);
  new MutationObserver(() => { const m = seen(document.getElementById('chatsSwitch')); if (m && !was) tw.opens++; if (m !== was && tw.on) tw.log.push({ t: performance.now(), type: m ? 'open' : 'close' }); was = m; })
    .observe(document.body, { attributes: true, subtree: true, childList: true, attributeFilter: ['hidden', 'class'] });
  const loop = () => { if (tw.on) tw.frames.push({ t: Math.round(performance.now()), ...state() }); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  tw.state = state; tw.start = () => { tw.frames = []; tw.log = []; tw.opens = 0; was = seen(document.getElementById('chatsSwitch')); tw.on = true; tw.t0 = performance.now(); };
};

(async () => {
  const browser = await chromium.launch();
  const report = { cases: [], expect: BROKEN ? 'broken' : 'fixed' };
  try {
    for (const lay of LAYOUTS) {
      const entry = { stem: lay, errors: [], steps: {} }; report.cases.push(entry);
      const desktop = lay !== 'phone', { context, page } = await boot(browser, 'nebula', desktop, entry, VP[lay]);
      try {
        await page.waitForFunction(() => [...document.querySelectorAll('.sec-tile[data-sec="chats"]')].some(n => n.getClientRects().length), null, { timeout: 20000 });
        await page.evaluate(WATCH);
        const tile = '.sec-tile[data-sec="chats"]';
        const at = () => page.evaluate(s => { const n = [...document.querySelectorAll(s)].find(x => x.getClientRects().length); const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, tile);
        const cdp = desktop ? null : await context.newCDPSession(page);
        // One finger (or mouse) on the tile for `up` ms, real time.
        const press = async (p, up = 50) => {
          if (desktop) { await page.mouse.move(p.x, p.y); await page.mouse.down(); await nap(up); await page.mouse.up(); return; }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] }); await nap(up);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        // n taps, `gap` ms finger-down to finger-down; the frames from the first finger-down to 1.2 s after the last.
        const taps = async (n, gap = 180, up = 50) => {
          const p = await at(); await page.evaluate(() => __tw.start());
          for (let i = 0; i < n; i++) { const t = Date.now(); await press(p, up); if (i < n - 1) await nap(Math.max(0, gap - (Date.now() - t))); }
          await nap(1200);
          return page.evaluate(() => { __tw.on = false; const r = t => Math.round(t - __tw.t0); return { opens: __tw.opens, log: __tw.log.map(x => ({ ...x, t: r(x.t) })), frames: __tw.frames.map(f => ({ ...f, t: r(f.t) })), end: __tw.state() }; });
        };
        const look = () => page.evaluate(() => __tw.state());
        const shot = name => page.screenshot({ path: path.join(out, `${lay}-${name}.png`) });
        const pick = async key => { await page.evaluate(k => { const S = WizCore.chatsSwitcher; if (!S.isOpen()) document.querySelector('.ch-list .ch-tbar-pick')?.click(); S.pick(k); }, key); await nap(700); };
        const toChats = async () => { if (desktop) return; await press(await at()); await nap(900); if ((await look()).menu) { await press(await at()); await nap(700); } };
        const toList = async () => { for (let i = 0; i < 3 && (await look()).thread; i++) { await page.evaluate(() => window.__wos?.onBack?.()); await nap(600); } };
        // Phone: Chats in front. Desktop narrow: the list in front (from Home's new chat, AI chats shows the list).
        if (desktop) { await press(await at()); await nap(900); if ((await look()).menu) { await press(await at()); await nap(700); } }
        else await toChats();
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen]'), null, { timeout: 15000 });
        await nap(500);
        const S = entry.steps;
        // 1. One tap from Sent: the menu, once, after the window.
        await pick('sent'); S.start = await look(); assert.equal(S.start.view, 'sent', 'on Sent ' + JSON.stringify(S.start));
        S.single = await taps(1);
        // (from the finger-down to the menu coming up, page time)
        const ev = (r, type, i = 0) => (r.log.filter(x => x.type === type)[i] || {}).t;
        S.singleAt = ev(S.single, 'open') - ev(S.single, 'pointerdown');
        await shot('1-single-tap');
        if (!BROKEN) {
          assert.equal(S.single.opens, 1, 'one tap: the menu opens once');
          assert.ok(S.singleAt >= 400 && S.singleAt <= 650, 'one tap: the menu waits out the window (first painted at ' + S.singleAt + ' ms)');
          assert.ok(S.single.end.menu, 'and stays up');
        }
        // 2. A tap with the menu up closes it at once.
        S.close = await taps(1);
        S.closeAt = ev(S.close, 'close') - ev(S.close, 'click');
        if (!BROKEN) assert.ok(!S.close.end.menu && S.closeAt <= 60, 'a tap with the menu up closes it at once (' + S.closeAt + ' ms after its click) ' + JSON.stringify(S.close.log));
        // 3. Double tap from Sent: Inbox, the menu never paints.
        await pick('sent');
        S.double = await taps(2, 180);
        S.doubleMenuFrames = S.double.frames.filter(f => f.menu).length;
        await shot('2-double-tap');
        if (BROKEN) assert.ok(S.double.opens > 0 || S.doubleMenuFrames > 0, 'before the fix a double tap flashes the menu');
        else {
          assert.equal(S.double.opens, 0, 'double tap: the menu never opens'); assert.equal(S.doubleMenuFrames, 0, 'double tap: no frame shows the menu');
          assert.equal(S.double.end.view, 'inbox', 'double tap: Inbox ' + JSON.stringify(S.double.end));
        }
        // 4. Triple tap from Sent: New chat, focused; no menu and no Inbox frame first.
        await pick('sent');
        S.triple = await taps(3, 180);
        S.tripleMenuFrames = S.triple.frames.filter(f => f.menu).length;
        S.tripleInboxFrames = S.triple.frames.filter(f => f.view === 'inbox' && f.thread !== '__new__' && !f.focused).length;
        await shot('3-triple-tap');
        if (BROKEN) assert.ok(S.triple.opens > 0 || S.tripleInboxFrames > 0, 'before the fix a triple tap flashes the menu or Inbox');
        else {
          assert.equal(S.triple.opens, 0, 'triple tap: the menu never opens'); assert.equal(S.tripleMenuFrames, 0, 'triple tap: no frame shows the menu');
          assert.equal(S.tripleInboxFrames, 0, 'triple tap: Inbox never shows first ' + JSON.stringify(S.triple.frames.slice(0, 40)));
          assert.ok(S.triple.end.compose && S.triple.end.focused, 'triple tap: New chat, its field focused ' + JSON.stringify(S.triple.end));
        }
        await toList();
        if (desktop) { await press(await at()); await nap(900); }
        // 5. A hold opens the menu at once (well before the window would).
        await page.evaluate(() => { const S = WizCore.chatsSwitcher; if (S.isOpen()) S.close(); });
        await nap(300);
        S.hold = await (async () => { const p = await at(); await page.evaluate(() => __tw.start()); await press(p, 600); await nap(200); return page.evaluate(() => { __tw.on = false; const d = __tw.log.find(x => x.type === 'pointerdown'), o = __tw.log.find(x => x.type === 'open'); return { opens: __tw.opens, first: d && o ? Math.round(o.t - d.t) : null, end: __tw.state() }; }); })();
        if (!BROKEN) assert.ok(S.hold.opens >= 1 && S.hold.first < 450, 'a hold opens the menu at once (' + S.hold.first + ' ms)');
        await page.evaluate(() => WizCore.chatsSwitcher.close?.()); await nap(300);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, `${lay}-failure.png`) }).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  const brief = c => ({ stem: c.stem, single: c.steps.single && { opens: c.steps.single.opens, at: c.steps.singleAt }, closeAt: c.steps.closeAt, double: c.steps.double && { opens: c.steps.double.opens, frames: c.steps.doubleMenuFrames, view: c.steps.double.end.view }, triple: c.steps.triple && { opens: c.steps.triple.opens, menuFrames: c.steps.tripleMenuFrames, inboxFrames: c.steps.tripleInboxFrames, compose: c.steps.triple.end.compose, focused: c.steps.triple.end.focused }, hold: c.steps.hold && { opens: c.steps.hold.opens, first: c.steps.hold.first } });
  console.log(JSON.stringify({ expect: report.expect, cases: report.cases.map(brief), failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
