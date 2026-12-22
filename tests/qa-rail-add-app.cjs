'use strict';
// Add an app right below the last app row in the desktop Apps column (wizard-ux issue 3209, on for everyone).
// Real desktop shell in Chromium, AI apps view, a synthetic box (tests/qa-desktop-boot.cjs: every write refused).
//  1. + Add an app sits directly below the column's last app row (the last Recent app, or the last pinned app when
//     nothing else is open), on the 56 px strip and on the slid-out column, with one app and in a split;
//  2. the Settings gear and Tidy stay at the column's foot (its bottom edge), gear above Tidy;
//  3. a click on it still opens the app picker; a long list scrolls with Add an app kept in view right under it;
//  4. the narrower window's app bar (900 px) still ends with All apps, and the phone-sized bar leaves it out as before.
// Usage: QA_PLAYWRIGHT=<playwright> [QA_OUT=dir] [QA_WEB=<web dir>] [QA_REPORT=1] node tests/qa-rail-add-app.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const pw = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-desktop-boot.cjs');
const out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const look = page => page.evaluate(() => {
  const box = n => { if (!n || !n.getClientRects().length || getComputedStyle(n).display === 'none') return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), b: Math.round(b.bottom) }; };
  const vt = document.querySelector('#aad-vt'), rows = [...document.querySelectorAll('#aad-vt .aad-vtab')].filter(n => n.getClientRects().length);
  const all = document.querySelector('.aad-vall'), vb = box(vt);
  const ic = all?.querySelector('.aad-vti')?.getBoundingClientRect(), hit = ic && document.elementFromPoint(ic.x + ic.width / 2, ic.y + ic.height / 2);
  return {
    vt: vb, rows: rows.map(n => ({ id: n.dataset.app, group: n.dataset.group, ...box(n) })), all: box(all), allTop: !!hit && all.contains(hit),
    set: box(document.querySelector('.aad-vset')), tidy: box(document.querySelector('.aad-tidy')), foot: box(document.querySelector('.aad-vtf')),
    word: all ? Number(getComputedStyle(all.querySelector('.aad-vtn')).opacity) : null,
    split: window.WosAppRail?.state?.split || false, tabs: document.documentElement.dataset.aadTabs || '',
  };
});
const rest = async page => { await page.mouse.move(720, 450); await nap(700); };
const hover = async page => { await page.mouse.move(28, 300); await nap(900); };
const shot = (page, name) => out && page.screenshot({ path: path.join(out, name + '.png'), clip: { x: 0, y: 0, width: 412, height: 900 } });
// Add an app directly under the last row (its 2 px gap, at most a row's rounding), the foot at the column's bottom
function placed(l, what) {
  const last = l.rows[l.rows.length - 1];
  assert.ok(l.all && last, what + ': rows and Add an app ' + JSON.stringify(l));
  assert.ok(l.all.y >= last.b - 1 && l.all.y <= last.b + 8, what + ': Add an app right below the last row ' + JSON.stringify({ last, all: l.all }));
  assert.ok(l.allTop, what + ': Add an app is on top where it shows');
  assert.ok(l.set && l.tidy && l.set.y < l.tidy.y && l.tidy.b >= l.vt.b - 12, what + ': gear then Tidy at the foot ' + JSON.stringify({ set: l.set, tidy: l.tidy, vt: l.vt }));
  assert.ok(l.set.y >= l.all.b, what + ': the foot below Add an app');
}
(async () => {
  const browser = await pw.chromium.launch();
  const report = {};
  try {
    const b = await boot(browser, { view: 'ai-apps', width: 1440, height: 900 });
    const { page } = b;
    try {
      await rest(page);
      let l = await look(page); report.pinsOnly = l; await shot(page, 'strip-pins');
      assert.ok(l.rows.every(r => r.group === 'pin'), 'nothing open yet: pinned rows only ' + JSON.stringify(l.rows));
      placed(l, 'pins only, strip');
      // two apps opened: they are the Recent rows under the hairline
      for (const id of ['messenger', 'notes']) { await page.evaluate(id => window.__wux.openApp(window.WizCore.apps('desktop').APP[id]), id); await nap(1200); }
      await rest(page);
      l = await look(page); report.recent = l; await shot(page, 'strip');
      assert.ok(l.rows.some(r => r.group === 'open'), 'recent rows show ' + JSON.stringify(l.rows));
      assert.equal(l.rows[l.rows.length - 1].group, 'open', 'last row is a recent app');
      placed(l, 'recent, strip');
      await hover(page);
      l = await look(page); report.hover = l; await shot(page, 'hover');
      placed(l, 'recent, slid out'); assert.equal(l.word, 1, 'the words Add an app show slid out');
      assert.ok(l.all.w > 150, 'full width slid out');
      // split view
      await page.evaluate(() => window.WosAppRail.openSplit('messenger')); await nap(1500); await rest(page);
      l = await look(page); report.split = l; await shot(page, 'split');
      assert.ok(l.split, 'split shows ' + JSON.stringify(l));
      placed(l, 'split, strip');
      await hover(page); l = await look(page); placed(l, 'split, slid out'); await shot(page, 'split-hover');
      // 3. the picker
      await page.evaluate(() => document.querySelector('.aad-vall').click()); await nap(800);
      report.picker = await page.evaluate(() => document.documentElement.dataset.vcSheet || '');
      assert.ok(report.picker, 'Add an app opens the picker');
      await page.keyboard.press('Escape'); await nap(500);
      // a long list: a short window; Add an app stays in view under the scrolled list, the foot at the bottom
      await page.setViewportSize({ width: 1440, height: 240 }); await nap(900); await rest(page);
      l = await look(page); report.short = l; await shot(page, 'short');
      const lr = l.rows.filter(r => r.y < l.all.y);
      assert.ok(l.all && l.all.b <= l.set.y + 1 && l.allTop && l.tidy.b >= l.vt.b - 12, 'short window: Add an app in view above the foot ' + JSON.stringify(l));
      assert.ok(lr.length, 'short window: rows above Add an app ' + JSON.stringify(l));
      report.scroll = await page.evaluate(() => { const v = document.querySelector('.aad-vtl'); return { sh: v.scrollHeight, ch: v.clientHeight }; });
      assert.ok(report.scroll.sh > report.scroll.ch, 'short window: the list scrolls ' + JSON.stringify(report.scroll));
      // 4. narrower window: the app bar keeps All apps last
      await page.setViewportSize({ width: 900, height: 800 }); await nap(1200);
      l = await look(page); report.narrow = { tabs: l.tabs, all: l.all, rows: l.rows.length };
      const ord = await page.evaluate(() => { const v = document.querySelector('#aad-vt'), r = [...v.querySelectorAll('.aad-vtab, .aad-vall')].filter(n => n.getClientRects().length).map(n => [n.className.split(' ')[0], Math.round(n.getBoundingClientRect().x)]); return r; });
      report.narrowOrder = ord;
      report.phoneBar = await page.evaluate(() => document.documentElement.dataset.aadPhoneBar !== undefined);
      assert.equal(l.tabs, 'bar', 'narrow: the app bar');
      // (the phone's bar in its place, wizard-ux issue 2238: the column's rows and Add an app stay hidden, as before)
      if (report.phoneBar) assert.ok(!l.all && !ord.length, 'narrow, phone bar: the column hidden ' + JSON.stringify(ord));
      else assert.ok(l.all && ord.every(([c, x]) => c === 'aad-vall' || x < l.all.x), 'narrow: All apps the bar\'s last item ' + JSON.stringify(ord));
      await shot(page, 'narrow');
    } finally { await b.context.close(); }
    console.log(JSON.stringify(process.env.QA_REPORT ? report : { ok: true }));
  } finally { await browser.close(); }
})().catch(e => { console.error(e?.stack || e); process.exit(1); });
