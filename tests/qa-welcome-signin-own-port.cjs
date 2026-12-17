// Browser QA for wizard-app-manager#1683: Welcome's Sign in to Claude on a box that left Claude on a port of its own
// (https://<box>:8800/ instead of /wizard-claude/, its Wizard path taken by an old Tailscale Serve route). The shell's
// CSP frames its own origin only, so that page could only ever show the browser's error page. Real Chromium, the real
// phone shell (web/index.html, 412 px; QA_SHELL=desktop: web/desktop.html at 1440 px, QA_WIDTH=900 for the narrow
// window) on a fake fresh box whose shell answers with `frame-src 'self' blob:` like a real one.
//   1. own-port: Claude's url is another origin -> no frame; the step says Claude's page can't open here and why.
//   2. works: ChatGPT at /wizard-chatgpt/ -> the sign-in page opens in the frame, as before.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-welcome-signin-own-port.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: case 1 must fail there.   QA_SHOTS=<dir>: own-port.png
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
const BROKEN = process.env.QA_EXPECT === 'broken';
const DESKTOP = process.env.QA_SHELL === 'desktop', HOME = '/wizard-os-home/' + (DESKTOP ? 'desktop.html' : '');
const WIDTH = Number(process.env.QA_WIDTH) || (DESKTOP ? 1440 : 412);
const TYPES = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const CSP = "frame-src 'self' blob:";
let own = '';   // Claude's own-port address (another origin)
const apps = () => [
  { id: 'wizard-claude', name: 'Claude', url: own, status: 'running', kind: 'wizard', source: 'apps.json' },
  { id: 'wizard-chatgpt', name: 'ChatGPT', url: '/wizard-chatgpt/', status: 'running', kind: 'wizard', source: 'apps.json' },
];
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  req.resume();
  req.on('end', () => {
    if (p === '/') { res.writeHead(302, { location: '/wizard-os-home/' }); return res.end(); }
    if (p.startsWith('/wizard-os-home/')) {
      let f = path.join(WEB, decodeURIComponent(p.slice('/wizard-os-home/'.length)) || 'index.html');
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store', 'content-security-policy': CSP });
      return fs.createReadStream(f).pipe(res);
    }
    if (p === '/wizard-chatgpt/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><h1 id="signin">Sign in to ChatGPT</h1>'); }
    if (p === '/wizard/v1/bootstrap') return json(res, 200, { bootstrap: 1, settings: { agent: { name: 'Oscar' }, owner: { name: '' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
    if (p === '/wizard/v1/apps') return json(res, 200, { apps: apps() });
    if (p === '/wizard/hermes/api/model/options') return json(res, 200, { provider: '', model: '', providers: [] });
    if (p === '/wizard/v1/private-first') return json(res, 200, { schema: 'wizard.private-first/1', on: false, standard_agent: 'hermes', private_agent: null, standard_on: true, offer: null });
    if (p === '/wizard/v1/setup') return json(res, 200, { first_run: true, items: [] });
    if (p === '/wizard/v1/setup/seen') return json(res, 200, { ok: true });
    if (p === '/wizard/hermes/api/sessions') return json(res, 200, { data: [] });
    json(res, 404, { error: 'not here' });
  });
});
// Claude on its own port: its page refuses to be framed by the shell (frame-ancestors), as on the issue's box.
const claude = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "frame-ancestors 'self'" }); res.end('<!doctype html><h1>Claude</h1>'); });

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  await new Promise(r => claude.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  own = `http://localhost:${claude.address().port}/`;
  const browser = await chromium.launch();
  const fails = [], notes = [];
  const fail = (k, m) => fails.push(`${k}: ${m}`);
  const title = page => page.locator('.wl-card h2').textContent().then(t => t.trim(), () => '');
  const waitTitle = (page, t, ms = 12000) => page.waitForFunction(t => document.querySelector('.wl-card h2')?.textContent.trim() === t, t, { timeout: ms }).then(() => true, () => false);
  async function signIn(k, app, name) {
    const ctx = await browser.newContext(DESKTOP ? { viewport: { width: WIDTH, height: WIDTH < 1100 ? 800 : 900 } } : { viewport: { width: WIDTH, height: 915 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => { if (window !== window.top || sessionStorage.getItem('qa.seeded')) return; sessionStorage.setItem('qa.seeded', '1');
      try { localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.tour.v1', 'true'); localStorage.setItem('wos.skin', 'nebula'); } catch (e) {} });
    const page = await ctx.newPage();
    page.on('pageerror', e => notes.push(`${k} pageerror: ${e.message}`));
    await page.goto(base + HOME);
    if (!(await page.waitForFunction(() => window.WosWelcome?.active, null, { timeout: 25000 }).then(() => true, () => false))) { fail(k, 'no Welcome'); return { ctx, page }; }
    await page.waitForTimeout(400);
    if (/^Name your/.test(await title(page))) await page.locator('.wl-card [data-wl="skip-name"]').click();
    await page.locator(`.wl-card [data-wl="provider"][data-app="${app}"]`).click();
    if (!(await waitTitle(page, `Sign in to ${name}`))) fail(k, `"${await title(page)}"`);
    await page.waitForTimeout(1500);
    return { ctx, page };
  }
  try {
    { const k = 'own-port';
      const { ctx, page } = await signIn(k, 'wizard-claude', 'Claude');
      const frames = await page.locator('.wl-card iframe').count();
      const err = await page.locator('.wl-card .wl-status.err').textContent().then(t => t.trim(), () => '');
      if (frames) fail(k, `framed ${own} (the browser shows its error page there)`);
      if (!/^Claude.s page can.t open here: .*wam doctor/.test(err)) fail(k, `message: ${JSON.stringify(err)}`);
      else notes.push(`${k}: no frame; "${err}"`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'own-port.png') });
      await ctx.close();
    }
    if (!BROKEN) { const k = 'works';
      const { ctx, page } = await signIn(k, 'wizard-chatgpt', 'ChatGPT');
      const f = page.frameLocator('.wl-card iframe');
      const shown = await f.locator('#signin').textContent({ timeout: 8000 }).catch(() => '');
      if (shown !== 'Sign in to ChatGPT') fail(k, `frame shows ${JSON.stringify(shown)}`); else notes.push(`${k}: ChatGPT sign-in framed at /wizard-chatgpt/`);
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); claude.close(); }
  for (const n of notes) console.log('  ' + n);
  if (BROKEN) {
    if (fails.length) { console.log('BROKEN as expected:\n  ' + fails.join('\n  ')); process.exit(0); }
    console.log('expected the baseline to fail'); process.exit(1);
  }
  if (fails.length) { console.log('FAIL\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('PASS qa-welcome-signin-own-port');
})().catch(e => { console.error(e); process.exit(1); });
