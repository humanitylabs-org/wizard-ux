'use strict';
// Model in the thread header (wizard-ux issue 2083, switch wizard/header-model, off by default): like TG style, the
// model is a small pill ("Opus 5.5") at the top right of an open chat, next to its header actions, instead of a label
// in the message box. Tapping the pill opens the same model
// menu; picking a model changes the pill. Checks an open thread and a new chat on the phone (412 px) and the Classic
// desktop, switch off (nothing changes) and on, and flipping the switch live.
// Synthetic origin only: every owner endpoint is a fixture, writes are answered locally, nothing leaves this browser.
// Usage: QA_PLAYWRIGHT=<module> [QA_TREE=<checkout>] [QA_SWITCH=on|off] [QA_OUT=dir] node tests/qa-header-model.cjs
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.QA_PLAYWRIGHT || '../tools/qa-playwright.cjs');
const TREE = path.resolve(process.env.QA_TREE || path.join(__dirname, '..'));
const OUT = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'header-model-2083');
const SWITCH = (process.env.QA_SWITCH || 'on') === 'on';
const ID = 'wizard/header-model';
const origin = 'https://header-model-2083.test', prefix = '/wizard-os-home/';
fs.mkdirSync(OUT, { recursive: true });
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : 'text/html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], failures = [];
const check = (ok, name, detail) => { results.push({ ok: !!ok, name, detail }); console.log(ok ? 'PASS' : 'FAIL', name, ok || detail === undefined ? '' : JSON.stringify(detail)); if (!ok) failures.push(name); };
const CATALOGUE = { model: 'claude-opus-5-5', provider: 'anthropic', providers: [
  { slug: 'anthropic', authenticated: true, is_current: true, models: ['claude-opus-5-5', 'claude-sonnet-5-1'] },
  { slug: 'openai-codex', authenticated: true, models: ['gpt-6.1-sol', 'gpt-6.1-astra'] },
] };
const SID = 'qa-hm-thread';
function rows() {
  const t = Date.now() / 1000;
  return [{ id: SID, title: 'Lease renewal answer', source: 'wizard-mobile', status: 'completed', hidden: false, archived: false, message_count: 2, started_at: t - 600, last_active: t - 60,
    wizard_last_user_at: t - 90, wizard_last_assistant_at: t - 60, preview: 'Renew for two years.', preview_role: 'assistant', model: 'claude-opus-5-5', provider: 'anthropic', wizard_run_id: 'run-' + SID }];
}

async function open(browser, desktop) {
  const ctx = await browser.newContext(desktop ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' } : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const errors = [], writes = [], list = rows();
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), m = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (p.startsWith(prefix)) {
      const rel = decodeURIComponent(p.slice(prefix.length) || (desktop ? 'desktop.html' : 'index.html')), abs = path.resolve(TREE, 'web', rel);
      if (!abs.startsWith(path.join(TREE, 'web') + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'missing' });
      return r.fulfill({ body: fs.readFileSync(abs), contentType: mime(rel) });
    }
    if (m !== 'GET' && m !== 'HEAD') {
      writes.push(m + ' ' + p);
      const set = p.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)\/model$/);
      if (set) { const b = q.postDataJSON() || {}; Object.assign(list[0], { model: b.model, provider: b.provider }); return r.fulfill({ json: { ok: true, runtime: { model: b.model, provider: b.provider, model_lock: 'accepted', selection_version: 2 } } }); }
      return r.fulfill({ json: { ok: true } });
    }
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: CATALOGUE });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: list, has_more: false, limit: 100, offset: 0 } });
    const msgs = p.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)\/messages$/);
    if (msgs) return r.fulfill({ json: { object: 'list', has_more: false, data: [{ id: 1, session_id: msgs[1], role: 'user', content: 'Should I renew the lease for one or two years?', timestamp: Date.now() / 1000 - 90 }, { id: 2, session_id: msgs[1], role: 'assistant', content: 'Renew for two years: the rent is locked and the landlord pays for the repaint.', timestamp: Date.now() / 1000 - 60 }] } });
    const one = p.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)$/);
    if (one) return r.fulfill({ json: { session: list.find(s => s.id === decodeURIComponent(one[1])) || list[0] } });
    if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { spaces: [], pinnedChats: [], migrations: { 'launcher.v1': true, 'launcher-seed-v1': true } } });
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    return r.fulfill({ json: {} });
  });
  const mix = SWITCH ? { [ID]: true } : {};
  await ctx.addInitScript(({ desktop, mix }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.shell': desktop ? 'desktop' : 'phone',
      'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    if (desktop) localStorage.setItem('wos.desktop-view.v1', 'classic');
  }, { desktop, mix });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (desktop ? 'desktop.html' : 'index.html?phone'), { waitUntil: 'load' });
  await page.waitForFunction(id => window.WizLive?.ok && window.WizLive.session?.(id), SID);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  if (SWITCH) await page.waitForFunction(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
  if (desktop) await page.evaluate(() => window.__wux.openChatsList()); else await page.evaluate(() => window.__wos.openSheet('inbox'));
  await page.locator(`[data-chopen="${SID}"]`).filter({ visible: true }).first().click();
  await page.locator('.ch-thread .ch-head').filter({ visible: true }).first().waitFor();
  await page.waitForFunction(() => window.WosModels?.ready);
  await sleep(1000);
  return { ctx, page, errors, writes };
}
// Where the model control is in the open thread on screen.
const where = page => page.evaluate(() => {
  const th = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length && n.getBoundingClientRect().width > 0);
  if (!th) return null;
  const head = th.querySelector('.ch-head'), hb = head.getBoundingClientRect();
  const pill = head.querySelector('[data-chmodel]'), box = th.querySelector('.ch-compose [data-chmodel], .ch-compose .ch-mlabel'), row = th.querySelector('.ch-swrow .ms');
  const r = pill?.getBoundingClientRect(), title = head.querySelector('.ti')?.getBoundingClientRect();
  return { pill: pill ? { text: pill.textContent.trim(), right: Math.round(hb.right - r.right), h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top - hb.top), afterTitle: !!title && r.left >= title.right - 1, cls: pill.className } : null,
    inBox: !!box && box.getClientRects().length > 0, slideRow: !!row && row.getClientRects().length > 0, headW: Math.round(hb.width) };
});

async function scenario(browser, desktop) {
  const shell = desktop ? 'desktop' : 'phone', label = `${shell}/${SWITCH ? 'on' : 'off'}`, stem = `${shell}-${SWITCH ? 'on' : 'off'}`;
  const { ctx, page, errors, writes } = await open(browser, desktop);
  try {
    const shotThread = async name => { const th = page.locator('.ch-thread').filter({ visible: true }).first(); await page.screenshot({ path: path.join(OUT, `${stem}-${name}.png`) }); return th; };
    await shotThread('thread');
    const a = await where(page);
    if (SWITCH) {
      check(a?.pill && /^Opus 5\.5/.test(a.pill.text), `${label}: the header shows the model as a pill "Opus 5.5"`, a);
      check(a?.pill && a.pill.afterTitle && a.pill.right < (desktop ? 140 : 120), `${label}: the pill sits at the top right of the header, after the title`, a);
      check(a?.pill && a.pill.h <= 32, `${label}: the pill is small (at most 32 px tall)`, a);
      check(a && !a.inBox && !a.slideRow, `${label}: the message box carries no model control`, a);
    } else {
      check(a && a.inBox && !a.pill, `${label}: the model stays in the message box, no header pill (nothing changes)`, a);
    }
    if (SWITCH) {
      // Tap the pill: the model menu opens; pick Sonnet: the pill says Sonnet and the thread's model is saved.
      await page.locator('.ch-thread .ch-head [data-chmodel]').filter({ visible: true }).first().click();
      const menu = page.locator('.msheet, [data-chsheet], .ch-sheet').filter({ visible: true }).first();
      await menu.waitFor({ timeout: 8000 });
      await sleep(400); await page.screenshot({ path: path.join(OUT, `${stem}-menu.png`) });
      const son = page.locator('.mrow', { hasText: /Sonnet/ }).filter({ visible: true }).first();
      check(await son.count() > 0, `${label}: tapping the pill opens the model menu`);
      if (await son.count()) {
        await son.click(); await sleep(1500);
        const b = await where(page);
        check(b?.pill && /^Sonnet/.test(b.pill.text), `${label}: picking Sonnet changes the pill`, b);
        check(writes.some(x => /\/sessions\/qa-hm-thread\/model$/.test(x)), `${label}: the pick is saved for this thread`, writes);
      }
      // New chat: the pill names the default model.
      await page.evaluate(() => { const w = Object.values(window.__wos?.wins || window.__wux?.wins || {}).find(x => x.app === 'chats' && x.thread); (window.__wos || window.__wux).chats.openNewDraft(w.id, ''); });
      await sleep(1200);
      const n = await where(page);
      check(n?.pill && /Opus|Default/.test(n.pill.text) && !n.inBox && !n.slideRow, `${label}: a new chat shows its model in the header too`, n);
      await shotThread('new');
    }
    // Flip the switch live (the Tracker's Try it / Try new features): the open chat repaints without a reload.
    await page.evaluate(id => window.WosExperience.toggle(id), ID);
    await sleep(1500);
    const f = await where(page);
    check(SWITCH ? f && !f.pill && f.inBox : f && f.pill && !f.inBox && !f.slideRow, `${label}: flipping the switch ${SWITCH ? 'off puts the model back in the box' : 'on moves the model to the header'} at once`, f);
    await shotThread('flipped');
    check(errors.length === 0, `${label}: no page errors`, errors);
  } catch (e) { check(false, `${label}: harness`, String(e.stack || e).split('\n').slice(0, 4).join(' | ')); try { await page.screenshot({ path: path.join(OUT, `${stem}-error.png`) }); } catch {} }
  finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try { for (const desktop of [false, true]) await scenario(browser, desktop); } finally { await browser.close(); }
  fs.writeFileSync(path.join(OUT, `results-${SWITCH ? 'on' : 'off'}.json`), JSON.stringify({ tree: TREE, results }, null, 2));
  console.log(`${results.filter(r => r.ok).length} passed, ${failures.length} failed`);
  process.exitCode = failures.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 2; });
