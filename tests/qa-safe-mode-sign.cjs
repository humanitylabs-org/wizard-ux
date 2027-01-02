'use strict';
// Safe mode says so and has a way out (wizard-ux issue 3469, switch wizard/safe-mode-sign), in a real browser on
// synthetic answers only. On: a safe-mode page keeps a "Safe mode" line with Start normally, which opens the normal shell
// with the owner's switches on and the unsent words still there. Off, or on a normal page: nothing new.
// QA_OUT: where the pictures go. QA_SKINS: comma separated (nebula). QA_ONLY: phone,phone360,desktop,narrow.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://safe-mode-sign.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || '';
if (out) fs.mkdirSync(out, { recursive: true });
const SIGN = 'wizard/safe-mode-sign', MINE = ['wizard/smart-inbox', 'wizard/chat-tab', 'wizard/projects'];
const WINDOWS = { phone: [390, 844], phone360: [360, 740], desktop: [1440, 900], narrow: [900, 800] };
const ONLY = (process.env.QA_ONLY || Object.keys(WINDOWS).join(',')).split(','), SKINS = (process.env.QA_SKINS || 'nebula').split(',');
const WORDS = 'Not sent yet: keep these words';
let version = 'abc0001';

async function open(browser, name, skin, on) {
  const phone = name.startsWith('phone'), [width, height] = WINDOWS[name], errors = [], opened = [];
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(([shell, mix, skin]) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.channel.v1': 'latest' })) localStorage.setItem(k, v);
    if (!localStorage.getItem('wos.skin-tweaks.v1')) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix, defaultsMigrated: true, miguelLayoutMoved: true }));
  }, [phone ? 'phone' : 'desktop', Object.fromEntries([...MINE, ...(on ? [SIGN] : [])].map(id => [id, true])), skin]);
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await context.route('**/*', async r => {
    const req = r.request(), u = new URL(req.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) opened.push(p + u.search);
    if (!['GET', 'HEAD'].includes(req.method())) return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
    if (p === prefix + 'ux-version.txt') return r.fulfill({ contentType: 'text/plain', body: version + '\n' });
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
  const ready = () => page.waitForFunction(() => (window.__wos || window.__wux) && window.WosExperience?.state.tweaks.length && !WosExperience.state.busy);
  const go = async query => { await page.goto(origin + prefix + (phone ? '' : 'desktop.html') + query); await ready(); await page.waitForTimeout(400); };
  const shot = async what => { if (out) await page.screenshot({ path: path.join(out, `${name}-${skin}-${what}.png`) }); };
  return { page, context, phone, errors, opened, ready, go, shot, line: page.locator('#dvWeb'),
    worn: () => page.evaluate(ids => WosExperience.state.active.map(x => x.id || x).filter(id => ids.includes(id)).length, MINE) };
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) for (const name of ONLY) {
      const tag = `${name} ${skin}`; version = 'abc0001';
      const off = await open(browser, name, skin, false);
      await off.go('?safe=1'); assert.equal(await off.worn(), 0); assert.equal(await off.line.count(), 0, tag + ': switch off, as before'); await off.shot('off');
      await off.context.close();

      const on = await open(browser, name, skin, true), { page, line } = on;
      await on.go(''); assert.equal(await on.worn(), MINE.length); assert.equal(await line.count(), 0, tag + ': a normal page shows nothing new');
      await on.go('?safe=1'); assert.equal(await on.worn(), 0); await line.waitFor({ timeout: 5000 }); await on.shot('on');
      if (on.phone) {
        await page.getByText('AI Chats', { exact: true }).filter({ visible: true }).last().click(); await page.waitForTimeout(900);
        await page.evaluate(() => [...document.querySelectorAll('[data-chnew], [data-chfab]')].find(n => n.getClientRects().length).click());
      } else await page.evaluate(() => __wux.newChat());
      const box = page.locator('textarea[data-compose], .ch-compose textarea').filter({ visible: true }).last();
      await box.click(); await box.fill(WORDS); await page.waitForTimeout(300);
      // The line is readable and whole: words and button inside the window, nothing of the chat under it.
      const seen = async () => page.evaluate(() => {
        const el = document.getElementById('dvWeb'), um = el.querySelector('.dv-um'), go = el.querySelector('[data-web="go"]'), b = el.getBoundingClientRect(), g = go.getBoundingClientRect();
        const top = document.elementFromPoint(g.x + g.width / 2, g.y + g.height / 2);
        return { words: um.textContent, whole: um.getClientRects().length > 0 && um.scrollWidth <= um.clientWidth + 1, go: go.textContent, x: el.querySelectorAll('.dv-x').length, inside: b.left >= 0 && b.right <= innerWidth && b.top >= 0, hit: go.contains(top), fit: el.dataset.fit || '' };
      });
      const want = { words: 'Safe mode', whole: true, go: 'Start normally', x: 0, inside: true, hit: true, fit: '' };
      assert.deepEqual(await seen(), want, tag); await on.shot('draft');
      // A new release waiting: still this one line.
      version = 'abc0002'; await page.evaluate(() => WizWebUpdate.check(true));
      assert.equal(await page.evaluate(() => WizWebUpdate.pending), true); assert.equal(await line.count(), 1); assert.deepEqual(await seen(), want, tag + ', an update waiting');
      on.opened.length = 0;
      await Promise.all([page.waitForEvent('load'), line.locator('[data-web="go"]').click()]);
      await on.ready(); await page.waitForFunction(ids => { const a = WosExperience.state.active.map(x => x.id || x); return ids.every(id => a.includes(id)); }, MINE, { timeout: 15000 });
      assert.equal(on.opened.length, 1); assert.doesNotMatch(on.opened[0], /safe=1/);
      await page.waitForTimeout(600); assert.equal(await line.count(), 0, tag + ': gone once normal');
      assert.equal(await box.inputValue(), WORDS, tag + ': the unsent words are still there'); await on.shot('started');
      assert.deepEqual([...off.errors, ...on.errors], [], tag + ': no page errors');
      console.log('ok', tag); await on.context.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
