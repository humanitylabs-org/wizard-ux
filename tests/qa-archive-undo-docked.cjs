'use strict';
// The archive Undo covers nothing and is never a row of the list (wizard-ux issue 2595; James, 8 Dec 2026: "it blocks
// the inbox and sent tabs, so I can't navigate those until that disappears"; wizard-ux issue 2625; James, 9 Dec 2026:
// "I think it's better at the bottom of the screen. Just do it above the inbox and sent tabs"). Real browser,
// synthetic box only (every write answered here, no other origin, service workers blocked). Phone 412x915 in two
// skins; the desktop with a Chats window.
//   1. Phone, archive from the row menu: no row takes the chat's slot; the Undo is a pill docked in the Chats window,
//      its bottom edge at or above the tab bar's top (within 16 px), centred, opaque, role=status, says the title,
//      and every tab's centre hits that tab.
//   2. Undo brings the chat back between the same neighbours.
//   3. Archive, then tap Sent at once: Sent opens on that first tap and the Undo goes.
//   4. Archive from inside the thread: back on the list the same docked pill above the tabs, no row, the tabs hit.
//   5. The Undo is still there 4.5 s after the archive and gone by 5.5 s.
//   7. A chat with no row on screen (a background job's thread): the same docked pill; its Undo restores it.
//   6. Desktop (Classic and AI apps): archive from the open thread: the pill is inside the Chats window above its
//      bottom edge, never over a tab, never a row of the list.
// Usage: QA_PLAYWRIGHT=<module> [QA_TREE=<checkout>] [QA_OUT=dir] [QA_SKINS=nebula,obsidian-light] node tests/qa-archive-undo-docked.cjs
// Negative control: QA_EXPECT=broken QA_TREE=<a checkout of main before the fix> fails 1, 4 and 5.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs'); // (it honours QA_PLAYWRIGHT)
const TREE = path.resolve(process.env.QA_TREE || path.join(__dirname, '..'));
const OUT = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'archive-undo-docked');
const BROKEN = process.env.QA_EXPECT === 'broken';
const origin = 'https://archive-undo-2595.test', prefix = '/wizard-os-home/';
fs.mkdirSync(OUT, { recursive: true });
const mime = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : 'text/html';
const now = Date.now() / 1000, sleep = ms => new Promise(r => setTimeout(r, ms));
const mkRow = (id, title, age) => ({ id, title, source: 'wizard-mobile', status: 'completed', archived: false, hidden: false, message_count: 2, started_at: now - age - 60, last_active: now - age, wizard_last_user_at: now - age - 30, wizard_last_assistant_at: now - age, preview: 'Synthetic reply for ' + title });
const results = [], failures = [];
// Records each check; outside QA_EXPECT=broken a failed one also stops its scenario (the harness line records why).
const assertSeen = (ok, name, detail) => { results.push({ ok: !!ok, name, detail }); console.log(ok ? 'PASS' : 'FAIL', name, ok || detail === undefined ? '' : JSON.stringify(detail)); if (!ok) failures.push(name); if (!BROKEN) assert.ok(ok, name); };

async function open(browser, { desktop, skin, view = 'classic' }) {
  const ctx = await browser.newContext(desktop ? { viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' } : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const rows = [mkRow('qa-a', 'Alpha plan', 30), mkRow('qa-b', 'Archive me', 60), mkRow('qa-c', 'Keep two', 240), { ...mkRow('qa-h', 'Background job', 90), hidden: true }], errors = [];
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), m = q.method();
    if (u.origin !== origin || u.pathname.includes('/v1/runs')) return r.abort();
    if (u.pathname.startsWith(prefix)) {
      const rel = decodeURIComponent(u.pathname.slice(prefix.length) || (desktop ? 'desktop.html' : 'index.html')), abs = path.resolve(TREE, 'web', rel);
      if (!abs.startsWith(path.join(TREE, 'web') + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return r.fulfill({ status: 404, body: 'missing' });
      return r.fulfill({ body: fs.readFileSync(abs), contentType: mime(rel) });
    }
    const sp = u.pathname.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)$/);
    if (m === 'PATCH' && sp) { const b = JSON.parse(q.postData() || '{}'), row = rows.find(x => x.id === decodeURIComponent(sp[1])); if (row && 'archived' in b) row.archived = !!b.archived; return r.fulfill({ json: { ok: true } }); }
    if (m !== 'GET' && m !== 'HEAD') return r.fulfill({ json: { ok: true, state: { initializedAt: 1, threads: {} } } });
    if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: JSON.parse(JSON.stringify(rows)), has_more: false, limit: 100, offset: 0, snapshot: 'qa-' + rows.map(x => x.id + x.archived).join() } });
    const msgs = u.pathname.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)\/messages$/);
    if (msgs) return r.fulfill({ json: { object: 'list', has_more: false, data: [{ id: 1, session_id: msgs[1], role: 'user', content: 'Synthetic question', timestamp: now - 90 }, { id: 2, session_id: msgs[1], role: 'assistant', content: 'Synthetic answer', timestamp: now - 60 }] } });
    if (sp) return r.fulfill({ json: { session: rows.find(x => x.id === decodeURIComponent(sp[1])) || {} } });
    if (u.pathname === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { spaces: [], pinnedChats: [], migrations: { 'launcher.v1': true, 'launcher-seed-v1': true } } });
    if (u.pathname === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (u.pathname === '/wizard/hermes/api/model/options') return r.fulfill({ json: { provider: 'fixture', providers: [{ slug: 'fixture', authenticated: true, models: [] }] } });
    if (u.pathname === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    return r.fulfill({ json: {} });
  });
  await ctx.addInitScript(({ desktop, skin, view }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.shell': desktop ? 'desktop' : 'phone' })) localStorage.setItem(k, v);
    if (desktop) localStorage.setItem('wos.desktop-view.v1', view);
  }, { desktop, skin, view });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (desktop ? 'desktop.html' : ''), { waitUntil: 'load' });
  await page.waitForFunction(() => window.WizLive?.ok && window.WizLive.session?.('qa-b'));
  return { ctx, page, rows, errors };
}
async function showList(page) {
  await page.evaluate(() => {
    document.getElementById('wosWelcome')?.remove();
    const a = window.__wux || window.__wos, w = Object.values(a.wins || {}).find(w => w.app === 'chats');
    if (!a.desks) { if (w?.thread) a.chats?.threadBack?.(w); return; } // the desktop: its Chats window is open
    if (w) { a.goDesk(a.desks.findIndex(d => d.wins.includes(w.id))); a.focusWin(w.id); if (w.thread) a.chats.threadBack?.(w); a.chats.renderChats(w); }
    else a.openApp(WizCore.apps('mobile').APPS.find(x => x.id === 'wizard'));
  });
  await page.waitForSelector('.ch-list [data-chopen="qa-b"]'); await sleep(600);
  await page.evaluate(() => document.getElementById('wosWelcome')?.remove());
}
// What a person sees: the Undo's place, the list's order around it, and whether each tab's centre is that tab.
const look = page => page.evaluate(() => {
  const vis = n => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const u = [...document.querySelectorAll('.ch-undo')].find(vis) || null, ur = u?.getBoundingClientRect();
  const tabs = [...document.querySelectorAll('[data-chpill], [data-chtab]')].filter(vis).map(b => { const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { tab: b.dataset.chpill || b.dataset.chtab, ok: !!hit && (hit === b || b.contains(hit)) }; });
  const list = document.querySelector('.ch-list:not(.ch-side)'), order = list ? [...list.querySelectorAll('[data-chopen], .ch-undo')].filter(vis).map(n => n.matches('.ch-undo') ? 'UNDO' : n.dataset.chopen).filter((v, i, a) => a.indexOf(v) === i) : [];
  const win = u?.closest('.win') || u?.closest('[data-chats]'), wr = win?.getBoundingClientRect(); // (the AI apps view: its Chats column)
  const bars = [...document.querySelectorAll('.ch-pdock .ch-pbar, .ch-tabbar')].filter(vis).map(b => b.getBoundingClientRect()), over = !!ur && bars.some(b => ur.bottom > b.top && ur.top < b.bottom && ur.right > b.left && ur.left < b.right);
  const hr = wr, top = bars.length ? Math.min(...bars.map(b => b.top)) : null;
  const gap = ur && top !== null ? Math.round(top - ur.bottom) : null, centred = !!ur && !!hr && Math.abs((ur.left + ur.right) / 2 - (hr.left + hr.right) / 2) <= 2;
  return { rows: document.querySelectorAll('.ch-undo-row').length, undo: u ? { text: u.textContent.trim(), h: Math.round(ur.height), gap, centred, inList: !!u.closest('.ch-list'), inWin: !!win, within: wr ? ur.top >= wr.top && ur.bottom <= wr.bottom && ur.left >= wr.left && ur.right <= wr.right : false, bg: getComputedStyle(u).backgroundImage !== 'none' || !/rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(u).backgroundColor), role: u.getAttribute('role'), over } : null, tabs, order };
});
async function archiveFromMenu(page) {
  await page.locator('.ch-list [data-chopen="qa-b"]').first().dispatchEvent('contextmenu');
  await page.locator('[data-rsact="done"]').first().click(); await sleep(250);
}

// owner-correction: humanitylabs-org/wizard-ux#2595 · 2026-12-08 · "the problem is right now it blocks the inbox and sent tabs, so I can't navigate those until that disappears"
async function phone(browser, skin) {
  const L = `phone/${skin}`, { ctx, page, errors } = await open(browser, { desktop: false, skin });
  // The pill a person sees after an archive: docked, not in the list, its bottom 0-16 px above the tab bar, centred.
  const docked = v => !!v.undo && v.rows === 0 && !v.undo.inList && v.undo.inWin && v.undo.within && !v.undo.over && v.undo.gap !== null && v.undo.gap >= 0 && v.undo.gap <= 16 && v.undo.centred;
  try {
    await showList(page);
    await archiveFromMenu(page);
    let v = await look(page);
    await page.screenshot({ path: path.join(OUT, `${L.replace('/', '-')}-1-archived.png`) });
    assertSeen(docked(v) && v.order.join() === 'qa-a,qa-c', `${L}: 1 no row in the chat's slot; the Undo is docked right above the tab bar, centred`, v);
    assertSeen(v.undo && /Archived/.test(v.undo.text) && /Archive me/.test(v.undo.text) && v.undo.role === 'status' && v.undo.bg, `${L}: 1 the pill is opaque, says Archived and the title, role=status`, v.undo);
    assertSeen(v.tabs.length >= 2 && v.tabs.every(t => t.ok), `${L}: 1 every tab's centre hits that tab`, v.tabs);
    await page.locator('.ch-undo [data-chundo]').click(); await sleep(1200);
    v = await look(page);
    assertSeen(!v.undo && v.order.join() === 'qa-a,qa-b,qa-c', `${L}: 2 Undo restores the chat between the same neighbours`, v);
    await archiveFromMenu(page);
    const t0 = Date.now(); await page.locator('[data-chpill="sent"], [data-chtab="sent"]').first().click({ timeout: 1000 }); const took = Date.now() - t0;
    await sleep(300);
    const sent = await page.evaluate(() => !!document.querySelector('[data-chpill="sent"][aria-selected="true"], [data-chtab="sent"][aria-selected="true"]'));
    v = await look(page);
    assertSeen(sent && took < 1000 && !v.undo, `${L}: 3 Sent opens on the first tap right after an archive, the Undo goes`, { sent, took, undo: v.undo });
    await page.screenshot({ path: path.join(OUT, `${L.replace('/', '-')}-3-sent.png`) });
    await page.locator('[data-chpill="inbox"], [data-chtab="inbox"]').first().click(); await sleep(600);
    await page.evaluate(() => (window.WizLive).restore('qa-b', { source: 'undo' })); await sleep(900); // back in Inbox for 4
    await page.evaluate(() => { const a = window.__wux || window.__wos; a.openThread ? a.openThread('qa-b') : a.openWizardThread('qa-b'); });
    await page.waitForSelector('[data-chact="done"]:visible'); await sleep(500);
    const at = Date.now();
    await page.locator('[data-chact="done"]:visible').first().click(); await sleep(700);
    v = await look(page);
    await page.screenshot({ path: path.join(OUT, `${L.replace('/', '-')}-4-from-thread.png`) });
    assertSeen(docked(v) && v.order.join() === 'qa-a,qa-c' && v.tabs.every(t => t.ok), `${L}: 4 archived inside the thread: back on the list the same docked pill, no row, tabs hit`, v);
    await sleep(Math.max(0, 4500 - (Date.now() - at)));
    assertSeen(!!(await look(page)).undo, `${L}: 5 Undo still offered 4.5 s after the archive`);
    await sleep(Math.max(0, 5500 - (Date.now() - at)));
    assertSeen(!(await look(page)).undo, `${L}: 5 Undo gone by 5.5 s`);
    // 7. A chat with no row in the list (a background job's thread): the same docked pill, never on the tab bar.
    await page.evaluate(() => { const a = window.__wux || window.__wos; a.openThread ? a.openThread('qa-h') : a.openWizardThread('qa-h'); });
    await page.waitForSelector('[data-chact="done"]:visible'); await sleep(500);
    await page.locator('[data-chact="done"]:visible').first().click(); await sleep(700);
    v = await look(page);
    await page.screenshot({ path: path.join(OUT, `${L.replace('/', '-')}-7-docked.png`) });
    assertSeen(docked(v) && v.tabs.length >= 2 && v.tabs.every(t => t.ok), `${L}: 7 no row on screen: the same docked pill above the tab bar, tabs hit`, v);
    await page.locator('.ch-undo [data-chundo]').click(); await sleep(1200);
    assertSeen(await page.evaluate(() => !window.WizLive.session('qa-h')?.archived), `${L}: 7 its Undo restores the chat`);
    assertSeen(errors.length === 0, `${L}: no page errors`, errors);
  } catch (e) { if (e.code !== 'ERR_ASSERTION') assertSeen(false, `${L}: harness`, String(e.stack || e).split('\n').slice(0, 4).join(' | ')); try { await page.screenshot({ path: path.join(OUT, `${L.replace('/', '-')}-error.png`) }); } catch {} }
  finally { await ctx.close(); }
}
async function desktop(browser, skin, view) {
  const L = `desktop-${view}/${skin}`, { ctx, page, errors } = await open(browser, { desktop: true, skin, view });
  try {
    if (view === 'classic') await showList(page); else { await page.evaluate(() => document.getElementById('wosWelcome')?.remove()); await page.waitForSelector('.aad-rw[data-sid="qa-b"], [data-chopen="qa-b"]'); }
    await page.evaluate(() => { const a = window.__wux || window.__wos; a.openThread ? a.openThread('qa-b') : a.openWizardThread('qa-b'); });
    await page.waitForSelector('[data-chact="done"]:visible'); await sleep(500);
    await page.locator('[data-chact="done"]:visible').first().click(); await sleep(700);
    const v = await look(page);
    await page.screenshot({ path: path.join(OUT, `${L.replace('/', '-')}-6-thread.png`) });
    assertSeen(v.undo && v.rows === 0 && !v.undo.inList && v.undo.inWin && v.undo.within && !v.undo.over && v.undo.centred, `${L}: 6 the Undo is docked inside the Chats window above its bottom edge, no row in the list`, v.undo);
    assertSeen(v.tabs.every(t => t.ok), `${L}: 6 every tab's centre hits that tab`, v.tabs);
    assertSeen(errors.length === 0, `${L}: no page errors`, errors);
  } catch (e) { if (e.code !== 'ERR_ASSERTION') assertSeen(false, `${L}: harness`, String(e.stack || e).split('\n').slice(0, 4).join(' | ')); try { await page.screenshot({ path: path.join(OUT, `${L.replace('/', '-')}-error.png`) }); } catch {} }
  finally { await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  try {
    const skins = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
    for (const skin of skins) { if (process.env.QA_ONLY !== 'desktop') await phone(browser, skin); if (process.env.QA_ONLY !== 'phone') for (const view of ['classic', 'ai-apps']) await desktop(browser, skin, view); }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ tree: TREE, results }, null, 2));
  console.log(`${results.filter(r => r.ok).length} passed, ${failures.length} failed`);
  process.exitCode = failures.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 2; });
