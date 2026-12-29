'use strict';
// wizard-ux issue 3364 in a real browser with the real service worker: a fresh phone opens Wizard ONCE online, the
// offline worker finishes, the box goes away, and the relaunched app must open (no "couldn't start on this device").
// The shell is served over a real local HTTP server, stamped like the image (tools/stamp-assets.sh); only the box's
// own API is synthetic. The browser's HTTP cache is emptied before the relaunch: a phone may do that at any time.
// QA_SHELL=http://127.0.0.1:<port> reads the shell from a running image instead. QA_WEB=<main>/web QA_EXPECT=broken is the baseline.
// Usage: QA_PLAYWRIGHT=<module> [QA_OUT=dir] node tests/qa-first-visit-offline.cjs
const assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/', broken = process.env.QA_EXPECT === 'broken';
const out = process.env.QA_OUT || path.join(repo, 'first-visit-offline-evidence'), image = process.env.QA_SHELL || '';
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2' };
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));

function serve(web) {
  const sockets = new Set();
  const server = http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://box'), p = u.pathname;
    const send = (status, type, body, cache = 'no-cache') => { r.writeHead(status, { 'content-type': type, 'cache-control': cache }); r.end(body); };
    if (!p.startsWith(prefix)) {
      if (!['GET', 'HEAD'].includes(q.method)) return send(405, 'application/json', '{}');
      if (p === '/wizard/v1/setup') return send(200, 'application/json', '{"first_run":false}');
      let body = {}; try { body = ownerRead(p) ?? {}; } catch (_) {}
      return send(200, 'application/json', JSON.stringify(body));
    }
    if (p === prefix + 'installed-apps.json') return send(200, 'application/json', '{"apps":[]}', 'no-store');
    if (image) {
      const a = await fetch(image + q.url, { redirect: 'manual' }).catch(() => null);
      if (!a) return send(502, 'text/plain', 'no image');
      return send(a.status, a.headers.get('content-type') || 'text/plain', Buffer.from(await a.arrayBuffer()), a.headers.get('cache-control') || 'no-cache');
    }
    const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
    if (!abs.startsWith(web + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return send(404, 'text/plain', 'none', 'no-store');
    const kept = /^[0-9a-f]{12}$/.test(u.searchParams.get('v') || '') && !p.endsWith('/sw.js');
    send(200, TYPES[abs.split('.').pop()] || 'application/octet-stream', fs.readFileSync(abs), kept ? 'public, max-age=31536000, immutable' : 'no-cache');
  });
  server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({ origin: 'http://127.0.0.1:' + server.address().port,
    down: () => new Promise(r => { server.close(r); for (const s of sockets) s.destroy(); }) })));
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'first-visit-3364-')), web = path.join(tmp, 'web');
  let browser, box;
  try {
    fs.cpSync(process.env.QA_WEB || path.join(repo, 'web'), web, { recursive: true });
    for (const f of ['data.js', 'summaries.js']) if (!fs.existsSync(path.join(web, f))) fs.writeFileSync(path.join(web, f), '// empty\n');
    execFileSync('sh', [path.join(repo, 'tools/stamp-assets.sh'), web]);
    fs.writeFileSync(path.join(web, 'ux-version.txt'), '3364336433643364'); // the image writes one: the update check then reads only this file
    box = await serve(web); browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow',
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
    await context.addInitScript(() => { if (window === top) for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v); });
    const started = page => page.waitForFunction(() => window.__wos && window.WizLive && window.WizCore?.status, null, { timeout: 25000 }).then(() => true, () => false);

    // The one online visit, until the worker has nothing more to save.
    const home = box.origin + prefix;
    let page = await context.newPage();
    await page.goto(home, { waitUntil: 'load' });
    assert.ok(await started(page), 'the online visit opens');
    const saved = () => page.evaluate(async () => { const c = await caches.open('wos-shell-v1'); return { files: (await c.keys()).length, page: !!await c.match(location.origin + location.pathname) }; });
    let last = await saved();
    for (let still = 0, i = 0; i < 60 && (still < 5 || !last.page); i++) { await nap(1000); const n = await saved(); still = n.files === last.files ? still + 1 : 0; last = n; }
    const row = { ...last, ...await page.evaluate(async () => {
      const c = await caches.open('wos-shell-v1'), names = [...document.scripts].map(x => x.src).concat([...document.querySelectorAll('link[rel~="stylesheet"][href]')].map(x => x.href)).filter(u => u.startsWith(location.origin));
      const missing = []; for (const u of new Set(names)) if (!await c.match(u)) missing.push(u.replace(location.origin, ''));
      return { loaded: new Set(names).size, resources: performance.getEntriesByType('resource').length, missing: missing.length, sample: missing.slice(0, 5),
        handed: (WizLive.shellHandOver?.() || []).map(x => x.length) };
    }) };
    await page.close();

    // The box is gone; the app is opened again.
    await box.down(); box = null;
    page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const cdp = await context.newCDPSession(page); await cdp.send('Network.clearBrowserCache');
    await page.goto(home, { waitUntil: 'load' }).catch(e => errors.push(e.message));
    row.started = await started(page); await nap(6000);
    row.text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').trim().slice(0, 300);
    row.fatal = await page.evaluate(() => window.WizCore?.status?.state?.fatal || '').catch(() => '');
    row.errors = errors.slice(0, 5);
    await page.screenshot({ path: path.join(out, broken ? 'before.png' : 'after.png') });
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(row, null, 2)); console.log(JSON.stringify(row, null, 2));
    const opens = row.started && !row.fatal && !/couldn.t start/i.test(row.text) && !row.errors.length;
    if (broken) assert.ok(!opens && row.missing > 0, 'baseline: files are missing and the relaunch fails');
    else { assert.ok(row.page, 'the page is saved'); assert.equal(row.missing, 0, 'every script and style is saved'); assert.ok(opens, 'the relaunch opens Wizard'); }
    console.log('PASS', broken ? '(baseline is broken)' : '');
  } finally { await browser?.close(); await box?.down(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(1); });
