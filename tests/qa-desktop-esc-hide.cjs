'use strict';
// wizard-ux issue 3226: in the AI apps desktop the app pane's — says "Hide (Esc) · it keeps running". Esc first closes
// an open menu, then steps back inside the app; at the app's starting screen it hides the pane like the — does, and the
// app keeps running (its frame and unsent text stay). Wide (1440) and narrow (900) desktop. Synthetic origin only.
// QA_EXPECT=broken: assert the old behaviour (the pane stays) to show the harness catches it on main.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const origin = 'https://esc-hide.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web'));
const out = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'esc-hide-evidence'); fs.mkdirSync(out, { recursive: true });
const broken = process.env.QA_EXPECT === 'broken';
const APP = `<!doctype html><style>body{background:#14141c;color:#eee;padding:40px;font:16px system-ui}</style><h1>Store</h1><input id="field" value="unsent"><script>window.depth=1;window.backs=0;window.__wizardCloseOverlay=()=>{backs++;if(depth){depth--;return true;}return false;};document.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopImmediatePropagation();},true);<\/script>`;
(async () => {
  const browser = await chromium.launch();
  try {
    for (const [w, h] of [[1440, 900], [900, 800]]) {
      const context = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' });
      await context.routeWebSocket('**/*', ws => ws.close());
      await context.addInitScript(() => {
        localStorage.setItem('wos.shell', 'desktop'); localStorage.setItem('wos.desktop-view.v1', 'ai-apps');
        for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
      });
      const errors = [];
      await context.route('**/*', async r => {
        const q = r.request(), u = new URL(q.url());
        if (u.origin !== origin) return r.abort();
        if (u.pathname.includes('/v1/runs')) return r.abort();
        if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 403, json: { error: 'No writes in QA' } });
        if (u.pathname === prefix + 'store/index.html') return r.fulfill({ contentType: 'text/html', body: APP });
        if (u.pathname.startsWith('/wizard/')) return r.fulfill({ json: ownerRead(u.pathname) });
        if (u.pathname.startsWith(prefix)) {
          const file = path.resolve(web, u.pathname.slice(prefix.length) || 'index.html');
          if (file.startsWith(web + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return r.fulfill({ path: file });
        }
        return r.fulfill({ json: { apps: [], agents: [], sessions: [], connected: false } });
      });
      const p = await context.newPage(); p.on('pageerror', e => errors.push(e.message));
      await p.goto(origin + prefix + 'desktop.html');
      await p.waitForFunction(() => window.__wux && !WosWelcome.active && !WosExperience.state.busy);
      await p.waitForFunction(() => document.documentElement.dataset.aiApps === 'desktop');
      await p.evaluate(() => WosWelcome.close?.());
      await p.evaluate(() => __wux.openApp(WizCore.apps('desktop').APP['app-store']));
      const pane = p.locator('.aad-px'), field = p.frameLocator('iframe[src*="/store/index.html"]').locator('#field');
      await field.waitFor(); await pane.waitFor({ state: 'visible' });
      assert.match(await pane.getAttribute('title'), /Hide \(Esc\)/);
      await p.waitForTimeout(600); await field.focus();
      // 1. An open menu closes first; the pane and the app's own screen stay.
      await p.evaluate(() => WosContextMenu.open({ anchor: document.body, stay: true, label: 'QA menu', items: [{ label: 'Keep', action() {} }] }));
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(() => WosContextMenu.isOpen), false, 'menu closes first');
      assert.equal(await field.evaluate(() => window.backs), 0, 'menu press never reaches the app');
      assert.ok(await pane.isVisible(), 'pane stays while a menu closes');
      // 2. Inside the app, Esc goes back one step; the pane stays.
      await field.focus(); await p.keyboard.press('Escape');
      assert.equal(await field.evaluate(() => window.backs), 1, 'app steps back');
      assert.ok(await pane.isVisible(), 'pane stays while the app steps back');
      await p.screenshot({ path: path.join(out, `before-root-${w}.png`) });
      // 3. At the app's start, Esc does what — does: the pane hides, the app keeps running.
      await field.focus(); await p.keyboard.press('Escape'); await p.waitForTimeout(900);
      const hidden = !(await pane.isVisible());
      await p.screenshot({ path: path.join(out, `after-root-${w}.png`) });
      if (broken) { assert.equal(hidden, false, 'old: pane stays at root'); console.log('BROKEN-AS-EXPECTED', w); await context.close(); continue; }
      assert.ok(hidden, `Esc at the app's start hides the pane (${w}px)`);
      assert.equal(await field.evaluate(() => window.backs), 2, 'one app back asked at root');
      assert.equal(await field.inputValue(), 'unsent', 'the app keeps running: its frame and text stay');
      assert.ok(await p.evaluate(() => Object.values(__wux.wins).some(x => x.appId === 'app-store')), 'app still open (keeps running)');
      // Reopening brings the same running app back.
      await p.evaluate(() => __wux.openApp(WizCore.apps('desktop').APP['app-store']));
      await pane.waitFor({ state: 'visible' });
      assert.equal(await field.inputValue(), 'unsent');
      assert.deepEqual(errors, []);
      console.log('PASS', w);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
