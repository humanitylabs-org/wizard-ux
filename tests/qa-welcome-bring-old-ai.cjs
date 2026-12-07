// Browser QA for wizard-ux#2510: the Welcome's optional step "Bring what your old AI knows" (switch
// wizard/bring-old-ai-onboarding, off by default). Real Chromium, the real phone shell (web/index.html) at phone
// size (412 px), on a fake brand-new Wizard: an AI is signed in and the Agent Service says first_run, so the Welcome
// opens at Pick a skin. The Importer is a small page that tells the shell which screen shows exactly the way the real
// Importer does (wizard-importer web/app.js tellHost: parent.postMessage({ source: 'wizard-importer', view, imported },
// '*')). Cases:
//   off       : the steps and dots are today's (Connect your AI, Pick a skin, Say hello: 3 dots), no Importer frame anywhere
//   on        : Pick a skin -> Bring what your old AI knows -> Say hello (4 dots); the Importer shows inside the card
//               (iframe allow="geolocation 'none'", aria-label, no title); Not now skips; Back from Say hello returns
//   progress  : Not now is disabled while the Importer reads or imports; Continue (primary) once something came in
//   origin    : the same message from another window, another origin or another source changes nothing
//   install   : the Importer not installed: "Getting the Importer ready…", installed through the Store's path, then shown
//   mac       : the Mac window (native chrome 'mac') never shows the step, switch on
//   boundary  : with the browser owner boundary on (wizard-os#133) the Importer frame is sandboxed (opaque origin), and
//               its messages (origin 'null') still count, from that frame only (shell modeled on
//               qa-browser-boundary-welcome-signin.cjs: the real browser-boundary.js, app-services and welcome.js)
//   QA_PLAYWRIGHT=<path to playwright> node tests/qa-welcome-bring-old-ai.cjs
//   QA_WEB=<another web/ dir, e.g. main's>: run against that build (main: the "on" cases fail, the step isn't there)
//   QA_SHOTS=<dir>: off.png (Pick a skin's Continue lands on Say hello) and on.png (the step with the Importer)
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('../tools/qa-playwright.cjs');
const WEB = process.env.QA_WEB ? path.resolve(process.env.QA_WEB) : path.join(__dirname, '..', 'web');
const SHOTS = process.env.QA_SHOTS || '';
const SWITCH = 'wizard/bring-old-ai-onboarding';
const TYPES = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

// The Importer's page: its home screen, and qa(view, n) to tell the host what the real one would.
const IMPORTER = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:18px;font:15px system-ui;background:#fbfaf7;color:#1d1b22}
h1{font-size:18px;margin:0 0 10px}.src{display:block;width:100%;margin:8px 0;padding:12px;border-radius:10px;border:1px solid #ddd;background:#fff;font:inherit;text-align:left}</style></head>
<body><h1 id="h">Where is it coming from?</h1><button class="src">ChatGPT</button><button class="src">Claude</button><button class="src">Another Hermes agent</button>
<script>
  window.embedded = new URLSearchParams(location.search).get('embedded');
  window.qa = (view, imported) => { document.getElementById('h').textContent = view === 'done' ? 'Brought in: ' + imported + ' chats' : view === 'scanning' ? 'Reading your export…' : view === 'importing' ? 'Bringing it in…' : 'Where is it coming from?';
    parent.postMessage({ source: 'wizard-importer', view, imported }, '*'); };
  qa('home', 0);
</script></body></html>`;

const TOKEN = 'cd'.repeat(32);
const BOUNDARY = `<!doctype html><html data-tweaks="${SWITCH}"><head><meta charset="utf-8">
<meta name="wizard-shell-token" content="${TOKEN}">
<script>document.cookie = 'sid=owner; path=/';</script>
<script src="/wizard-os-home/core/shell-token.js"></script>
<script src="/wizard-os-home/core/browser-boundary.js"></script>
<script>const APPS = [{ id: 'importer', kind: 'wizard', url: '/importer/', name: 'Importer' }];
  window.WizCore = { apps: () => ({ APPS }), workspaceNav: { setCount() {} } }; window.WizConfig = { stripAddress: s => s };
  window.WosSkin = { list: [{ id: 'nebula', name: 'Nebula', t: {} }], current: 'nebula', set() {} };</script>
<script src="/wizard-os-home/core/app-services-windows.js"></script><script src="/wizard-os-home/core/app-services-boundary.js"></script><script src="/wizard-os-home/core/app-services.js"></script>
<script src="/wizard-os-home/core/welcome.js"></script></head>
<body><script>window.WosWelcome.boot({ app: id => APPS.find(a => a.id === id) || null, deeplinked: () => false, busy: () => false });</script></body></html>`;
let installed = true, installs = 0;
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  let body = ''; req.on('data', c => { body += c; });
  req.on('end', () => {
    if (p === '/') { res.writeHead(302, { location: '/wizard-os-home/' }); return res.end(); }
    if (p === '/boundary') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(BOUNDARY); }
    if (p === '/importer/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(IMPORTER); }
    if (/^\/wizard-os-home\/store-install\/importer$/.test(p)) {
      if (req.method === 'POST') { installs++; const sel = JSON.parse(body || '{}'); setTimeout(() => { installed = true; }, 1500); return json(res, 202, { state: 'installing', selection: sel }); }
      return json(res, 200, installed ? { state: 'installed', selection: { source: 'index', repo: 'humanitylabs-org/wizard-importer', commit: 'c0ffee', operation: 'install' } } : { state: 'installing', selection: {} });
    }
    if (p.startsWith('/wizard-os-home/store-data/wizard/v1/index/search')) return json(res, 200, { apps: [{ id: 'importer', name: 'Importer', version: '0.1.14', source: 'index', repo: 'humanitylabs-org/wizard-importer', commit: 'c0ffee' }], next_offset: null });
    if (p.startsWith('/wizard-os-home/')) {
      let f = path.join(WEB, decodeURIComponent(p.slice('/wizard-os-home/'.length)) || 'index.html');
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      return fs.createReadStream(f).pipe(res);
    }
    if (p === '/wizard/v1/bootstrap') return json(res, 200, { bootstrap: 1, settings: { agent: { name: 'Merlin', adapter: 'hermes-plugin' }, owner: { name: '' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
    if (p === '/wizard/v1/apps') return json(res, 200, { apps: installed ? [{ id: 'importer', name: 'Importer', kind: 'wizard', url: '/importer/', source: 'apps.json' }] : [] });
    if (p === '/wizard/hermes/api/model/options') return json(res, 200, { provider: 'anthropic', model: 'claude-sonnet-4-5', providers: [{ slug: 'anthropic', name: 'Anthropic', authenticated: true, auth_type: 'api_key', models: ['claude-sonnet-4-5'] }] });
    if (p === '/wizard/v1/setup') return json(res, 200, { first_run: true, items: [] });
    if (p === '/wizard/v1/private-first') return json(res, 200, { schema: 'wizard.private-first/1', on: false, private_agent: null, standard_on: true, offer: 'declined' });
    if (p === '/wizard/v1/setup/seen') return json(res, 200, { ok: true });
    if (process.env.QA_DEBUG) console.log('404', req.method, p);
    json(res, 404, { error: 'not here' });
  });
});

const fails = [], notes = [];
const check = (ok, what) => { (ok ? notes : fails).push(what); console.log((ok ? 'PASS ' : 'FAIL ') + what); };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  async function welcome({ on, mac = false } = {}) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await ctx.addInitScript(([on, sw, mac]) => {
      if (window !== window.top) return;
      if (mac) window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
      try {
        localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.tour.v1', 'true');
        if (on) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [sw]: true } }));
      } catch (e) {}
    }, [on, SWITCH, mac]);
    const page = await ctx.newPage();
    page.on('pageerror', e => notes.push(`pageerror: ${e.message}`));
    await page.goto(base + '/wizard-os-home/');
    await page.waitForFunction(() => window.WosWelcome?.active, null, { timeout: 20000 });
    await page.waitForFunction(() => /Pick a skin/.test(document.querySelector('.wl-card h2')?.textContent || ''), null, { timeout: 15000 })
      .catch(async () => console.log('welcome opened at: ' + await page.evaluate(() => document.querySelector('.wl-card')?.innerText.slice(0, 300))));
    if (on) await page.waitForFunction(sw => (document.documentElement.dataset.tweaks || '').split(' ').includes(sw), SWITCH, { timeout: 30000 }).catch(() => {});
    return { ctx, page };
  }
  const state = page => page.evaluate(() => {
    const c = document.querySelector('.wl-card'), fr = c?.querySelector('iframe'), b = c?.querySelector('[data-wl="bring-next"]');
    return { title: c?.querySelector('h2')?.textContent.trim(), dots: c?.querySelectorAll('.wl-dots i').length || 0,
      on: [...(c?.querySelectorAll('.wl-dots i') || [])].findIndex(i => i.classList.contains('on')),
      lead: c?.querySelector('.wl-head p')?.textContent.trim() || '',
      frame: fr ? { src: fr.getAttribute('src'), allow: fr.getAttribute('allow'), label: fr.getAttribute('aria-label'), title: fr.getAttribute('title') } : null,
      status: c?.querySelector('.wl-status')?.textContent.trim() || '',
      next: b ? { text: b.textContent.trim(), disabled: b.disabled, primary: b.classList.contains('wl-primary') } : null };
  });
  const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 }).catch(() => {});
  try {
    // off: today's Welcome
    {
      installed = true;
      const { ctx, page } = await welcome({ on: false });
      const s1 = await state(page);
      await page.locator('.wl-card [data-wl="next"]').click();
      await page.waitForTimeout(200);
      const s2 = await state(page);
      check(s1.title === 'Pick a skin' && s1.dots === 3 && s2.title === 'Say hello' && s2.dots === 3 && !s2.frame,
        `off: Pick a skin (${s1.dots} dots) -> ${s2.title} (${s2.dots} dots), no Importer frame`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'off.png') });
      await ctx.close();
    }
    // on: the step, Not now, Back from Say hello, progress and the message guard
    {
      installed = true;
      const { ctx, page } = await welcome({ on: true });
      const s1 = await state(page);
      check(s1.title === 'Pick a skin' && s1.dots === 4, `on: opens at Pick a skin with 4 dots (${s1.title}, ${s1.dots})`);
      await page.locator('.wl-card [data-wl="next"]').click();
      await until(page, () => document.querySelector('.wl-card iframe'));
      let s = await state(page);
      check(s.title === 'Bring what your old AI knows' && s.on === 2 && s.dots === 4, `on: Continue on Pick a skin lands on "${s.title}" (dot ${s.on + 1} of ${s.dots})`);
      check(/^Optional\. Used ChatGPT, Claude or another agent\? Merlin keeps what it knew as history it can look up\. Nothing is saved until you approve it\.$/.test(s.lead), `on: the line reads "${s.lead}"`);
      check(!!s.frame && /\/importer\/\?embedded=1$/.test(s.frame.src) && s.frame.allow === "geolocation 'none'" && s.frame.label && !s.frame.title,
        `on: the Importer's own screen is in the card (${JSON.stringify(s.frame)})`);
      check(s.next && s.next.text === 'Not now' && !s.next.disabled && !s.next.primary, `on: Not now shows (${JSON.stringify(s.next)})`);
      for (const h of [860, 667]) { // the button is on screen without scrolling, on a tall and a short phone
        await page.setViewportSize({ width: 412, height: h }); await page.waitForTimeout(200);
        const r = await page.evaluate(() => { const b = document.querySelector('.wl-card [data-wl="bring-next"]').getBoundingClientRect(), f = document.querySelector('.wl-card iframe').getBoundingClientRect();
          const c = document.querySelector('.wl-card'); return { top: b.top, bottom: b.bottom, vh: innerHeight, frame: Math.round(f.height), scrolled: c.scrollTop }; });
        check(r.top >= 0 && r.bottom <= r.vh && r.scrolled === 0 && r.frame >= 180, `on: at 412x${h} Not now is on screen (${JSON.stringify(r)})`);
      }
      await page.setViewportSize({ width: 412, height: 860 }); await page.waitForTimeout(200);
      // Not now skips to Say hello; Back returns to the step.
      await page.locator('.wl-card [data-wl="bring-next"]').click(); await page.waitForTimeout(200);
      const skipped = (await state(page)).title;
      await page.evaluate(() => window.WosWelcome.back()); await until(page, () => document.querySelector('.wl-card iframe'));
      s = await state(page);
      check(skipped === 'Say hello' && s.title === 'Bring what your old AI knows' && s.next?.text === 'Not now', `on: Not now skips to ${skipped}; Back returns to "${s.title}"`);
      await page.waitForTimeout(300);
      const imp = page.frames().find(f => /\/importer\//.test(f.url()));
      check(!!imp && await imp.evaluate(() => window.embedded) === '1', 'on: the Importer page got embedded=1');
      if (!imp) throw new Error('no Importer frame: the step is not there');
      if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, 'on.png') }); }
      // Messages that must change nothing: another source, another window (the shell itself), another origin.
      await imp.evaluate(() => parent.postMessage({ source: 'not-the-importer', view: 'importing', imported: 0 }, '*'));
      await page.evaluate(() => window.postMessage({ source: 'wizard-importer', view: 'done', imported: 3 }, '*'));
      const other = await page.evaluate(async origin => { const f = document.createElement('iframe'); f.style.display = 'none';
        f.srcdoc = `<script>parent.postMessage({ source: 'wizard-importer', view: 'done', imported: 5 }, '*')<\/script>`; f.sandbox = 'allow-scripts';
        document.body.appendChild(f); await new Promise(r => setTimeout(r, 400)); f.remove(); return true; });
      await page.waitForTimeout(300);
      s = await state(page);
      check(other && s.next?.text === 'Not now' && !s.next.disabled, `origin: another source, another window and another origin change nothing (${JSON.stringify(s.next)})`);
      // Reading and importing: Not now disabled; done: Continue (primary).
      await imp.evaluate(() => qa('scanning', 0)); await page.waitForTimeout(150);
      const scan = (await state(page)).next;
      await imp.evaluate(() => qa('importing', 0)); await page.waitForTimeout(150);
      const importing = (await state(page)).next;
      check(scan?.disabled && scan.text === 'Not now' && importing?.disabled && importing.text === 'Not now', `progress: Not now disabled while reading (${JSON.stringify(scan)}) and importing (${JSON.stringify(importing)})`);
      // Back while importing stays put (the import keeps its screen).
      await page.evaluate(() => window.WosWelcome.back()); await page.waitForTimeout(150);
      check((await state(page)).title === 'Bring what your old AI knows', 'progress: Back while importing stays on the step');
      await imp.evaluate(() => qa('done', 2)); await page.waitForTimeout(150);
      const done = (await state(page)).next;
      check(done?.text === 'Continue' && done.primary && !done.disabled, `progress: Continue (primary) once something came in (${JSON.stringify(done)})`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'on-done.png') });
      await page.locator('.wl-card [data-wl="bring-next"]').click(); await page.waitForTimeout(200);
      s = await state(page);
      check(s.title === 'Say hello' && s.on === 3, `on: Continue goes to Say hello (${s.title}, dot ${s.on + 1})`);
      await page.evaluate(() => window.WosWelcome.back()); await until(page, () => document.querySelector('.wl-card iframe'));
      s = await state(page);
      check(s.title === 'Bring what your old AI knows' && !!s.frame && s.next?.text === 'Continue', `on: Back from Say hello returns to the step, what came in still counts (${s.title}, ${JSON.stringify(s.next)})`);
      await page.locator('.wl-card [data-wl="bring-next"]').click(); await page.waitForTimeout(200);
      check((await state(page)).title === 'Say hello', 'on: Continue again goes to Say hello');
      await page.evaluate(() => window.WosWelcome.back()); await page.waitForTimeout(200);
      await page.evaluate(() => window.WosWelcome.back()); await page.waitForTimeout(200);
      check((await state(page)).title === 'Pick a skin', 'on: Back from the step returns to Pick a skin');
      await ctx.close();
    }
    // install: the Importer not on the box yet
    {
      installed = false; installs = 0;
      const { ctx, page } = await welcome({ on: true });
      await page.locator('.wl-card [data-wl="next"]').click(); await page.waitForTimeout(250);
      const s = await state(page);
      check(s.title === 'Bring what your old AI knows' && /Getting the Importer ready\u2026 This takes a minute the first time\./.test(s.status) && s.next?.text === 'Not now' && !s.next.disabled,
        `install: "${s.status}" with ${JSON.stringify(s.next)}`);
      await page.waitForFunction(() => document.querySelector('.wl-card iframe'), null, { timeout: 30000 }).catch(() => {});
      const t = await state(page);
      check(installs === 1 && !!t.frame, `install: installed through the Store's path (${installs} install) and the Importer shows (${!!t.frame})`);
      await ctx.close();
    }
    // mac: never twice
    {
      installed = true;
      const { ctx, page } = await welcome({ on: true, mac: true });
      const mac = await page.evaluate(() => document.documentElement.dataset.nativeChrome);
      const s1 = await state(page);
      await page.locator('.wl-card [data-wl="next"]').click(); await page.waitForTimeout(200);
      const s2 = await state(page);
      check(mac === 'mac' && s1.dots === 3 && s2.title === 'Say hello', `mac: native chrome ${mac}, ${s1.dots} dots, Pick a skin -> ${s2.title}`);
      await ctx.close();
    }
    // boundary: the sandboxed Importer still drives Not now / Continue
    {
      installed = true;
      const page = await browser.newPage({ viewport: { width: 520, height: 700 } });
      page.on('pageerror', e => notes.push(`pageerror: ${e.message}`));
      await page.goto(base + '/boundary');
      const on = await page.evaluate(() => !!window.WizBrowserBoundary?.enabled);
      // The Welcome opens by itself on this brand-new Wizard (boot reads the box first, as on a real one).
      await page.waitForFunction(() => window.WosWelcome?.active && /Pick a skin/.test(document.querySelector('.wl-card h2')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
      if (process.env.QA_DEBUG) console.log(await page.evaluate(() => document.querySelector('.wl-card')?.innerHTML.slice(0, 800)));
      await page.locator('.wl-card [data-wl="next"]').click();
      await until(page, () => document.querySelector('.wl-card iframe'));
      const sb = await page.evaluate(() => document.querySelector('.wl-card iframe')?.getAttribute('sandbox') || '');
      let imp = null; for (let i = 0; i < 50 && !imp; i++) { imp = page.frames().find(f => /\/importer\//.test(f.url())); if (!imp) await page.waitForTimeout(100); }
      await page.waitForTimeout(300);
      const origin = imp ? await imp.evaluate(() => self.origin) : 'no frame';
      if (imp) await imp.evaluate(() => qa('importing', 0)); await page.waitForTimeout(150);
      const busy = (await state(page)).next;
      if (imp) await imp.evaluate(() => qa('done', 1)); await page.waitForTimeout(150);
      const done = (await state(page)).next;
      check(on && /allow-scripts/.test(sb) && !/allow-same-origin/.test(sb) && origin === 'null' && busy?.disabled && done?.text === 'Continue' && !done.disabled,
        `boundary: sandboxed Importer (${sb}, origin ${origin}) still drives the button (importing ${JSON.stringify(busy)}, done ${JSON.stringify(done)})`);
      await page.close();
    }
  } finally {
    await browser.close(); server.close();
  }
  for (const n of notes.filter(n => n.startsWith('pageerror'))) console.log('  ' + n);
  if (fails.length) { console.error(`FAIL ${fails.length}`); process.exit(1); }
  console.log('PASS: Bring what your old AI knows');
})().catch(e => { console.error(e); process.exit(1); });
