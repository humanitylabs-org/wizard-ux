'use strict';
// wizard-ux issue 3060 in a real browser: a new chat on the Private agent's DeepSeek, picked in the main Chats' model
// picker (Private group), is sent to the Private agent on DeepSeek, never on its default GLM 5.3. Phone (412 px) and
// the AI apps desktop. Synthetic transport only (no box is reached; writes are answered in memory).
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the baseline instead: the run goes on GLM.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://private-picked-model.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'private-picked-model-evidence');
const broken = process.env.QA_EXPECT === 'broken', SKINS = (process.env.QA_SKINS || 'nebula').split(',');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const SUB = 'claude-subscription-directsdk-experimental';
const OPTIONS = { provider: SUB, model: 'claude-opus-5-5', providers: [
  { slug: SUB, name: 'Claude subscription', authenticated: true, models: ['claude-opus-5-5', 'claude-sonnet-5-5'] }] };
const AGENTS = [
  { id: 'hermes', label: 'Hermes', is_default: true, status: 'running', harness: 'hermes', model: { provider: SUB, model: 'claude-opus-5-5' }, appearance: {} },
  { id: 'private', label: 'Private', privacy: 'private', status: 'running', harness: 'hermes', created_at: 1, appearance: {},
    model: { provider: 'tinfoil', model: 'glm-5-3', allowed_models: ['glm-5-3', 'deepseek-v4-1-flash'], fallback: false } }];
const OLD = { id: 'qa-old', title: 'Weekend plans', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5), updatedAt: iso(now - 6e5), last_active: (now - 6e5) / 1000, message_count: 2, messageCount: 2, preview: 'Done.', model: 'claude-opus-5-5', provider: SUB };
const report = [];

async function setup(browser, skin, phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, phone }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const shell = phone ? { 'wos.shell': 'phone', 'wux.shell': 'phone' } : { 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps' };
    for (const [k, v] of Object.entries({ ...shell, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin, 'wos.channel.v1': 'latest',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
  }, { skin, phone });
  // The box: a new thread is listed (running, no model yet) once its session is created; the run's model lock shows in
  // the list only some seconds later (LOCK_MS), and the reply lands after that.
  const runs = [], LOCK_MS = 4000, prefs = { migrations: { 'launcher-seed-v1': true } }, posts = [], made = new Map();
  const rows = () => [...[...made.values()].map(m => {
    const age = Date.now() - m.at, done = age > LOCK_MS + 1500;
    return { id: m.id, title: m.text, runtime: 'direct', status: done ? 'completed' : 'running', updated_at: iso(m.at), updatedAt: iso(m.at), last_active: m.at / 1000,
      message_count: done ? 2 : 1, messageCount: done ? 2 : 1, preview: done ? 'Here you go.' : m.text, source: 'wizard-mobile',
      ...(age > LOCK_MS ? { model: m.model, provider: m.provider } : {}) };
  }), OLD];
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      let body = null; try { body = q.postDataJSON(); } catch (_) { body = q.postData(); }
      posts.push({ method, p, body });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
      if (p === '/wizard/hermes/api/sessions' && body?.id) { made.set(body.id, { id: body.id, at: Date.now(), text: '', model: body.model || '', provider: body.provider || '' }); return r.fulfill({ json: { ok: true, id: body.id } }); }
      if (p === '/wizard/hermes/v1/runs' && body?.session_id) runs.push({ path: u.pathname + u.search, body });
      if (p === '/wizard/hermes/v1/runs' && body?.session_id) {
        const m = made.get(body.session_id); if (m) Object.assign(m, { text: String(body.input || '').slice(0, 60), model: body.model || m.model, provider: body.provider || m.provider });
        return r.fulfill({ json: { run_id: 'run-' + body.session_id, id: 'run-' + body.session_id, status: 'running' } });
      }
      return r.fulfill({ json: { ok: true } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: OPTIONS });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/v1/agent-options') return r.fulfill({ json: { providers: [{ id: 'tinfoil', label: 'Tinfoil', confidential: true, models: ['glm-5-3', 'deepseek-v4-1-flash'] }] } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: rows(), has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = rows().find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      const t = Date.parse(s.updated_at) / 1000;
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: s.title || 'Ask', timestamp: t }, ...(s.status === 'completed' ? [{ role: 'assistant', content: 'Here you go.', timestamp: t + 5 }] : [])] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  await page.waitForFunction(() => (window.__wos || window.__wux) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(800);
  return { context, page, errors, posts, runs };
}

const vis = (page, sel) => page.locator(sel).filter({ visible: true }).first();
async function openNew(page, phone) {
  if (phone) { await page.evaluate(() => __wos.openSheet('inbox')); await nap(500); await vis(page, '.ch-fab').click(); }
  else { await page.locator('body').click({ position: { x: 900, y: 450 } }).catch(() => {}); await vis(page, '.aad-new').click(); }
  await nap(700);
  await vis(page, '.ch-compose textarea').waitFor({ timeout: 10000 });
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) for (const phone of SHELLS.map(s => s === 'phone')) {
      const stem = `${phone ? 'phone' : 'ai-apps'}-${skin}${broken ? '-before' : ''}`, entry = { stem }; report.push(entry);
      const { context, page, errors, runs } = await setup(browser, skin, phone);
      try {
        await page.waitForFunction(() => window.WosAgents?.ready && window.WosAgents.get('private'));
        await openNew(page, phone);
        await vis(page, '.ch-compose [data-chmodel], .ch-thread [data-chmodel]').click(); await nap(500);
        await page.screenshot({ path: path.join(out, stem + '-1-picker.png') });
        await vis(page, '.mrow:has-text("DeepSeek")').click(); await nap(400);
        entry.chip = (await vis(page, '.ch-thread [data-chmodel], .ch-compose [data-chmodel]').textContent()).replace('▾', '').trim();
        const ta = vis(page, '.ch-compose textarea'); await ta.fill('Which model are you?'); await ta.dispatchEvent('input');
        await vis(page, '.ch-compose .ch-send, .ch-compose [data-chsend], .ch-compose button[type="submit"]').click();
        for (let i = 0; i < 60 && !runs.length; i++) await nap(100);
        await nap(1200);
        await page.screenshot({ path: path.join(out, stem + '-2-sent.png') });
        const run = runs[0];
        Object.assign(entry, { runPath: run?.path, runModel: run?.body?.model, runProvider: run?.body?.provider });
        assert.ok(run, `${stem}: a run was posted`);
        assert.match(run.path, /agent=private/, `${stem}: the run goes to the Private agent`);
        if (broken) { assert.equal(run.body.model, 'glm-5-3', `${stem}: baseline swaps the pick for GLM`); entry.pass = true; continue; }
        assert.equal(run.body.model, 'deepseek-v4-1-flash', `${stem}: the run goes on the picked DeepSeek`);
        assert.deepEqual(errors, [], `${stem}: no page errors`);
        entry.pass = true;
      } finally { entry.errors = errors; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, `report${broken ? '-before' : ''}.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2)); }
})().catch(e => { console.error(e); process.exit(1); });
