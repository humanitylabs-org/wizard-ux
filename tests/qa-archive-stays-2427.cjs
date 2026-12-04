'use strict';
// An archived chat stays archived when the box keeps refusing the list read (wizard-ux issue 2427).
// The phone's list read carries the device's snooze/restore records in its URL; on a well-used Wizard the proxy refuses
// it with HTTP 414 (issue 2425). From then on every read fails and Chats shows the list this device stored (its
// snapshot). Before the fix, a chat archived in such a session came back on the next app start or reload: the stored
// list still had it un-archived, and with wizard/archive-hold on the hold also ended on that stale row after 60 s.
// Steps: one good read, then the box's 400 synthetic snooze records push every later read over the URL limit; the owner
// reloads (relaunches the app), archives a chat (the box takes the write), reloads again after the hold window and
// opens Chats once more: the chat must stay out of his list each time. Settled chats only; a second chat is archived
// and restored to show Restore still holds through the same reloads.
// Synthetic origin only: every owner endpoint is a fixture, nothing leaves this browser.
// Usage: QA_PLAYWRIGHT=<module> [QA_TREE=<checkout>] [QA_SWITCH=on|off] [QA_ONLY=phone|desktop] [QA_OUT=dir]
//        [QA_HOLD_WAIT=62000] node tests/qa-archive-stays-2427.cjs
// QA_TREE at origin/main is the baseline: the same steps show the chat coming back there.
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.QA_PLAYWRIGHT || '../tools/qa-playwright.cjs');
const TREE = path.resolve(process.env.QA_TREE || path.join(__dirname, '..'));
const OUT = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'archive-stays-2427');
const SWITCH = (process.env.QA_SWITCH || 'on') === 'on';
const HOLD_WAIT = Number(process.env.QA_HOLD_WAIT || 62000), URL_LIMIT = 8192;
const origin = 'https://archive-stays-2427.test', prefix = '/wizard-os-home/';
fs.mkdirSync(OUT, { recursive: true });
const mime = f => /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : 'text/html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], failures = [];
const check = (ok, name, detail) => { results.push({ ok: !!ok, name, detail }); console.log(ok ? 'PASS' : 'FAIL', name, ok || detail === undefined ? '' : JSON.stringify(detail)); if (!ok) failures.push(name); };
const GONE = 'qa-2427-archive', BACK = 'qa-2427-restore', KEEP = 'qa-2427-keep';

function mkServer() {
  const t = () => Date.now() / 1000;
  const row = (id, title, age) => ({ id, title, source: 'wizard-mobile', status: 'completed', hidden: false, archived: false, message_count: 2, started_at: t() - age - 60, last_active: t() - age,
    wizard_last_user_at: t() - age - 30, wizard_last_assistant_at: t() - age, preview: 'Synthetic reply for ' + title, preview_role: 'assistant', wizard_run_id: 'run-' + id });
  const s = { errors: [], writes: [], refused: 0, served: 0, records: {}, rows: [row(GONE, 'Archive me', 40), row(BACK, 'Restore me', 70), row(KEEP, 'Keep me', 300)] };
  // Every snooze and un-snooze the owner ever made: the box keeps them all (thread-dispositions).
  s.grow = () => { const at = new Date(Date.now() - 86400000).toISOString(); for (let i = 0; i < 400; i++) s.records[`direct:qa-2427-old-${String(i).padStart(4, '0')}`] = { deferred: i % 3 === 0, updatedAt: at }; };
  s.get = id => s.rows.find(x => x.id === id);
  return s;
}

async function open(browser, desktop) {
  const ctx = await browser.newContext(desktop ? { viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' } : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const server = mkServer();
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), m = q.method();
    if (u.origin !== origin) return r.abort();
    if (u.pathname.includes('/v1/runs')) return r.abort();
    if (u.pathname.startsWith(prefix)) {
      const rel = decodeURIComponent(u.pathname.slice(prefix.length) || (desktop ? 'desktop.html' : 'index.html')), abs = path.resolve(TREE, 'web', rel);
      if (!abs.startsWith(path.join(TREE, 'web') + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'missing' });
      return r.fulfill({ body: fs.readFileSync(abs), contentType: mime(rel) });
    }
    // The phone-facing proxy refuses a request line over its limit, before the box sees it.
    if (q.url().length - origin.length > URL_LIMIT) { server.refused++; return r.fulfill({ status: 414, contentType: 'text/html', body: '<html><body>414 Request-URI Too Large</body></html>' }); }
    const sessionPath = u.pathname.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)$/);
    if (m === 'PATCH' && sessionPath) {
      const id = decodeURIComponent(sessionPath[1]), body = JSON.parse(q.postData() || '{}');
      server.writes.push({ at: Date.now(), id, body });
      if (server.get(id) && 'archived' in body) server.get(id).archived = !!body.archived;
      return r.fulfill({ json: { ok: true } });
    }
    if (m !== 'GET' && m !== 'HEAD') { server.writes.push({ at: Date.now(), method: m, path: u.pathname }); return r.fulfill({ json: { ok: true, state: { initializedAt: 1, threads: {} } } }); }
    if (u.pathname === '/wizard/hermes/api/sessions') { server.served++; return r.fulfill({ json: { object: 'list', data: server.rows.map(x => ({ ...x })), has_more: false, limit: 100, offset: 0 } }); }
    const msgs = u.pathname.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)\/messages$/);
    const now = Date.now() / 1000;
    if (msgs) return r.fulfill({ json: { object: 'list', has_more: false, data: [{ id: 1, session_id: msgs[1], role: 'user', content: 'Synthetic question', timestamp: now - 90 }, { id: 2, session_id: msgs[1], role: 'assistant', content: 'Synthetic answer', timestamp: now - 60 }] } });
    if (sessionPath) { const x = server.get(decodeURIComponent(sessionPath[1])); return r.fulfill({ json: { session: x ? { ...x } : {} } }); }
    if (u.pathname === '/wizard/thread-dispositions') return r.fulfill({ json: { state: server.records } });
    if (u.pathname === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { spaces: [], pinnedChats: [], migrations: { 'launcher.v1': true, 'launcher-seed-v1': true } } });
    if (u.pathname === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (u.pathname === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    return r.fulfill({ json: {} });
  });
  const mix = SWITCH ? { 'wizard/archive-hold': true } : {};
  await ctx.addInitScript(({ desktop, mix }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.shell': desktop ? 'desktop' : 'phone',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    if (desktop) localStorage.setItem('wos.desktop-view.v1', 'ai-apps');
  }, { desktop, mix });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => server.errors.push(e.message));
  const boot = async () => {
    await page.goto(origin + prefix + (desktop ? 'desktop.html' : 'index.html?phone'), { waitUntil: 'load' });
    await page.waitForFunction(ids => window.WizLive?.ok && ids.every(id => window.WizLive.session?.(id)), [KEEP]);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await page.evaluate(() => {
      window.__rows = sid => [...document.querySelectorAll('[data-chopen], .aad-rw[data-sid]')].filter(n => (n.dataset.chopen === sid || n.dataset.sid === sid) && !n.closest('.ch-thread'))
        .filter(n => { const r = n.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; for (let a = n; a; a = a.parentElement) { const s = getComputedStyle(a); if (s.display === 'none' || s.visibility === 'hidden') return false; } return true; });
    });
    if (!desktop) await page.evaluate(() => window.__wos.openSheet('inbox'));
    await page.waitForFunction(id => window.__rows(id).length, KEEP, { timeout: 20000 });
    await sleep(800);
  };
  return { ctx, page, server, boot };
}
// A row the owner sees in his list (not inside a collapsed Archive section).
const shown = (page, sid) => page.evaluate(s => window.__rows(s).filter(n => !n.closest('details:not([open])')).length, sid);
const refresh = page => page.evaluate(() => window.WizLive.refresh()).catch(() => {});
async function archiveByMenu(page, desktop, sid) {
  if (desktop && await page.locator(`.aad-rw[data-sid="${sid}"] .aad-row`).count()) {
    await page.locator(`.aad-rw[data-sid="${sid}"] .aad-row`).first().dispatchEvent('contextmenu');
    await page.locator('[role="menuitem"]').filter({ hasText: /^\s*Archive/ }).first().click();
  } else {
    await page.locator(`[data-chopen="${sid}"]`).first().dispatchEvent('contextmenu');
    await page.locator('[data-rsact="done"], [role="menuitem"]:has-text("Archive")').first().click();
  }
}
// Leaving the app the way a phone does (page hidden), then starting it again.
// Desktop: a fresh desk each time (after a long offline spell the desk restores a Troubleshooter window over Chats).
const relaunch = async (page, boot) => {
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); for (const k of Object.keys(localStorage)) if (k.startsWith('wux.desk')) localStorage.removeItem(k); }).catch(() => {});
  await boot();
};

async function scenario(browser, desktop) {
  const shell = desktop ? 'desktop' : 'phone', label = `${shell}/${SWITCH ? 'on' : 'off'}`, shot = n => page.screenshot({ path: path.join(OUT, `${shell}-${SWITCH ? 'on' : 'off'}-${n}.png`) });
  const { ctx, page, server, boot } = await open(browser, desktop);
  try {
    await boot();
    check(await shown(page, GONE) && await shown(page, BACK), `${label}: both chats on screen after a good read`);
    // The box now holds the owner's 400 old snooze records: the next read takes them into its URL.
    server.grow(); await refresh(page); await sleep(300); await refresh(page); await sleep(300);
    await relaunch(page, boot);
    const refusedBefore = server.refused; await refresh(page); await sleep(500);
    check(server.refused > refusedBefore, `${label}: setup: the proxy now refuses list reads (414)`, { refused: server.refused, served: server.served });
    await shot('0-before');
    // --- he archives one chat, and archives then restores another ---
    await archiveByMenu(page, desktop, GONE); await sleep(400);
    check(await shown(page, GONE) === 0, `${label}: archived chat leaves the list at once`);
    check(server.get(GONE).archived === true, `${label}: the box has it archived`, server.writes.filter(w => w.id === GONE));
    await archiveByMenu(page, desktop, BACK); await sleep(400);
    await page.evaluate(id => window.WizLive.restore(id), BACK); await sleep(400);
    check(server.get(BACK).archived === false, `${label}: the restored chat is un-archived on the box`);
    await refresh(page); await sleep(500);
    check(await shown(page, GONE) === 0, `${label}: still archived after a refused list read`);
    // --- the app is closed and opened again, later than the 60 s hold ---
    await relaunch(page, boot); await sleep(500);
    check(await shown(page, GONE) === 0, `${label}: still archived after reopening the app`, { shown: await shown(page, GONE) });
    check(await shown(page, BACK) === 1, `${label}: the restored chat is still in the list after reopening`);
    const t0 = Date.now();
    while (Date.now() - t0 < HOLD_WAIT) { await refresh(page); await sleep(4000); }
    check(await shown(page, GONE) === 0, `${label}: still archived ${Math.round(HOLD_WAIT / 1000)} s later`);
    await relaunch(page, boot); await sleep(500);
    await shot('1-after-reopen');
    check(await shown(page, GONE) === 0, `${label}: still archived after reopening the app again past the hold window`, { shown: await shown(page, GONE) });
    check(await shown(page, BACK) === 1 && await shown(page, KEEP) === 1, `${label}: the other chats are still listed`);
    check(server.errors.length === 0, `${label}: no page errors`, server.errors);
  } catch (e) {
    if (process.env.QA_DEBUG) console.log(await page.evaluate(id => [...document.querySelectorAll(`[data-sid="${id}"], [data-chopen="${id}"]`)].map(n => n.outerHTML.slice(0, 300) + ' @' + (n.parentElement?.className || '')).join('\n'), GONE).catch(String));
    check(false, `${label}: harness`, String(e.stack || e).split('\n').slice(0, 4).join(' | ')); try { await shot('error'); } catch {} }
  finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try {
    const only = process.env.QA_ONLY;
    await Promise.all([only !== 'desktop' && scenario(browser, false), only !== 'phone' && scenario(browser, true)].filter(Boolean));
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(OUT, `results-${SWITCH ? 'on' : 'off'}.json`), JSON.stringify({ tree: TREE, results }, null, 2));
  console.log(`${results.filter(r => r.ok).length} passed, ${failures.length} failed`);
  process.exitCode = failures.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 2; });
