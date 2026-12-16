'use strict';
// Apps column hover tips never cover the Mac window buttons (Miguel's fresh Mac, 16 Dec 2026: a "Feedback" tip sat on
// the red/yellow buttons). Real desktop shell in Chromium, AI apps view, as the Mac app shows it (data-native-chrome
// "mac", --wz-titlebar-left 80px / --wz-titlebar-top 28px, tests/qa-mac-chrome-clear.cjs), a synthetic box.
// For every row in the Apps column (strip and slid-out): while hovered
//   1. it carries no native title (Wizard for Mac draws those at the window's top-left corner, on the buttons);
//   2. the shell's own tip shows its words, beside the row, and its box never meets the buttons' corner (80 x 28).
// Usage: QA_PLAYWRIGHT=<playwright> [QA_CHROMIUM=<chromium>] [QA_OUT=dir] [QA_WEB=<web dir>] node tests/qa-rail-tip-chrome.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const pw = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-desktop-boot.cjs');
const out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const CL = 80, CT = 28;
const mac = ({ w, h }) => {
  if (window !== top) return;
  window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
  const set = () => { const s = document.documentElement.style; s.setProperty('--wz-titlebar-left', w + 'px'); s.setProperty('--wz-titlebar-top', h + 'px'); };
  if (document.documentElement) set(); else document.addEventListener('readystatechange', set, { once: true });
};

(async () => {
  const browser = await pw.chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  const report = { rows: [] };
  try {
    const b = await boot(browser, { view: 'ai-apps', width: 1440, height: 900, init: `(${mac})(${JSON.stringify({ w: CL, h: CT })})` });
    const { page } = b;
    try {
      await page.waitForFunction(() => document.documentElement.dataset.nativeChrome === 'mac' && document.querySelectorAll('.aad-vt :is(.aad-vtab, .aad-vchats)').length > 0, null, { timeout: 20000 });
      await page.mouse.move(720, 450); await nap(700);
      const rows = await page.evaluate(() => [...document.querySelectorAll('.aad-vt :is(.aad-vtab, .aad-vchats, .aad-vall, .aad-vset)')].filter(n => n.getClientRects().length).map((n, i) => {
        n.dataset.qaRow = String(i); const r = n.getBoundingClientRect();
        return { i, app: n.dataset.app || n.className.split(' ')[0], x: r.x + Math.min(24, r.width / 2), y: r.y + r.height / 2, title: n.getAttribute('title') || '' };
      }));
      assert.ok(rows.length >= 3, 'the Apps column has rows ' + JSON.stringify(rows));
      assert.ok(rows.some(r => r.title), 'rows carry a title to show');
      for (const r of rows) {
        if (!r.title) continue;
        await page.mouse.move(r.x, r.y); await nap(250);
        const s = await page.evaluate(i => {
          const n = document.querySelector(`[data-qa-row="${i}"]`), tip = [...document.querySelectorAll('[role="tooltip"]')].find(t => !t.hidden && t.getClientRects().length);
          const tb = tip?.getBoundingClientRect();
          return { native: n.getAttribute('title') || '', tip: tip?.textContent || '', box: tb ? { x: tb.x, y: tb.y, r: tb.right, b: tb.bottom } : null, row: n.getBoundingClientRect().toJSON() };
        }, r.i);
        report.rows.push({ ...r, ...s });
        assert.equal(s.native, '', `${r.app}: no native title while hovered (the Mac draws it on the window buttons)`);
        assert.equal(s.tip, r.title, `${r.app}: the shell's tip shows the row's words`);
        assert.ok(!(s.box.x < CL && s.box.y < CT), `${r.app}: tip ${JSON.stringify(s.box)} clear of the window buttons (${CL} x ${CT})`);
        assert.ok(s.box.x >= s.row.right - 1 || s.box.y >= CT, `${r.app}: tip beside its row`);
        if (out && r.app === 'feedback') await page.screenshot({ path: path.join(out, 'rail-tip-feedback.png'), clip: { x: 0, y: 0, width: 520, height: 520 } });
      }
      if (out) await page.screenshot({ path: path.join(out, 'rail-tip-last.png'), clip: { x: 0, y: 0, width: 520, height: 900 } });
      // moving off restores the row's title (for screen readers and the rest of the shell)
      await page.mouse.move(720, 450); await nap(300);
      const back = await page.evaluate(() => [...document.querySelectorAll('[data-qa-row]')].filter(n => n.dataset.tip != null).length);
      assert.equal(back, 0, 'no row keeps its title parked in data-tip after the pointer leaves');
    } finally { await b.context.close(); }
    console.log(JSON.stringify({ ok: true, rows: report.rows.map(r => ({ app: r.app, tip: r.tip, box: r.box })) }, null, 1));
  } catch (e) {
    console.log(JSON.stringify(report, null, 1)); throw e;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
