'use strict';
// Nothing sits under the Mac window buttons (wizard-ux#2512). The Mac window is full-size-content, so the red/yellow/
// green buttons draw over the page's top-left corner. The shell reserves that corner once (--wz-chrome-left/-top,
// web/core/base.css) and every layer that covers the whole window keeps its top row clear of it (.wz-clear-chrome).
// This guard opens each full-window layer in the desktop shell as the Mac app shows it (data-native-chrome="mac",
// --wz-titlebar-left: 80px, --wz-titlebar-top: 28px) and asserts that no visible clickable element or text box that is
// on top at that spot intersects the 0,0 -> 80x28 rect. A new full-window layer gets a row in LAYERS.
// Real Chromium, synthetic data, every write refused. QA_EXPECT=broken checks the media viewer overlaps (main).
// QA_WEB=<web dir> runs another tree (baseline: git archive origin/main web | tar -x -C <dir>).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://mac-chrome-clear.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || '';
const BROKEN = process.env.QA_EXPECT === 'broken';
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [['qa-a', 'Write three-word greeting'], ['qa-b', 'Run sleep 900 in background']].map(([id, title], i) => ({
  id, title, runtime: 'direct', status: 'completed', updated_at: iso(now - (i + 1) * 36e5), updatedAt: iso(now - (i + 1) * 36e5),
  last_active: (now - (i + 1) * 36e5) / 1000, message_count: 2, messageCount: 2, archived: false, preview: 'Done.' }));
const PIC = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#3a6"/></svg>';
const LONG = 'A synthetic screenshot with a long file name that runs along the top.png';

// In-page: every visible clickable element or text run that is on top at its own spot inside the button rect.
function underButtons({ w, h, scope }) {
  const roots = scope ? [...document.querySelectorAll(scope)] : [document.body], hits = [];
  const on = (el, r) => {
    const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, w), y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, h);
    if (x1 - x0 < 1 || y1 - y0 < 1) return false;
    for (const [fx, fy] of [[.5, .5], [.15, .5], [.85, .5]]) {
      const top = document.elementFromPoint(x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy);
      if (top && (top === el || el.contains(top) || top.contains(el))) return true;
    }
    return false;
  };
  const name = el => (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList.length ? '.' + [...el.classList].join('.') : '')).slice(0, 80);
  const seen = new Set();
  for (const root of roots) for (const el of [root, ...root.querySelectorAll('*')]) {
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || +cs.opacity === 0 || !el.getClientRects().length) continue;
    const click = el.matches('button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="menuitem"], [role="tab"], [tabindex]:not([tabindex="-1"])');
    if (click && cs.pointerEvents !== 'none' && on(el, el.getBoundingClientRect()) && !seen.has(el)) { seen.add(el); hits.push({ kind: 'clickable', el: name(el), text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40) }); }
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      if ([...rg.getClientRects()].some(r => on(el, r)) && !seen.has(n)) { seen.add(n); hits.push({ kind: 'text', el: name(el), text: n.textContent.trim().slice(0, 40) }); }
    }
  }
  return hits;
}

// Each full-window layer: how to open it, what must be in front, and the root it is judged by.
const LAYERS = [
  { id: 'media viewer', scope: '.mviewer', open: async p => {
    await p.evaluate(({ name }) => window.WosChat.viewer.open([{ kind: 'image', url: '/wizard-os-home/qa-chrome-pic.svg', name, mime: 'image/svg+xml' }], 0), { name: LONG });
    await p.waitForFunction(() => { const i = document.querySelector('.mviewer.open .mv-stage img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 10000 });
  }, close: p => p.evaluate(() => { while (window.WosChat.viewer.isOpen()) window.WosChat.viewer.close(); }) },
  { id: 'sheet', scope: 'dialog.wz-sheet[open]', open: p => p.evaluate(({ title }) => {
    const d = document.createElement('dialog'); d.className = 'wz-sheet qa-chrome-sheet';
    d.innerHTML = `<h2>${title}</h2>` + '<p>Synthetic sheet body line.</p>'.repeat(60) + '<button type="button">Done</button>';
    document.body.append(d); window.WzSheet.open(d);
  }, { title: LONG }), close: p => p.evaluate(() => { const d = document.querySelector('.qa-chrome-sheet'); window.WzSheet.close(d); d.remove(); }) },
  { id: 'dialog', scope: 'dialog.wz-sheet[open]', open: p => p.evaluate(({ title }) => {
    const d = document.createElement('dialog'); d.className = 'wz-sheet qa-chrome-dialog';
    d.innerHTML = `<h2>${title}</h2><p>Synthetic question?</p><button type="button">Cancel</button><button type="button">OK</button>`;
    document.body.append(d); window.WzSheet.open(d);
  }, { title: LONG }), close: p => p.evaluate(() => { const d = document.querySelector('.qa-chrome-dialog'); window.WzSheet.close(d); d.remove(); }) },
  { id: 'welcome', scope: '.wl-overlay', open: async p => {
    await p.evaluate(() => window.WosWelcome.open('ai'));
    await p.waitForFunction(() => window.WosWelcome.active && document.querySelector('.wl-overlay'), null, { timeout: 10000 }); await nap(400);
  }, close: p => p.evaluate(() => window.WosWelcome.close()) },
  // an app filling the window: the App Store app open on its own (AI apps: the app panel; classic: its window)
  { id: 'full-window app', scope: null, open: async p => {
    await p.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP['app-store']));
    await p.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => /\/store\//.test(f.src) && f.getBoundingClientRect().width > 300), null, { timeout: 10000 }); await nap(900);
  }, close: async () => {} },
];

(async () => {
  const browser = await chromium.launch(), report = { web, expect: BROKEN ? 'broken' : 'clear', cases: [] };
  try {
    for (const layout of ['ai-apps', 'classic']) for (const [zoom, w, h] of [[1, 80, 28], [0.75, 107, 37], [1.5, 54, 19], ['fullscreen', 0, 0]]) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', s => s.close());
        await context.addInitScript(({ layout, w, h }) => {
          if (window !== top) return;
          window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
          // what the Mac app sets on <html> (try-wizard#319); 0 in macOS full screen
          const set = () => { const s = document.documentElement.style; s.setProperty('--wz-titlebar-left', w + 'px'); s.setProperty('--wz-titlebar-top', h + 'px'); };
          if (document.documentElement) set(); else document.addEventListener('readystatechange', set, { once: true });
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': layout, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true } }) })) localStorage.setItem(k, v);
        }, { layout, w, h });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          if (p === prefix + 'qa-chrome-pic.svg') return r.fulfill({ contentType: 'image/svg+xml', body: PIC });
          if (p === prefix + 'store/index.html') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#171722;color:#eee;font:16px system-ui}</style><button id="tl" style="position:fixed;left:4px;top:4px">Top-left</button><h1 style="margin:40px 24px">Synthetic app</h1>' });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Say hi in three words', timestamp: now / 1000 - 600 }, { role: 'assistant', content: 'Hello there, friend.', timestamp: now / 1000 - 590 }] } : { session: s } }); }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
        await page.goto(origin + prefix + 'desktop.html');
        await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosChat?.viewer && window.WzSheet, null, { timeout: 20000 });
        assert.equal(await page.evaluate(() => document.documentElement.dataset.nativeChrome), 'mac');
        await nap(800);
        // the box the buttons keep: 0,0 -> left x top as reported (in full screen: nothing, the buttons are hidden)
        const box = { w: w || 80, h: h || 28 };
        for (const L of LAYERS) {
          await L.open(page); await nap(300);
          const hits = await page.evaluate(underButtons, { ...box, scope: L.scope });
          const c = { layout, zoom, layer: L.id, hits }; report.cases.push(c);
          if (out) {
            // evidence only: draw where the window buttons are (after the check, never part of it)
            if (w) await page.evaluate(() => { const d = document.createElement('div'); d.id = 'qa-lights'; d.style.cssText = 'position:fixed;left:13px;top:9px;z-index:2147483647;display:flex;gap:8px;pointer-events:none';
              for (const c of ['#ff5f57', '#febc2e', '#28c840']) { const i = document.createElement('i'); i.style.cssText = `width:12px;height:12px;border-radius:50%;background:${c}`; d.append(i); } document.body.append(d); });
            fs.mkdirSync(out, { recursive: true }); await page.screenshot({ path: path.join(out, `${layout}-${zoom}-${L.id.replace(/\W+/g, '-')}.png`), clip: { x: 0, y: 0, width: 420, height: 160 } });
            await page.evaluate(() => document.getElementById('qa-lights')?.remove());
          }
          await L.close(page); await nap(200);
        }
        c0: for (const c of report.cases.filter(c => c.layout === layout && c.zoom === zoom)) {
          if (zoom === 'fullscreen') {
            // the buttons are gone, so the reserved area is 0 and the viewer's × goes back to the corner
            if (c.layer === 'media viewer' && !BROKEN) {
              const x = await page.evaluate(async ({ name }) => { window.WosChat.viewer.open([{ kind: 'image', url: '/wizard-os-home/qa-chrome-pic.svg', name, mime: 'image/svg+xml' }], 0); await new Promise(r => setTimeout(r, 300)); const r = document.querySelector('.mviewer .mv-x').getBoundingClientRect(); window.WosChat.viewer.close(); return r.left; }, { name: LONG });
              assert.ok(x < 20, `full screen: viewer × should sit in the corner, at x=${x}`); c.xLeft = x;
            }
            continue c0;
          }
          if (BROKEN) continue;
          assert.deepEqual(c.hits, [], `${layout} zoom ${zoom}: ${c.layer} has things under the window buttons: ${JSON.stringify(c.hits)}`);
        }
        assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`);
      } finally { await context.close(); }
    }
    if (BROKEN) assert.ok(report.cases.some(c => c.layer === 'media viewer' && c.zoom === 1 && c.hits.length), 'baseline: the media viewer should overlap the window buttons');
    console.log(JSON.stringify(report.cases.map(c => ({ l: c.layout, z: c.zoom, layer: c.layer, n: c.hits.length, hits: c.hits.slice(0, 4) }))));
    console.log(BROKEN ? 'baseline overlap reproduced' : 'PASS nothing under the Mac window buttons');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
