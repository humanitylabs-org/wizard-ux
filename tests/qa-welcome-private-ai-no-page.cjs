// Browser QA for wizard-ux#2361: Welcome's "Want a fully private AI?" -> Set up private AI on a box opened at an
// address where app pages and the App Store routes are not served (wizard-app-manager#1278: no Tailscale of its own,
// reached through another machine's Tailscale Serve). Real Chromium, the real phone shell (web/index.html, 412 px;
// QA_SHELL=desktop: web/desktop.html at 1280 px) on a fake fresh box whose /wizard/v1/apps lists the apps the way that
// box does (running, url ""), and whose store-data/ and store-install/ routes answer 404.
//   1. installed: Tinfoil is installed and running with no page here -> Set up private AI never asks the Store to
//      install it again, and says Tinfoil is installed but its page can't open at this address, and what to do.
//   2. no-store: Tinfoil is not installed and the Store routes answer 404 -> the message says the App Store can't be
//      reached at this address and what to do (not only "The App Store is unavailable.").
//   3. store-down: the Store answers 503 -> a plain "try again" message (a passing outage, not a missing route).
//   4. works: Tinfoil installed with its page here -> Set up private AI opens Sign in to Tinfoil (unchanged).
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-welcome-private-ai-no-page.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: cases 1 and 2 must fail there.
//   QA_SHOTS=<dir>: installed.png, no-store.png
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
const BROKEN = process.env.QA_EXPECT === 'broken';
const DESKTOP = process.env.QA_SHELL === 'desktop', HOME = '/wizard-os-home/' + (DESKTOP ? 'desktop.html' : '');
const TYPES = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

let box;
// tinfoil: 'none' (not installed), 'nopage' (running, url "" as on the issue's box), 'page' (running with its page).
const fresh = (tinfoil, store = 404) => ({ tinfoil, store, calls: [], pages: [],
  pf: { schema: 'wizard.private-first/1', on: false, standard_agent: 'hermes', private_agent: null, standard_on: true, offer: null } });
const apps = () => [
  { id: 'wizard-chatgpt', name: 'ChatGPT', url: '', status: 'running', kind: 'wizard', source: 'apps.json' },
  { id: 'wizard-claude', name: 'Claude', url: '', status: 'running', kind: 'wizard', source: 'apps.json' },
  ...(box.tinfoil === 'none' ? [] : [{ id: 'wizard-tinfoil', name: 'Tinfoil', url: box.tinfoil === 'page' ? '/wizard-tinfoil/' : '', status: 'running', kind: 'wizard', source: 'apps.json' }]),
];
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  let body = ''; req.on('data', c => { body += c; });
  req.on('end', () => {
    if (p === '/') { res.writeHead(302, { location: '/wizard-os-home/' }); return res.end(); }
    if (/^\/wizard-os-home\/(store-data|store-install)\//.test(p)) { box.calls.push(req.method + ' ' + p.replace('/wizard-os-home/', '')); return json(res, box.store, { error: box.store === 404 ? 'not here' : 'down' }); }
    if (p.startsWith('/wizard-os-home/')) {
      let f = path.join(WEB, decodeURIComponent(p.slice('/wizard-os-home/'.length)) || 'index.html');
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      return fs.createReadStream(f).pipe(res);
    }
    if (p === '/wizard-tinfoil/' && box.tinfoil === 'page') { box.pages.push('wizard-tinfoil'); res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><h1>Sign in to Tinfoil</h1>'); }
    if (p === '/wizard/v1/bootstrap') return json(res, 200, { bootstrap: 1, settings: { agent: { name: 'Oscar' }, owner: { name: '' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
    if (p === '/wizard/v1/apps') return json(res, 200, { apps: apps() });
    if (p === '/wizard/hermes/api/model/options') return json(res, 200, { provider: '', model: '', providers: [] });
    if (p === '/wizard/v1/private-first') {
      if (req.method === 'POST') {
        let j = {}; try { j = JSON.parse(body); } catch (e) {}
        box.pf = { ...box.pf, offer: j.offer, on: j.offer === 'setup' ? true : box.pf.on };
      }
      return json(res, 200, box.pf);
    }
    if (p === '/wizard/v1/setup') return json(res, 200, { first_run: true, items: [] });
    if (p === '/wizard/v1/setup/seen') return json(res, 200, { ok: true });
    if (p === '/wizard/hermes/api/sessions') return json(res, 200, { data: [] });
    json(res, 404, { error: 'not here' });
  });
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const fails = [], notes = [];
  const fail = (k, m) => fails.push(`${k}: ${m}`);
  const title = page => page.locator('.wl-card h2').textContent().then(t => t.trim(), () => '');
  const waitTitle = (page, t, ms = 12000) => page.waitForFunction(t => document.querySelector('.wl-card h2')?.textContent.trim() === t, t, { timeout: ms }).then(() => true, () => false);
  // Fresh box -> Connect your AI -> Skip for now -> Want a fully private AI? -> Set up private AI; returns the card's error.
  async function setUp(k) {
    const ctx = await browser.newContext(DESKTOP ? { viewport: { width: 1280, height: 820 } } : { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => { if (window !== window.top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
      try { localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.tour.v1', 'true'); localStorage.setItem('wos.skin', 'nebula'); } catch (e) {} });
    const page = await ctx.newPage();
    page.on('pageerror', e => notes.push(`${k} pageerror: ${e.message}`));
    await page.goto(base + HOME);
    if (!(await page.waitForFunction(() => window.WosWelcome?.active, null, { timeout: 25000 }).then(() => true, () => false))) { fail(k, 'no Welcome'); return { ctx, page, err: null }; }
    await page.waitForTimeout(400);
    if (/^Name your/.test(await title(page))) await page.locator('.wl-card [data-wl="skip-name"]').click();
    await page.locator('.wl-card [data-wl="skip-ai"]').click();
    if (!(await waitTitle(page, 'Want a fully private AI?'))) { fail(k, `after Skip: "${await title(page)}"`); return { ctx, page, err: null }; }
    await page.locator('.wl-card [data-wl="offer"][data-offer="setup"]').click();
    const err = await page.waitForSelector('.wl-card .wl-status.err', { timeout: 20000 }).then(e => e.textContent(), () => null);
    return { ctx, page, err: err && err.trim() };
  }
  const WHAT_TO_DO = /wam doctor/;
  try {
    { // 1. installed, no page here
      const k = 'installed'; box = fresh('nopage');
      const { ctx, page, err } = await setUp(k);
      const asked = box.calls.filter(c => /index\/search|store-install\/wizard-tinfoil/.test(c));
      if (asked.length) fail(k, `asked the Store to install an installed Tinfoil: ${JSON.stringify(asked)}`);
      if (!err || !/Tinfoil is installed, but its page can.t open at this address/.test(err) || !WHAT_TO_DO.test(err) || /App Store is unavailable/.test(err)) fail(k, `message: ${JSON.stringify(err)}`);
      else notes.push(`${k}: no Store call; "${err}"`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'installed.png') });
      await ctx.close();
    }
    { // 2. not installed, Store routes missing
      const k = 'no-store'; box = fresh('none', 404);
      const { ctx, page, err } = await setUp(k);
      if (!err || !/App Store can.t be reached at this address/.test(err) || !WHAT_TO_DO.test(err)) fail(k, `message: ${JSON.stringify(err)}`);
      else notes.push(`${k}: "${err}"`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'no-store.png') });
      await ctx.close();
    }
    if (!BROKEN) { // 3. Store down for a moment
      const k = 'store-down'; box = fresh('none', 503);
      const { ctx, err } = await setUp(k);
      if (!err || !/App Store is unavailable right now\. Try again in a moment\./.test(err)) fail(k, `message: ${JSON.stringify(err)}`);
      else notes.push(`${k}: "${err}"`);
      await ctx.close();
    }
    if (!BROKEN) { // 4. Tinfoil with its page: the sign-in opens as before
      const k = 'works'; box = fresh('page');
      const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
      await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.tour.v1', 'true'); } } catch (e) {} });
      const page = await ctx.newPage();
      await page.goto(base + HOME);
      await page.waitForFunction(() => window.WosWelcome?.active, null, { timeout: 25000 }).catch(() => {});
      await page.waitForTimeout(400);
      if (/^Name your/.test(await title(page))) await page.locator('.wl-card [data-wl="skip-name"]').click();
      await page.locator('.wl-card [data-wl="skip-ai"]').click();
      await waitTitle(page, 'Want a fully private AI?');
      await page.locator('.wl-card [data-wl="offer"][data-offer="setup"]').click();
      if (!(await waitTitle(page, 'Sign in to Tinfoil', 10000))) fail(k, `"${await title(page)}" ${await page.locator('.wl-status.err').textContent().catch(() => '')}`);
      else notes.push(`${k}: Set up private AI -> Sign in to Tinfoil; Store calls ${JSON.stringify(box.calls.filter(c => /search|install\/wizard/.test(c)))}`);
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  for (const n of notes) console.log('  ' + n);
  if (BROKEN) {
    if (fails.length >= 2) { console.log(`BROKEN as expected (${fails.length}):\n  ` + fails.join('\n  ')); process.exit(0); }
    console.log('expected the baseline to fail, but:\n  ' + fails.join('\n  ')); process.exit(1);
  }
  if (fails.length) { console.log('FAIL\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('PASS qa-welcome-private-ai-no-page');
})().catch(e => { console.error(e); process.exit(1); });
