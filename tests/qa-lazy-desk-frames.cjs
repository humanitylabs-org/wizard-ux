'use strict';
// Lazy desk frames (wizard-ux issue 2099, on for everyone), in a real browser: an owner
// with 20 restored desks, one app each (Miguel's synced workspace), opens the shell on a phone (412x892) and on a
// desktop (1440x900). Counts the app frames and app requests on open, shows one desk out of view, comes back, and
// checks a loaded app stays loaded (same document). Only the desk in view (+ the last two used here) loads on open, with
// no switch saved or worn. Synthetic origin only:
// every Wizard read is a fixture, every write is refused. QA_WEB=<web dir> runs another tree (e.g. main) the same way.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/', origin = 'https://lazy-desks.test';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'lazy-desk-frames-evidence');
const N = 20;
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,desktop-ai-apps').split(','); // desktop = the Desks view
fs.mkdirSync(out, { recursive: true });
const apps = Array.from({ length: N }, (_, i) => ({ id: 'qa-app' + i, name: 'Synthetic app ' + i, url: '/qa-lazy-apps/app' + i + '/', source: 'apps.json', type: 'view', kind: 'wizard', status: 'running' }));
// Each app: a page, a script and an API read, then it polls every 2 s (what a real app does in the background).
const appHTML = id => `<!doctype html><meta charset="utf-8"><style>body{background:#1b1d2a;color:#eee;font:20px system-ui;padding:24px}</style><h1>${id}</h1><p>Synthetic app</p><script src="/qa-lazy-apps/app.js"></script>`;
const appJS = "window.loadedAt=Date.now();fetch('/qa-lazy-apps/api/read');setInterval(()=>fetch('/qa-lazy-apps/api/poll'),2000);";
const report = { web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const desktop = shell.startsWith('desktop'), aiApps = shell === 'desktop-ai-apps', entry = { shell }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: desktop ? { width: 1440, height: 900 } : { width: 412, height: 892 }, isMobile: !desktop, hasTouch: !desktop, serviceWorkers: 'block', reducedMotion: 'reduce' });
      const errors = [], appReqs = [];
      await context.routeWebSocket('**/*', ws => ws.close());
      await context.addInitScript(({ desktop, aiApps, apps }) => {
        if (window !== top || sessionStorage.getItem('qaSeeded')) return;
        sessionStorage.setItem('qaSeeded', '1');
        const set = (k, v) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        for (const [k, v] of Object.entries({ 'wos.shell': desktop ? 'desktop' : 'phone', 'wux.shell': desktop ? 'desktop' : 'phone', 'wos.coached': 'true', 'wos.voiceTipSeen': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) set(k, v);
        set('wos.skin-tweaks.v1', { version: 1, preset: 'none', off: {}, mix: {} });
        set('wux.apps.v1', apps);
        const W = {}, ds = [];
        apps.forEach((a, i) => { W['w' + i] = { id: 'w' + i, app: 'frame', appId: a.id }; ds.push({ id: 'd' + i, wins: ['w' + i], focus: 'w' + i, full: false }); });
        if (desktop) { set('wos.desktop-view.v1', aiApps ? 'ai-apps' : 'classic'); set('wux.desk.wins', W); set('wux.desk.ws', ds); set('wux.desk.cur', '0'); set('wux.desk.homeOpen', 'true'); set('wux.desk.layoutVersion', '2'); }
        else { set('wos.wins4', W); set('wos.strip', [{ id: 'home', home: true, wins: [], focus: null }, ...ds]); set('wos.idx4', '0'); set('wos.idxDesk', 'home'); }
      }, { desktop, aiApps, apps });
      await context.route('**/*', async r => {
        const q = r.request(), u = new URL(q.url());
        if (u.origin !== origin) return r.abort();
        if (u.pathname.startsWith('/qa-lazy-apps/')) {
          appReqs.push(u.pathname);
          if (u.pathname === '/qa-lazy-apps/app.js') return r.fulfill({ contentType: 'text/javascript', body: appJS });
          if (u.pathname.startsWith('/qa-lazy-apps/api/')) return r.fulfill({ json: { ok: true } });
          return r.fulfill({ contentType: 'text/html', body: appHTML(u.pathname.split('/')[2]) });
        }
        if (u.pathname.includes('/v1/runs')) return r.abort();
        if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 403, json: { error: 'QA refuses all writes' } });
        if (u.pathname === '/wizard/v1/apps') return r.fulfill({ json: { apps } });
        if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true } } });
        if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
        if (u.pathname.startsWith('/wizard/')) return r.fulfill({ json: ownerRead(u.pathname) });
        if (u.pathname.startsWith(prefix)) {
          const f = decodeURIComponent(u.pathname.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
          if (abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        }
        return r.fulfill({ json: { apps: [], agents: [], sessions: [], connected: false } });
      });
      const page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
      await page.goto(origin + prefix + (desktop ? 'desktop.html' : 'index.html?phone'));
      await page.waitForFunction(desktop => desktop ? !!window.__wux : !!window.__wos?.desks?.length, desktop);
      await page.waitForTimeout(6000);
      const frames = () => page.evaluate(() => [...document.querySelectorAll('iframe')].map(f => f.getAttribute('src') || '').filter(s => s.includes('/qa-lazy-apps/')));
      const state = () => page.evaluate(desktop => ({ tweaks: document.documentElement.dataset.tweaks || '', windows: desktop ? Object.keys(__wux.wins).length : Object.keys(__wos.wins).length, desks: desktop ? __wux.ws.length : __wos.desks.length - 1 }), desktop);
      entry.open = { ...(await state()), frames: (await frames()).length, appRequests: appReqs.length, pages: appReqs.filter(p => /\/app\d+\/$/.test(p)).length };
      assert.ok(entry.open.windows >= N, shell + ': all 20 windows are restored (AI apps adds its own Chats)');
      assert.ok(entry.open.desks >= N, shell + ': all 20 desks are restored');
      await page.screenshot({ path: path.join(out, `${shell}-on-1-open.png`) });
      // AI apps shows the current desktop's app in its panel beside Home, so that one app (and only it) is in view.
      const inView = aiApps ? 1 : 0;
      assert.equal(entry.open.frames, inView, shell + ': a fresh device loads only the app in view on open (got ' + entry.open.frames + ')');
      // Show desk 7 (out of view), then go back to Home and to desk 7 again.
      const go = i => page.evaluate(([desktop, i]) => desktop ? __wux.goWs(__wux.ws.findIndex(d => d.id === 'd' + i)) : __wos.goDesk(__wos.desks.findIndex(d => d.id === 'd' + i)), [desktop, i]);
      await go(7); await page.waitForTimeout(2500);
      const app7 = () => page.frames().find(f => new URL(f.url()).pathname === '/qa-lazy-apps/app7/');
      const f7 = app7(); assert.ok(f7, shell + ': desk 7 shows its app');
      await f7.waitForFunction(() => !!window.loadedAt);
      const t7 = await f7.evaluate(() => window.loadedAt);
      entry.shown = { frames: (await frames()).length, pages: appReqs.filter(p => /\/app\d+\/$/.test(p)).length };
      await page.screenshot({ path: path.join(out, `${shell}-on-2-desk7.png`) });
      assert.equal(entry.shown.frames, inView + 1, shell + ': only the desk shown loaded its app (got ' + entry.shown.frames + ')');
      if (desktop) await page.evaluate(() => __wux.goHome()); else await page.evaluate(() => __wos.goDesk(0));
      await page.waitForTimeout(800); await go(3); await page.waitForTimeout(800); await go(7); await page.waitForTimeout(1500);
      const again = app7(); assert.ok(again, shell + ': desk 7 still has its app');
      assert.equal(await again.evaluate(() => window.loadedAt), t7, shell + ': coming back to a loaded app does not reload it');
      entry.back = { frames: (await frames()).length };
      assert.equal(entry.back.frames, inView + 2, shell + ': desks 7 and 3 are loaded, the rest still wait (got ' + entry.back.frames + ')');
      if (aiApps) { // the way a person shows an app there: a click on it in the Apps column
        await page.locator('.aad-vtab[data-app="qa-app12"]').first().click(); await page.waitForTimeout(2000);
        const f12 = page.frames().find(f => new URL(f.url()).pathname === '/qa-lazy-apps/app12/');
        assert.ok(f12, shell + ': clicking an app in the Apps column shows it loaded'); await f12.waitForFunction(() => !!window.loadedAt);
        await page.screenshot({ path: path.join(out, `${shell}-on-3-clicked.png`) });
      }
      // Open again (reload): the desk in view and the last two used on this device load, nothing else.
      appReqs.length = 0;
      await page.reload(); await page.waitForFunction(desktop => desktop ? !!window.__wux : !!window.__wos?.desks?.length, desktop); await page.waitForTimeout(6000);
      entry.reopen = { frames: (await frames()).sort(), pages: appReqs.filter(p => /\/app\d+\/$/.test(p)).length };
      assert.ok(entry.reopen.frames.length <= 3 && entry.reopen.frames.includes('/qa-lazy-apps/app7/'), shell + ': reopen loads the desk in view and the last ones used (got ' + entry.reopen.frames + ')');
      entry.errors = errors;
      assert.deepEqual(errors, [], shell + ': no page errors');
      console.log('ok', shell, JSON.stringify(entry));
      await context.close();
    }
  } catch (e) { report.failure = e.message; console.error(e); process.exitCode = 1; }
  finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n'); await browser.close(); }
})();
