'use strict';
// Morning Report's mug reads centred on the app picker's large tiles (humanitylabs-org/wizard-ux#3309). The real
// shell on a synthetic box (tests/qa-desktop-boot.cjs) at phone and desktop widths, dark and light: opens Add an app and
// measures the painted pixels of the tiles. The mug's weight sits in the middle of its tile under both ids the app installs as, the
// neighbour's mark and every box stay put, and a tap still opens the app. The "Already open" tile is drawn by the same
// picker module on the same page.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-picker-mug-centre.cjs   (QA_MEASURE=1 only prints)
const assert = require('node:assert/strict');
const path = require('node:path');
const pw = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const MUGS = ['morning-report', 'morning'], ONLY = !!process.env.QA_MEASURE, DSF = 3;
const APPS = [['morning-report', 'Morning Report'], ['morning', 'Morning'], ['wizard-mail', 'Mail'], ['browser', 'Browser'], ['messenger', 'Messenger'], ['notes', 'Notes']]
  .map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json' }));

// where the ink of one tile sits: px off the tile's middle (its weight), from the screen's own pixels
async function ink(page, sel) {
  const tile = page.locator(sel + ' .vc-tile'); await tile.scrollIntoViewIfNeeded();
  const r = await tile.boundingBox(), clip = { x: Math.floor(r.x), y: Math.floor(r.y), width: 57, height: 57 }, mid = [r.x - clip.x + 28, r.y - clip.y + 28];
  const shot = async () => (await page.screenshot({ clip })).toString('base64'), glyph = tile.locator('.sgi');
  const shown = await shot(); await glyph.evaluate(g => { g.style.visibility = 'hidden'; });   // the ink = what goes with the mark
  const bare = await shot(); await glyph.evaluate(g => { g.style.visibility = ''; });
  return page.evaluate(async ([shown, bare, sel, k, mid]) => {
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    const read = async png => { const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode(); c.width = im.width; c.height = im.height; x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
    const d = await read(shown), o = await read(bare), at = (q, y) => (y * c.width + q) * 4, edge = 10 * k;
    let s = 0, X = 0, Y = 0, l = 1e9, r = 0, t = 1e9, b = 0;
    for (let y = edge; y < c.height - edge; y++) for (let q = edge; q < c.width - edge; q++) {
      const i = at(q, y), v = Math.abs(d[i] - o[i]) + Math.abs(d[i + 1] - o[i + 1]) + Math.abs(d[i + 2] - o[i + 2]); if (v < 60) continue;
      s += v; X += v * (q + .5); Y += v * (y + .5); l = Math.min(l, q); r = Math.max(r, q + 1); t = Math.min(t, y); b = Math.max(b, y + 1);
    }
    const n = v => +v.toFixed(2), box = e => { const g = e.getBoundingClientRect(); return [g.width, g.height].map(v => +v.toFixed(1)).join('x'); };
    const T = document.querySelector(sel + ' .vc-tile'), G = T.querySelector('.sgi');
    return { x: n(X / s / k - mid[0]), y: n(Y / s / k - mid[1]), ink: [n((r - l) / k), n((b - t) / k)].join('x'), tile: box(T), glyph: box(G), hit: box(T.parentElement), colour: getComputedStyle(G).backgroundColor };
  }, [shown, bare, sel, DSF, mid]);
}

(async () => {
  const browser = await pw.chromium.launch();
  try {
    for (const width of [412, 1440]) for (const skin of ['nebula', 'obsidian-light']) {
      const name = `${width}-${skin}`;
      const b = await boot(browser, { view: 'ai-apps', width, height: 844, apps: APPS, dsf: DSF, init: `localStorage.setItem('wos.skin', '${skin}'); localStorage.setItem('wos.skin.layout:ai-apps.pins', '["notes"]')` });
      try {
        const p = b.page;
        assert.equal(await p.evaluate(() => document.documentElement.dataset.skin), skin);
        const openPicker = async () => { await p.evaluate(() => document.querySelector('.aad-vall').click()); await p.waitForSelector('.vc-pick .vc-app[data-app="morning-report"]'); await nap(700); };
        const check = async (where, sel) => {
          const got = {}; for (const id of [...MUGS, 'wizard-mail', 'browser']) got[id] = await ink(p, sel(id));
          console.log(name, where, JSON.stringify(got)); if (ONLY) return;
          for (const id of MUGS) {
            const dy = got[id].y - got.browser.y;   // the globe is drawn dead centre: against it, so pixel snapping cancels out
            assert.ok(Math.abs(got[id].x) < .6 && Math.abs(dy) < .6, `${name} ${where}: ${id} is centred, off by ${got[id].x}, ${dy}`);
            assert.equal(got[id].ink, '25.33x19.67', `${id}: the whole mug, its size unchanged`);
            for (const k of ['tile', 'glyph', 'hit']) assert.equal(got[id][k], got['wizard-mail'][k], `${id}: the neighbour's ${k}`);
          }
          for (const id of ['wizard-mail', 'browser']) assert.ok(Math.abs(got[id].x) < .6 && Math.abs(got[id].y) < .6, `${name} ${where}: ${id} stays`);
        };
        await openPicker(); await check('installed', id => `.vc-pick .vc-app[data-app="${id}"]`);
        await p.locator('.vc-pick .vc-card').screenshot({ path: path.join(out, name + '-installed.png') });
        await p.click('.vc-pick .vc-app[data-app="morning-report"]');
        await p.waitForFunction(() => !document.querySelector('.vc-pick') && [...document.querySelectorAll('iframe')].some(f => f.offsetParent && /\/morning-report\//.test(f.src)));
        // the picker lists open apps too: the same tile while the app runs
        await openPicker(); await check('running', id => `.vc-pick .vc-app[data-app="${id}"]`); await p.click('.vc-pick .vc-x');
        await p.evaluate(async apps => {
          const src = [...performance.getEntriesByType('resource')].map(e => e.name).find(n => /layouts\/apps\/chrome\.js/.test(n));
          const { viewChrome } = await import(src), { APP } = WizCore.apps('desktop');
          apps = apps.map(a => ({ ...a, icon: WizSigil.box('span', 'ic', APP[a.id]) }));
          const api = { env: { shell: document.documentElement.dataset.shell }, mount: n => { document.body.append(n); return () => n.remove(); }, listen: (n, t, f) => n.addEventListener(t, f), after: setTimeout,
            apps: { list: () => apps, logo: async () => '', kinds: () => ({ apps }) }, desks: { list: () => apps } };
          viewChrome(api, { openIds: () => apps.map(a => a.id) }).open(); document.querySelector('.vc-sheet .vc-fold').click();
        }, APPS);
        await nap(700); await check('already open', id => `.vc-open[data-open="${id}"] .vc-hit`);
        await p.locator('.vc-sheet .vc-card').screenshot({ path: path.join(out, name + '-already-open.png') });
        assert.deepEqual(b.entry.errors.filter(e => !/serviceWorker/.test(e)), [], name + ': no page errors');
        console.log('ok', name);
      } finally { await b.context.close(); }
    }
    console.log('PASS picker mug centre', out);
  } catch (e) { console.error(e); process.exitCode = 1; } finally { await browser.close(); }
})();
