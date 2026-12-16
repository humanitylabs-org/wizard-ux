// Browser QA for wizard-ux issue 3047: a sandboxed app page that moves its own window to another page of its app.
// Real Chromium: a shell page with the boundary on, the real core/browser-boundary.js and core/app-services.js; app
// windows made the way app.js / desktop.js make them, whose pages load the real core/app-client.js.
// Claude's sign-in page (on a box with no account broker) does location.replace('claude-code/?connect=1'). The shell
// did not load that document itself, so every call it made, its own backend included, was refused ("App window not
// verified") and the window stayed blank. Now the shell loads that address itself and the sign-in shows.
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-browser-boundary-self-nav.cjs
//   QA_WEB=<another web/ dir, e.g. main's> QA_EXPECT=broken: the checks must fail there.
//   QA_SHOT=<file.png>: a screenshot of the Claude window (phone width) once it settled.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOT = process.env.QA_SHOT || '';
const KIT = '<script src="/wizard-os-home/core/app-client.js"></script>';
const STYLE = '<style>body{margin:0;padding:18px 22px;font:15px system-ui;background:#fbfaf7;color:#1d1b22}h1{font-size:22px;margin:0 0 12px}a{display:block;margin:10px 0;color:#5b3fd6}input{font:15px system-ui;padding:8px;width:90%}</style>';
// The Claude app's front page: no account broker here, so it moves its window to the older sign-in page by itself.
const CLAUDE_HOME = `<!doctype html><html><head><meta charset="utf-8">${KIT}${STYLE}</head><body><h1>Claude</h1><script>
  fetch('api/accounts').then(r => r.json()).then(j => { if (j.legacySignin) location.replace('claude-code/' + location.search); });
</script></body></html>`;
// The older sign-in page: in ?connect=1 it shows only its heading until its backend answers (as claude-code/app.js).
const CLAUDE_CODE = `<!doctype html><html><head><meta charset="utf-8">${KIT}${STYLE}</head><body><h1>Claude</h1><div id="login" hidden>
  <a id="open" href="#">Open the Claude sign-in page</a><label>Code from Claude<br><input id="code"></label></div><script>
  fetch('api/claude/connect', { method: 'POST' }).then(r => r.json()).then(j => { document.getElementById('open').href = j.url; document.getElementById('login').hidden = false; window.connected = true; },
    e => { window.connectError = e.name + ': ' + e.message; });
</script></body></html>`;
// Another app's page that a Claude page sent its window to: it is not Claude's, so it gets none of Claude's services.
const OTHER = `<!doctype html><html><head><meta charset="utf-8">${KIT}${STYLE}</head><body><h1>Other</h1><script>
  fetch('/wizard-claude/api/accounts').then(() => { window.got = 'read'; }, e => { window.got = e.name; });
</script></body></html>`;
// A page elsewhere that answers the shell itself and claims to be at Claude's sign-in page, then asks for a service.
const LIAR = `<!doctype html><html><head><meta charset="utf-8"></head><body><h1>Liar</h1><script>
  addEventListener('message', e => {
    const d = e.data; if (!d || d.op !== 'hello') return;
    const m = x => parent.postMessage({ ...x, type: 'wizard:boundary', version: 1, channel: d.channel }, location.origin === 'null' ? '*' : location.origin);
    m({ op: 'ready', href: new URL('/wizard-claude/claude-code/?connect=1', location.href).href });
    m({ op: 'service.request', id: 'l1', method: 'badge.set', args: { n: 9 } });
  });
  addEventListener('message', e => { const d = e.data; if (d && d.op === 'service.reply' && d.id === 'l1') new Image().src = '/log/liar?' + encodeURIComponent(JSON.stringify(d.error || d.value)); });
  parent.postMessage({ type: 'wizard:boundary', version: 1, op: 'boot' }, '*');
</script></body></html>`;
const SHELL = `<!doctype html><html><head><meta charset="utf-8">
<script>window.WizShellBoundary = Object.freeze({ on: true, header: 'X-Wizard-Shell-Token' }); document.cookie = 'sid=owner; path=/';</script>
<script src="/wizard-os-home/core/browser-boundary.js"></script>
<script>const APPS = [{ id: 'wizard-claude', kind: 'wizard', url: '/wizard-claude/', name: 'Claude' }, { id: 'other', kind: 'wizard', url: '/other/', name: 'Other' }];
  window.WizCore = { apps: () => ({ APPS }), workspaceNav: { setCount() {} } }; window.WizConfig = { stripAddress: s => s };</script>
<script src="/wizard-os-home/core/app-services-windows.js"></script><script src="/wizard-os-home/core/app-services-boundary.js"></script><script src="/wizard-os-home/core/app-services.js"></script>
<style>body{margin:0;background:#16121f;padding:0}.win{margin:0 0 10px;overflow:hidden;width:412px;background:#fff}
.wbar{height:28px;background:#2b2440;color:#fff;font:13px system-ui;display:flex;align-items:center;padding:0 10px}iframe{width:412px;height:260px;border:0;display:block}</style></head>
<body><div id="desk"></div><script>
  const B = window.WizBrowserBoundary;
  window.openWin = (id, url, path) => {
    const w = document.createElement('div'); w.className = 'win'; w.id = 'w-' + Math.random().toString(36).slice(2);
    w.innerHTML = '<header class="wbar">' + id + '</header><iframe class="appframe" ' + B.frameAttributes(url, id) + ' src="' + url + '"></iframe>';
    document.getElementById('desk').appendChild(w);
    WizAppServices.attach(w.querySelector('iframe'), { appId: id, path, isVisible: () => true });
    return w.id;
  };
</script></body></html>`;
// The real Welcome (core/welcome.js) on a shell whose box turned the boundary on (core/shell-token.js), phone width.
const TOKEN = 'cd'.repeat(32);
const WELCOME = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="wizard-shell-token" content="${TOKEN}">
<script>document.cookie = 'sid=owner; path=/';</script>
<script src="/wizard-os-home/core/shell-token.js"></script>
<script src="/wizard-os-home/core/browser-boundary.js"></script>
<script>const APPS = [{ id: 'wizard-claude', kind: 'wizard', url: '/wizard-claude/', name: 'Claude' }];
  window.WizCore = { apps: () => ({ APPS }), workspaceNav: { setCount() {} } }; window.WizConfig = { stripAddress: s => s };</script>
<script src="/wizard-os-home/core/app-services-windows.js"></script><script src="/wizard-os-home/core/app-services-boundary.js"></script><script src="/wizard-os-home/core/app-services.js"></script>
<script src="/wizard-os-home/core/welcome.js"></script>
<style>body{margin:0;background:#16121f;font:14px system-ui;color:#fff}.wl-overlay{position:fixed;inset:0;display:grid;place-items:center}
.wl-card{width:380px;background:#221c31;border-radius:16px;padding:14px}.wl-frame iframe{width:100%;height:300px;border:0;border-radius:10px;background:#fff}
.wl-head h2{margin:6px 0}.wl-brand img{display:none}.wl-dots{display:none}.wl-status{opacity:.8}
.wl-back,.wl-choice,.wl-primary,.wl-skip{font:inherit;color:#fff;background:#3a3150;border:0;border-radius:8px;padding:6px 10px;margin:4px}</style></head>
<body><script>window.WosWelcome.boot({ app: id => APPS.find(a => a.id === id) || null, deeplinked: () => true });</script></body></html>`;
const html = (res, body) => { res.setHeader('content-type', 'text/html'); res.end(body); };
const seen = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  seen.push({ path: u.pathname, search: u.search, method: req.method, cookie: req.headers.cookie || '' });
  const json = o => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
  if (u.pathname === '/') return html(res, SHELL);
  if (u.pathname === '/welcome') return html(res, WELCOME);
  if (u.pathname.startsWith('/wizard/')) return json(req.headers['x-wizard-shell-token'] === TOKEN ? {} : { error: 'token' });
  if (u.pathname === '/wizard-claude/') return html(res, CLAUDE_HOME);
  if (u.pathname === '/wizard-claude/to-other/') return html(res, `<!doctype html><h1>Claude</h1><script>addEventListener('load', () => setTimeout(() => location.replace('/other/'), 200))</script>`);
  if (u.pathname === '/wizard-claude/to-liar/') return html(res, `<!doctype html><h1>Claude</h1><script>addEventListener('load', () => setTimeout(() => location.replace('/other/liar/'), 200))</script>`);
  if (u.pathname === '/wizard-claude/api/accounts') return json({ actions: { add: false }, legacySignin: true, management: { status: 'off' } });
  if (u.pathname === '/wizard-claude/claude-code/') return html(res, CLAUDE_CODE);
  if (u.pathname === '/wizard-claude/claude-code/api/claude/connect' && req.method === 'POST') return /sid=owner/.test(req.headers.cookie || '') ? json({ url: 'https://claude.ai/oauth/authorize?x=1' }) : (res.statusCode = 401, res.end('{}'));
  if (u.pathname === '/other/') return html(res, OTHER);
  if (u.pathname === '/other/liar/') return html(res, LIAR);
  if (u.pathname.startsWith('/log/')) { res.statusCode = 204; return res.end(); }
  if (u.pathname.startsWith('/wizard-os-home/')) {
    const file = path.join(WEB, u.pathname.slice('/wizard-os-home/'.length));
    if (file.startsWith(WEB) && fs.existsSync(file)) { res.setHeader('content-type', 'text/javascript'); return res.end(fs.readFileSync(file)); }
  }
  res.statusCode = 404; res.end('');
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 300 } });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  const fails = [], ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };
  const frameOf = async wid => (await page.$('#' + wid + ' iframe')).contentFrame();
  // 0. The real Welcome: Connect your AI › Claude, on a fresh box (no account broker), phone width.
  await page.setViewportSize({ width: 412, height: 560 });
  await page.goto(base + '/welcome');
  await page.evaluate(() => window.WosWelcome.open('ai'));
  await page.click('[data-wl="provider"][data-app="wizard-claude"]');
  let wf = null; const w0 = Date.now();
  while (Date.now() - w0 < 8000) {
    wf = page.frames().find(x => /\/wizard-claude\/claude-code\//.test(x.url()));
    if (wf && await wf.evaluate(() => window.connected === true).catch(() => false)) break;
    await page.waitForTimeout(150);
  }
  const wl = wf ? await wf.evaluate(() => ({ text: document.body.innerText.trim().replace(/\s+/g, ' '), href: location.href, connected: window.connected === true, err: window.connectError || null })).catch(e => ({ error: String(e) })) : { error: 'no sign-in frame' };
  ok(wl.connected && /Open the Claude sign-in page/.test(wl.text) && /Code from Claude/.test(wl.text), `Welcome › Claude shows the sign-in link and code box (${Date.now() - w0} ms): ` + JSON.stringify(wl));
  if (SHOT) { await page.waitForTimeout(200); await page.screenshot({ path: SHOT.replace(/\.png$/, '') + '-welcome.png' }); }
  await page.setViewportSize({ width: 412, height: 300 });
  seen.length = 0;
  const settle = async (wid, ms) => { const until = Date.now() + ms; let f; while (Date.now() < until) { f = await frameOf(wid); try { if (await f.evaluate(() => window.connected === true)) break; } catch (_) {} await page.waitForTimeout(150); } return f; };
  await page.goto(base + '/');
  // 1. Welcome's Sign in with Claude: /wizard-claude/?connect=1 in a sandboxed window; the page moves itself.
  const t0 = Date.now();
  const wid = await page.evaluate(() => openWin('wizard-claude', '/wizard-claude/?connect=1', '/wizard-claude/'));
  const f = await settle(wid, 8000);
  const took = Date.now() - t0;
  const state = await f.evaluate(() => ({ origin: self.origin, href: location.href, text: document.body.innerText.trim().replace(/\s+/g, ' '), connected: window.connected === true, err: window.connectError || null })).catch(e => ({ error: String(e) }));
  ok(state.origin === 'null', 'the Claude page is sandboxed (opaque): ' + state.origin);
  ok(state.connected && /Open the Claude sign-in page/.test(state.text) && /Code from Claude/.test(state.text), `the sign-in link and code box show (${took} ms): ` + JSON.stringify(state));
  ok(/\/wizard-claude\/claude-code\/\?connect=1$/.test(state.href || ''), 'the window is on the sign-in page with ?connect=1: ' + state.href);
  const posts = seen.filter(s => s.path === '/wizard-claude/claude-code/api/claude/connect' && s.method === 'POST');
  ok(posts.length === 1 && /sid=owner/.test(posts[0].cookie), 'the sign-in call reached Claude once, with the owner\'s cookie: ' + posts.length);
  if (SHOT) { await page.waitForTimeout(150); await page.screenshot({ path: SHOT, clip: { x: 0, y: 0, width: 412, height: 288 } }); }
  // 2. A Claude page that sends its window to another app's page: that page is not Claude's and gets nothing of Claude's.
  seen.length = 0;
  const w2 = await page.evaluate(() => openWin('wizard-claude', '/wizard-claude/to-other/', '/wizard-claude/'));
  await page.waitForTimeout(2500);
  const f2 = await frameOf(w2);
  const other = await f2.evaluate(() => ({ href: location.href, got: window.got || null }));
  ok(/\/other\/$/.test(other.href) && other.got === 'TypeError', 'another app\'s page in the Claude window stays put and can\'t call Claude: ' + JSON.stringify(other));
  ok(!seen.some(s => s.path.startsWith('/wizard-claude/api/')), 'Claude\'s backend never heard from it: ' + JSON.stringify(seen.map(s => s.path)));
  // 3. A page there that claims to be Claude's sign-in page: the shell only loads Claude's real page; the liar gets nothing.
  seen.length = 0;
  const w3 = await page.evaluate(() => openWin('wizard-claude', '/wizard-claude/to-liar/', '/wizard-claude/'));
  const f3 = await settle(w3, 8000);
  const liar = seen.filter(s => s.path === '/log/liar').map(s => decodeURIComponent(s.search.slice(1)));
  const s3 = await f3.evaluate(() => ({ href: location.href, connected: window.connected === true })).catch(e => ({ error: String(e) }));
  ok(liar.length >= 1 && liar.every(l => /not verified/.test(l)), 'the claiming page\'s own service call was refused: ' + JSON.stringify(liar));
  ok(s3.connected && /\/wizard-claude\/claude-code\/\?connect=1$/.test(s3.href), 'what the window ends up showing is Claude\'s real page, loaded by the shell: ' + JSON.stringify(s3));
  // 4. The page the shell loaded itself stays as it is: no second load of the sign-in page.
  const loads = seen.filter(s => s.path === '/wizard-claude/claude-code/' && s.method === 'GET').length;
  await page.waitForTimeout(1500);
  ok(seen.filter(s => s.path === '/wizard-claude/claude-code/' && s.method === 'GET').length === loads && loads === 1, 'the shell loads it once and never again: ' + loads);
  ok(!errors.length, 'no shell page errors ' + (errors.length ? JSON.stringify(errors) : ''));
  await browser.close(); server.close();
  if (process.env.QA_EXPECT === 'broken') {
    console.log(fails.length ? `EXPECTED: ${fails.length} checks fail on this build` : 'UNEXPECTED: every check passed');
    process.exit(fails.length ? 0 : 1);
  }
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
