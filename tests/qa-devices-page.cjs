'use strict';
// Settings › Devices (wizard-ux #2825, switch wizard/devices-page) in a real browser on the real shells, past
// onboarding, with a fake box whose Phone Setup has two paired phones (one online, one last seen 3 hours ago).
// Cases (QA_CASES=a,b): off-desktop (switch off: the page is "Phones & devices" exactly as before), on-desktop (the
// page is "Devices": each phone with name and last seen, Unpair on each row, "Pair another phone" opens the web/phone/
// pane beside the chat with the connect QR), on-phone (412 px: the same list; Pair another phone shows the same
// phone-connect's connect-another steps in place), off-phone.
// Usage: QA_PLAYWRIGHT=<module> [QA_CHROMIUM=/usr/bin/chromium] [QA_OUT=dir] [QA_WEB=web dir] node tests/qa-devices-page.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://devices-page.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'devices-page-evidence');
const CASES = (process.env.QA_CASES || 'off-desktop,on-desktop,on-phone,off-phone').split(',');
const SWITCH = 'wizard/devices-page';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SESSION = 'wizard_' + (now - 120e3) + '_aaaaaaaaaaaa';
const row = (id, title) => ({ id, title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now - 60e3), started_at: (now - 120e3) / 1000,
  last_active: (now - 60e3) / 1000, message_count: 0, archived: false, preview: '' });
const PHONES = [
  { name: 'anas-pixel', os: 'android', online: true, last_seen: null },
  { name: 'old-iphone', os: 'iOS', online: false, last_seen: iso(now - 3 * 3600e3) },
];
let phonesNow = PHONES;
const view = () => ({ step: 'phone_seen', wizard_url: 'https://wizard-5.example.ts.net/', device_name: 'wizard-5.example.ts.net', phones: phonesNow,
  install_url: 'https://tailscale.com/download', error: null });

async function runCase(browser, name) {
  const on = name.startsWith('on-'), desktop = name.endsWith('desktop');
  const entry = { name, errors: [], console: [], shots: [] };
  phonesNow = PHONES;
  const context = await browser.newContext(desktop ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }
    : { viewport: { width: 412, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block',
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = on ? { [SWITCH]: true } : {};
    await context.addInitScript(({ mix, desktop }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': desktop ? 'desktop' : 'phone', 'wux.shell': desktop ? 'desktop' : 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true',
        'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.channel.v1': 'latest', 'wizard.phone-banner.dismissed': '1',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
      if (desktop) localStorage.setItem('wos.desktop-view.v1', 'ai-apps');
    }, { mix, desktop });
    const page = await context.newPage();
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/ui-preferences/seed') return r.fulfill({ json: { seeded: false, preferences: {} } });
      if (p === '/wizard/v1/setup/phone') return r.fulfill({ json: view() });
      if (p === '/wizard/mac-setup/phone') return r.fulfill({ status: 404, json: { error: 'not_found' } });
      if (p === '/wizard/v1/settings') return r.fulfill({ json: { settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' }, setup: { phone_seen_at: iso(now - 86400e3) } } } });
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p === prefix || p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html').replace(/(^|\/)$/, '$1index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'No synthetic static asset' });
        return r.fulfill({ path: abs });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Merlin' }, owner: { name: 'Ana' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [] } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: MODEL_OPTIONS });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row(SESSION, 'Hello')], has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) return r.fulfill({ json: m[2] ? { messages: [] } : { session: row(SESSION, 'Hello') } });
      return r.fulfill({ json: {} });
    });
    page.on('pageerror', e => entry.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') entry.console.push(m.text().slice(0, 200)); });
    const shot = async n => { const f = path.join(out, `${name}-${n}.png`); await page.screenshot({ path: f }); entry.shots.push(f); };
    await page.goto(origin + prefix + (desktop ? '?session=' + SESSION : ''));
    await page.waitForFunction(d => (d ? !!window.__wux : !!window.__wos) && !!window.WosSettings && !!window.WosExperience?.state && !window.WosExperience.state.busy, desktop, { timeout: 30000 });
    if (on) await page.waitForFunction(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), SWITCH, { timeout: 15000 });
    entry.switchOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), SWITCH);
    assert.equal(entry.switchOn, on);
    await page.evaluate(() => (window.__wux?.openSettings || window.__wos?.openSettings)('phones'));
    const state = () => page.evaluate(() => {
      const vis = n => !!n && n.getClientRects().length > 0;
      const sec = [...document.querySelectorAll('[data-st-page="phones"], .st-sec, section')].find(s => vis(s) && /Device access|Your devices|Pair another phone/.test(s.textContent)) || document.body;
      return {
        title: [...document.querySelectorAll('h1, h2, h3, .st-title, .st-head b')].filter(vis).map(n => n.textContent.trim()).filter(Boolean),
        rows: [...sec.querySelectorAll('[data-device-row], .st-row')].filter(vis).map(n => n.textContent.replace(/\s+/g, ' ').trim()),
        buttons: [...sec.querySelectorAll('button, a')].filter(vis).map(b => b.textContent.trim()).filter(Boolean),
        text: sec.innerText.replace(/\s+/g, ' ').slice(0, 900),
      };
    });
    const until = async (fn, what, ms = 20000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { try { v = await state(); if (fn(v)) return v; } catch (_) {} await nap(300); } await shot('fail-' + what.replace(/\W+/g, '-')); throw new Error('timed out: ' + what + ' ' + JSON.stringify(v)); };
    let v = await until(v => /anas-pixel/.test(v.text), 'the paired phones listed');
    await nap(500); await shot('1-page');
    entry.page = v;
    if (!on) {
      assert.ok(v.title.some(t => t === 'Phones & devices'), 'switch off: still Phones & devices ' + JSON.stringify(v.title));
      assert.ok(!v.buttons.includes('Unpair') && !v.buttons.some(b => /Pair another phone/.test(b)), 'switch off: no Unpair, no Pair another phone');
      assert.ok(/Remove a device/.test(v.text), 'switch off: the old Remove a device row');
      return entry;
    }
    assert.ok(v.title.some(t => t === 'Devices'), 'the page is called Devices ' + JSON.stringify(v.title));
    assert.ok(/anas-pixel.*Online now/.test(v.text), 'the online phone says Online now: ' + v.text);
    assert.ok(/old-iphone.*Last seen 3 hours ago/.test(v.text), 'the offline phone says Last seen 3 hours ago: ' + v.text);
    assert.equal(v.buttons.filter(b => b === 'Unpair').length, 2, 'Unpair on each phone row');
    assert.ok(v.buttons.some(b => /Pair another phone/.test(b)), 'Pair another phone');
    // Unpair: a confirm sheet naming the phone, which leads to that phone on the owner's Tailscale account.
    await page.locator('[data-st="device-unpair"][data-device="old-iphone"]').click();
    const sheet = page.locator('.st-confirm[aria-labelledby="device-unpair-title"]');
    await sheet.waitFor({ timeout: 5000 });
    const sheetText = (await sheet.innerText()).replace(/\s+/g, ' ');
    assert.ok(/Unpair old-iphone\?/.test(sheetText), sheetText);
    const href = await sheet.locator('a[data-st="device-unpair-go"]').getAttribute('href');
    assert.equal(href, 'https://login.tailscale.com/admin/machines?q=old-iphone');
    entry.unpair = { sheetText, href };
    await nap(300); await shot('2-unpair');
    await sheet.locator('[data-st="device-unpair-cancel"]').click();
    await page.locator('.st-confirm[aria-labelledby="device-unpair-title"]').waitFor({ state: 'detached', timeout: 5000 });
    // The phone is removed in Tailscale: the list keeps checking and drops it on its own.
    phonesNow = PHONES.filter(p => p.name !== 'old-iphone');
    v = await until(v => /anas-pixel/.test(v.text) && !/old-iphone/.test(v.text), 'a phone removed in Tailscale leaves the list', 30000);
    phonesNow = PHONES;
    v = await until(v => /old-iphone/.test(v.text), 'the phone is back in the list', 30000);
    // Pair another phone.
    await page.locator('[data-st="device-pair"]').click();
    if (desktop) {
      const frame = page.frameLocator('iframe[data-own-app="wizard-phone-steps"]');
      await frame.locator('[data-pc-flow] .pc-qr[data-qr^="wizard://connect?origin="]').first().waitFor({ timeout: 20000 });
      await page.waitForFunction(() => { const f = document.querySelector('iframe[data-own-app="wizard-phone-steps"]'); const b = f?.contentDocument?.querySelector('[data-pc-flow] .pc-qr[data-qr^="wizard://"]'); return !!b && b.dataset.drawn === b.dataset.qr; }, null, { timeout: 15000 });
      entry.pane = await frame.locator('body').evaluate(() => ({ url: location.pathname + location.search, text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300) }));
      assert.match(entry.pane.url, /\/phone\/\?another=1$/);
      assert.ok(/Connect another device/.test(entry.pane.text), entry.pane.text);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('.st-inner')].some(n => n.getClientRects().length > 0)), false, 'Settings closed once the pane is beside the chat');
      // Done in the pane, then Pair another phone again: the open pane starts over on the connect code.
      await frame.locator('[data-pc="flow-done"]').click();
      await frame.locator('[data-pc-flow]').waitFor({ state: 'detached', timeout: 5000 });
      await page.evaluate(() => window.__wux.openSettings('phones'));
      await page.locator('[data-st="device-pair"]').filter({ visible: true }).click();
      await page.waitForFunction(() => { const f = document.querySelector('iframe[data-own-app="wizard-phone-steps"]'); const b = f?.contentDocument?.querySelector('[data-pc-flow] .pc-qr[data-qr^="wizard://"]'); return !!b && b.dataset.drawn === b.dataset.qr; }, null, { timeout: 20000 });
      entry.again = true;
    } else {
      v = await until(v => /Connect another device/.test(v.text) && /Connect your other device to Wizard/.test(v.text), 'the connect-another steps in place');
      entry.pane = { text: v.text.slice(0, 300) };
    }
    await nap(600); await shot('3-pair-another');
    return entry;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  let failed = 0; const report = [];
  for (const c of CASES) {
    try { const e = await runCase(browser, c); report.push(e); console.log('PASS', c, JSON.stringify({ errors: e.errors, shots: e.shots.map(s => path.basename(s)) })); }
    catch (e) { failed++; console.log('FAIL', c, e.message.slice(0, 1500)); }
  }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
