'use strict';
// wizard-ux issue 2962: on the desktop (AI apps view), an open app's top bar shows the same icon as its row in the Apps
// column. Real shell in Chromium against a synthetic box: Messages (id messenger, first-party, ships a logo) and
// Jetlog (a logo, no house mark: both show the logo) and Calendar (no logo). Before the fix Messages' row drew the phone bar's two bubbles and its bar the old house mark.
// QA_WEB=<dir>/web runs another copy of the shell (e.g. a `git archive origin/main`); QA_EXPECT=broken flips the check.
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '..');
const WEB = path.resolve(process.env.QA_WEB || path.join(ROOT, 'web'));
const OUT = process.env.QA_OUT || path.join(ROOT, 'qa', 'messenger-window-icon');
const EXPECT = process.env.QA_EXPECT || 'fixed';
const [VW, VH] = (process.env.QA_VIEWPORT || '1440x900').split('x').map(Number), VIEW = { width: VW, height: VH };   // QA_VIEWPORT=900x800: the narrow window
fs.mkdirSync(OUT, { recursive: true });
const mime = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };

// A 64x64 PNG: a dark tile with a teal block (unmistakable next to the house `chats` mask).
function png() {
  const w = 64, raw = Buffer.alloc((w * 4 + 1) * w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 4 + 1) + 1 + x * 4, teal = x > 16 && x < 48 && y > 18 && y < 42;
    raw[o] = teal ? 0 : 20; raw[o + 1] = teal ? 214 : 24; raw[o + 2] = teal ? 207 : 30; raw[o + 3] = 255;
  }
  const crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(w, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const LOGO = png(), V = '0123456789abcdef';
const apps = [
  { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', state: 'running', type: 'service', category: 'app', icon: 'icon.png', repo: 'humanitylabs-org/wizard-messenger' },
  { id: 'jetlog', name: 'Jetlog', url: '/jetlog/', source: 'apps.json', state: 'running', type: 'service', category: 'app' },
  { id: 'calendar', name: 'Calendar', url: '/calendar/', source: 'apps.json', state: 'running', type: 'view', category: 'app' },
];
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  const send = (data, type = 'application/json', status = 200) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
  if (p === '/wizard/v1/bootstrap') return send({ bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
  if (p === '/wizard/v1/apps') return send({ apps });
  if (p.endsWith('/wizard/v1/app-logos')) return send({ logos: { messenger: V, jetlog: V } });
  if (p === '/wizard-os-home/store-data/app-logo/messenger' || p === '/wizard-os-home/store-data/app-logo/jetlog') return send(LOGO, 'image/png');
  if (['/messenger/', '/jetlog/', '/calendar/'].includes(p)) return send('<!doctype html><title>app</title><body style="background:#123">app</body>', 'text/html');
  if (p.includes('/api/') || p.includes('/wizard/v1/') || p.startsWith('/wizard/hermes/') || p.includes('/store-data/') || p === '/launcher.json') {
    if (p.endsWith('/model/options')) return send({ provider: 'qa', providers: [{ slug: 'qa', authenticated: true }] });
    if (p.endsWith('/setup')) return send({ first_run: false, seen: true });
    if (/sessions|threads/.test(p)) return send({ sessions: [], threads: [], has_more: false });
    return send({ apps: [], agents: [], items: [], entries: [], children: [], sessions: [], settings: {}, ok: true });
  }
  if (!p.startsWith('/wizard-os-home/')) return send({}, 'application/json', 404);
  let f = path.join(WEB, p.slice('/wizard-os-home/'.length) || 'index.html');
  if (!f.startsWith(WEB)) return send({}, 'application/json', 403);
  try { if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); send(fs.readFileSync(f), mime[path.extname(f)] || 'application/octet-stream'); }
  catch { send({}, 'application/json', 404); }
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const report = { expect: EXPECT, web: WEB, cases: [], pageErrors: [] };
  try {
    const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, serviceWorkers: 'block' });
    await context.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    await context.addInitScript(() => { localStorage.setItem('wos.skin', 'obsidian'); localStorage.setItem('wos.welcome.v1', 'done'); localStorage.setItem('wos.onboarded', '1'); localStorage.setItem('wos.skin.layout:ai-apps.pins', JSON.stringify(['messenger', 'jetlog', 'calendar'])); });
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    page.on('pageerror', e => report.pageErrors.push(e.message));
    await page.goto(origin + '/wizard-os-home/desktop.html?shell=desktop', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps' && window.WizCore?.appLogo?.('messenger') && document.querySelector('.aad-vtab[data-app="messenger"]'));
    await page.waitForTimeout(1200); await page.keyboard.press('Escape');
    if (VW < 1100) {   // the narrow window: no Apps column; the phone bar's Messages button opens it, its header wears the bar's shape
      await page.getByText('Messages', { exact: true }).last().click();
      await page.waitForFunction(() => !document.querySelector('.aad-ptop')?.hidden && document.querySelector('.aad-ptop .aad-ptn')?.textContent === 'Messages');
      await page.waitForTimeout(1500);
      const got = await page.evaluate(() => ({ bar: document.querySelector('.aad-ptop .aad-pti .sgi')?.style.getPropertyValue('--sg') || '', slot: window.WizCore.phoneBar.navMask('slot'), logo: !!document.querySelector('.aad-ptop .aad-pti img') }));
      await page.screenshot({ path: path.join(OUT, 'narrow.png') });
      report.cases.push({ id: 'messenger-narrow', ...got, same: got.bar === `url("${got.slot}")` || got.bar === got.slot });
      if (EXPECT === 'fixed') assert.ok(report.cases[0].same && !got.logo, 'narrow: the Messages header draws the bar\'s Messages shape');
      assert.deepEqual(report.pageErrors, [], 'no page errors');
      fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
      console.log('PASS', EXPECT, 'narrow', report.cases[0].same); return;
    }
    for (const id of ['messenger', 'jetlog', 'calendar']) {
      await page.locator(`.aad-vtab[data-app="${id}"]`).click();
      await page.waitForFunction(id => !document.querySelector('.aad-ptop')?.hidden && document.querySelector('.aad-ptop .aad-ptn')?.textContent && document.querySelector('.aad-vtab.is-on')?.dataset.app === id, id);
      await page.mouse.move(900, 400);   // off the column: it folds back to its icons, the bar is in sight
      await page.waitForTimeout(1500);   // logos decode and swap in
      const got = await page.evaluate(id => {
        const m = t => { if (!t) return null; const g = t.querySelector('.sgi'), im = t.querySelector('img'); return { logo: im ? new URL(im.src).pathname : '', cls: g ? g.className : '', sg: g ? g.style.getPropertyValue('--sg') : '' }; };
        const pti = document.querySelector('.aad-ptop .aad-pti .aad-tile'), b = pti.getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        const name = document.querySelector('.aad-ptop .aad-ptn').textContent, wic = [...document.querySelectorAll('#stage .win > .wbar')].find(b => b.querySelector(':scope > .t')?.textContent === name)?.querySelector(':scope > .sgt'), wg = wic?.querySelector('.sgi'), wl = wic?.querySelector('.sglogo');
        // the window's own bar (desktop-resize.js .wbar, seen when a desk holds two windows): same glyph and mask, or the same logo
        const win = wic ? { logo: wl ? new URL(wl.style.getPropertyValue('--logo').replace(/^url\(['"]?|['"]?\)$/g, ''), location.href).pathname : '', cls: wg ? wg.className : '', sg: wg ? wg.style.getPropertyValue('--sg') : '' } : null;
        return { win, seen: pti.contains(hit), row: m(document.querySelector(`.aad-vtab[data-app="${id}"] .aad-tile`)), bar: m(document.querySelector('.aad-ptop .aad-pti .aad-tile')), title: document.querySelector('.aad-ptop .aad-ptn').textContent };
      }, id);
      const r = await page.locator('.aad-ptop').boundingBox(), v = await page.locator(`.aad-vtab[data-app="${id}"]`).boundingBox();
      await page.screenshot({ path: path.join(OUT, `${id}.png`), clip: { x: 0, y: 0, width: Math.min(640, r.x + r.width), height: Math.max(v.y + v.height, r.y + r.height) + 16 } });
      assert.ok(got.seen, `${id}: the bar's icon is in sight`);
      const same = JSON.stringify(got.row) === JSON.stringify(got.bar);
      report.cases.push({ id, ...got, same });
      const winSame = !!got.win && got.win.logo === (got.row.logo || '') && got.win.cls === got.row.cls && got.win.sg === got.row.sg;
      report.cases[report.cases.length - 1].winSame = winSame;
      if (EXPECT === 'fixed') assert.ok(winSame, `${id}: the window bar ${JSON.stringify(got.win)} matches the row ${JSON.stringify(got.row)}`);
      if (EXPECT === 'fixed') assert.ok(same, `${id}: the bar ${JSON.stringify(got.bar)} matches the row ${JSON.stringify(got.row)}`);
    }
    if (EXPECT !== 'fixed') assert.equal(report.cases[0].same, false, 'broken baseline: Messages bar and row disagree');
    if (EXPECT === 'fixed') assert.equal(report.cases[1].row.logo, '/wizard-os-home/store-data/app-logo/jetlog', 'an app with a served logo and no house mark shows its logo');
    assert.equal(report.cases[0].title, 'Messages', 'the bar title stays Messages');
    assert.deepEqual(report.pageErrors, [], 'no page errors');
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.log('PASS', EXPECT, JSON.stringify(report.cases));
  } catch (e) {
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ ...report, error: e.message }, null, 2));
    for (const p of browser.contexts().flatMap(c => c.pages())) await p.screenshot({ path: path.join(OUT, 'FAIL.png') }).catch(() => {});
    console.error('FAIL', e.message, JSON.stringify(report.cases)); process.exitCode = 1;
  } finally { await browser.close(); server.close(); }
})();
