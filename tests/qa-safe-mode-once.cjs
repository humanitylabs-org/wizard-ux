'use strict';
// Safe mode lasts for one load (wizard-ux issue 3463), in a real browser on synthetic answers only. The Android app opens
// the shell with ?safe=1 after a page that hung. That page wears none of the owner's switches and Settings says so; its
// address is a normal one from its first history entry, so a reload for a new release, Back, and a page Android restores
// all open the normal shell, with the switches on again.
// QA_WEB=<main checkout>/web runs it on the code before the fix (it must fail). QA_OUT: where the pictures go.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://safe-mode-once.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const MINE = ['wizard/smart-inbox', 'wizard/chat-tab', 'wizard/keep-chats-offline'];
const WINDOWS = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };

(async () => {
  const browser = await chromium.launch();
  try {
    for (const [name, viewport] of Object.entries(WINDOWS)) {
      const phone = name === 'phone', file = phone ? '' : 'desktop.html', errors = [], opened = [];
      const context = await browser.newContext({ viewport, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      await context.routeWebSocket('**/*', w => w.close());
      await context.addInitScript(([shell, mix]) => {
        if (window !== top) return;
        for (const [k, v] of Object.entries({ 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
        if (!localStorage.getItem('wos.skin-tweaks.v1')) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix, defaultsMigrated: true, miguelLayoutMoved: true }));
      }, [phone ? 'phone' : 'desktop', Object.fromEntries(MINE.map(id => [id, true]))]);
      await context.route('**/*', async r => {
        const req = r.request(), u = new URL(req.url()), p = u.pathname;
        if (u.origin !== origin) return r.abort();
        if (req.isNavigationRequest() && req.frame() === page.mainFrame()) opened.push(p + u.search);
        if (!['GET', 'HEAD'].includes(req.method())) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
        if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
        if (p.startsWith(prefix)) {
          const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length)) || 'index.html');
          if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
          return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'No synthetic static asset' });
        }
        if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
        if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
        if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
        return r.fulfill({ json: ownerRead(p) });
      });
      const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
      const ready = () => page.waitForFunction(() => (window.__wos || window.__wux) && window.WosExperience?.state.tweaks.length && !WosExperience.state.busy);
      const worn = () => page.evaluate(ids => WosExperience.state.active.map(x => x.id || x).filter(id => ids.includes(id)).sort(), MINE);
      const wornAll = () => page.waitForFunction(ids => { const on = WosExperience.state.active.map(x => x.id || x); return ids.every(id => on.includes(id)); }, MINE, { timeout: 15000 });
      const note = async shot => {
        await page.evaluate(() => (window.__wos || window.__wux).openSettings());
        await page.waitForTimeout(500);
        const lp = page.locator('[data-st-page="try-features"]').filter({ visible: true }).first();
        if (await lp.isVisible().catch(() => false)) await lp.click();
        const group = page.locator('[data-try-features]').filter({ visible: true }).first(); await group.waitFor({ timeout: 10000 });
        const line = group.locator('[data-try-safe]'); if (await line.count()) await line.scrollIntoViewIfNeeded();
        if (out) await page.screenshot({ path: path.join(out, `${name}-${shot}.png`) });
        return group.innerText();
      };
      await page.goto(origin + prefix + file + '?safe=1&keep=1#x'); await ready();
      assert.deepEqual(await worn(), [], name + ': the safe page wears none of the owner’s switches');
      assert.equal(await page.evaluate(() => location.search + location.hash), '?keep=1#x', name + ': the safe page’s address is a normal one, the rest of it kept');
      const sign = page.locator('#dvWeb').filter({ visible: true }), go = sign.getByRole('button', { name: 'Start normally' });
      await go.waitFor({ timeout: 5000 }); assert.match(await sign.innerText(), /Safe mode/, name + ': the shell says it is in safe mode');
      const box = await sign.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= viewport.width && box.height <= 60, name + ': one slim line on screen ' + JSON.stringify(box));
      if (out) await page.screenshot({ path: path.join(out, `${name}-sign.png`) });
      assert.match(await note('safe'), /safe mode/i, name + ': Try new features says why the switches do nothing');
      // Back, at Home and beyond, never lands on an address that opens safe mode again.
      for (let i = 0; i < 4; i++) { await page.mouse.click(viewport.width / 2, 4); await page.evaluate(() => history.back()); await page.waitForTimeout(150); assert.doesNotMatch(page.url(), /safe=1/, name + ': Back'); }
      await ready(); opened.length = 0;
      await Promise.all([page.waitForEvent('load'), page.evaluate(() => { location.reload(); })]); // what web-update.js does for a new release
      await ready(); await wornAll();
      assert.ok(opened.length && opened.every(u => !/safe=1/.test(u)), name + ': the reload asked for the normal shell: ' + opened);
      assert.doesNotMatch(await note('after-reload'), /safe mode/i, name + ': the normal page says nothing about safe mode');
      assert.equal(await page.locator('#dvWeb').count(), 0, name + ': a normal page has no sign');
      await page.goto(origin + prefix + file + '?safe=1'); await ready(); opened.length = 0;
      await Promise.all([page.waitForEvent('load'), go.click()]); await ready(); await wornAll();
      assert.deepEqual(opened, [prefix + file], name + ': Start normally opens the normal shell');
      assert.equal(await page.locator('#dvWeb').count(), 0, name + ': and the sign is gone');
      assert.deepEqual(errors, [], name + ': no page errors');
      console.log('ok', name); await context.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
