'use strict';
// wizard-ux issue 2838 in a real browser, phone 412x915, synthetic transport only (no box). The box offers Claude on
// the subscription route and on Hermes' native `anthropic` route (bills extra usage), and the Claude app reports the
// native account exhausted. 1. A new chat's model picker: each Claude row (Opus, Sonnet, Haiku) runs on the
// subscription; the native rows sit under More models labelled as extra usage. 2. A thread whose last send failed
// with "You're out of extra usage" says so and puts Choose another model before Retry.
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the old behaviour instead, as the baseline.
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=dir] [QA_OUT=dir] [QA_EXPECT=broken] node tests/qa-claude-extra-usage.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://claude-extra-usage-2838.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'claude-extra-usage-evidence');
const broken = process.env.QA_EXPECT === 'broken', tag = broken ? '-before' : '';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SUB = 'claude-subscription-directsdk-experimental', CLAUDE = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
const OPTIONS = { provider: 'openai-codex', model: 'gpt-6.1-sol', providers: [
  { slug: 'openai-codex', name: 'ChatGPT', authenticated: true, models: ['gpt-6.1-sol', 'gpt-6-astra'] },
  { slug: SUB, name: 'Claude subscription', authenticated: true, models: CLAUDE },
  { slug: 'anthropic', name: 'Anthropic', authenticated: true, models: CLAUDE }] };
const ACCOUNTS = { accounts: [{ id: 'legacy-claude-code', status: 'ready' }, { id: 'acct-native', status: 'exhausted' }] };
const EXTRA = "HTTP 400: You're out of extra usage. Add more at claude.ai/settings/usage and keep going.";
const row = { id: 'qa-x1', title: 'Weekend plan', source: 'wizard-mobile', status: 'failed', model: 'claude-sonnet-5-5', provider: 'anthropic',
  updated_at: iso(now - 6e5), last_active: (now - 6e5) / 1000, message_count: 2, preview: 'Plan my weekend', wizard_run_id: 'run_x1',
  wizard_last_run_id: 'run_x1', wizard_last_run_status: 'failed', wizard_last_user_at: (now - 6e5) / 1000,
  wizard_last_run_error: { code: broken ? 'unknown' : 'provider_quota', provider: 'anthropic', message: EXTRA } };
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
      if (p === '/wizard-claude/api/accounts') return r.fulfill({ json: ACCOUNTS });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) {
        if (decodeURIComponent(m[1]) !== row.id) return r.fulfill({ status: 404, json: {} });
        return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Plan my weekend', timestamp: now / 1000 - 600 },
          { role: 'assistant', content: 'Your request was not processed. Send it again if you still want me to carry it out.', timestamp: now / 1000 - 598 }] } : row });
      }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && window.WosModels, null, { timeout: 20000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.evaluate(() => window.WosModels.load(true));
    // 1. The picker as a new chat sees it (the same list chat-power.js paints).
    const pick = await page.evaluate(() => {
      const M = window.WosModels, cur = M.snapshot('');
      const compact = M.popHtml({ mode: 'new', cur }).list, all = M.sheetHtml({ mode: 'new', cur, all: true }).list;
      const claude = l => l.filter(o => /^claude-/.test(o.value)).map(o => ({ name: o.name, value: o.value, provider: o.provider, description: o.description }));
      return { compact: claude(compact), all: claude(all) };
    });
    report.picker = pick;
    // The real menus, painted in a new chat opened from the AI Chats tab.
    // On screen, not only laid out: the phone keeps closed sheets in the DOM, off to the side.
    const onScreen = sel => page.evaluate(sel => [...document.querySelectorAll(sel)].some(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }), sel);
    const tap = sel => page.evaluate(sel => { const e = [...document.querySelectorAll(sel)].find(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }); e?.click(); return !!e; }, sel);
    const openChats = async () => {
      await nap(800);
      const shown = () => onScreen('[data-chopen="qa-x1"]');
      // An open chat goes back to the list first.
      if (!(await shown()) && await tap('[data-chback]')) await nap(800);
      if (!(await shown())) await page.getByText('AI Chats', { exact: true }).filter({ visible: true }).first().click();
      for (let i = 0; i < 40 && !(await shown()); i++) await nap(500);
      assert.ok(await shown(), 'the chat list is on screen');
      await nap(500);
    };
    // 2. The failed thread, opened from the list.
    await openChats();
    await tap('[data-chopen="qa-x1"]');
    await nap(1800);
    report.card = await page.evaluate(() => {
      const card = [...document.querySelectorAll('.ch-fail')].find(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom > 0 && r.top < innerHeight; });
      return card ? { line: card.querySelector('.lb')?.textContent.trim(), text: card.textContent.replace(/\s+/g, ' ').trim(),
        buttons: [...card.querySelectorAll('button')].map(b => b.textContent.trim()), modelFirst: card.classList.contains('model-first') } : null;
    });
    await page.screenshot({ path: path.join(out, `3-failed-thread${tag}.png`) });
    // 1b. Back in the list, a new chat's compact model menu.
    await tap('[data-chback]'); await nap(900);
    await openChats();
    assert.ok(await tap('[data-chnew]'), 'New chat button'); await nap(900);
    assert.ok(await tap('[data-chmodel]'), 'model label'); await nap(800);
    report.compactMenu = await page.evaluate(() => [...document.querySelectorAll('.ch-mpop .mrow')].filter(e => e.getClientRects().length).map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    await page.screenshot({ path: path.join(out, `1-compact-menu${tag}.png`) });
    const sonnet = pick.compact.find(o => /sonnet/.test(o.value));
    const idx = (b, re) => b.findIndex(x => re.test(x));
    if (broken) {
      assert.equal(sonnet.provider, 'anthropic', 'main: the Sonnet row runs on the native route');
      assert.match(sonnet.description, /Claude subscription · Hermes pool/, 'main: labelled as the subscription');
      assert.ok(idx(report.card.buttons, /^Retry/) < idx(report.card.buttons, /another model/i), 'main: Retry first');
    } else {
      for (const o of pick.compact) assert.equal(o.provider, SUB, `${o.name} runs on the subscription`);
      assert.equal(pick.compact.length, 3, 'Opus, Sonnet and Haiku rows');
      const native = pick.all.filter(o => o.provider === 'anthropic');
      assert.equal(native.length, 3, 'native rows stay under More models');
      for (const o of native) assert.equal(o.description, 'Claude extra usage · billed beyond your plan');
      assert.ok(!JSON.stringify(pick).includes('Hermes pool'), 'no "Claude subscription · Hermes pool" label');
      assert.ok(report.card, 'the failed thread shows its card');
      assert.equal(report.card.line, 'Claude extra usage used up');
      assert.ok(report.card.modelFirst, 'model-first card');
      assert.ok(idx(report.card.buttons, /another model/i) >= 0 && idx(report.card.buttons, /another model/i) < idx(report.card.buttons, /^Retry/), `Choose another model before Retry: ${report.card.buttons}`);
    }
    assert.deepEqual(errors, [], 'no page errors');
  } finally {
    await context.close(); await browser.close();
    report.errors = errors;
    fs.writeFileSync(path.join(out, `report${tag}.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
  }
})().catch(e => { console.error(e); process.exit(1); });
