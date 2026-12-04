'use strict';
// An opened help stays open while Settings › Unsent & retained redraws (wizard-ux issue 2462), real browser, phone
// 412x915, Nebula. Disposable synthetic transport: the box never answers a new chat. Two messages fail, Retry all is
// tapped, "About retained messages" is opened, and the list keeps redrawing as the messages move between states. The
// help must still be open (and the page must really have redrawn) 6 s later.
// QA_EXPECT=broken checks the old behaviour (the help snaps shut).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://unsent-help.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'unsent-help-open-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const report = { origin, web, broken, steps: {} };
(async () => {
  const browser = await chromium.launch();
  const errors = [], refused = [];
  try {
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => {
      if (window !== top) return;
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
    });
    const prefs = { migrations: { 'launcher-seed-v1': true } };
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { refused.push({ method, url: q.url() }); return r.abort(); }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
        // The box takes the new chat but never answers (the stuck "awaiting receipt" of the report).
        if (method === 'POST' && p === '/wizard/hermes/api/sessions') return; // left hanging on purpose
        return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
    await page.evaluate(async () => {
      const O = window.__wos.outbox;
      for (const t of ['Book the dentist for Tuesday', 'What did the philosopher say about time?']) {
        const it = await O.enqueue({ kind: 'new', text: t, typed: t, source: 'orb' });
        await O.transition(it.id, 'failed', 'Synthetic refusal');
      }
    });
    await page.waitForFunction(() => window.__wos.outbox.unsent().filter(x => x.state === 'failed').length >= 2, null, { timeout: 15000 });
    const vis = sel => page.locator(sel).filter({ visible: true });
    await page.evaluate(() => window.__wos.openSettings('unsent'));
    await vis('[data-ubid]').first().waitFor({ timeout: 8000 });
    await nap(500);
    await vis('[data-ub-all="retry"]').first().click();
    await nap(300);
    const help = () => vis('details.st-info').filter({ hasText: 'About retained messages' }).first();
    await help().locator('summary').click();
    await nap(200);
    // Count list redraws: each one swaps the Unsent section's row elements for new ones.
    await page.evaluate(() => { window.__qaRow = document.querySelector('[data-settings-feature="unsent"] [data-ubid]'); window.__qaRedraws = 0;
      new MutationObserver(() => { const r = document.querySelector('[data-settings-feature="unsent"] [data-ubid]'); if (r !== window.__qaRow) { window.__qaRow = r; window.__qaRedraws++; } }).observe(document.body, { childList: true, subtree: true }); });
    const opened = await help().evaluate(d => d.open);
    // Keep the list moving the way retries do (failed -> sending -> failed), and give the timers time to repaint.
    for (let i = 0; i < 4; i++) {
      await page.evaluate(async () => { const O = window.__wos.outbox; for (const it of O.unsent()) await O.transition(it.id, 'failed', 'Synthetic refusal ' + Date.now()); });
      await nap(1500);
    }
    const s = report.steps.help = { opened, redraws: await page.evaluate(() => window.__qaRedraws), openAfter: await help().evaluate(d => d.open).catch(() => null), states: await page.evaluate(() => window.__wos.outbox.unsent().map(x => x.state)) };
    await page.screenshot({ path: path.join(out, `help-${broken ? 'before' : 'after'}.png`) });
    assert.equal(s.opened, true, 'the help opens when tapped');
    assert.ok(s.redraws >= 1, 'the list redrew while the help was open');
    if (broken) assert.equal(s.openAfter, false, 'before: the help snapped shut');
    else assert.equal(s.openAfter, true, 'the help is still open after the redraws');
    // Closing it by hand still works, and stays closed across a redraw.
    if (!broken) {
      await help().locator('summary').click(); await nap(200);
      await page.evaluate(async () => { const O = window.__wos.outbox; for (const it of O.unsent()) await O.transition(it.id, 'failed', 'Synthetic refusal again'); });
      await nap(1500);
      s.closedAfter = await help().evaluate(d => d.open);
      assert.equal(s.closedAfter, false, 'a help closed by hand stays closed');
    }
    assert.deepEqual(errors, []); assert.deepEqual(refused, []);
    report.pass = true;
  } catch (e) { report.failure = String(e.stack || e); } finally { await browser.close(); }
  report.errors = errors;
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ pass: !!report.pass, steps: report.steps, failure: report.failure && report.failure.split('\n').slice(0, 4).join(' | ') }, null, 1));
  if (!report.pass) process.exitCode = 1;
})();
