'use strict';
// Settings › Devices (wizard-ux #2825) in a real browser on the real shells, past onboarding, with a fake box
// whose Phone Setup has two paired phones (one online, one last seen 3 hours ago).
// Cases (QA_CASES=a,b): mac (ux#2979, ux#2980: a fresh Wizard for Mac before its Tailscale sign-in: the Agent Service
// answers 'unavailable', the Mac setup page behind /wizard/mac-setup/phone answers 'off'; the row says Not set up and the
// page is the onboarding's three steps: Sign in to Tailscale gives a login.tailscale.com link, then the companion app,
// then the pairing QR; leaving and coming back keeps one panel; a phone seen turns it into the phone list),
// mac-switch-off (the same Mac with wizard/devices-setup-steps off: today's page, row Off), phone-off (412 px, switch
// on, box answers off: today's page, the row says Not set up), nowhere (both answer unavailable/404:
// a plain note, no promised update), desktop (the page is "Devices": each phone with name and last seen, Unpair on each row,
// "Pair another phone" opens the web/phone/ pane beside the chat with the connect QR), phone (412 px: the same
// list; Pair another phone shows the same phone-connect's connect-another steps in place).
// Turn off (wizard-ux#3336): desktop-host, narrow-host (900 px), phone-host: the installer runs Tailscale (managed host),
// so the sheet leads to Tailscale's machines page, with no reset and no "Device access is off"; mac-host: the same when
// the answer is the Mac setup page's relay (no `managed` in it); setup-host: the Setup app's sheet; helper-off,
// phone-helper-off: a box with the helper still resets and says so.
// Usage: QA_PLAYWRIGHT=<module> [QA_CHROMIUM=/usr/bin/chromium] [QA_OUT=dir] [QA_WEB=web dir] node tests/qa-devices-page.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://devices-page.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'devices-page-evidence');
const CASES = (process.env.QA_CASES || 'mac,mac-switch-off,nowhere,desktop,phone,phone-off,desktop-host,narrow-host,phone-host,mac-host,setup-host,helper-off,phone-helper-off').split(',');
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
// The Mac setup page's own Phone Setup (relayed by the Mac window's door); null: no such door (404).
let mac = null, service = null, managed = false, resets = 0;
const view = () => ({ step: 'phone_seen', wizard_url: 'https://wizard-5.example.ts.net/', device_name: 'wizard-5.example.ts.net', phones: phonesNow,
  install_url: 'https://tailscale.com/download', error: null, ...(managed ? { managed: 'host' } : {}) });

async function runCase(browser, name) {
  const desktop = !name.startsWith('phone');   // mac and nowhere: a Wizard for Mac's desktop shell
  const entry = { name, errors: [], console: [], shots: [], outside: [] };
  phonesNow = PHONES; managed = /-host$/.test(name) && name !== 'mac-host'; resets = 0;
  // wizard/devices-setup-steps (issue 2980) on for these; mac-switch-off is the same Mac with it off (today's page).
  const steps = ['mac', 'phone-off'].includes(name);
  mac = ['mac', 'mac-switch-off'].includes(name) ? { step: 'off', this_device: 'wizard', phones: [], error: null }
    : name === 'mac-host' ? { step: 'phone_seen', this_device: 'wizard', address: 'wizard-5.example.ts.net', phones: PHONES, error: null } : null;
  service = ['mac', 'mac-switch-off', 'nowhere', 'mac-host'].includes(name) ? { step: 'unavailable', error: null, phones: [] } : name === 'phone-off' ? { step: 'off', error: null, phones: [] } : null;
  const context = await browser.newContext(desktop ? { viewport: name === 'narrow-host' ? { width: 900, height: 800 } : { width: 1440, height: 900 }, serviceWorkers: 'block' }
    : { viewport: { width: 412, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block',
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ desktop, steps }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': desktop ? 'desktop' : 'phone', 'wux.shell': desktop ? 'desktop' : 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true',
        'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.channel.v1': 'latest', 'wizard.phone-banner.dismissed': '1' })) localStorage.setItem(k, v);
      if (desktop) localStorage.setItem('wos.desktop-view.v1', 'ai-apps');
      if (steps) localStorage.setItem('wos.skin-tweaks.v1', JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/devices-setup-steps': true } }));
    }, { desktop, steps });
    const page = await context.newPage();
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.outside.push(u.href); return r.abort(); }
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/ui-preferences/seed') return r.fulfill({ json: { seeded: false, preferences: {} } });
      if (p === '/wizard/v1/setup/phone') return r.fulfill({ json: service || view() });
      if (p === '/wizard/v1/setup/phone/reset') { resets++; return r.fulfill({ json: managed ? { ...view(), step: 'serving' } : { ...view(), step: 'off', wizard_url: null, phones: [] } }); }
      if (p === '/wizard/mac-setup/phone' || p === '/wizard/mac-setup/phone/start') {
        if (!mac) return r.fulfill({ status: 404, json: { error: 'not_found' } });
        if (method === 'POST' && mac.step === 'off') mac = { ...mac, step: 'signin', signin_url: 'https://login.tailscale.com/a/qa2979', device: 'wizard' };
        return r.fulfill({ json: { ...mac } });
      }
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
    if (name === 'setup-host') {
      await page.goto(origin + prefix + 'setup/index.html');
      await page.locator('[data-act="open-phone"]').click();
      await page.locator('[data-act="menu"]').click();
      await page.locator('#menuOff').click();
      const sheet = page.locator('#sheet');
      await sheet.waitFor({ timeout: 5000 }); await nap(400); await shot('1-sheet');
      entry.sheet = (await sheet.innerText()).replace(/\s+/g, ' ');
      assert.match(entry.sheet, /Turn off device access This Wizard can’t turn off device access by itself\..*Open Tailscale Cancel/);
      const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 10000 }), sheet.locator('#sheetGo').click()]);
      assert.ok(tab); await sheet.waitFor({ state: 'hidden', timeout: 5000 }); await nap(500);
      assert.ok(entry.outside.some(u => u === 'https://login.tailscale.com/admin/machines'), JSON.stringify(entry.outside));
      assert.equal(resets, 0); assert.ok(!/Disconnected/.test(await page.locator('body').innerText()));
      return entry;
    }
    await page.goto(origin + prefix + (desktop ? '?session=' + SESSION : ''));
    await page.waitForFunction(d => (d ? !!window.__wux : !!window.__wos) && !!window.WosSettings && !!window.WosExperience?.state && !window.WosExperience.state.busy, desktop, { timeout: 30000 });
    await page.evaluate(() => (window.__wux?.openSettings || window.__wos?.openSettings)('phones'));
    const state = () => page.evaluate(() => {
      const vis = n => !!n && n.getClientRects().length > 0;
      const sec = [...document.querySelectorAll('[data-st-page="phones"], .st-sec, section')].find(s => vis(s) && /Device access|Your phones|Pair another phone|Phone access isn’t set up yet/.test(s.textContent)) || document.body;
      return {
        title: [...document.querySelectorAll('h1, h2, h3, .st-title, .st-head b')].filter(vis).map(n => n.textContent.trim()).filter(Boolean),
        rows: [...sec.querySelectorAll('[data-device-row], .st-row')].filter(vis).map(n => n.textContent.replace(/\s+/g, ' ').trim()),
        buttons: [...sec.querySelectorAll('button, a')].filter(vis).map(b => b.textContent.trim()).filter(Boolean),
        text: sec.innerText.replace(/\s+/g, ' ').slice(0, 900),
        // The Settings list's Devices row value and the three-step panels inside Settings (issue 2980).
        row: (document.querySelector('[data-st-subtitle="phones"]')?.textContent || '').trim(),
        panels: document.querySelectorAll('.st-inner .pb-inline').length,
        page: (document.querySelector('.st-inner [data-settings-feature="phones"]')?.innerText || '').replace(/\s+/g, ' ').slice(0, 900),
      };
    });
    const until = async (fn, what, ms = 20000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { try { v = await state(); if (await fn(v)) return v; } catch (_) {} await nap(300); } await shot('fail-' + what.replace(/\W+/g, '-')); throw new Error('timed out: ' + what + ' ' + JSON.stringify(v)); };
    if (/-host$|helper-off$/.test(name)) {
      const host = name.endsWith('-host');
      const row = page.locator('[data-st="phones-off"]').filter({ visible: true });
      await row.waitFor({ timeout: 20000 }); await nap(1000); await row.evaluate(n => n.scrollIntoView({ block: 'center' })); await nap(300); await shot('1-row');
      entry.row = (await row.innerText()).replace(/\s+/g, ' ');
      assert.ok(entry.row.includes(host ? 'Remove devices in Tailscale. Your chats stay here.' : 'Disconnects this Wizard from Tailscale. Your chats stay here.'), entry.row);
      const sheet = page.locator('.st-confirm[aria-labelledby="phones-off-title"]').filter({ visible: true });
      const said = () => page.evaluate(() => /Device access is off/.test(document.body.innerText));
      await row.click(); await sheet.waitFor({ timeout: 5000 }); await nap(300); await shot('2-sheet');
      entry.sheet = (await sheet.innerText()).replace(/\s+/g, ' ').trim();
      await sheet.locator('[data-st="phones-off-cancel"]').click(); await sheet.waitFor({ state: 'detached', timeout: 5000 });
      assert.equal(resets, 0, 'Cancel changes nothing');
      await row.click(); await sheet.waitFor({ timeout: 5000 });
      if (host) {
        assert.equal(entry.sheet, 'Turn off device access This Wizard can’t turn off device access by itself. Your devices reach it through your Tailscale account: remove the ones that should lose access in Tailscale. Your chats stay here. Cancel Open Tailscale');
        const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 10000 }), sheet.getByText('Open Tailscale').click()]);
        assert.ok(tab, 'a new tab');
        await sheet.waitFor({ state: 'detached', timeout: 5000 });
        for (let i = 0; i < 10; i++) { assert.equal(await said(), false, 'no claim that access is off'); await nap(150); }
        assert.ok(entry.outside.some(u => u === 'https://login.tailscale.com/admin/machines'), JSON.stringify(entry.outside));
        assert.equal(resets, 0, 'no reset');
      } else {
        assert.equal(entry.sheet, 'Turn off device access? Every device loses access to this Wizard until you connect one again. Your chats stay here. Cancel Turn off');
        await sheet.locator('[data-st="phones-off-confirm"]').click();
        const end = Date.now() + 5000; while (!(await said()) && Date.now() < end) await nap(50);
        assert.equal(await said(), true, 'the toast'); assert.equal(resets, 1);
        await shot('3-off');
      }
      return entry;
    }
    if (name === 'nowhere') {
      const v = await until(v => /can’t be set up/.test(v.text), 'the unavailable note');
      await nap(300); await shot('1-unavailable');
      entry.page = v;
      assert.ok(/Phone access can’t be set up on this Wizard\./.test(v.text), v.text);
      const pageText = v.text.slice(v.text.lastIndexOf('Device access'));   // the page, not the Settings list beside it
      assert.ok(!/update|nothing you need to do/i.test(pageText), 'no promised update: ' + pageText);
      return entry;
    }
    if (name === 'mac') {
      // Not set up (issue 2980): the row says Not set up; the page is the onboarding's three steps, no Connect a device.
      let v = await until(v => v.buttons.includes('Sign in to Tailscale') && v.panels === 1 && v.row === 'Not set up', 'Not set up: the three steps with Sign in to Tailscale');
      await nap(300); await shot('1-sign-in');
      entry.page = v;
      assert.ok(/^Phone access isn’t set up yet\./.test(v.page), 'the line first: ' + v.page);
      for (const t of ['Sign in to Tailscale', 'Get the companion app', 'Pair your phone']) assert.ok(v.page.includes(t), t + ': ' + v.page);
      assert.ok(!/Connect a device|update|isn’t available|can’t be set up|Your Wizard joins/i.test(v.page), 'no old off-state paragraph or button: ' + v.page);
      await page.locator('[data-settings-feature="phones"] [data-pc="start"]').filter({ visible: true }).click();
      v = await until(v => /login\.tailscale\.com\/a\/qa2979/.test(v.text + v.buttons.join(' ')) && v.row === 'Setting up', 'signin: the Tailscale sign-in link, row Setting up');
      assert.equal(v.panels, 1, 'one panel after the repaint');
      await nap(300); await shot('2-signin');
      // Its Sign in to Tailscale button opens the sign-in page.
      await page.locator('[data-pc="open"][data-kind="signin"]').filter({ visible: true }).click();
      const end = Date.now() + 10000;
      while (!entry.outside.some(u => u.startsWith('https://login.tailscale.com/a/qa2979')) && Date.now() < end) await nap(200);
      entry.signin = entry.outside.filter(u => /login\.tailscale\.com/.test(u));
      assert.ok(entry.signin.length, 'Sign in to Tailscale opens login.tailscale.com: ' + JSON.stringify(entry.outside));
      // Signed in: step 1 ticks, step 2 (the companion app) opens; I already have it leads to the pairing QR.
      mac = { ...mac, step: 'serving', signin_url: null, wizard_url: 'https://wizard-5.example.ts.net/', device_name: 'wizard-5.example.ts.net' };
      v = await until(async v => v.row === 'Setting up' && v.panels === 1 && await page.locator('[data-settings-feature="phones"] [data-pb="have-app"]').filter({ visible: true }).count() > 0, 'serving: step 2 open', 30000);
      await shot('3-app');
      await page.locator('[data-settings-feature="phones"] [data-pb="have-app"]').filter({ visible: true }).click();
      v = await until(async () => page.evaluate(() => [...document.querySelectorAll('[data-settings-feature="phones"] .pc-qr[data-qr^="wizard://connect?origin="]')].some(n => n.getClientRects().length > 0)), 'the pairing QR', 30000);
      await nap(800); await shot('4-qr');
      entry.qr = true;
      // Leaving and coming back: one panel, never two.
      await page.evaluate(() => window.__wux.openSettings('ai'));
      await until(v => v.panels === 0, 'steps unmounted on leaving the page');
      await page.evaluate(() => window.__wux.openSettings('phones'));
      v = await until(v => v.panels === 1 && /Pair your phone/.test(v.page), 'back on Devices: one panel');
      // A phone opened the Wizard: today's page (Your phones, Pair another phone, Turn off), steps unmounted.
      phonesNow = PHONES; mac = { ...mac, step: 'phone_seen', phones: PHONES };
      v = await until(v => /anas-pixel/.test(v.page) && v.panels === 0 && v.row === '2 devices', 'phone_seen: the phone list, row 2 devices', 30000);
      assert.ok(/Your phones/.test(v.page) && /Pair another phone/.test(v.page) && /Turn off device access/.test(v.page), v.page);
      assert.equal(v.buttons.filter(b => b === 'Unpair').length, 2, 'Unpair on each phone row');
      await nap(300); await shot('5-paired');
      // The onboarding's phone pane still opens and shows the steps.
      await page.evaluate(() => window.__wux.openSettings('ai'));
      const ok = await page.evaluate(() => window.WosChatOnboarding?.openPhonePane?.({}));
      if (ok !== undefined) {
        await page.waitForFunction(() => { const f = document.querySelector('iframe[data-own-app="wizard-phone-steps"]'); return !!f?.contentDocument?.querySelector('.pb-inline'); }, null, { timeout: 20000 });
        entry.pane = true;
      }
      return entry;
    }
    if (name === 'mac-switch-off') {
      // Switch off: exactly today's page (ux#2979): the row says Off, one Sign in to Tailscale, no steps.
      const v = await until(v => v.buttons.includes('Sign in to Tailscale') && v.row === 'Off', 'switch off: today\'s sign-in, row Off');
      await nap(300); await shot('1-off');
      entry.page = v;
      assert.equal(v.panels, 0, 'no steps with the switch off');
      assert.ok(/Your Wizard joins Tailscale/.test(v.page) && !/Phone access isn’t set up yet/.test(v.page), v.page);
      // Turned on while the page is open (Try new features, the Tracker's Try it): the row and page change at once.
      await page.evaluate(() => window.WosExperience.toggle('wizard/devices-setup-steps'));
      const on = await until(v => v.row === 'Not set up' && v.panels === 1 && /^Phone access isn’t set up yet\./.test(v.page), 'switched on live: the steps');
      await shot('2-on');
      await page.evaluate(() => window.WosExperience.toggle('wizard/devices-setup-steps'));
      await until(v => v.row === 'Off' && v.panels === 0 && v.buttons.includes('Sign in to Tailscale'), 'switched off live: today\'s page');
      entry.live = on.row;
      return entry;
    }
    if (name === 'phone-off') {
      // The phone shell keeps today's page (issue 2980): no steps, the row still says Not set up.
      const v = await until(v => v.row === 'Not set up' && /Device access/.test(v.page), 'phone shell: today\'s page, row Not set up');
      await nap(300); await shot('1-off');
      entry.page = v;
      assert.equal(v.panels, 0, 'no steps on the phone shell');
      return entry;
    }
    let v = await until(v => /anas-pixel/.test(v.text), 'the paired phones listed');
    await nap(500); await shot('1-page');
    entry.page = v;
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
