'use strict';
// The Chats + Messenger desktop view (wizard-ux issue 2119, switch wizard/chats-messenger-view) in a real browser, on a
// synthetic box (no owner reads or writes reach a real one) with a synthetic Messenger app that is one column under
// 700 px and a synthetic Notes app. 1440x900 and a 1280x800 laptop.
// Switch on, started in AI apps and in Desks: those views are exactly as with the switch off (no layer, nothing routed);
// Shell view lists a third choice, Chats + Messenger. Picked from Settings: Chats is a column on the left and Messenger
// one on the right, both open with no click, 412 px, no edge tabs and no ✕; the desk (Home) fills the room between
// them; a row opens the chat in the same column, Back returns to the list; Messenger opens a chat in its column; an app
// opened from the launcher and a link in a reply both open in the middle, never over a column; dragging the left
// column's inner edge widens it and the desk shrinks, kept after a reload; ⤢ makes a column full width, Esc and ⤢ put it
// back; picking AI apps again closes both columns. Switch off with the view picked before: Desks or AI apps as stored,
// no third choice, no layer.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-chats-messenger-view.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chats-messenger-view.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-messenger-view-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [
  { id: 'qa-1', title: 'Launch checklist', at: now - 5 * 36e5, preview: 'Which date works?' },
  { id: 'qa-2', title: 'Weekend plans', at: now - 60 * 6e4, preview: 'Here is a plan.' },
].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: s.preview, model: 'synthetic-hotkeys', provider: 'openai-codex' }));
const MESSENGER = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Messenger</title><style>
body{margin:0;font:15px system-ui;background:#101018;color:#eee}#list,#thread{position:absolute;inset:0;padding:12px}
.row{padding:12px;border-bottom:1px solid #333;cursor:pointer}#thread{display:none}
@media (min-width:700px){#list{right:auto;width:300px;border-right:1px solid #333}#thread{display:block;left:324px}}
body.open #list{display:none}body.open #thread{display:block}@media (min-width:700px){body.open #list{display:block}}
</style></head><body><div id="list"><h3>Messenger</h3><div class="row" data-t="Anna">Anna</div><div class="row" data-t="Ben">Ben</div></div>
<div id="thread"><button id="back">Back</button><h3 id="who">Pick a chat</h3></div>
<script>window.qaBoot=Math.random().toString(36).slice(2);for(const r of document.querySelectorAll('.row'))r.onclick=()=>{document.body.classList.add('open');who.textContent=r.dataset.t};back.onclick=()=>document.body.classList.remove('open');</script></body></html>`;
const NOTES = '<!doctype html><html><head><title>Notes</title></head><body style="margin:0;font:15px system-ui;background:#fdf6e3"><h3 id="page">Notes</h3><script>page.textContent = "Notes " + location.pathname</script></body></html>';
async function boot(browser, { view, on, cm = false, width = 1440, height = 900 }) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  const entry = { errors: [], refused: [] };
  await context.routeWebSocket('**/*', w => w.close());
  const mix = { 'wizard/desktop-chats': true, ...(on ? { 'wizard/chats-messenger-view': true } : {}) };
  await context.addInitScript(({ view, mix, cm }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': view, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, views: { desktop: view === 'ai-apps' ? 'miguel/ai-apps' : '' } }), ...(cm ? { 'wos.desktop-view.cm.v1': '1' } : {}) })) localStorage.setItem(k, v);
  }, { view, mix, cm });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push(q.url()); return r.abort(); }
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
      entry.refused.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'refused' } });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', repo: 'humanitylabs-org/wizard-messenger' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json', repo: 'humanitylabs-org/wizard-notes' }, { id: 'music', name: 'Music', url: '/music/', source: 'apps.json', repo: 'humanitylabs-org/wizard-music' }] } });
    if (p.startsWith('/messenger/')) return r.fulfill({ body: MESSENGER, contentType: 'text/html' });
    if (p.startsWith('/notes/')) return r.fulfill({ body: NOTES, contentType: 'text/html' });
    if (p.startsWith('/music/')) return r.fulfill({ body: NOTES.replace(/Notes/g, 'Music'), contentType: 'text/html' });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask about ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview + (s.id === 'qa-1' ? ' Open [today in Notes](' + origin + '/notes/today) to see it.' : ''), timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.messenger, null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  return { context, page, entry };
}
module.exports = { boot, nap, out, origin };
const SIZES = (process.env.QA_SIZES || '1440x900,1280x800').split(',').map(s => s.split('x').map(Number));
const box = async (page, sel) => page.locator(sel).first().boundingBox();
const L = '#twinLayer > .win.twin[data-twin="left"]', R = '#twinLayer > .win.twin[data-twin="right"]';
const near = (a, b, d = 2) => Math.abs(a - b) <= d;
const layerShown = page => page.evaluate(() => { const l = document.getElementById('twinLayer'); return !!l && !l.hidden && !!l.querySelector('.win.twin:not([hidden])'); });
// What AI apps / Desks look like: no layer, a chat and Messenger open where they always did.
async function asBefore(page, r, label) {
  assert.equal(await layerShown(page), false, label + ': no docked columns');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.deskView || ''), '', label + ': not the third view');
  await page.evaluate(() => window.__wux.openThread('qa-1')); await nap(800);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.messenger)); await nap(800);
  assert.equal(await layerShown(page), false, label + ': a chat and Messenger open as before');
  r[label] = await page.evaluate(() => Object.values(window.__wux.wins).map(w => w.app + ':' + (w.appId || w.thread || '')).sort());
}
async function pickView(page, id) {
  // Settings › Appearance › Shell view: the radio row itself
  await page.evaluate(() => window.__wux.openSettings('look')); await nap(700);
  const row = page.locator(`[data-desktop-view="${id}"]`).first();
  await row.waitFor({ timeout: 8000 }); await row.click(); await nap(1500);
  await page.evaluate(() => window.__wux.closeSettings()); await nap(500);
}
async function caseView(page, W, H, report, start) {
  const r = { case: 'on', start, size: `${W}x${H}` }; report.push(r);
  assert.equal(await layerShown(page), false, 'switch on, ' + start + ': no docked columns');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.deskView || ''), '', 'switch on, ' + start + ': not the third view');
  r.views = await page.evaluate(() => window.WosExperience.desktopViews.map(v => v.id + ':' + v.name));
  assert.deepEqual(r.views.map(v => v.split(':')[0]), ['classic', 'ai-apps', 'chats-messenger'], 'Shell view offers the third view');
  if (W === 1440) await page.screenshot({ path: path.join(out, `${start}-${W}-before.png`) });
  await pickView(page, 'chats-messenger');
  await page.locator(L).waitFor({ timeout: 10000 }); await page.locator(R).waitFor({ timeout: 10000 }); await nap(800);
  r.desktopView = await page.evaluate(() => window.WosExperience.desktopView);
  assert.equal(r.desktopView, 'chats-messenger');
  const stage = await box(page, '#stage');
  // 1. Both columns open with no click, phone width, at the edges; no tabs, no ✕.
  const lb = await box(page, L), rb = await box(page, R);
  r.left = { x: Math.round(lb.x - stage.x), w: Math.round(lb.width) }; r.right = { x: Math.round(rb.x - stage.x), w: Math.round(rb.width) };
  assert.ok(near(lb.width, 412) && near(rb.width, 412), 'both columns 412 px: ' + lb.width + ' / ' + rb.width);
  assert.ok(lb.x - stage.x <= 9 && stage.x + stage.width - (rb.x + rb.width) <= 9, 'columns at the edges');
  assert.equal(await page.locator('#twinLayer .twin-tab, #twinLayer [data-twintab]').count(), 0, 'no edge tabs');
  assert.equal(await page.locator('#twinLayer .wbar [data-wact="close"]').count(), 0, 'no ✕ on a column');
  // 2. The desk between them, never covered.
  const mid = async () => { const sel = await page.evaluate(() => { const h = document.getElementById('desktopHome'); return h && !h.hidden && h.getClientRects().length ? '#desktopHome' : '#stage > .wsp.on, #stage > .wsp:not([hidden])'; }); return box(page, sel); };
  let m = await mid(); r.middle = { x: Math.round(m.x - stage.x), w: Math.round(m.width) };
  assert.ok(m.x >= lb.x + lb.width - 1 && m.x + m.width <= rb.x + 1, 'the desk sits between the columns: ' + JSON.stringify(r.middle));
  // Chats is the left column only: a desk's own Chats window steps aside (kept for Desks).
  const deskChats = () => page.evaluate(() => [...document.querySelectorAll('#stage > .wsp .dchats')].filter(n => n.checkVisibility({ opacityProperty: true, visibilityProperty: true })).length);
  r.deskChats = await deskChats();
  assert.equal(r.deskChats, 0, 'no second Chats in the middle');
  if (W === 1440) await page.screenshot({ path: path.join(out, `${start}-${W}-view.png`) });
  // 3. Chats column: a row opens the chat in the same column; Back returns to the list.
  await page.locator(`${L} .pane-list [data-chopen="qa-2"]`).first().click(); await nap(700);
  assert.ok(await page.locator(`${L} .pane-main .ch-msgs`).filter({ hasText: 'Here is a plan.' }).count(), 'the chat opened in the column');
  assert.ok(!(await page.locator(`${L} .pane-list`).isVisible()), 'one column: the list steps aside');
  await page.locator(`${L} .pane-main .ch-back`).first().click(); await nap(500);
  assert.ok(await page.locator(`${L} .pane-list`).isVisible(), 'Back: the list again');
  // Messenger column: its own narrow layout, a chat and back.
  const fr = page.frameLocator(`${R} iframe`);
  await fr.locator('.row[data-t="Anna"]').click(); await nap(300);
  assert.equal(await fr.locator('#who').innerText(), 'Anna', 'Messenger opened the chat in its column');
  assert.ok(!(await fr.locator('#list').isVisible()), 'Messenger at phone width: one column');
  await fr.locator('#back').click();
  // 4. A link in a reply opens the app in the middle, not in a column.
  // One app in the middle (wizard-ux issue 2551): Music open on a desk, Home in front, then a link in a chat: the
  // linked app gets a desk of its own, never tiled beside Music.
  const deskApps = () => page.evaluate(() => [...document.querySelectorAll('#stage > .wsp .win')].filter(n => n.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map(n => window.__wux.wins[n.dataset.win]?.appId || n.dataset.win));
  const deskOf = id => page.evaluate(id => window.__wux.ws.findIndex(d => d.wins.some(w => window.__wux.wins[w]?.appId === id)), id);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.music)); await nap(900);
  r.musicDesk = await deskApps();
  assert.deepEqual(r.musicDesk, ['music'], 'Music alone in the middle: ' + JSON.stringify(r.musicDesk));
  await page.evaluate(() => window.__wux.goHome()); await nap(600);
  await page.locator(`${L} .pane-list [data-chopen="qa-1"]`).first().click(); await nap(900);
  const link = page.locator(`${L} .pane-main .ch-msgs a`).filter({ hasText: 'today in Notes' }).first();
  await link.click(); await nap(1500);
  r.linkDesk = await deskApps();
  if (W === 1440) await page.screenshot({ path: path.join(out, `${start}-${W}-link.png`) });
  assert.deepEqual(r.linkDesk, ['notes'], 'the linked app alone in the middle, not beside Music: ' + JSON.stringify(r.linkDesk));
  assert.notEqual(await deskOf('notes'), await deskOf('music'), 'Notes and Music on different desks');
  const desks = await page.evaluate(() => window.__wux.ws.length);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.music)); await nap(900);
  r.musicAgain = { cur: await page.evaluate(() => window.__wux.cur), desk: await deskOf('music'), desks: await page.evaluate(() => window.__wux.ws.length), shown: await deskApps() };
  assert.deepEqual(r.musicAgain, { cur: r.musicAgain.desk, desk: r.musicAgain.desk, desks, shown: ['music'] }, 'opening Music again goes to its desk, no new desk: ' + JSON.stringify(r.musicAgain));
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(900);
  assert.deepEqual(await deskApps(), ['notes'], 'and Notes again goes back to its desk');
  // the same link again, from Music's desk: to Notes' desk and that page, never a second Notes on a new desk
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.music)); await nap(700);
  await link.click(); await nap(1200);
  r.linkAgain = { desks: await page.evaluate(() => window.__wux.ws.length), shown: await deskApps(), notes: await page.evaluate(() => Object.values(window.__wux.wins).filter(w => w.appId === 'notes').length) };
  assert.deepEqual(r.linkAgain, { desks, shown: ['notes'], notes: 1 }, 'a link to an open app goes to its desk: ' + JSON.stringify(r.linkAgain));
  const notes = page.locator('#stage > .wsp .win[data-app="frame"], #stage > .wsp .win').filter({ has: page.locator('iframe[src*="/notes/"]') }).first();
  await notes.waitFor({ timeout: 8000 });
  let nb = await notes.boundingBox(); r.linkApp = { x: Math.round(nb.x - stage.x), w: Math.round(nb.width) };
  assert.ok(nb.x >= lb.x + lb.width - 1 && nb.x + nb.width <= rb.x + 1, 'the linked app opened in the middle: ' + JSON.stringify(r.linkApp));
  assert.ok(await page.locator(L).isVisible() && await page.locator(R).isVisible(), 'both columns still there');
  assert.ok(near((await box(page, L)).width, 412) && near((await box(page, R)).width, 412), 'columns unchanged');
  if (W === 1440) await page.screenshot({ path: path.join(out, `${start}-${W}-after.png`) });
  // and an app opened from the shell (the launcher's open) lands there too
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(700);
  nb = await notes.boundingBox(); assert.ok(nb.x >= lb.x + lb.width - 1 && nb.x + nb.width <= rb.x + 1, 'an opened app stays in the middle');
  // 5. Drag the left column's inner edge 100 px right: it widens, the desk shrinks; kept after a reload.
  // Resizing a column never reloads or moves the other column's app (wizard-ux issue 2148): Messenger keeps its open
  // chat, no iframe load, the same page (boot id), and the layer is never re-inserted.
  await fr.locator('.row[data-t="Ben"]').click(); await nap(200);
  const bootId = () => fr.locator('html').evaluate(() => window.qaBoot);
  const boot0 = await bootId();
  await page.evaluate(() => {
    window.qaLoads = 0; window.qaMoves = 0;
    document.addEventListener('load', e => { if (e.target.tagName === 'IFRAME' && e.target.closest('#twinLayer')) window.qaLoads++; }, true);
    window.qaObs = new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.id === 'twinLayer') window.qaMoves++; });
    window.qaObs.observe(document.getElementById('stage'), { childList: true });
  });
  const g = await box(page, '#twinLayer > .twin-grip[data-twingrip="left"]');
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(g.x + g.width / 2 + i * 10, g.y + g.height / 2); await nap(20); }
  await page.mouse.up(); await nap(600);
  const lw = (await box(page, L)).width; r.dragged = Math.round(lw);
  const most = stage.width - (412 + 16) - 16 - 360;   // the desk keeps at least 360 px
  assert.ok(near(lw, Math.min(512, most), 5), 'dragged to about ' + Math.min(512, most) + ' px: ' + lw);
  nb = await notes.boundingBox(); assert.ok(nb.x >= stage.x + lw + 8 - 1, 'the desk moved over for the wider column');
  // and the right column's edge: Messenger itself widens and narrows, but is never reloaded
  const gr = await box(page, '#twinLayer > .twin-grip[data-twingrip="right"]');
  await page.mouse.move(gr.x + gr.width / 2, gr.y + gr.height / 2); await page.mouse.down();
  for (let i = 1; i <= 5; i++) { await page.mouse.move(gr.x + gr.width / 2 - i * 10, gr.y + gr.height / 2); await nap(20); }
  await page.mouse.up(); await nap(400);
  r.draggedRight = Math.round((await box(page, R)).width);
  assert.ok(r.draggedRight >= 411 && r.draggedRight <= 412 + 60, 'the right edge widens Messenger as far as the desk allows: ' + r.draggedRight);
  await page.locator('#twinLayer > .twin-grip[data-twingrip="right"]').dblclick(); await nap(500);   // back to 412
  r.resizeKeeps = { loads: await page.evaluate(() => window.qaLoads), moves: await page.evaluate(() => window.qaMoves), sameBoot: (await bootId()) === boot0, chat: await fr.locator('#who').innerText() };
  assert.deepEqual(r.resizeKeeps, { loads: 0, moves: 0, sameBoot: true, chat: 'Ben' }, 'resizing never reloads Messenger: ' + JSON.stringify(r.resizeKeeps));
  assert.ok(near((await box(page, R)).width, 412), 'double click: Messenger back to 412');
  // 6. Full width with ⤢; Esc and ⤢ put it back.
  await page.locator(`${L} > .wbar [data-wact="twin-full"]`).click(); await nap(500);
  r.full = Math.round((await box(page, L)).width);
  assert.ok(r.full >= stage.width - 20, 'full width fills the desktop: ' + r.full);
  if (W === 1440) await page.screenshot({ path: path.join(out, `${start}-${W}-full.png`) });
  await page.locator(`${L} .pane-main textarea`).first().focus(); await page.keyboard.press('Escape'); await nap(500);
  r.escBack = Math.round((await box(page, L)).width);
  assert.ok(near(r.escBack, lw, 2), 'Esc: back to the column');
  await page.locator(`${R} > .wbar [data-wact="twin-full"]`).click(); await nap(500);
  assert.ok((await box(page, R)).width >= stage.width - 20, 'Messenger full width');
  await page.locator(`${R} > .wbar [data-wact="twin-full"]`).click(); await nap(500);
  assert.ok(near((await box(page, R)).width, 412), 'the same button puts Messenger back');
  // Kept across a reload: the view, both columns and the dragged width.
  await page.reload(); await page.waitForFunction(() => window.__wux && document.getElementById('twinLayer')?.querySelectorAll('.win.twin:not([hidden])').length === 2, null, { timeout: 20000 }); await nap(1200);
  r.reload = { left: Math.round((await box(page, L)).width), right: Math.round((await box(page, R)).width), view: await page.evaluate(() => window.WosExperience.desktopView) };
  assert.ok(near(r.reload.left, lw, 2) && near(r.reload.right, 412) && r.reload.view === 'chats-messenger', 'kept after a reload: ' + JSON.stringify(r.reload));
  // A narrow desktop (a split screen): both columns shrink together, never under 240 px, and the desk keeps room.
  await page.setViewportSize({ width: 960, height: H }); await nap(900);
  const nl = await box(page, L), nr = await box(page, R), ns = await box(page, '#stage');
  r.narrow = { left: Math.round(nl.width), right: Math.round(nr.width), middle: Math.round(nr.x - (nl.x + nl.width)) };
  assert.ok(nl.width >= 239 && nr.width >= 239 && nl.width < lw && nr.width < 412, 'narrow: both columns shrink: ' + JSON.stringify(r.narrow));
  assert.ok(r.narrow.middle >= 300 && nr.x + nr.width <= ns.x + ns.width + 1, 'narrow: the desk keeps its room: ' + JSON.stringify(r.narrow));
  await page.setViewportSize({ width: W, height: H }); await nap(900);
  assert.ok(near((await box(page, L)).width, lw, 2), 'wide again: the kept width');
  // 7. Picking the start view again: exactly as before, no columns.
  await pickView(page, start);
  assert.equal(await layerShown(page), false, 'back in ' + start + ': no columns');
  assert.equal(await page.evaluate(() => window.WosExperience.desktopView), start);
  // (the apps opened in the view each kept their own desk: go to the one holding the desk's Chats)
  if (start === 'classic') { await page.evaluate(() => window.__wux.goWs(window.__wux.ws.findIndex(d => d.wins.some(id => window.__wux.wins[id]?.app === 'chats')))); await nap(600); }
  if (start === 'classic') assert.equal(await deskChats(), 1, 'back in Desks: the desk\'s own Chats window is back');
  await asBefore(page, r, start + '-after');
  r.pass = true;
}
async function caseOff(page, W, H, report, start) {
  const r = { case: 'off (third view picked before)', start, size: `${W}x${H}` }; report.push(r);
  r.views = await page.evaluate(() => window.WosExperience.desktopViews.map(v => v.id));
  assert.deepEqual(r.views, ['classic', 'ai-apps'], 'switch off: only AI apps and Desks');
  r.desktopView = await page.evaluate(() => window.WosExperience.desktopView);
  assert.equal(r.desktopView, start, 'switch off: the stored view');
  await asBefore(page, r, 'off');
  if (W === 1440) await page.screenshot({ path: path.join(out, `off-${start}-${W}.png`) });
  r.pass = true;
}
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const [W, H] of SIZES) for (const start of ['ai-apps', 'classic']) for (const on of [true, false]) {
      const { context, page, entry } = await boot(browser, { view: start, on, cm: !on, width: W, height: H });
      try { await (on ? caseView : caseOff)(page, W, H, report, start); }
      finally { report[report.length - 1].errors = entry.errors; report[report.length - 1].refused = entry.refused; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 1)); }
  for (const r of report) assert.deepEqual(r.errors, [], 'no page errors');
})().catch(e => { console.error(e); process.exit(1); });
