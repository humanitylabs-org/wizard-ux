'use strict';
// Retry all in Unsent & retained (wizard-ux issue 2436) in a real browser, phone 412x915, Nebula. Disposable synthetic
// transport: the box never answers a new chat, so two typed messages stay "sending" / "queued". Retry all must not be
// offered for them (it would answer "Nothing eligible to retry"), in Settings › Unsent & retained and in the Inbox's
// Unsent header (the phone's Inbox sheet now opens Chats, so only Settings is reachable here), and each row must say why. Then one item fails: Retry all shows and really retries it.
// QA_EXPECT=broken checks the old behaviour (the button shows and answers "Nothing eligible").
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://unsent-retry.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'unsent-retry-all-evidence');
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
      for (const t of ['Book the dentist for Tuesday', 'What did the philosopher say about time?']) await O.enqueue({ kind: 'new', text: t, typed: t, source: 'orb' });
    });
    await page.waitForFunction(() => { const u = window.__wos.outbox.unsent(); return u.length === 2 && u.some(x => x.state === 'sending'); }, null, { timeout: 15000 });
    const vis = sel => page.locator(sel).filter({ visible: true });
    const toastText = async () => { await nap(250); return (await page.locator('#toast').innerText()).trim(); };
    async function look(where, stem) {
      if (where === 'settings') await page.evaluate(() => window.__wos.openSettings('unsent'));
      else await page.evaluate(() => { window.__wos.closeSheets(true); window.__wos.openSheet('inbox'); });
      await nap(700);
      const rows = vis('[data-ubid]');
      await rows.first().waitFor({ timeout: 8000 });
      const s = { states: await page.evaluate(() => window.__wos.outbox.unsent().map(x => x.state)), rows: (await rows.allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim()), retryAll: await vis('[data-ub-all="retry"]').count() };
      await page.screenshot({ path: path.join(out, `${stem}-${broken ? 'before' : 'after'}.png`) });
      if (s.retryAll) { await vis('[data-ub-all="retry"]').first().click(); s.toast = await toastText(); }
      return s;
    }
    // 1. Two items already sending / in line: nothing for Retry all to do.
    report.steps.settingsSending = await look('settings', 'settings-sending');
    const busy = [report.steps.settingsSending];
    if (broken) {
      for (const s of busy) { assert.equal(s.retryAll, 1, 'before: Retry all is offered'); assert.match(s.toast, /Nothing eligible/); }
    } else {
      for (const s of busy) {
        assert.equal(s.retryAll, 0, 'Retry all is not offered while nothing can be retried');
        for (const row of s.rows) assert.match(row, /Already sending|In line to send/, 'each row says why it is not retried: ' + row);
        assert.doesNotMatch(s.rows.join(' '), /Queued \/ sending/);
      }
      // 2. A third message fails: Retry all is offered and retries it, never "Nothing eligible".
      await page.evaluate(async () => {
        const O = window.__wos.outbox, it = await O.enqueue({ kind: 'new', text: 'Send the invoice', typed: 'Send the invoice', source: 'orb' });
        await O.transition(it.id, 'failed', 'Synthetic refusal');
      });
      for (const where of ['settings']) {
        await page.waitForFunction(() => window.__wos.outbox.unsent().some(x => x.state === 'failed'), null, { timeout: 8000 });
        const s = report.steps[where + 'Failed'] = await look(where, where + '-failed');
        assert.equal(s.retryAll, 1, where + ': Retry all is offered for the failed message');
        assert.match(s.toast, /Queued retry/, where + ': Retry all queues the failed message');
        assert.doesNotMatch(s.toast, /Nothing eligible/);
      }
    }
    assert.deepEqual(errors, []); assert.deepEqual(refused, []);
    report.pass = true;
  } catch (e) { report.failure = String(e.stack || e); } finally { await browser.close(); }
  report.errors = errors;
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ pass: !!report.pass, steps: report.steps, failure: report.failure && report.failure.split('\n').slice(0, 4).join(' | ') }, null, 1));
  if (!report.pass) process.exitCode = 1;
})();
