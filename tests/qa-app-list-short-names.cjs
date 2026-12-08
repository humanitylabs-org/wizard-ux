'use strict';
// Short app names in app lists (wizard-ux issue 2621, switch wizard/app-list-short-names, off by default), in a real
// browser on a disposable synthetic box (every write is refused or answered by the fixture). The box's app list gives
// Morning Report `short_name: Morning` and WizardOS Tracker `short_name: Tracker` (wizard.md, passed on by the App
// Manager and the Agent Service); Messenger and YouTube Music Library have none. For each case, switch off and on:
// 1. desktop (AI apps view): at 1440 px the Apps column names the open apps Morning and Tracker; at 900 px (the phone's
//    bar) its app menu's View all apps does; off, their names;
// 2. phone at 412 px: Apps > View all apps lists Morning and Tracker; off, their names;
// 3. apps without a short name keep their name in every case;
// 4. only labels change: window titles keep the full name, each app still opens at its own address;
// 5. turning the switch on after the shell painted renames the lists without a reload; no page errors.
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-app-list-short-names.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://app-list-short-names-2621.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'app-list-short-names-evidence');
const ID = 'wizard/app-list-short-names';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
// [id, name, short_name]
const APPS = [['messenger', 'Messenger'], ['morning-report', 'Morning Report', 'Morning'], ['wizardos-tracker', 'WizardOS Tracker', 'Tracker'], ['youtube-music', 'YouTube Music Library'], ['notes', 'Notes']];
const row = ([id, name, short]) => ({ id, name, ...(short ? { short_name: short } : {}), url: `/${id}/`, source: 'apps.json' });
const stub = name => `<!doctype html><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const report = { origin, web, cases: [] };

async function run(browser, { shell, width, on, late = false }) {
  const entry = { shell, width, on, late, errors: [], requests: [] };
  const desk = shell === 'desktop';
  const context = await browser.newContext({ viewport: { width, height: desk ? 900 : 844 }, deviceScaleFactor: desk ? 1 : 2, ...(desk ? {} : { isMobile: true, hasTouch: true }), serviceWorkers: 'block' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ apps, shell, mix }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.channel.v1': 'latest', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1',
        'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, views: { desktop: 'miguel/ai-apps' } }),
        'wux.apps.v1': JSON.stringify(apps.map(a => ({ ...a, kind: 'wizard' }))) })) localStorage.setItem(k, v);
    }, { apps: APPS.map(row), shell, mix: { 'wizard/desktop-chats': true, ...(on && !late ? { [ID]: true } : {}) } });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      const app = APPS.find(([id]) => p.startsWith(`/${id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        entry.requests.push(p); return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app[1]) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
        if (p === '/wizard/v1/ui-preferences' || p.startsWith('/wizard/v1/pages/wizard-look/')) return r.fulfill({ json: {} });
        return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(row) } });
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
    await page.goto(origin + prefix + (desk ? 'desktop.html' : 'index.html?phone'));
    await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
    await page.waitForFunction(() => (window.WizCore?.apps?.('desktop')?.APP || window.WizCore?.apps?.('mobile')?.APP)?.['morning-report'], null, { timeout: 15000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await nap(1500);
    if (late) { await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(800); }
    entry.tweakOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
    const tag = `${shell}-${width}-${on ? 'on' : 'off'}${late ? '-late' : ''}`;
    if (desk) {
      for (const id of ['morning-report', 'wizardos-tracker']) { await page.evaluate(id => __wux.openApp(WizCore.apps('desktop').APP[id]), id); await nap(1200); }
      entry.phoneBar = await page.evaluate(() => document.documentElement.dataset.aadPhoneBar !== undefined);
      if (entry.phoneBar) { // narrow window: the phone's bar, whose Apps tile (the app in front) opens the phone's app menu
        await page.locator('#aad-vt [data-sec="apps"]').click(); await nap(900);
        await page.getByText('View all apps').first().click(); await nap(900);
        entry.labels = await page.evaluate(() => [...document.querySelectorAll('.ap-list .ap-row .ap-nm')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()));
      } else {
        await page.mouse.move(100, 300); await nap(700); // the Apps column unfolds under the pointer
        entry.labels = await page.evaluate(() => [...document.querySelectorAll('#aad-vt .aad-vtab .aad-vtn')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()));
      }
      entry.titles = await page.evaluate(() => [...document.querySelectorAll('.win .wbar .t')].map(n => n.textContent.trim()));
    } else {
      await page.locator('#dock .sec-tile[data-sec="apps"]').click(); await nap(1000);
      await page.getByText('View all apps').first().click(); await nap(1000);
      entry.labels = await page.evaluate(() => [...document.querySelectorAll('.ap-list .ap-row .ap-nm')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()));
      const mr = page.locator('.ap-row[data-aprow="morning-report"] .ap-open').first();
      await page.screenshot({ path: path.join(out, `${tag}.png`) });
      await mr.click(); await nap(1500);
      entry.titles = await page.evaluate(() => [...document.querySelectorAll('.win .wbar .t, .win .tt, .win [data-wtitle]')].map(n => n.textContent.trim()).filter(Boolean));
    }
    entry.frames = await page.evaluate(() => [...document.querySelectorAll('iframe')].map(f => f.getAttribute('src') || '').filter(s => /morning-report|wizardos-tracker/.test(s)));
    if (desk) await page.screenshot({ path: path.join(out, `${tag}.png`) });
    report.cases.push(entry);
    return entry;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    const want = on => on ? ['Morning', 'Tracker'] : ['Morning Report', 'WizardOS Tracker'];
    for (const [shell, width] of [['desktop', 1440], ['desktop', 900], ['phone', 412]]) {
      for (const on of [false, true]) {
        const e = await run(browser, { shell, width, on });
        const where = `${shell} ${width} switch ${on ? 'on' : 'off'}`;
        assert.deepEqual(e.errors, [], `${where}: no page errors`);
        assert.equal(e.tweakOn, on, `${where}: the switch is ${on ? 'on' : 'off'}`);
        for (const w of want(on)) assert.ok(e.labels.includes(w), `1/2. ${where}: the list reads ${w} ${JSON.stringify(e.labels)}`);
        for (const w of want(!on)) assert.ok(!e.labels.includes(w), `1/2. ${where}: the list never reads ${w} ${JSON.stringify(e.labels)}`);
        if (shell === 'phone' || width < 1000) for (const w of ['Messenger', 'YouTube Music Library']) assert.ok(e.labels.includes(w), `3. ${where}: ${w} keeps its name ${JSON.stringify(e.labels)}`);
        else assert.ok(e.labels.includes('Messenger'), `3. ${where}: Messenger keeps its name ${JSON.stringify(e.labels)}`);
        if (shell === 'desktop') for (const w of ['Morning Report', 'WizardOS Tracker']) assert.ok(e.titles.includes(w), `4. ${where}: the window title stays ${w} ${JSON.stringify(e.titles)}`);
        assert.ok(e.frames.some(s => s.includes('/morning-report/')), `4. ${where}: Morning Report opens at /morning-report/ ${JSON.stringify(e.frames)}`);
      }
    }
    for (const [shell, width] of [['desktop', 1440], ['phone', 412]]) {
      const e = await run(browser, { shell, width, on: true, late: true });
      assert.deepEqual(e.errors, [], `5. ${shell}: no page errors`); assert.equal(e.tweakOn, true, `5. ${shell}: switched on live`);
      for (const w of want(true)) assert.ok(e.labels.includes(w), `5. ${shell}: on without a reload, the list reads ${w} ${JSON.stringify(e.labels)}`);
    }
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, error: report.error, cases: report.cases.map(c => ({ shell: c.shell, width: c.width, on: c.on, late: c.late, labels: c.labels })), out }, null, 1));
    process.exit(report.ok ? 0 : 1);
  }
})();
