'use strict';
// wizard-ux issue 3390: the small dot left of a pinned app in the Apps column means "open"; pointing at the row says so.
// Real desktop shell (AI apps view), a synthetic box, a person's own steps: click Messages, then Calendar, point at each
// row (strip and slid-out column, 1440 and 1120 wide; under 1100 there is no column, and as the Mac app shows it), close one with the header's ×.
// Run: QA_PLAYWRIGHT=<playwright> [QA_OUT=dir] [QA_WEB=<web dir>] node tests/qa-open-dot-tip.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', repo: `humanitylabs-org/wizard-${id}` })).concat({ id: 'sketch', name: 'Sketch', url: '', source: 'apps.json' });
const ROW = id => `.aad-vt .aad-vtab[data-app="${id}"]`;
const MAC = `if (window === top) { window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } }; const set = () => { const s = document.documentElement.style; s.setProperty('--wz-titlebar-left', '80px'); s.setProperty('--wz-titlebar-top', '28px'); }; if (document.documentElement) set(); else document.addEventListener('readystatechange', set, { once: true }); }`;
// "sketch" is pinned and listed without a page, as while an app reinstalls: its row is getting ready
const PINS = `if (window === top && !sessionStorage.getItem('qaPins')) { sessionStorage.setItem('qaPins', '1'); localStorage.setItem('wos.skin.layout:ai-apps.pinsSeeded', '["messenger","calendar","notes","sketch"]'); localStorage.setItem('wos.skin.layout:ai-apps.pins', '["messenger","calendar","notes","sketch"]'); }`;
const point = async (p, id) => {
  await p.mouse.move(700, 600); await nap(500); await p.hover(ROW(id), { position: { x: 20, y: 16 }, timeout: 8000 }); await nap(700);
  return p.evaluate(sel => {
    const n = document.querySelector(sel), t = [...document.querySelectorAll('.rail-tip')].find(x => !x.hidden), b = t?.getBoundingClientRect();
    return { tip: t?.textContent || '', aria: n.getAttribute('aria-label'), dot: getComputedStyle(n, '::before').width === '4px', clear: !!b && !(b.x < 80 && b.y < 28) && b.right <= innerWidth };
  }, ROW(id));
};

(async () => {
  const browser = await chromium.launch(), got = {};
  try {
    for (const [name, width, mac] of [['wide', 1440, false], ['narrow', 1120, false], ['mac', 1440, true]]) {
      const b = await boot(browser, { view: 'ai-apps', width, height: 900, apps: APPS, init: PINS + (mac ? MAC : '') }), p = b.page;
      const shot = n => p.screenshot({ path: path.join(out, `${name}-${n}.png`), clip: { x: 0, y: 0, width: 412, height: 420 } });
      const r = got[name] = {};
      await p.click(ROW('messenger')); await nap(1500); await p.click(ROW('calendar')); await nap(1500);
      r.messages = await point(p, 'messenger'); await shot('open');
      r.calendar = await point(p, 'calendar'); r.notes = await point(p, 'notes'); await shot('not-open'); r.sketch = await point(p, 'sketch');
      await p.click(ROW('messenger')); await nap(1200); await p.locator('#stage > .wsp[data-aad-role="app"] > .aad-ptop .aad-pclose').click(); await nap(1300);
      r.closed = await point(p, 'messenger');
      assert.deepEqual(b.entry.errors, []); await b.context.close();
    }
    console.log(JSON.stringify(got, null, 1));
    for (const [name, r] of Object.entries(got)) {
      const say = (k, tip, aria, dot) => assert.deepEqual([r[k].tip, r[k].aria, r[k].dot, r[k].clear], [tip, aria, dot, true], `${name}: ${k}`);
      say('messages', 'Messages · open', 'Messages, pinned, open', true);
      say('calendar', 'Calendar · open', 'Calendar, pinned, open', true);
      say('notes', 'Notes · not open', 'Notes, pinned, not open', false);
      assert.match(r.sketch.tip, / · getting ready$/, `${name}: a pin that is reinstalling`);
      say('closed', 'Messages · not open', 'Messages, pinned, not open', false);
    }
    console.log('PASS');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
