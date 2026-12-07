'use strict';
// wizard-os issue 1415: on desktop in the AI apps view, the Apps column slid out on hover but in Safari and the Mac
// app (WebKit) its names, its Apps heading, Add an app and Tidy stayed invisible. Real browsers, a synthetic box (no
// owner reads or writes reach a real one), 1440x900, the Apps column on the left and Chats left, Apps right
// (wizard/two-sidebars). Each engine and layout: collapsed, the strip shows no words; with the pointer over it the
// column is 200 px wide and every app name, the heading, Add an app and Tidy are fully opaque and on top.
// QA_EXPECT=broken checks WebKit still hides them (main before the fix). Screenshots in QA_OUT.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-apps-column-words.cjs   (QA_WEB=<web> for another build;
// QA_ENGINES=chromium,webkit, default both; WebKit needs Playwright's webkit build and its system libraries)
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const pw = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-desktop-dials.cjs');
const out = process.env.QA_OUT || path.join(__dirname, '..', 'apps-column-words-evidence');
const BROKEN = process.env.QA_EXPECT === 'broken';
const ENGINES = (process.env.QA_ENGINES || 'chromium,webkit').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });

// what the column shows: its width, and for each word (app names, the heading, Add an app, Tidy) how opaque it is
// (its own and every parent's opacity) and whether it is the thing on top at its middle
const look = page => page.evaluate(() => {
  const vt = document.querySelector('.aad-vt'), r = vt.getBoundingClientRect();
  const seen = n => {
    let op = 1; for (let e = n; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    const b = n.getBoundingClientRect(), x = b.x + Math.min(b.width / 2, 30), y = b.y + b.height / 2, t = document.elementFromPoint(x, y);
    return { text: n.textContent.trim().slice(0, 20), op: Math.round(op * 100) / 100, top: !!t && vt.contains(t) };
  };
  const words = [...vt.querySelectorAll('.aad-vtl .aad-vtab .aad-vtn, .aad-vtt, .aad-vall, .aad-tidy')].filter(n => n.getClientRects().length && n.getBoundingClientRect().width);
  return { x: Math.round(r.x), w: Math.round(r.width), words: words.map(seen) };
});

(async () => {
  const report = { expect: BROKEN ? 'broken' : 'fixed', cases: [] };
  try {
    for (const engine of ENGINES) {
      const browser = await pw[engine].launch(engine === 'webkit' && process.env.QA_WEBKIT ? { executablePath: process.env.QA_WEBKIT } : {});
      try {
        for (const [layout, more] of [['left', {}], ['two-sidebars', { 'wizard/two-sidebars': true }]]) {
          const name = `${engine}-${layout}`, entry = { name }; report.cases.push(entry);
          const b = await boot(browser, { view: 'ai-apps', on: false, width: 1440, height: 900, more });
          try {
            await b.page.mouse.move(720, 450); await nap(700);
            entry.rest = await look(b.page);
            await b.page.screenshot({ path: path.join(out, name + '-collapsed.png') });
            await b.page.mouse.move(entry.rest.x + 28, 450); await nap(900);
            entry.hover = await look(b.page);
            await b.page.screenshot({ path: path.join(out, name + '-hover.png') });
            assert.equal(entry.rest.w, 56, name + ': collapsed to the icon strip ' + JSON.stringify(entry.rest));
            assert.ok(entry.rest.words.every(x => x.op === 0), name + ': no words on the strip ' + JSON.stringify(entry.rest));
            assert.equal(entry.hover.w, 200, name + ': the pointer slides it out ' + JSON.stringify(entry.hover));
            // (a word cut to nothing, as the strip's 40 px rows cut the names, is missing too)
            const missing = ['Apps', 'Messenger', 'Add an app', 'Tidy'].filter(want => !entry.hover.words.some(x => x.text.startsWith(want)));
            const hidden = entry.hover.words.filter(x => x.op !== 1 || !x.top);
            if (BROKEN) { if (engine === 'webkit') assert.ok(missing.length + hidden.length, name + ': broken build: words hidden in the wide column ' + JSON.stringify(entry.hover)); continue; }
            assert.deepEqual([missing, hidden], [[], []], name + ': slid out, every name, the heading, Add an app and Tidy show ' + JSON.stringify(entry.hover));
            assert.deepEqual(b.entry.errors.filter(e => !/serviceWorker/.test(e)), [], name + ': no page errors');
          } finally { await b.context.close(); }
        }
      } finally { await browser.close(); }
    }
    console.log('ok', JSON.stringify(report.cases.map(c => [c.name, c.rest.w, c.hover.w, c.hover.words.map(x => x.text + ':' + x.op).join(' ')])));
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  }
})().catch(e => { console.error(e); process.exit(1); });
