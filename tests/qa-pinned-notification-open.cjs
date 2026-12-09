'use strict';
// wizard-ux issue 2185: on the desktop with AI chats pinned (dials pinned = ai / both, and the Chats + Messenger view),
// tapping a notification row in the pinned AI chats panel opened nothing ("Couldn’t open that notification here"),
// most visibly with Home showing. It must open as the one-message notification thread in that same panel, and
// "Resolve this" must work there too. Pinned = none keeps opening it in a Chats window on the desk, as before.
// Real desktop shell on a synthetic origin (synthetic notifications and chats, every write refused), 1440x900.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-pinned-notification-open.cjs   (QA_WEB=<web> for another build)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://pinned-notif.test', prefix = '/wizard-os-home/';
const web = path.resolve(process.env.QA_WEB || path.join(repo, 'web')), out = process.env.QA_OUT || path.join(repo, 'pinned-notification-evidence');
const SHOTS = process.env.QA_SHOTS !== '0';
fs.mkdirSync(out, { recursive: true });
const now = Math.floor(Date.now() / 1000), nap = ms => new Promise(r => setTimeout(r, ms));
const NOTES = ['a', 'b'].map((k, n) => ({ id: 'qa-note-' + k, title: 'Synthetic alert ' + k.toUpperCase(), message: 'A synthetic notification ' + k.toUpperCase() + '.', time: now - n * 60, source: 'preview', priority: 3, read: false, archived: false }));
const ROW = { id: 'qa-chat', title: 'A synthetic chat', runtime: 'direct', status: 'completed', updated_at: new Date((now - 3600) * 1000).toISOString(), updatedAt: new Date((now - 3600) * 1000).toISOString(), message_count: 2, messageCount: 2, archived: false, preview: 'Hi there.' };
const L = '#twinLayer > .win.twin[data-twin="left"]';

async function boot(browser, { view = 'classic', dials = null, cm = false }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const entry = { errors: [], writes: [], toasts: [] };
  await context.routeWebSocket('**/*', w => w.close());
  const mix = { 'wizard/desktop-chats': true, ...(dials ? { 'wizard/desktop-dials': true } : {}), ...(cm ? { 'wizard/chats-messenger-view': true } : {}) };
  await context.addInitScript(({ view, mix, dials, cm }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': view, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, views: { desktop: view === 'ai-apps' ? 'miguel/ai-apps' : '' } }), ...(cm ? { 'wos.desktop-view.cm.v1': '1' } : {}), ...(dials ? { 'wos.desktop-dials.v1': JSON.stringify(dials) } : {}) })) localStorage.setItem(k, v);
  }, { view, mix, dials, cm });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) {
      if (q.method() === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
      entry.writes.push(q.method() + ' ' + p); return r.fulfill({ status: 403, json: { error: 'QA refuses writes' } });
    }
    if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES } });
    if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.length, needs: 0 } });
    if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }, { id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', repo: 'humanitylabs-org/wizard-messenger' }] } });
    if (p.startsWith('/messenger/')) return r.fulfill({ body: '<!doctype html><title>Messenger</title><h3>Messenger</h3>', contentType: 'text/html' });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = path.resolve(web, decodeURIComponent(p.slice(prefix.length)) || 'index.html');
      if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ path: f });
      return r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [ROW], has_more: false } });
    if (p === '/wizard/hermes/api/sessions/qa-chat/messages') return r.fulfill({ json: { messages: [{ role: 'user', content: 'Hello', timestamp: now - 3601 }, { role: 'assistant', content: 'Hi there.', timestamp: now - 3600 }] } });
    if (p === '/wizard/hermes/api/sessions/qa-chat') return r.fulfill({ json: { session: ROW } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await page.waitForFunction(() => (window.WosBell?.items?.() || []).length >= 2, null, { timeout: 10000 }).catch(() => {});
  await nap(1500);
  // every toast the shell shows, so "Couldn’t open that notification here" is seen even after it fades
  await page.evaluate(() => { window.__qaToasts = []; new MutationObserver(() => { for (const n of document.querySelectorAll('#toast.on')) { const t = (n.textContent || '').trim(); if (t && !window.__qaToasts.includes(t)) window.__qaToasts.push(t); } }).observe(document.body, { subtree: true, childList: true, characterData: true }); });
  return { context, page, entry };
}

const notifRows = (page, scope) => page.evaluate(s => [...document.querySelectorAll((s ? s + ' ' : '') + '[data-chnotif]')].filter(n => n.getClientRects().length).map(n => n.dataset.chnotif), scope);
const thread = (page, scope) => page.evaluate(s => ({
  msgs: [...document.querySelectorAll((s ? s + ' ' : '') + '.ch-notif-thread .ch-acard.is-open .ch-acard-body')].filter(n => n.getClientRects().length).map(n => n.textContent.replace(/\s+/g, ' ').trim().slice(0, 120)),
  resolve: [...document.querySelectorAll((s ? s + ' ' : '') + '.ch-notif-thread [data-chact="resolve"]')].some(n => n.getClientRects().length),
}), scope);

async function tapCase(browser, name, opts, { scope, goHome = true }) {
  const { context, page, entry } = await boot(browser, opts);
  const r = { name, ...opts };
  try {
    if (goHome) { await page.evaluate(() => window.__wux.goHome?.()); await nap(700); }
    r.home = await page.evaluate(() => !!window.__wux.homeOpen);
    if (!scope) { await page.evaluate(() => window.__wux.openChatsList?.()); await nap(900); }
    r.rows = await notifRows(page, scope);
    const row = page.locator((scope ? scope + ' ' : '') + `[data-chnotif="${NOTES[0].id}"]`).filter({ visible: true }).first();
    assert.ok(await row.count(), `${name}: a notification row is shown ${scope ? 'in the pinned AI chats panel' : 'in Chats'} (${JSON.stringify(r.rows)})`);
    await row.click(); await nap(1200);
    r.thread = await thread(page, scope);
    r.toasts = await page.evaluate(() => window.__qaToasts || []);
    if (SHOTS) await page.screenshot({ path: path.join(out, `${name}-open.png`) });
    if (r.thread.resolve) {
      // Resolve this: the notification goes to the agent in the same chat (the write is refused here; what counts is it got there)
      await page.locator((scope ? scope + ' ' : '') + '.ch-notif-thread [data-chact="resolve"]').filter({ visible: true }).first().click(); await nap(1200);
      r.resolveToasts = (await page.evaluate(() => window.__qaToasts || [])).filter(t => !r.toasts.includes(t));
      r.resolveWrites = entry.writes.slice();
      if (SHOTS) await page.screenshot({ path: path.join(out, `${name}-resolve.png`) });
    }
    r.errors = entry.errors;
    return r;
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch();
  const report = [];
  try {
    const cases = [
      ['pinned-ai-home', { view: 'classic', dials: { dock: 'bottom', pinned: 'ai' } }, { scope: L, goHome: true }],
      ['pinned-ai-desk', { view: 'classic', dials: { dock: 'bottom', pinned: 'ai' } }, { scope: L, goHome: false }],
      ['pinned-both-home', { view: 'classic', dials: { dock: 'bottom', pinned: 'both' } }, { scope: L, goHome: true }],
      ['chats-messenger-home', { view: 'classic', cm: true }, { scope: L, goHome: true }],
      ['pinned-none', { view: 'classic', dials: { dock: 'bottom', pinned: 'none' } }, { scope: '', goHome: false }],
    ];
    for (const [name, opts, how] of cases) {
      if (process.env.QA_CASES && !process.env.QA_CASES.split(',').includes(name)) continue;
      const r = await tapCase(browser, name, opts, how); report.push(r);
      console.log(JSON.stringify({ name: r.name, home: r.home, rows: r.rows, thread: r.thread, toasts: r.toasts, resolveToasts: r.resolveToasts, resolveWrites: r.resolveWrites, errors: r.errors }));
    }
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    for (const r of report) {
      assert.deepEqual(r.errors, [], `${r.name}: no page errors`);
      assert.ok(!r.toasts.some(t => /Couldn.t open that notification/.test(t)), `${r.name}: no "Couldn’t open that notification here" (${JSON.stringify(r.toasts)})`);
      assert.equal(r.thread.msgs.length, 1, `${r.name}: the notification opens as one message ${r.name === 'pinned-none' ? 'in Chats' : 'in the pinned AI chats panel'}`);
      assert.ok(r.thread.msgs[0].includes('Synthetic alert A') || r.thread.msgs[0].includes('synthetic notification A'), `${r.name}: it is the tapped notification`);
      assert.ok(r.thread.resolve, `${r.name}: Resolve this is offered`);
      assert.ok(!(r.resolveToasts || []).some(t => /Couldn.t/.test(t)), `${r.name}: Resolve this does not fail to open (${JSON.stringify(r.resolveToasts)})`);
      assert.ok((r.resolveWrites || []).some(w => /^POST /.test(w)), `${r.name}: Resolve this sends to the agent (${JSON.stringify(r.resolveWrites)})`);
    }
    console.log(`PASS pinned AI chats: a notification opens in the pinned panel (Home and desk, pinned ai / both, Chats + Messenger) and Resolve this sends; pinned none unchanged`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
