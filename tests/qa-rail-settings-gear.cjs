'use strict';
// Settings gear in the desktop Apps column (wizard-ux issue 2897, switch wizard/rail-settings-gear, off by default).
// Real desktop shell in Chromium, AI apps view, a synthetic box (tests/qa-desktop-boot.cjs: every write refused).
// Switch on:
//  1. a gear row "Settings" sits right beneath Add an app at the column's foot, visible on the 56 px strip (the icon)
//     and on the slid-out column (icon and word);
//  2. a click on it opens Settings (the desktop Settings modal), from the strip and from the slid-out column;
//  3. it stays beneath Add an app while the Tidy chooser is open, and the narrower window's app bar (900 px) leaves it out;
//  4. flipping the switch off takes it away at once (no reload).
// Switch off (QA_SWITCH=off): the column's foot is exactly Add an app and Tidy, as on main.
// Usage: QA_PLAYWRIGHT=<playwright> [QA_OUT=dir] [QA_SWITCH=off] [QA_WEB=<web dir>] node tests/qa-rail-settings-gear.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const pw = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-desktop-boot.cjs');
const ID = 'wizard/rail-settings-gear', out = process.env.QA_OUT || '', on = process.env.QA_SWITCH !== 'off';
if (out) fs.mkdirSync(out, { recursive: true });
const foot = page => page.evaluate(() => [...document.querySelectorAll('.aad-vtf > *')].map(n => {
  const b = n.getBoundingClientRect(), shown = !!n.getClientRects().length && getComputedStyle(n).display !== 'none';
  const ic = n.querySelector('.aad-vti')?.getBoundingClientRect(), t = ic && document.elementFromPoint(ic.x + ic.width / 2, ic.y + ic.height / 2);
  return { cls: String(n.className), label: n.getAttribute('aria-label') || '', text: n.textContent.trim(), shown, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), iconTop: !!t && n.contains(t), icon: ic ? { x: ic.x + ic.width / 2, y: ic.y + ic.height / 2 } : null };
}));
// Settings in front: the desktop Settings modal (section#dsettings, a dialog named Settings) under the page's middle
const settingsOpen = page => page.evaluate(() => !!document.elementFromPoint(720, 450)?.closest('#dsettings[role="dialog"], #dsettings'));
const rest = async page => { await page.mouse.move(720, 450); await nap(700); };
const hover = async page => { await page.mouse.move(28, 450); await nap(900); };
const shot = (page, name) => out && page.screenshot({ path: path.join(out, name + '.png'), clip: { x: 0, y: 0, width: 412, height: 900 } });

(async () => {
  const browser = await pw.chromium.launch();
  const report = { on };
  try {
    const b = await boot(browser, { view: 'ai-apps', width: 1440, height: 900, more: on ? { [ID]: true } : {} });
    const { page } = b;
    try {
      await rest(page);
      const r = await foot(page); report.rest = r; await shot(page, on ? 'on-strip' : 'off-strip');
      if (!on) {
        assert.deepEqual(r.map(p => p.cls), ['aad-vall', 'aad-tidy'], 'switch off: the foot is Add an app and Tidy only');
        console.log(JSON.stringify(report)); console.log('PASS off'); return;
      }
      assert.deepEqual(r.map(p => p.cls.split(' ')[0]), ['aad-vall', 'aad-vset', 'aad-tidy'], 'gear right beneath Add an app');
      const [all, gear] = r;
      assert.ok(gear.shown && gear.iconTop && gear.y >= all.y + all.h - 1 && gear.x >= 0 && gear.icon.x < 56, 'gear icon on the strip ' + JSON.stringify(gear));
      assert.equal(gear.label, 'Settings (⌥S)');
      assert.equal(await settingsOpen(page), false, 'Settings closed at the start');
      await page.mouse.click(gear.icon.x, gear.icon.y); await nap(900);
      report.openStrip = await settingsOpen(page); assert.ok(report.openStrip, 'a click on the gear (strip) opens Settings');
      await shot(page, 'on-settings');
      await page.keyboard.press('Escape'); await nap(800);
      report.closed = !(await settingsOpen(page)); assert.ok(report.closed, 'Esc closes Settings again');
      await hover(page);
      const h = await foot(page); report.hover = h; await shot(page, 'on-hover');
      const g2 = h.find(p => p.cls.startsWith('aad-vset'));
      assert.ok(g2.text === 'Settings' && g2.w > 150, 'slid-out column shows the word ' + JSON.stringify(g2));
      const word = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.aad-vset .aad-vtn')).opacity));
      assert.equal(word, 1, 'the word Settings is visible slid out');
      await page.mouse.click(g2.x + 120, g2.y + g2.h / 2); await nap(900);
      report.openHover = await settingsOpen(page); assert.ok(report.openHover, 'a click on the gear (slid out) opens Settings');
      await page.keyboard.press('Escape'); await nap(800);
      // 3. Tidy chooser open: still beneath Add an app
      await hover(page);
      await page.evaluate(() => document.querySelector('.aad-tidy').click()); await nap(500);
      const t = await foot(page); report.tidy = t.map(p => p.cls.split(' ')[0]);
      assert.deepEqual(report.tidy, ['aad-vall', 'aad-vset', 'aad-tidyx', 'aad-tidy'], 'gear stays beneath Add an app with Tidy open');
      await page.keyboard.press('Escape'); await nap(400);
      // 4. switch off at once
      await page.evaluate(id => { const r = document.documentElement; r.dataset.tweaks = String(r.dataset.tweaks || '').split(' ').filter(x => x && x !== id).join(' '); }, ID); await nap(500);
      const off = await foot(page); report.flippedOff = off.map(p => p.cls);
      assert.deepEqual(report.flippedOff, ['aad-vall', 'aad-tidy'], 'switch flipped off: gear gone');
      await page.evaluate(id => { const r = document.documentElement; r.dataset.tweaks = (r.dataset.tweaks || '') + ' ' + id; }, ID); await nap(500);
      assert.deepEqual((await foot(page)).map(p => p.cls.split(' ')[0]), ['aad-vall', 'aad-vset', 'aad-tidy'], 'switch back on: gear back');
    } finally { await b.context.close(); }
    // narrower window: the app bar leaves it out
    const n = await boot(browser, { view: 'ai-apps', width: 900, height: 800, more: { [ID]: true } });
    try {
      await nap(800);
      const bar = await foot(n.page); report.bar = bar.map(p => [p.cls, p.shown]);
      const g = bar.find(p => p.cls.startsWith('aad-vset'));
      assert.ok(!g || !g.shown, 'app bar (900 px) shows no gear');
      if (out) await n.page.screenshot({ path: path.join(out, 'on-bar.png') });
    } finally { await n.context.close(); }
    console.log(JSON.stringify(report)); console.log('PASS on');
  } catch (e) { console.log(JSON.stringify(report)); throw e; } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
