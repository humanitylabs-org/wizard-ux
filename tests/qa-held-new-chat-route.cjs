'use strict';
// A new chat sent while the box can't give its model list must still be sendable (wizard-ux issue 3281). A disposable
// synthetic box: GET model/options answers 503 (or it and the agent list never answer, QA_MODELS=hang) while the owner types a new chat on
// the phone (412x915) or desktop, then the box is back.
//   Fixed: the message waits ("Waiting for your Wizard · sends by itself"), a saved copy that an earlier version failed
//   with "No confirmed model route" is sent by one Retry in Unsent & recovered on the current default model, a Retry
//   while the list is still missing keeps it waiting, and a message nobody touches goes by itself. One run each.
//   QA_EXPECT=broken (QA_WEB=<main copy>/web) records main: every Retry fails with "No confirmed model route".
// Screens in QA_OUT: <shell>-<step>.png.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://held-new-chat.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'held-new-chat-evidence');
const broken = process.env.QA_EXPECT === 'broken', hang = process.env.QA_MODELS === 'hang', SHELLS = (process.env.QA_SHELLS || 'phone,desktop').split(',');
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const OPTIONS = { provider: 'openai-codex', model: 'gpt-6.1-sol', providers: [{ slug: 'openai-codex', name: 'ChatGPT', authenticated: true, models: ['gpt-6.3-astra', 'gpt-6.1-sol'] }] };
const TEXT = 'Benchmark this and recommend if we should switch', OLD_ERROR = 'No confirmed model route · choose a model before retrying';
const WAIT = /Waiting for your Wizard · sends by itself/;
const report = [];

async function setup(browser, phone, entry) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(phone => {
    if (window !== top) return;
    const shell = phone ? 'phone' : 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
  }, phone);
  const box = { up: false, runs: [], reads: 0 }, prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (p === '/wizard/hermes/v1/runs') { const body = q.postDataJSON(); box.runs.push({ ...body, key: q.headers()['idempotency-key'] }); return r.fulfill({ status: 202, json: { run_id: 'run-' + box.runs.length, status: 'queued' } }); }
      return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/hermes/api/model/options') {
      box.reads++;
      if (box.up) return r.fulfill({ json: OPTIONS });
      if (hang) return; // the Agent Service stall: no answer at all
      return r.fulfill({ status: 503, json: { error: 'models unavailable' } });
    }
    if (hang && !box.up && p === '/wizard/v1/agents') return; // the whole service hangs, its agent list too
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
    if (/^\/wizard\/hermes\/api\/sessions\/[^/]+/.test(p)) return r.fulfill({ status: 404, json: { error: 'missing' } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(800);
  return { context, page, box };
}
const vis = (page, sel) => page.locator(sel).filter({ visible: true }).first();
async function sendNew(page, phone, text) {
  if (phone) { await page.evaluate(() => { __wos.closeSheets(true); __wos.openSheet('inbox'); }); await nap(500); await vis(page, '.ch-fab').click(); }
  else await vis(page, '.aad-new').click();
  await nap(700);
  const ta = vis(page, '.ch-compose textarea'); await ta.waitFor({ timeout: 10000 });
  await ta.fill(text); await vis(page, '.ch-compose .ch-send').click();
}
const rows = page => page.evaluate(() => WosOutbox.unsent().map(x => ({ id: x.id, state: x.state, error: x.error || '', model: x.model, provider: x.provider, text: x.text })));
const until = async (fn, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('Timed out: ' + what); await nap(150); } };
async function openUnsent(page, phone) {
  await page.evaluate(phone => phone ? (__wos.closeSheets(true), __wos.openSettings('unsent')) : __wux.openSettings('unsent'), phone);
  await vis(page, '[data-ubid]').waitFor({ timeout: 8000 }); await nap(400);
}
const card = async page => (await vis(page, '[data-ubid]').innerText()).replace(/\s+/g, ' ').trim();
const settled = async page => (await rows(page)).every(x => ['failed', 'waiting'].includes(x.state));

(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', entry = { shell, hang, errors: [], steps: {} }; report.push(entry);
      const { context, page, box } = await setup(browser, phone, entry);
      const shot = name => page.screenshot({ path: path.join(out, `${shell}-${name}${broken ? '-before' : ''}.png`) });
      try {
        // 1. Sent during the stall: nothing reached the box, the words are kept.
        await sendNew(page, phone, TEXT);
        await until(async () => (await rows(page)).length === 1 && await settled(page), 40000, 'the send settles');
        entry.steps.sent = (await rows(page))[0]; await nap(500); entry.steps.thread = (await page.locator('body').innerText()).match(/(Not sent|Waiting for)[^\n]*/g); await shot('1-sent');
        assert.equal(box.runs.length, 0);
        // The copy an earlier version left: failed for good.
        if (!broken) await page.evaluate(error => { const it = [...WosOutbox._items.values()].find(x => x.state !== 'sent'); Object.assign(it, { state: 'failed', error, errorStatus: 409, nextAt: 0 }); delete it.waitingFor; }, OLD_ERROR);
        // 2. Retry while the list is still missing.
        await openUnsent(page, phone); await vis(page, '[data-ub="retry"]').click(); await nap(400);
        await until(() => settled(page), 40000, 'Retry settles'); await openUnsent(page, phone);
        entry.steps.retryDown = { ...(await rows(page))[0], card: await card(page) }; await shot('2-retry-while-down');
        // 3. The box is back: Retry.
        box.up = true; if (hang && broken) await nap(500);
        await vis(page, '[data-ub="retry"]').click();
        if (broken) {
          await nap(400); await until(() => settled(page), 40000, 'Retry settles'); await openUnsent(page, phone);
          entry.steps.retryUp = { ...(await rows(page))[0], card: await card(page) }; await shot('3-retry-after');
          assert.equal(box.runs.length, 0); assert.match(entry.steps.retryUp.card, /No confirmed model route/); entry.pass = true; continue;
        }
        assert.match(entry.steps.sent.error, WAIT); assert.equal(entry.steps.sent.state, 'waiting');
        assert.equal(entry.steps.retryDown.state, 'waiting'); assert.match(entry.steps.retryDown.card, WAIT); assert.doesNotMatch(entry.steps.retryDown.card, /choose a model/);
        assert.match(entry.steps.thread.join('\n'), WAIT);
        await until(() => box.runs.length > 0, 60000, 'the message is sent'); await until(async () => !(await rows(page)).length, 5000, 'nothing left unsent'); await shot('3-retry-after');
        // 4. A second one nobody touches: a fresh page with no list goes by itself once the box is back.
        box.up = false; await page.reload(); await page.waitForFunction(() => window.WosOutbox && (window.__wos || window.__wux) && !window.WosExperience?.state.busy); await nap(800);
        await sendNew(page, phone, 'Second one'); await until(async () => (await rows(page)).some(x => x.state === 'waiting'), 40000, 'the second one waits');
        box.up = true; await until(() => box.runs.length > 1, 100000, 'the second one goes by itself'); await nap(1500);
        entry.steps.runs = box.runs.map(b => ({ model: b.model, provider: b.provider, input: b.input }));
        assert.deepEqual(entry.steps.runs, [TEXT, 'Second one'].map(input => ({ model: 'gpt-6.1-sol', provider: 'openai-codex', input })), 'one run each, on the default model');
        assert.equal(box.runs[0].key, entry.steps.sent.id);
        assert.deepEqual(entry.errors, []); entry.pass = true;
      } finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, `report${broken ? '-before' : ''}.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2)); }
})().catch(e => { console.error(e); process.exit(1); });
