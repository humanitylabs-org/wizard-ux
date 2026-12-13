'use strict';
// wizard-agent-service issue 942 in a real browser, phone 412x915, synthetic transport only (no box). The box names a
// failed send as a provider safety-filter refusal (wizard_last_run_error code provider_refusal, the Agent Service row
// shape). The thread says Claude's safety filter blocked it, in place of Hermes' generic "not processed" row, and puts
// Choose another model before Retry.
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the old behaviour instead, as the baseline.
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=dir] [QA_OUT=dir] [QA_EXPECT=broken] node tests/qa-safety-refusal.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://safety-refusal-942.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'safety-refusal-evidence');
const broken = process.env.QA_EXPECT === 'broken', tag = broken ? '-before' : '';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const OPTIONS = { provider: 'anthropic', model: 'claude-opus-5-5', providers: [
  { slug: 'anthropic', name: 'Anthropic', authenticated: true, models: ['claude-opus-5-5', 'claude-sonnet-5-5'] },
  { slug: 'openai-codex', name: 'ChatGPT', authenticated: true, models: ['gpt-6.1-sol'] }] };
const SAID = 'Cyber safeguards flagged this message. If this is legitimate security work, you can apply for the Cyber Verification Program';
const NOT_PROCESSED = 'Your request was not processed. Send it again if you still want me to carry it out.';
const row = { id: 'qa-r1', title: 'Test prep', source: 'wizard-mobile', status: 'failed', model: 'claude-opus-5-5', provider: 'anthropic',
  updated_at: iso(now - 6e5), last_active: (now - 6e5) / 1000, message_count: 2, preview: 'I have one, prep the test', wizard_run_id: 'run_r1',
  wizard_last_run_id: 'run_r1', wizard_last_run_status: 'failed', wizard_last_user_at: (now - 6e5) / 1000,
  wizard_safe_error: 'Claude’s safety filter blocked this message, so it never reached your agent. Sending it again on the same model will be refused again: choose another model, or reword it. Your message is saved.',
  wizard_last_run_error: { code: 'provider_refusal', provider: 'anthropic', message: SAID } };
(async () => {
  const browser = await chromium.launch(), report = {};
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  const errors = [];
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(() => {
      if (window !== top || sessionStorage.getItem('qa.seeded')) return;
      sessionStorage.setItem('qa.seeded', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
    });
    const prefs = { migrations: { 'launcher-seed-v1': true } };
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
      if (u.origin !== origin) return r.abort();
      if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
      }
      if (p === '/v1/setup') return r.fulfill({ json: { first_run: false } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: OPTIONS });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) {
        if (decodeURIComponent(m[1]) !== row.id) return r.fulfill({ status: 404, json: {} });
        return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'I have one, prep the test', timestamp: now / 1000 - 600 },
          { role: 'assistant', content: NOT_PROCESSED, display_kind: 'failed_turn', timestamp: now / 1000 - 598 }] } : row });
      }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && window.WosModels, null, { timeout: 20000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const onScreen = sel => page.evaluate(sel => [...document.querySelectorAll(sel)].some(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }), sel);
    const tap = sel => page.evaluate(sel => { const e = [...document.querySelectorAll(sel)].find(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }); e?.click(); return !!e; }, sel);
    await nap(800);
    const shown = () => onScreen('[data-chopen="qa-r1"]');
    if (!(await shown())) await page.getByText('AI Chats', { exact: true }).filter({ visible: true }).first().click();
    for (let i = 0; i < 40 && !(await shown()); i++) await nap(500);
    assert.ok(await shown(), 'the chat list is on screen');
    await nap(500);
    await tap('[data-chopen="qa-r1"]');
    await nap(2000);
    report.thread = await page.evaluate(np => {
      const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom > 0 && r.top < innerHeight; };
      const card = [...document.querySelectorAll('.ch-fail')].find(vis);
      const generic = [...document.querySelectorAll('.ch-msgs *, [class*="ch-"] *')].filter(vis).some(e => e.children.length === 0 && e.textContent.trim() === np);
      return { generic, card: card ? { line: card.querySelector('.lb')?.textContent.trim(), text: card.textContent.replace(/\s+/g, ' ').trim(),
        buttons: [...card.querySelectorAll('button')].map(b => b.textContent.trim()), modelFirst: card.classList.contains('model-first'), reason: card.dataset.chreason || '' } : null };
    }, NOT_PROCESSED);
    await page.screenshot({ path: path.join(out, `refused-thread${tag}.png`) });
    const idx = (b, re) => b.findIndex(x => re.test(x));
    assert.ok(report.thread.card, 'the failed thread shows its card');
    if (broken) {
      assert.notEqual(report.thread.card.reason, 'provider_refusal', 'main: no named refusal');
      assert.ok(idx(report.thread.card.buttons, /^Retry/) < idx(report.thread.card.buttons, /another model/i), 'main: Retry first');
    } else {
      assert.equal(report.thread.card.reason, 'provider_refusal');
      assert.equal(report.thread.card.line, 'Claude’s safety filter blocked this message');
      assert.match(report.thread.card.text, /It never reached \S+\. Retry on the same model will be refused again/);
      assert.match(report.thread.card.text, /Cyber safeguards flagged this message/);
      assert.ok(report.thread.card.modelFirst, 'model-first card');
      assert.equal(report.thread.card.buttons[0], 'Choose another model', `Choose another model first: ${report.thread.card.buttons}`);
      assert.equal(report.thread.generic, false, 'Hermes\' generic "not processed" row is not shown');
    }
    assert.deepEqual(errors, [], 'no page errors');
  } finally {
    await context.close(); await browser.close();
    report.errors = errors;
    fs.writeFileSync(path.join(out, `report${tag}.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
  }
})().catch(e => { console.error(e); process.exit(1); });
