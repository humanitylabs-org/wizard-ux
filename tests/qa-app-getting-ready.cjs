'use strict';
// An app that can't open says why and offers the one fix (wizard-ux#3467), end to end in a real browser on the real
// desktop shell: the chat onboarding's "Open the Importer" on a fake box. Cases (QA_CASES=a,b):
//   refused      the Importer answers 403 at the box's own address, Tailscale off: "Connect Tailscale first", its
//                button opens Settings › Devices, whose sign-in opens Tailscale's page; signed in and back at the
//                window, it offers the Wizard's own address, also when Phone Setup stops answering after that
//   no-setup     the same, and the box can't start Tailscale from here (Phone Setup refused too): what to do, in words
//   recovers     a refusal that ends: the window turns into the Importer by itself
//   slow         503 for good: after a while it says so, with Try again; then the app answers and it opens
//   missing      not installed: "Install the Importer", which installs it and opens it
//   missing-off  not installed and the App Store can't be reached: the tap leads to "Connect Tailscale first"
//   missing-refused  the install itself is refused: the same, and after a failed start of Tailscale it still is;
//   missing-down     the App Store is down, in its own words; then the app is there and refuses: the refusal shows
//   mid, narrow  refused, in a small and a phone-size desktop window; phone: refused, in the phone shell; phone-missing
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-app-getting-ready.cjs (~4 min; slow is 2)
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { MODEL_OPTIONS } = require('../tools/qa-desktop-frame-fixture.cjs');
const origin = 'http://127.0.0.1:8796', prefix = '/wizard-os-home/', own = 'https://wizard-5.example.ts' + '.net', signin = 'https://login.tailscale.com/a/qa3467';
const web = process.env.QA_WEB || path.join(__dirname, '..', 'web'), out = process.env.QA_OUT || path.join(__dirname, '..', 'getting-ready-evidence');
const CASES = (process.env.QA_CASES || 'refused,no-setup,recovers,missing,missing-off,missing-refused,missing-down,mid,narrow,phone,phone-missing,slow').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MEET = `wizard_${now - 120e3}_aaaaaaaaaaaa`;
const IMPORTER = { id: 'importer', name: 'Importer', source: 'apps.json', url: '/importer/' };
const LISTED = { id: 'importer', name: 'Importer', version: '0.1.22', source: 'standard', repo: 'humanitylabs-org/wizard-importer', commit: 'a'.repeat(40) };

async function runCase(browser, name) {
  const phone = name.startsWith('phone'), missing = name.includes('missing');
  const box = { page: name === 'slow' ? 503 : missing ? 200 : 403, phone: 'off', installed: !missing, installAt: 0, opened: [], probes: 0,
    prefs: { migrations: { 'launcher-seed-v1': true }, launcher: {}, chatOnboarding: { chat: MEET, startedAt: iso(now - 60e3), host: 'mac', at: 'importer', paused: false, steps: {}, log: ['bot:welcome:' + (now - 50e3).toString(36), 'bot:importer:' + (now - 40e3).toString(36)] } } };
  const context = await browser.newContext({ viewport: name === 'narrow' || phone ? { width: 390, height: 844 } : name === 'mid' ? { width: 900, height: 800 } : { width: 1440, height: 900 }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const errors = [];
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.route('**/*', r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method(), json = (j, status = 200) => r.fulfill({ status, json: j });
      if (u.origin !== origin) { if (q.isNavigationRequest()) box.opened.push(u); return r.fulfill({ contentType: 'text/html', body: '<h1>Tailscale</h1>' }); }
      if (p === '/wizard/v1/ui-preferences') { if (method !== 'GET') Object.assign(box.prefs, q.postDataJSON() || {}); return json(box.prefs); }
      if (p === '/wizard/v1/ui-preferences/seed') return json({ seeded: false, preferences: box.prefs });
      if (p.startsWith('/wizard/v1/setup/phone')) {
        if (name === 'no-setup') return json({ error: 'owner_required' }, 403);
        if (box.lost) return json({ error: 'down' }, 502);
        if (p.endsWith('/start')) { if (name === 'missing-refused') box.phoneError = 'helper_error'; else box.phone = 'signin'; }
        return json({ step: box.phone, error: box.phoneError || null, this_device: 'wizard-5', phones: [], ...(box.phone === 'signin' ? { auth_url: signin } : {}), ...(box.phone === 'serving' ? { wizard_url: own } : {}) });
      }
      if (p === prefix + 'store-data/wizard/v1/index/search') return name === 'missing-off' || name === 'missing-down' ? json({ error: 'no' }, name === 'missing-off' ? 404 : 502) : json({ apps: [LISTED], next_offset: null });
      if (p === prefix + 'store-install/importer') {
        const selection = { source: LISTED.source, repo: LISTED.repo, commit: LISTED.commit, operation: 'install' };
        if (method === 'POST' && name === 'missing-refused') return json({ error: 'store installs need Tailscale (no owner login known)' }, 403);
        if (method === 'POST') { assert.deepEqual(q.postDataJSON(), selection); box.installAt = Date.now(); return json({ state: 'installing', selection }, 202); }
        if (!box.installAt) return json({ error: 'no job' }, 404);
        box.installed = Date.now() - box.installAt > 4000;
        return json({ state: box.installed ? 'installed' : 'installing', selection });
      }
      if (p.startsWith('/importer/')) {
        box.probes++;
        if (!box.installed) return r.fulfill({ status: 404, body: 'Not found' });
        if (box.page !== 200) return r.fulfill({ status: box.page, contentType: 'text/plain', body: 'This app opens here only on the box\'s own Wizard address.' });
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Importer</title><h1 id="imp">Importer</h1>' });
      }
      if (p.startsWith(prefix)) {
        const rel = decodeURIComponent(p.slice(prefix.length)) || 'desktop.html', abs = path.join(web, rel);
        if (!abs.startsWith(web) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: '' });
        if (!abs.endsWith('.html')) return r.fulfill({ path: abs });
        // The browser boundary on, as on a real box: app windows are opaque sandboxes (packaging/entrypoint.sh).
        const top = q.isNavigationRequest() && !q.frame().parentFrame();
        return r.fulfill({ contentType: 'text/html', body: fs.readFileSync(abs, 'utf8').replace('<meta name="wizard-shell-token" content="off">', `<meta name="wizard-shell-token" content="${top ? 'a'.repeat(64) : ''}">`) });
      }
      const settings = { agent: { name: 'Merlin' }, owner: { name: 'Ana' } };
      const meet = { id: MEET, title: 'Meet Wizard', runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(now), started_at: now / 1000 - 120, last_active: now / 1000 - 60, message_count: 0, wizard_pending_first_send: true };
      if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
      if (p === '/wizard/v1/settings') return json({ settings });
      if (p === '/wizard/v1/apps') return json({ apps: box.installed ? [IMPORTER] : [] });
      if (p === '/wizard/v1/setup') return json({ first_run: true, seen: false });
      if (p === '/wizard/hermes/api/model/options') return json(MODEL_OPTIONS);
      if (p === '/wizard/thread-seen') return json({ state: { initializedAt: 1, threads: {} } });
      if (p === '/wizard/hermes/api/sessions') return json({ data: [meet], has_more: false });
      if (p.endsWith('/messages')) return json({ messages: [] });
      if (p.startsWith('/wizard/hermes/api/sessions/')) return json({ session: meet });
      return json({});
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html') + '?session=' + MEET);
    const open = page.locator('[data-cob-open="importer"]').filter({ visible: true }).last();
    await open.waitFor({ timeout: 40000 });
    await open.click();
    const pane = page.frameLocator('iframe[data-own-app="importer"], iframe[src*="app-getting-ready"]');
    const shot = n => page.screenshot({ path: path.join(out, `${name}-${n}.png`) });
    const says = async (re, what, ms = 20000) => {
      const end = Date.now() + ms; let t = '';
      while (Date.now() < end) { t = await pane.locator('body').innerText({ timeout: 3000 }).catch(() => ''); if (re.test(t)) return t; await nap(300); }
      await shot('failed'); throw new Error(`${what}: the window says ${JSON.stringify(t)}`);
    };
    // Back leaves Settings, as the owner does; the app's window is still there.
    const settings = page.locator('#dsettings, #settings.open').filter({ visible: true });
    const leaveSettings = async () => { for (let i = 0; i < 4 && await settings.count(); i++) { if (phone) await page.evaluate(() => history.back()); else await page.keyboard.press('Escape'); await nap(700); } assert.equal(await settings.count(), 0, 'Settings closed'); };
    const button = () => pane.getByRole('button');
    const gone = async () => assert.equal(await pane.locator('.spin').filter({ visible: true }).count(), 0, 'no spinner beside a reason');

    if (['refused', 'mid', 'narrow', 'phone'].includes(name)) {
      await says(/Connect Tailscale first/, 'the reason'); await gone(); await nap(600); await shot('1-reason');
      assert.equal(await button().innerText(), 'Connect Tailscale');
      await button().click();
      await page.locator('[data-phone-connect] [data-pc="start"]').filter({ visible: true }).click({ timeout: 10000 });
      const end = Date.now() + 8000; while (!box.opened.length && Date.now() < end) await nap(200);
      assert.deepEqual(box.opened.map(u => u.href), [signin], 'Tailscale\'s sign-in page opened once'); await shot('2-settings-signin');
      box.phone = 'serving';
      await leaveSettings();
      await says(/Tailscale is connected/, 'signed in'); await gone(); await shot('3-connected');
      box.lost = true; await nap(12000);
      assert.match(await says(/./, 'still there'), /Tailscale is connected/, 'a lost check keeps the last answer');
      await button().click(); await nap(1500);
      assert.equal(box.opened.at(-1).origin, own, 'the Wizard\'s own address opened');
    } else if (name === 'no-setup') {
      const t = await says(/Connect Tailscale first/, 'the reason'); await gone(); await shot('1-reason');
      assert.match(t, /sudo tailscale up/);
      box.page = 200; await button().click(); await says(/^Importer$/, 'Try again opens it');
    } else if (name === 'recovers') {
      await says(/Connect Tailscale first/, 'the reason');
      box.page = 200; await says(/^Importer$/, 'the app opens by itself');
    } else if (name === 'missing' || name === 'phone-missing') {
      await says(/isn’t installed/, 'the reason'); await gone(); await shot('1-reason');
      assert.equal(await button().innerText(), 'Install the Importer');
      await button().click(); await says(/Installing/, 'installing'); await shot('2-installing');
      await says(/^Importer$/, 'the installed app opens', 40000);
    } else if (name === 'missing-down') {
      await says(/isn’t installed/, 'the reason'); await button().click();
      const t = await says(/Couldn’t install the Importer/, 'an outage is not a refusal');
      assert.match(t, /unavailable right now/); assert.doesNotMatch(t, /Tailscale/);
      box.installed = true; box.page = 403; await says(/Connect Tailscale first/, 'installed after all, and refused: the refusal, not the old error');
    } else if (name === 'missing-off' || name === 'missing-refused') {
      await says(/isn’t installed/, 'the reason'); await button().click();
      await says(/Connect Tailscale first/, 'the Store needs Tailscale'); await shot('1-store-needs-tailscale');
      assert.equal(await button().innerText(), 'Connect Tailscale'); await button().click();
      const start = page.locator('[data-phone-connect] [data-pc="start"]').filter({ visible: true }); await start.click({ timeout: 10000 });
      if (name === 'missing-refused') {
        await page.getByText('Wizard couldn’t reach its private-network helper.').filter({ visible: true }).first().waitFor({ timeout: 10000 });
        await leaveSettings(); await nap(3000); assert.equal(await button().innerText(), 'Connect Tailscale', 'the way out stays Tailscale, never the refused install again');
      }
    } else if (name === 'slow') {
      await says(/getting ready/, 'still waiting at first');
      await says(/taking longer/, 'a reason after a while', 110000); await gone(); await shot('1-slow');
      assert.equal(await button().innerText(), 'Try again');
      box.page = 200; await button().click(); await says(/^Importer$/, 'Try again opens it');
    }
    assert.deepEqual(errors, [], 'no page errors');
    console.log('ok ' + name + ' (' + box.probes + ' reads of the app\'s page)');
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}), args: ['--no-sandbox'] });
  let failed = 0;
  for (const c of CASES) await runCase(browser, c).catch(e => { failed++; console.log('not ok ' + c + ': ' + e.message); });
  await browser.close(); process.exit(failed ? 1 : 0);
})();
