'use strict';
// Phone icons for AI Chats and Messages in the desktop's Apps column (humanitylabs-org/wizard-ux#2936), on for
// everyone. The real desktop shell on a synthetic box (tests/qa-desktop-boot.cjs: Messenger and Notes installed,
// nothing reaches a real box), 1440x900, AI apps view, on a box whose launcher still names the app Messenger
// (seeded before 10 Dec). For dark and light skins at 1x and 2x: collapsed and slid out, Messages pinned and
// Messages open unpinned. AI Chats and Messages draw the phone bar's own shapes (WizCore.phoneBar.navMask) on their
// usual tiles, the Messages row's label, tooltip and accessible name say Messages, and a click still opens it.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-desktop-nav-icons.cjs   (crops of the strip and of the
// slid-out column, 412 px wide, for each case in QA_OUT)
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const pw = require('../tools/qa-playwright.cjs');
const { boot, nap } = require('./qa-desktop-boot.cjs');
const out = process.env.QA_OUT || path.join(__dirname, '..', 'desktop-nav-icons-evidence');
fs.mkdirSync(out, { recursive: true });
const oldBox = () => { localStorage.setItem('wos.launcher.cache.v1', JSON.stringify({ displayNames: { 'wizard-signal': 'Signal' } })); };

const rows = page => page.evaluate(() => [...document.querySelectorAll('.aad-vt .aad-vchats, .aad-vt .aad-vtab')].filter(n => n.getClientRects().length).map(n => {
  const g = n.querySelector('.aad-tile .sgi'), cs = g && getComputedStyle(g), t = n.querySelector('.aad-tile');
  return { id: n.dataset.app, name: n.querySelector('.aad-vtn')?.textContent, title: n.title, aria: n.getAttribute('aria-label'), open: !!n.dataset.desk, on: n.classList.contains('is-on'),
    mask: cs ? cs.webkitMaskImage || cs.maskImage : '', sg: g?.style.getPropertyValue('--sg') || '', c: t?.style.getPropertyValue('--c') || '', glyphW: g ? Math.round(g.getBoundingClientRect().width) : 0 };
}));
const masks = page => page.evaluate(() => ({ chats: WizCore.phoneBar.navMask('chats'), slot: WizCore.phoneBar.navMask('slot') }));
// a crop at the page's own pixel ratio, through the CDP session that set it (a 2x screen's shot is 2x)
async function shot(c, file, clip) {
  const { data } = await c.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
}

(async () => {
  const browser = await pw.chromium.launch();
  const report = [];
  try {
    for (const skin of ['nebula', 'obsidian-light']) for (const scale of [1, 2]) {
      const name = `${skin}-${scale}x`;
      const b = await boot(browser, { view: 'ai-apps', width: 1440, height: 900, init: oldBox });
      try {
        const p = b.page, cdp = await p.context().newCDPSession(p);
        if (scale === 2 || skin !== 'nebula') {
          await p.evaluate(s => localStorage.setItem('wos.skin', s), skin);
          if (scale === 2) { await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }); }
          await p.reload(); await p.waitForFunction(() => window.__wux && WosExperience?.state.tweaks.length && !WosExperience.state.busy); await nap(2000);
        }
        assert.equal(await p.evaluate(() => document.documentElement.dataset.skin), skin, name + ': skin');
        assert.equal(await p.evaluate(() => devicePixelRatio), scale, name + ': scale');
        const M = await masks(p);
        await p.mouse.move(720, 450); await nap(600);
        const rest = await rows(p);
        await shot(cdp, path.join(out, name + '-collapsed.png'), { x: 0, y: 0, width: 120, height: 200 });
        const vt = await (await p.$('.aad-vt')).boundingBox();
        await p.mouse.move(vt.x + 28, 300); await nap(900);
        const wide = await rows(p);
        await shot(cdp, path.join(out, name + '-expanded.png'), { x: 0, y: 0, width: 412, height: 200 });
        report.push({ name, rest, wide });
        for (const r of [rest, wide]) {
          const chats = r.find(x => x.id === 'wizard'), msg = r.find(x => x.id === 'messenger');
          assert.ok(chats && msg, name + ': AI Chats and Messages rows ' + JSON.stringify(r));
          assert.equal(chats.name, 'AI Chats');
          assert.equal(msg.c.toLowerCase(), '#00d6cf', name + ': Messages keeps its teal tile');
          assert.equal(chats.sg, M.chats, name + ': AI Chats draws the phone robot bubble');
          assert.equal(msg.sg, M.slot, name + ': Messages draws the phone two bubbles');
          assert.match(chats.mask, /data:image\/svg\+xml/, name + ': drawn as a vector mask');
          assert.deepEqual([msg.name, msg.title, msg.aria], ['Messages', 'Messages · not open', 'Messages, pinned, not open'], name);
          assert.ok(chats.glyphW >= 15 && chats.glyphW <= 18, name + ': glyph fills the 24 px tile as before ' + chats.glyphW);
        }
        if (scale === 1 && skin === 'nebula') {
          // a click opens Messages, its row lights, name kept; then unpinned and open: the same shape and name
          await p.click('.aad-vt .aad-vtab[data-app="messenger"]'); await nap(2500);
          const lit = (await rows(p)).find(x => x.id === 'messenger');
          assert.ok(lit.open && lit.on, 'clicked: Messages open and in front ' + JSON.stringify(lit));
          assert.equal(lit.name, 'Messages'); assert.equal(lit.sg, M.slot);
          await p.evaluate(() => localStorage.setItem('wos.skin.layout:ai-apps.pins', '[]')); await p.reload();
          await p.waitForFunction(() => window.__wux && !WosExperience.state.busy); await nap(2000);
          await p.evaluate(() => __wux.openApp(WizCore.apps('desktop').APP.messenger)); await nap(2500);
          const loose = (await rows(p)).find(x => x.id === 'messenger');
          assert.ok(loose && loose.open, 'open unpinned row ' + JSON.stringify(loose));
          assert.deepEqual([loose.name, loose.title, loose.aria], ['Messages', 'Messages · open', 'Messages, open']);
          assert.equal(loose.sg, M.slot);
        }
        assert.deepEqual(b.entry.errors.filter(e => !/serviceWorker/.test(e)), [], name + ': no page errors');
        console.log('ok', name);
      } finally { await b.context.close(); }
    }
    console.log('PASS desktop nav icons', out);
  } catch (e) { console.error(e); console.error(JSON.stringify(report.slice(-1))); process.exitCode = 1; }
  finally { await browser.close(); }
})();
