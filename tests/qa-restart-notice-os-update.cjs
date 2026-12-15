'use strict';
// humanitylabs-org/wizard-ux#2956 in a real browser (switch wizard/restart-notice on): the pill during a WizardOS
// update keeps its clock across page reloads. Phone 412x915, Nebula. A stand-in box: /wizard/health answers at once
// with no restart notice (the agent stays up through the update, as on oscar-main) and the App Manager's
// store-install/_updates says installing, a little later than the health read (the order that reset the clock).
//   1. the pill says WizardOS is updating, about 6 min, and counts from the update's own start (App Manager
//      `started_at`, epoch seconds); QA_STARTED=none leaves it out (an older App Manager): it counts from when this
//      device first saw the update;
//   2. the page is reloaded twice: the clock never goes back to 0:00 and never says "Back after a restart";
//   3. the pill stays on screen the whole time (it replayed its fade-in on every clock tick);
//   4. the update ends: one "WizardOS updated" line.
// QA_EXPECT=broken flips the asserts for main before the fix. Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://os-update-clock.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'restart-notice-os-update-evidence');
const broken = process.env.QA_EXPECT === 'broken', withStart = process.env.QA_STARTED !== 'none';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const startedAt = Math.floor(Date.now() / 1000) - 95; // the install began 95 s before the page opened
let installing = true;
const clockOf = s => { const m = /(\d+):(\d\d)\s*$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };

(async () => {
  const browser = await chromium.launch(), report = { started_at: withStart ? startedAt : null, samples: [] };
  try {
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
    const errors = [];
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => {
      if (window !== top || sessionStorage.getItem('qa.seeded')) return;
      sessionStorage.setItem('qa.seeded', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/restart-notice': true } }) })) localStorage.setItem(k, v);
    });
    const prefs = { migrations: { 'launcher-seed-v1': true } };
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
      if (u.origin !== origin) return r.abort();
      if (p === prefix + 'store-install/_updates') {
        await nap(2500); // the App Manager answers after the Agent Service's health read
        const d = { mode: 'auto', chosen: true, channel: 'latest', installed: '0.3.835', latest: '0.3.836', update_available: !installing, unpinned: false, checked: true, installing, quick: false };
        if (withStart) d.started_at = installing ? startedAt : null;
        return r.fulfill({ json: d }).catch(() => {});
      }
      if (p.startsWith(prefix)) {
        if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
        const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
      }
      if (p === '/wizard/health') return r.fulfill({ json: { ok: true, status: 'ok' } });
      if (p.startsWith('/troubleshoot/')) return r.fulfill({ json: { overall: 'ok', checks: [] } });
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
      if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    const pill = async () => (await page.locator('#wxBanners').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    const opened = Date.now();
    const boot = async () => {
      await page.waitForFunction(() => (window.__wos || window.__wux) && window.WizCore?.status, null, { timeout: 20000 });
      await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    };
    // Watch the pill every 200 ms from the first frame after a load, so a one-poll reset or a stray line is caught.
    const watch = async (label, ms) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const t = await pill();
        // Shown for real: on screen, not hidden or faded out.
        const shown = await page.evaluate(() => { const b = document.querySelector('#wxBanners .wx-banner'); if (!b) return false; const r = b.getBoundingClientRect(), cs = getComputedStyle(b), box = getComputedStyle(document.getElementById('wxBanners')); return r.height > 0 && r.bottom > 0 && cs.visibility !== 'hidden' && +cs.opacity > 0.5 && box.display !== 'none' && +box.opacity > 0.5; }).catch(() => false);
        report.samples.push({ label, at: Math.round((Date.now() - opened) / 1000), text: t, shown });
        await nap(200);
      }
    };
    await page.goto(origin + prefix + 'index.html?phone');
    await boot();
    await page.waitForFunction(() => /\d:\d\d/.test(document.getElementById('wxBanners')?.innerText || ''), null, { timeout: 20000 });
    await nap(6000);
    report.first = await pill();
    report.samples.push({ label: 'first', at: Math.round((Date.now() - opened) / 1000), text: report.first });
    await page.screenshot({ path: path.join(out, 'updating.png') });
    for (const n of [1, 2]) {
      await page.reload();
      await boot();
      await watch('reload' + n, 6000);
      report['reload' + n] = await pill();
    }
    await page.screenshot({ path: path.join(out, 'after-reload.png') });
    installing = false;
    await page.evaluate(() => window.WosUpdates.load(true));
    await page.waitForFunction(() => !/\d:\d\d/.test(document.getElementById('wxBanners')?.innerText || ''), null, { timeout: 20000 });
    // The end line goes in the open chat or above the voice dock (WizReach.noteBack), else in the top pill.
    await page.waitForFunction(() => /WizardOS updated|Back after a restart/.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
    report.finished = ((await page.locator('body').innerText()).match(/(WizardOS updated|Back after a restart)[^\n]*/) || [''])[0];
    await page.screenshot({ path: path.join(out, 'finished.png') });
    report.errors = errors;
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ first: report.first, reload1: report.reload1, reload2: report.reload2, finished: report.finished }, null, 1));

    const after = report.samples.map(s => ({ ...s, clock: clockOf(s.text) })).filter(s => s.clock !== null);
    // A reset: the clock shows less than it already showed (more than a second's rounding back).
    let most = -1; const resets = after.filter(s => { const back = s.clock < most - 1; most = Math.max(most, s.clock); return back; });
    const stray = report.samples.filter(s => /Back after a restart/.test(s.text));
    if (broken) {
      assert.ok(resets.length || stray.length, 'main before the fix: a reload restarts the clock');
      console.log(`broken as expected: ${resets.length} samples went back after a reload, ${stray.length} stray back lines`);
      return;
    }
    assert.deepEqual(resets, [], 'no reload brings the clock back to 0:00');
    assert.deepEqual(stray, [], 'no "Back after a restart" while the update still runs');
    // The pill stays on screen while its clock ticks (it used to replay its fade-in every second).
    assert.deepEqual(report.samples.filter(s => s.text && s.shown === false), [], 'the pill never blinks out');
    assert.match(report.first, /^WizardOS is updating/);
    assert.match(report.first, /Usually done in about 6 min/);
    const c1 = clockOf(report.first), c2 = clockOf(report.reload2);
    if (withStart) assert.ok(c1 >= 95 + 6 && c1 < 95 + 40, `counts from the App Manager's started_at (${report.first})`);
    assert.ok(c2 > c1 + 10, `still counting after two reloads (${report.first} → ${report.reload2})`);
    assert.match(report.finished, /WizardOS updated \(\d+ min\)/);
    assert.deepEqual(errors, []);
    console.log('ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
