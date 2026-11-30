'use strict';
// The update banner's way out of an app's unsaved-work hold (wizard-ux issue 2192, switch wizard/update-hold-open, off
// by default), in a real browser on a disposable synthetic box: real shell, a synthetic "Wisdom" app that loads the real
// core/app-client.js and places WizardApp.update.hold(...), and a second app in front of it. Every write is refused.
// Phone (412 px) and desktop. The hold sits in a BACKGROUND window (Notes is in front).
// QA_SWITCH=on:  1. the banner says "Wisdom has unsaved work." (generic reason 'Draft') with an Open Wisdom button;
//                   tapping it brings the Wisdom window to the front; Reload stays held while the hold is there.
//                2. after the app releases, the next Reload tap reloads (existing behaviour).
//                3. a readable reason ('Wisdom discussion draft or reply') is shown: "Wisdom has unsaved work:
//                   discussion draft or reply."; a technical one ('task_save:42') falls back to the generic line.
//                4. a recording hold shows no Open button and keeps its own line.
//                then the switch flipped off live: the Open button goes, the line is today's.
// QA_SWITCH=off: exactly today's banner: "Wisdom has unsaved work." and no Open button; Reload held, then reloads.
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_SKIN=nebula] [QA_SHELL=phone|desktop|both] [QA_WEB=<web dir>]
//        [QA_OUT=dir] node tests/qa-update-hold-open.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://update-hold-open-2192.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'update-hold-open-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off', SKIN = process.env.QA_SKIN || 'nebula';
const SHELLS = (process.env.QA_SHELL || 'both') === 'both' ? ['phone', 'desktop'] : [process.env.QA_SHELL];
const ID = 'wizard/update-hold-open';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const report = { origin, web, switch: SWITCH, skin: SKIN, shells: {} };
const APPS = [{ id: 'wisdom', name: 'Wisdom', url: '/wisdom/', source: 'apps.json', kind: 'wizard' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json', kind: 'wizard' }];
const appPage = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><h1 style="padding:16px;margin:0">${name}</h1><textarea id="draft" style="margin:16px">A draft only ${name} holds</textarea><script src="${prefix}core/app-client.js"></script></body>`;
let version = 'abc0001';

async function run(browser, shell) {
  const tag = `${SWITCH ? 'on' : 'off'}-${shell}-${SKIN}`, entry = { errors: [], refused: [], steps: {} };
  report.shells[shell] = entry;
  const phone = shell === 'phone';
  const context = await browser.newContext(phone
    ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ mix, skin, shell, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix: SWITCH ? { [ID]: true } : {}, skin: SKIN, shell, apps: APPS });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = APPS.find(a => p.startsWith(a.url));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: appPage(app.name) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'ux-version.txt') return r.fulfill({ status: 200, contentType: 'text/plain', body: version + '\n' });
      if (p === prefix + 'ux-changes.json') return r.fulfill({ status: 404, body: '' });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(a => ({ ...a, repo: 'humanitylabs-org/' + a.id })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [], tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    version = 'abc0001';
    await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html?shell=desktop'));
    await page.waitForFunction(phone => (phone ? window.__wos : window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizWebUpdate, phone);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.evaluate(() => window.WizCore.appsLoaded?.());
    assert.equal(await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID), SWITCH, 'the switch is ' + (SWITCH ? 'on' : 'off'));
    const front = () => page.evaluate(phone => {
      const S = phone ? window.__wos : window.__wux;
      const id = phone ? S.desks[S.idx]?.focus : S.ws[S.cur]?.focus;
      return S.wins[id]?.appId || S.wins[id]?.app || null;
    }, phone);
    const open = async id => { await page.evaluate(id => window.WizOpenApp(id), id); await nap(1500); };
    const frameOf = name => page.frames().find(f => f.url().startsWith(origin + '/' + name + '/'));
    await open('wisdom');
    await page.waitForFunction(() => window.WizAppServices.inspect().some(f => f.appId === 'wisdom' && f.ready), null, { timeout: 15000 });
    const wisdom = frameOf('wisdom');
    const hold = reason => wisdom.evaluate(reason => { window.h = window.WizardApp.update.hold(reason); return true; }, reason);
    const release = () => wisdom.evaluate(() => { window.h.release(); return true; });
    await hold('Draft');
    await open('notes');
    entry.steps.frontBefore = await front();
    assert.equal(entry.steps.frontBefore, 'notes', 'Notes is in front, Wisdom in the background');
    // An interface update arrives.
    await page.evaluate(() => window.WizWebUpdate.check(true)); version = 'abc0002';
    await page.evaluate(() => window.WizWebUpdate.check(true)); await nap(600);
    if (await page.locator('.osu-pop [data-osu-dismiss]').count()) { await page.locator('.osu-pop [data-osu-dismiss]').first().click().catch(() => {}); await nap(400); }
    const banner = () => page.evaluate(() => {
      const el = document.getElementById('dvWeb'); if (!el) return null;
      return { reason: el.querySelector('.wos-reload-reason')?.textContent || '', buttons: [...el.querySelectorAll('button')].map(b => b.textContent.trim()),
        open: el.querySelector('[data-web-rescue="open"]')?.textContent || null, visible: !!el.getClientRects().length };
    });
    const shot = async name => {
      await nap(300); const b = await page.locator('#dvWeb').boundingBox();
      const vw = page.viewportSize().width, clip = phone ? { x: 0, y: 0, width: vw, height: Math.min(page.viewportSize().height, Math.ceil((b?.y || 0) + (b?.height || 120) + 16)) }
        : { x: Math.max(0, (b?.x || 0) - 16), y: 0, width: Math.min(vw - Math.max(0, (b?.x || 0) - 16), (b?.width || 400) + 32), height: Math.ceil((b?.y || 0) + (b?.height || 60) + 16) };
      await page.screenshot({ path: path.join(out, `${tag}-${name}.png`), clip });
    };
    // 1. The generic hold, the app in the background.
    const B1 = entry.steps.generic = await banner();
    await shot('1-generic');
    assert.ok(B1 && B1.visible, 'the banner shows');
    assert.match(B1.reason, /^Wisdom has unsaved work\.$/, '1. the line names the app ' + JSON.stringify(B1));
    await page.locator('#dvWeb [data-web="go"]').click(); await nap(1500);
    assert.equal(await page.evaluate(() => !!window.__wosReloading), false, '1. Reload stays held while Wisdom holds');
    if (!SWITCH) assert.equal(B1.open, null, 'off: no Open button ' + JSON.stringify(B1));
    else {
      assert.equal(B1.open, 'Open Wisdom', '1. an Open Wisdom button ' + JSON.stringify(B1));
      await page.locator('#dvWeb [data-web-rescue="open"]').click(); await nap(1200);
      entry.steps.frontAfterOpen = await front();
      assert.equal(entry.steps.frontAfterOpen, 'wisdom', '1. Open Wisdom brings the Wisdom window to the front');
      assert.equal(await wisdom.evaluate(() => document.querySelector('#draft').value), 'A draft only Wisdom holds', '1. the same Wisdom document, its draft intact');
      assert.equal(await page.evaluate(() => window.WizAppServices.inspect().filter(f => f.appId === 'wisdom').length), 1, '1. no second Wisdom window');
      await shot('1b-after-open');
      // 3. Readable and technical reasons.
      await release(); await hold('Wisdom discussion draft or reply'); await nap(500);
      const B3 = entry.steps.readable = await banner();
      assert.equal(B3.reason, 'Wisdom has unsaved work: discussion draft or reply.', '3. the app\'s own reason ' + JSON.stringify(B3));
      assert.equal(B3.open, 'Open Wisdom', '3. Open Wisdom stays');
      await shot('3-readable');
      await release(); await hold('task_save:42'); await nap(500);
      const B3b = entry.steps.technical = await banner();
      assert.equal(B3b.reason, 'Wisdom has unsaved work.', '3. a technical reason falls back ' + JSON.stringify(B3b));
      // 4. A recording hold: its own line, no Open button.
      await release(); await hold('Recording'); await nap(500);
      const B4 = entry.steps.recording = await banner();
      assert.ok(!/unsaved work/.test(B4.reason) && B4.open === null, '4. a recording keeps its own line and no Open ' + JSON.stringify(B4));
      await release(); await hold('Draft'); await nap(500);
      // Flipped off live: today's banner.
      await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200);
      await page.evaluate(() => window.WizWebUpdate.render());
      const BO = entry.steps.flippedOff = await banner();
      assert.ok(BO.reason === 'Wisdom has unsaved work.' && BO.open === null, 'flipped off: today\'s banner ' + JSON.stringify(BO));
      await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200);
      await page.evaluate(() => window.WizWebUpdate.render());
    }
    // 2. Released: the next tap reloads.
    await release(); await nap(500);
    await page.evaluate(() => { window.__qaStay = 1; });
    const nav = page.waitForNavigation({ timeout: 10000 }).then(() => true, () => false);
    await page.locator('#dvWeb [data-web="go"]').click();
    entry.steps.reloaded = await nav;
    assert.ok(entry.steps.reloaded, '2. after release the next Reload tap reloads');
    assert.deepEqual(entry.errors, [], 'no page errors');
    entry.ok = true;
  } catch (e) { entry.ok = false; entry.error = String(e.stack || e); }
  finally { await context.close(); }
}
(async () => {
  const browser = await chromium.launch();
  try { for (const s of SHELLS) await run(browser, s); }
  finally {
    await browser.close();
    report.ok = Object.values(report.shells).every(s => s.ok);
    fs.writeFileSync(path.join(out, `${SWITCH ? 'on' : 'off'}-${SKIN}-report.json`), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ ok: report.ok, switch: SWITCH, skin: SKIN, shells: Object.fromEntries(Object.entries(report.shells).map(([k, v]) => [k, { ok: v.ok, error: v.error?.split('\n')[0], steps: v.steps }])), out }, null, 1));
    process.exit(report.ok ? 0 : 1);
  }
})();
