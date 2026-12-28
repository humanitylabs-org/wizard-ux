"use strict";
// The desktop's Apps column marks at one visual weight (humanitylabs-org/wizard-ux#3298). The real desktop shell on a
// synthetic box (tests/qa-desktop-boot.cjs), AI apps view, dark and light skins at 1x and 2x, collapsed and slid out:
// every mark's painted ink is measured in the browser against the approved share of its tile (48ths), pinned and open
// rows alike; tiles keep 24 px, AI Chats, Messages and Notes keep their ink, no mark touches its tile's edge.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-apps-column-icon-weight.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const pw = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const APPS = [['wizard-mail', 'Mail', 30], ['messenger', 'Messenger', 28.6], ['wizard-calendar', 'Calendar', 30], ['importer', 'Importer', 28], ['tasks', 'Tasks', 26],
  ['morning-report', 'Morning Report', 30], ['vps-terminal', 'VPS Terminal', 28], ['browser', 'Browser', 30], ['notes', 'Notes', 22.6]];
const list = APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', repo: `humanitylabs-org/${id === 'messenger' ? 'wizard-messenger' : id}` }));

// each row's mark drawn from its own computed mask, box and place onto a canvas, 10 px to a 48th of the tile
const measure = page => page.evaluate(async () => {
  const res = [];
  for (const row of document.querySelectorAll('.aad-vt :is(.aad-vchats, .aad-vtab)')) {
    const t = row.querySelector('.aad-tile'), g = t?.querySelector('.sgi'); if (!g || !row.getClientRects().length) continue;
    const T = t.getBoundingClientRect(), G = g.getBoundingClientRect(), cs = getComputedStyle(g), k = 480 / T.width;
    const url = (cs.maskImage || cs.webkitMaskImage).slice(5, -2).replace(/\\(["'])/g, '$1');
    const im = new Image(); im.src = url; await im.decode();
    const size = cs.maskSize || cs.webkitMaskSize, f = size === 'contain' ? 1 : parseFloat(size) / 100, w = G.width * f * k;
    const c = document.createElement('canvas'); c.width = c.height = 480; const x = c.getContext('2d');
    const gx = (G.x - T.x) * k, gy = (G.y - T.y) * k;
    x.beginPath(); x.rect(gx, gy, G.width * k, G.height * k); x.clip();   // a mask never paints outside its box
    x.drawImage(im, gx + (G.width * k - w) / 2, gy + (G.height * k - w) / 2, w, w);
    const d = x.getImageData(0, 0, 480, 480).data; let x0 = 480, y0 = 480, x1 = 0, y1 = 0, n = 0, sx = 0;
    for (let j = 0; j < 480; j++) for (let i = 0; i < 480; i++) if (d[(j * 480 + i) * 4 + 3] > 127) { x0 = Math.min(x0, i); x1 = Math.max(x1, i + 1); y0 = Math.min(y0, j); y1 = Math.max(y1, j + 1); n++; sx += i; }
    res.push({ id: row.dataset.app, open: !!row.dataset.desk, tile: T.width, left: x0 / 10, right: x1 / 10, top: y0 / 10, bottom: y1 / 10, span: Math.max(x1 - x0, y1 - y0) / 10, mass: sx / n / 10 });
  }
  return res;
});

(async () => {
  const browser = await pw.chromium.launch();
  try {
    for (const skin of ['nebula', 'obsidian-light']) for (const scale of [1, 2]) {
      const name = `${skin}-${scale}x`;
      const b = await boot(browser, { view: 'ai-apps', init: `localStorage.setItem('wos.skin', '${skin}'); localStorage.getItem('wos.skin.layout:ai-apps.pins') || localStorage.setItem('wos.skin.layout:ai-apps.pins', '${JSON.stringify(APPS.map(a => a[0]))}')` });
      try {
        const p = b.page, cdp = await b.context.newCDPSession(p);
        await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: list } }));
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: scale, mobile: false });
        const load = async () => { await p.reload(); await p.waitForFunction(() => window.__wux && !WosExperience.state.busy && document.querySelector('.aad-vt .aad-vtab[data-app="browser"]')); await nap(2000); };
        const shot = async (state, width) => { const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 44, width, height: 440, scale: 1 } }); fs.writeFileSync(path.join(out, `${name}-${state}.png`), Buffer.from(data, 'base64')); };
        const check = async state => {
          const rows = await measure(p);
          for (const [id, , want] of APPS) {
            const r = rows.find(x => x.id === id); assert.ok(r, `${name} ${state}: ${id} is there`);
            assert.equal(r.tile, 24, `${id}: tile`);
            assert.ok(Math.abs(r.span - want) <= .6, `${name} ${state}: ${id} paints ${r.span}/48, wanted ${want}`);
            assert.ok(r.left > 4 && r.right < 44 && r.top > 4 && r.bottom < 44, `${name} ${state}: ${id} clear of the edge ${JSON.stringify(r)}`);
          }
          const mug = rows.find(x => x.id === 'morning-report'); assert.ok(Math.abs(mug.mass - 24) < .8, `${name} ${state}: mug weight at ${mug.mass}`);
          const chats = rows.find(x => x.id === 'wizard'); assert.ok(Math.abs(chats.span - 32.5) < .6, `AI Chats ${chats.span}`);
          return rows;
        };
        await load();
        assert.equal(await p.evaluate(() => document.documentElement.dataset.skin), skin); assert.equal(await p.evaluate(() => devicePixelRatio), scale);
        await p.mouse.move(720, 450); await nap(700); await check('collapsed'); await shot('collapsed', 60);
        await p.mouse.move(28, 600); await nap(900); await check('expanded'); await shot('expanded', 412);
        if (skin === 'nebula' && scale === 1) {   // open and not pinned: the same marks
          await p.evaluate(() => localStorage.setItem('wos.skin.layout:ai-apps.pins', '[]')); await p.reload();
          await p.waitForFunction(() => window.__wux && !WosExperience.state.busy); await nap(2000);
          for (const [id] of APPS) { await p.evaluate(i => __wux.openApp(WizCore.apps('desktop').APP[i]), id); await nap(700); }
          await nap(1200); const rows = await check('open'); assert.ok(rows.filter(r => r.id !== 'wizard').every(r => r.open), 'every row is an open app');
        }
        assert.deepEqual(b.entry.errors.filter(e => !/serviceWorker/.test(e)), [], name + ': no page errors');
        console.log('ok', name);
      } finally { await b.context.close(); }
    }
    console.log('PASS apps column icon weight', out);
  } catch (e) { console.error(e); process.exitCode = 1; } finally { await browser.close(); }
})();
