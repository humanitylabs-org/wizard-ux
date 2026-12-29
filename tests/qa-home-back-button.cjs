'use strict';
// wizard-ux issue 3330: on Home (⌥H) of the AI apps desktop, the ◫ at the top left is clear of the title bar (the Wizard's
// name) and a real click on it brings back what was open, as ⌥H does: an app, a split, a chat; wide and narrow windows,
// and as the Mac app draws it (below the window buttons).
// Synthetic box (tests/qa-desktop-boot.cjs). Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-home-back-button.cjs
const assert = require('node:assert/strict'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const MAC = () => { if (window === top) window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } }; };
// [width, height, what is open, the Mac app]
const CASES = [[1440, 900, 'app'], [1440, 900, 'split'], [1440, 900, 'chat'], [1100, 800, 'app'], [1000, 800, 'app'], [900, 800, 'app'], [1440, 900, 'app', true], [900, 800, 'app', true]];
const look = p => p.evaluate(() => {
  const box = n => { const r = n?.getBoundingClientRect(); return r && r.width && r.height ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
  const back = document.querySelector('.aad-hback'), b = box(back), hit = b && document.elementFromPoint(b.x + b.w / 2, b.y + b.h / 2);
  return { home: document.documentElement.dataset.aadFocus !== undefined, back: b, takes: !!hit && back.contains(hit), bar: box(document.querySelector('.aad-gbar')), mac: document.documentElement.dataset.nativeChrome === 'mac',
    chat: document.querySelector('.aad-tt')?.textContent || '', open: [...document.querySelectorAll('#stage > .wsp[data-aad-role]')].filter(box).map(n => { const r = box(n); return [n.dataset.aadRole, n.dataset.ws, Math.round(r.x), Math.round(r.w)].join(); }).sort() };
});

(async () => {
  const browser = await chromium.launch(); let b;
  try {
    for (const [width, height, what, mac] of CASES) {
      const at = `${width}, ${what}${mac ? ', Mac app' : ''}`, slug = at.replace(/[^a-z0-9]+/gi, '-');
      b = await boot(browser, { view: 'ai-apps', width, height, init: mac ? MAC : null }); const p = b.page;
      if (what === 'chat') await p.evaluate(() => window.__wux.openThread('qa-1'));
      else await p.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes));
      await nap(1200); if (what === 'split') { await p.evaluate(() => window.WosAppRail.openSplit('messenger')); await nap(1800); }
      const before = await look(p); assert.ok(before.open.length, `${at}: open`); assert.equal(before.back, null, `${at}: only at Home`); assert.equal(before.mac, !!mac);
      await p.keyboard.press('Alt+h'); await nap(1200); const home = await look(p); await p.screenshot({ path: path.join(out, `${slug}-home.png`) });
      assert.ok(home.home && !home.open.length && home.back, `${at}: Home ${JSON.stringify(home)}`);
      assert.ok(home.back.y >= (home.bar ? home.bar.y + home.bar.h : mac ? 28 : 0), `${at}: clear of the title bar ${JSON.stringify(home)}`); assert.equal(home.takes, true, `${at}: nothing over it`);
      await p.mouse.click(home.back.x + home.back.w / 2, home.back.y + home.back.h / 2); await nap(1800); await p.mouse.move(width / 2, 300);
      await p.screenshot({ path: path.join(out, `${slug}-back.png`) });
      assert.deepEqual(await look(p), before, `${at}: back as it was`); assert.equal(await p.locator('.aad-wspop').isVisible().catch(() => false), false, `${at}: no menu opened`);
      assert.deepEqual(b.entry.errors, []); await b.context.close(); console.log('PASS', at);
    }
    console.log('ok', out);
  } catch (e) { await b?.page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); console.error(e); process.exitCode = 1; }
  finally { await browser.close(); }
})();
