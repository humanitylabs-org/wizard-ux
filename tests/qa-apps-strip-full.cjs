'use strict';
// Full collapsed Apps sidebar (wizard-ux issue 2620, switch wizard/apps-strip-full, off by default). Real desktop shell
// in Chromium, AI apps view, a synthetic box (tests/qa-desktop-dials.cjs: every write refused): Messenger pinned, Notes
// open (not pinned). Checks, each the issue's acceptance line:
//  1. switch on, collapsed (56 px): every app the open column shows (AI chats, pinned, then the other open apps) is
//     drawn on the strip, fully opaque, on top, in the open column's order;
//  2. the pinned and the other apps are split by a visible divider (an icon's width);
//  3. + is at the foot, visible, and a click on it opens the same Add an app sheet as the open column's row;
//  4. the mini clock shows Tidy's short time for each setting (Off, 12h, 24h, 1wk: the open column's `Tidy: …`), its
//     click opens the same Tidy chooser (the column stays slid out while it is open); the time sits beside the clock,
//     and under it when the strip is too narrow for both (a larger text size);
//  5. slid out (hover) the column is the same pixels' geometry and opacity as with the switch off; the narrower
//     window's app bar (900 px) is the same with the switch on and off; the switch off is main's strip (only the
//     pinned icons).
// Usage: QA_PLAYWRIGHT=<playwright> [QA_OUT=dir] [QA_WEB=<web dir>] node tests/qa-apps-strip-full.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const pw = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-desktop-dials.cjs');
const out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const SW = 'wizard/apps-strip-full';

// What the column shows: for each of its parts, its box, how opaque it is (its own and every parent's opacity), and
// whether it is the thing on top at its middle (within the column's visible width).
const look = page => page.evaluate(() => {
  const vt = document.querySelector('.aad-vt'), vr = vt.getBoundingClientRect();
  const op = n => { let o = 1; for (let e = n; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return Math.round(o * 100) / 100; };
  const part = n => {
    const b = n.getBoundingClientRect(), x = Math.min(b.x + b.width / 2, vr.right - 2), y = b.y + b.height / 2, t = document.elementFromPoint(x, y);
    return { cls: n.className.baseVal ?? n.className, app: n.dataset?.app || '', text: n.textContent.trim(), x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height),
      op: op(n), top: !!t && (n.contains(t) || t === n || (n.tagName === 'HR' && vt.contains(t))), shown: !!n.getClientRects().length && getComputedStyle(n).display !== 'none' };
  };
  const sel = '.aad-vone > *, .aad-vtl > :is(.aad-vtab, .aad-vtsep), .aad-vtf > *, .aad-tidy > *, .aad-tidy-m > *, .aad-vtn, .aad-vth > *';
  return { x: Math.round(vr.x), w: Math.round(vr.width), parts: [...vt.querySelectorAll(sel)].map(part) };
});
const rows = l => l.parts.filter(p => /aad-vtab|aad-vchats|aad-vtsep/.test(p.cls));
const shot = (page, name) => out && page.screenshot({ path: path.join(out, name + '.png'), clip: { x: 0, y: 0, width: 260, height: 900 } });
const rest = async page => { await page.mouse.move(720, 450); await nap(700); };
const hover = async page => { await page.mouse.move(28, 450); await nap(900); };

async function start(browser, on, width = 1440) {
  const b = await boot(browser, { view: 'ai-apps', on: false, width, height: 900, more: on ? { [SW]: true } : {} });
  await b.page.evaluate(() => __wux.openApp(WizCore.apps('desktop').APP.notes));
  await nap(1500);
  return b;
}

(async () => {
  const browser = await pw.chromium.launch();
  const report = {};
  try {
    // ---- the switch off: main's strip, and the reference for "unchanged" ----
    const off = await start(browser, false);
    let offRest, offHover;
    try {
      assert.ok(await off.page.evaluate(sw => !document.documentElement.dataset.tweaks?.split(' ').includes(sw), SW), 'off: switch not on');
      await rest(off.page); offRest = await look(off.page); await shot(off.page, 'off-collapsed');
      await hover(off.page); offHover = await look(off.page); await shot(off.page, 'off-hover');
      assert.equal(offRest.w, 56, 'off: collapsed strip');
      const seen = rows(offRest).filter(p => p.op === 1).map(p => p.app || p.cls);
      assert.deepEqual(seen, ['wizard', 'messenger'], 'off: only AI chats and the pinned apps on the strip (main) ' + JSON.stringify(seen));
      assert.equal(offRest.parts.find(p => p.cls === 'aad-vall').op, 0, 'off: no + on the strip');
    } finally { await off.context.close(); }

    // ---- the switch on ----
    const on = await start(browser, true);
    try {
      const { page } = on;
      assert.ok(await page.evaluate(sw => document.documentElement.dataset.tweaks.split(' ').includes(sw), SW), 'on: switch on');
      await rest(page); const r = await look(page); await shot(page, 'on-collapsed'); report.rest = r;
      assert.equal(r.w, 56, 'on: still collapsed to the 56 px strip');
      // 1. every app of the open column, in its order, opaque and on top inside the strip
      await hover(page); const h = await look(page); await shot(page, 'on-hover'); report.hover = h;
      const order = l => rows(l).map(p => p.app || 'divider');
      assert.deepEqual(order(r), order(h), 'on: the strip lists what the open column lists, in its order');
      assert.deepEqual(order(r), ['wizard', 'divider', 'messenger', 'divider', 'notes'], 'on: AI chats, divider, pinned, divider, the other open app ' + JSON.stringify(order(r)));
      const icons = rows(r).filter(p => p.app);
      for (const p of icons) assert.ok(p.op === 1 && p.top && p.x >= 0 && p.x + p.w <= 56, 'on: icon on the strip: ' + JSON.stringify(p));
      for (let i = 1; i < icons.length; i++) assert.ok(icons[i].y > icons[i - 1].y, 'on: top to bottom in order');
      // 2. the divider between pinned and recent: visible, an icon's width, inside the strip, between the two
      const seps = rows(r).filter(p => p.cls.includes('aad-vtsep'));
      const mid = seps[1], msg = icons.find(p => p.app === 'messenger'), notes = icons.find(p => p.app === 'notes');
      assert.ok(mid.op === 1 && mid.w >= 16 && mid.x >= 8 && mid.x + mid.w <= 48 && mid.y > msg.y + msg.h - 1 && mid.y < notes.y, 'on: divider between pinned and recent ' + JSON.stringify(mid));
      const sepColor = await page.evaluate(() => getComputedStyle(document.querySelector('.aad-vtl .aad-vtsep')).backgroundColor);
      assert.ok(!/rgba\(0, 0, 0, 0\)|transparent/.test(sepColor), 'on: divider has a colour ' + sepColor);
      // 3. + at the foot, visible, opening the same sheet
      const plus = r.parts.find(p => p.cls === 'aad-vti' && r.parts.indexOf(p) > r.parts.findIndex(q => q.cls === 'aad-vall'));
      const all = r.parts.find(p => p.cls === 'aad-vall'), tidyR = r.parts.find(p => p.cls === 'aad-tidy');
      assert.ok(all.op === 1 && all.y > notes.y + 200, 'on: + at the bottom ' + JSON.stringify(all));
      const plusBox = await page.evaluate(() => { const b = document.querySelector('.aad-vall .aad-vti').getBoundingClientRect(); const t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { x: b.x, w: b.width, y: b.y, h: b.height, top: !!t?.closest('.aad-vall') }; });
      assert.ok(plusBox.top && plusBox.x >= 0 && plusBox.x + plusBox.w <= 56, 'on: + icon on the strip ' + JSON.stringify(plusBox));
      const wordsOnStrip = r.parts.filter(p => p.cls.includes('aad-vtn') || p.cls === 'aad-tidy-w' || p.cls.includes('aad-tidy-i')).filter(p => p.op !== 0);
      assert.deepEqual(wordsOnStrip, [], 'on: no names or long words on the strip');
      await page.mouse.click(plusBox.x + plusBox.w / 2, plusBox.y + plusBox.h / 2); await nap(800);
      const sheet = await page.evaluate(() => { const s = document.querySelector('.vc-sheet[role="dialog"]'); return s && s.getAttribute('aria-label'); });
      assert.ok(sheet, 'on: + opened the Add an app sheet');
      await page.keyboard.press('Escape'); await nap(500); await rest(page);
      // 4. the mini clock: the short time for each Tidy setting, beside the clock; its chooser
      const mini = async () => page.evaluate(() => {
        const m = document.querySelector('.aad-tidy-m'), i = m.querySelector('.aad-tidy-mi').getBoundingClientRect(), s = m.querySelector('.aad-tidy-s').getBoundingClientRect();
        let o = 1; for (let e = m; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
        return { word: m.querySelector('.aad-tidy-s').textContent, full: document.querySelector('.aad-tidy-w').textContent, op: o,
          icon: { x: i.x, y: i.y, w: i.width, h: i.height }, text: { x: s.x, y: s.y, w: s.width, h: s.height } };
      });
      const SHORT = { Off: 'Off', '12h': '12h', '24h': '24h', '1 week': '1wk' };
      report.tidy = [];
      for (const k of ['off', '12h', '24h', 'week']) {
        await page.evaluate(() => document.querySelector('.aad-tidy').click()); await nap(400);
        const wide = await page.evaluate(() => document.querySelector('.aad-vt').getBoundingClientRect().width);
        assert.equal(wide, 200, 'on: Tidy\'s chooser open: the column stays slid out');
        await page.evaluate(k => { const s = document.querySelector('.aad-tidyx select'); s.value = k; s.dispatchEvent(new Event('change', { bubbles: true })); }, k); await nap(300);
        await page.keyboard.press('Escape'); await nap(300); await rest(page);
        const m = await mini(); report.tidy.push(m);
        assert.equal(m.op, 1, 'on: mini clock shows');
        assert.equal(m.word, SHORT[m.full.replace('Tidy: ', '')], 'on: short time matches the open column: ' + m.full);
        assert.ok(m.icon.x >= 0 && m.text.x + m.text.w <= 56, 'on: mini clock inside the strip ' + JSON.stringify(m));
        assert.ok(m.text.x >= m.icon.x + m.icon.w && Math.abs((m.text.y + m.text.h / 2) - (m.icon.y + m.icon.h / 2)) < 3, 'on: time beside the clock ' + JSON.stringify(m));
      }
      assert.deepEqual(report.tidy.map(m => m.word), ['Off', '12h', '24h', '1wk']);
      await shot(page, 'on-collapsed-1wk');
      // the click on the mini clock opens the chooser (a real pointer click on the strip)
      const ic = report.tidy[3].icon; await page.mouse.click(ic.x + ic.w / 2, ic.y + ic.h / 2); await nap(500);
      assert.ok(await page.evaluate(() => !!document.querySelector('.aad-vtf .aad-tidyx')), 'on: a click on the mini clock opens Tidy');
      await page.keyboard.press('Escape'); await nap(300); await rest(page);
      // too narrow for both (larger text): the time goes under the clock, still in the strip
      await page.addStyleTag({ content: 'html{font-size:28px!important}' }); await nap(400);
      const big = await mini(); report.big = big; await shot(page, 'on-collapsed-big-text');
      assert.ok(big.text.y >= big.icon.y + big.icon.h - 1 && big.text.x >= 0 && big.text.x + big.text.w <= 56, 'on: too narrow: time under the clock ' + JSON.stringify(big));
      await page.evaluate(() => document.querySelectorAll('style').forEach(s => { if (s.textContent.includes('font-size:28px')) s.remove(); })); await nap(300);
      // 5. slid out: what the switch off shows
      const strip = l => l.parts.filter(p => !/aad-tidy-m|aad-tidy-mi|aad-tidy-s/.test(p.cls)).map(p => ({ ...p, top: undefined }));
      await page.evaluate(() => { const s = document.querySelector('.aad-tidy'); s.click(); }); await nap(300);
      await page.evaluate(() => { const s = document.querySelector('.aad-tidyx select'); s.value = '24h'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await nap(200);
      await page.keyboard.press('Escape'); await nap(300);
      await hover(page); const h2 = await look(page);
      assert.deepEqual(strip(h2), strip(offHover), 'on, slid out: the same column as with the switch off');
      assert.ok(h2.parts.filter(p => /aad-tidy-m/.test(p.cls)).every(p => p.op === 0), 'on, slid out: no mini clock');
      assert.deepEqual(on.entry.errors, [], 'on: no page errors');
    } finally { await on.context.close(); }

    // narrower window: the app bar, identical with the switch on and off
    const bars = [];
    for (const sw of [false, true]) {
      const b = await start(browser, sw, 900);
      try { await rest(b.page); bars.push(await look(b.page)); await shot(b.page, `bar-${sw ? 'on' : 'off'}`); } finally { await b.context.close(); }
    }
    assert.deepEqual(bars[1], bars[0], 'narrow window: the app bar is unchanged by the switch');
    console.log('ok', JSON.stringify({ order: rows(report.rest).map(p => p.app || 'divider'), tidy: report.tidy.map(m => m.word), big: [report.big.icon, report.big.text] }));
  } finally {
    if (out) fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
