'use strict';
// Dock position and pinned chats (wizard-ux issue 2147, switch wizard/desktop-dials) in a real browser, on a synthetic
// box (no owner reads or writes reach a real one) with a synthetic Messenger app and a synthetic Notes app, 1440x900.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-desktop-dials.cjs   (QA_WEB=<web> to run another build)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://desktop-dials.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'desktop-dials-evidence');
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
<script>for(const r of document.querySelectorAll('.row'))r.onclick=()=>{document.body.classList.add('open');who.textContent=r.dataset.t};back.onclick=()=>document.body.classList.remove('open');</script></body></html>`;
const NOTES = '<!doctype html><html><head><title>Notes</title></head><body style="margin:0;font:15px system-ui;background:#fdf6e3"><h3 id="page">Notes</h3><script>page.textContent = "Notes " + location.pathname</script></body></html>';
async function boot(browser, { view, on, cm = false, dials = null, mac = false, width = 1440, height = 900, more = {}, init = null }) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  const entry = { errors: [], refused: [] };
  await context.routeWebSocket('**/*', w => w.close());
  const mix = { 'wizard/desktop-chats': true, ...(on ? { 'wizard/desktop-dials': true } : {}), ...more };
  await context.addInitScript(({ view, mix, cm, dials, mac }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': view, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, views: { desktop: view === 'ai-apps' ? 'miguel/ai-apps' : '' } }), ...(cm ? { 'wos.desktop-view.cm.v1': '1' } : {}), ...(dials ? { 'wos.desktop-dials.v1': JSON.stringify(dials) } : {}) })) localStorage.setItem(k, v);
  }, { view, mix, cm, dials, mac });
  if (init) await context.addInitScript(init);
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push(q.url()); return r.abort(); }
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
      entry.refused.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'refused' } });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', repo: 'humanitylabs-org/wizard-messenger' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json', repo: 'humanitylabs-org/wizard-notes' }] } });
    if (p.startsWith('/messenger/')) return r.fulfill({ body: MESSENGER, contentType: 'text/html' });
    if (p.startsWith('/notes/')) return r.fulfill({ body: NOTES, contentType: 'text/html' });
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
const SHOTS = process.env.QA_SHOTS !== '0';
const box = async (page, sel) => page.locator(sel).first().boundingBox();
const L = '#twinLayer > .win.twin[data-twin="left"]', R = '#twinLayer > .win.twin[data-twin="right"]';
const near = (a, b, d = 3) => Math.abs(a - b) <= d;
const marks = page => page.evaluate(() => { const r = document.documentElement.dataset; return { dock: r.dock || '', pinned: r.pinned || '', deskView: r.deskView || '', layout: r.layout || '' }; });
const shown = (page, sel) => page.evaluate(s => { const n = document.querySelector(s); return !!n && !n.hidden && !!n.getClientRects().length && getComputedStyle(n).display !== 'none'; }, sel);
const cols = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#twinLayer > .win.twin')].filter(e => !e.hidden && !document.getElementById('twinLayer').hidden).map(e => [e.dataset.twin, { w: Math.round(e.getBoundingClientRect().width), fold: e.classList.contains('twin-fold'), wide: e.classList.contains('twin-wide') }])));
const dockDesks = page => page.evaluate(() => [...document.querySelectorAll('#wsList .ws[data-ws]')].filter(b => b.getClientRects().length).map(b => b.getAttribute('aria-label')));
const homeInCentre = page => page.evaluate(() => { const h = document.querySelector('#stage > .wsp:not([hidden]) > .home') || (!document.getElementById('desktopHome').hidden && document.getElementById('desktopHome')); return !!h && h.getClientRects().length > 0; });
async function settingsDial(page, attr, val) {
  await page.evaluate(() => window.__wux.openSettings('look')); await nap(800);
  const row = page.locator(`[${attr}="${val}"]`).first(); await row.waitFor({ timeout: 8000 }); await row.scrollIntoViewIfNeeded(); await row.click(); await nap(1200);
  await page.evaluate(() => window.__wux.closeSettings()); await nap(500);
}
// Where the dock (the app icons: #bar .bar-l) is. Away from the top the top bar itself stays at the top with the clock
// and buttons (try-wizard issue 211): only the app icons move.
async function barEdge(page) {
  const t = await box(page, '#bar'), b = await box(page, '#bar .bar-l'), W = page.viewportSize().width, H = page.viewportSize().height;
  const pos = await page.evaluate(() => getComputedStyle(document.querySelector('#bar .bar-l')).position);
  if (pos !== 'fixed') return t.y < 2 && t.height < 80 && b.y < t.height ? 'top' : JSON.stringify({ t, b });
  if (!(t.y < 2 && t.height < 80 && near(t.width, W))) return 'top bar moved: ' + JSON.stringify(t);
  const c = await box(page, '#status'); if (!(c.y < t.height)) return 'the status left the top bar: ' + JSON.stringify(c);
  const mid = (a, s, len) => near(a + s / 2, len / 2, 4);
  if (b.width < 80 && b.x < 12 && mid(b.y, b.height, H + t.height)) return 'left';
  if (b.width < 80 && W - (b.x + b.width) < 12 && mid(b.y, b.height, H + t.height)) return 'right';
  if (b.height < 80 && H - (b.y + b.height) < 12 && mid(b.x, b.width, W)) return 'bottom';
  return JSON.stringify(b);
}
// An empty part of the dock (its padding), for right-click and drag.
const dockSpot = async page => { const b = await box(page, '#bar .bar-l'); return b.width > b.height ? { x: b.x + b.width / 2, y: b.y + 2 } : { x: b.x + 2, y: b.y + b.height / 2 }; };
// Switch off: the three Shell views exactly as before, no dials anywhere.
async function caseOff(page, r, start) {
  r.marks = await marks(page);
  assert.equal(r.marks.dock, '', 'off: no dock mark'); assert.equal(r.marks.pinned, '', 'off: no pinned mark');
  assert.equal(await barEdge(page), start === 'classic' ? 'top' : await barEdge(page));
  assert.equal(await page.evaluate(() => window.WosExperience.dials ?? null), null, 'off: no dials');
  await page.evaluate(() => window.__wux.openSettings('look')); await nap(800);
  r.settings = { dials: await page.locator('[data-desktop-dials]').count(), views: await page.locator('[data-desktop-view]').count() };
  assert.equal(r.settings.dials, 0, 'off: Settings has no dials'); assert.ok(r.settings.views >= 2, 'off: Settings keeps Shell view');
  await page.evaluate(() => window.__wux.closeSettings()); await nap(400);
  r.view = await page.evaluate(() => window.WosExperience.desktopView);
  assert.equal(r.view, start, 'off: the view as stored');
  if (SHOTS) await page.screenshot({ path: path.join(out, `off-${start}.png`) });
}
async function caseOn(page, r) {
  // 7. The dials start from the view worn: AI apps = dock right + AI chats pinned.
  r.start = await marks(page);
  assert.deepEqual([r.start.dock, r.start.pinned, r.start.layout], ['right', 'ai', ''], 'AI apps starts as dock right + AI chats, on Desks');
  assert.equal(await barEdge(page), 'right', 'the dock is a rail on the right');
  // 3. AI chats pinned: wide enough for the list beside the open chat.
  let c = await cols(page); r.aiCols = c;
  assert.ok(c.left && !c.right && c.left.wide, 'AI chats is one wide column on the left: ' + JSON.stringify(c));
  // 4. Pinned, never docked: the Chats desk is not in the dock; the centre shows Home (6).
  r.aiDock = await dockDesks(page);
  assert.ok(!r.aiDock.some(l => /Chats/.test(l)), 'no Chats desk in the dock: ' + r.aiDock);
  assert.ok(await homeInCentre(page), 'nothing open: Home in the centre');
  if (SHOTS) await page.screenshot({ path: path.join(out, 'on-ai-apps.png') });
  // A chat opened anywhere opens in the column, list still beside it; ⌥1 (the Chats desk) focuses the column.
  await page.evaluate(() => window.__wux.openThread('qa-2')); await nap(900);
  assert.ok(await page.locator(`${L} .pane-main .ch-msgs`).filter({ hasText: 'Here is a plan.' }).count(), 'the chat opened in the column');
  assert.ok(await page.locator(`${L} .pane-list`).isVisible(), 'its list stays beside it');
  await page.evaluate(() => document.activeElement?.blur?.()); await page.mouse.click(900, 450); await nap(200);
  await page.keyboard.press('Alt+Digit1'); await nap(500);
  r.alt1 = await page.evaluate(() => document.activeElement?.closest?.('#twinLayer > .win')?.dataset.twin || '');
  assert.equal(r.alt1, 'left', '⌥1 focuses the pinned column');
  // An app opens in the centre, between the column and the dock.
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1200);
  const n = await box(page, '#stage > .wsp:not([hidden]) > .win.focus'), lb = await box(page, L), bar = await box(page, '#bar .bar-l');
  r.notes = { x: Math.round(n.x), r: Math.round(n.x + n.width) };
  assert.ok(n.x >= lb.x + lb.width - 1 && n.x + n.width <= bar.x + 1, 'Notes sits in the centre: ' + JSON.stringify(r.notes));
  if (SHOTS) await page.screenshot({ path: path.join(out, 'on-ai-apps-notes.png') });
  // 1. Settings › Appearance: Dock position and Pinned chats replace Shell view.
  await page.evaluate(() => window.__wux.openSettings('look')); await nap(900);
  r.settings = { dials: await page.locator('[data-desktop-dials]').count(), views: await page.locator('[data-desktop-view]').count(), docks: await page.locator('[data-dial-dock]').count(), pins: await page.locator('[data-dial-pinned]').count(), presets: await page.locator('[data-dial-preset]').allInnerTexts() };
  assert.equal(r.settings.dials, 1); assert.equal(r.settings.views, 0, 'no Shell view picker'); assert.equal(r.settings.docks, 4); assert.equal(r.settings.pins, 4);
  if (SHOTS) { await page.locator('[data-desktop-dials]').scrollIntoViewIfNeeded(); await nap(200); await page.screenshot({ path: path.join(out, 'on-settings.png') }); }
  await page.evaluate(() => window.__wux.closeSettings()); await nap(400);
  // Bottom + Both, from Settings.
  await settingsDial(page, 'data-dial-dock', 'bottom'); await settingsDial(page, 'data-dial-pinned', 'both');
  assert.equal(await barEdge(page), 'bottom', 'dock at the bottom');
  c = await cols(page); r.both = c;
  assert.ok(c.left && c.right && near(c.left.w, 412, 30) && near(c.right.w, 412, 3), 'both pinned at phone width: ' + JSON.stringify(c));
  await page.evaluate(() => { const f = document.querySelector('#stage > .wsp:not([hidden]) > .win.focus'); if (f) window.__wux.closeWin(f.dataset.win); }); await nap(800);
  assert.ok(await homeInCentre(page), 'both pinned, no app: Home in the centre');
  r.bothDock = await dockDesks(page);
  if (SHOTS) await page.screenshot({ path: path.join(out, 'on-bottom-both.png') });
  // 5. ⌥L / ⌥R fold a side to a rail and back, at its kept width.
  await page.keyboard.press('Alt+KeyL'); await nap(500);
  c = await cols(page); assert.ok(c.left.fold && c.left.w <= 50 && !c.right.fold, '⌥L folds the left side: ' + JSON.stringify(c));
  await page.keyboard.press('Alt+KeyR'); await nap(500);
  c = await cols(page); assert.ok(c.left.fold && c.right.fold, '⌥R folds the right side');
  if (SHOTS) await page.screenshot({ path: path.join(out, 'on-folded.png') });
  await page.keyboard.press('Alt+KeyR'); await page.keyboard.press('Alt+KeyL'); await nap(600);
  c = await cols(page); assert.ok(!c.left.fold && !c.right.fold && near(c.right.w, 412), 'both open again at their width: ' + JSON.stringify(c));
  // A narrow window folds a side instead of crushing the centre; wide again, it opens.
  await page.setViewportSize({ width: 1000, height: 800 }); await nap(900);
  c = await cols(page); r.narrow = c; assert.ok(c.right.fold && !c.left.fold, 'narrow window: the right side folds itself: ' + JSON.stringify(c));
  if (SHOTS) await page.screenshot({ path: path.join(out, 'on-narrow.png') });
  await page.setViewportSize({ width: 1440, height: 900 }); await nap(900);
  c = await cols(page); assert.ok(!c.right.fold, 'wide again: open');
  // 2. Right-click the dock › Move to left; drag it to the right edge.
  const bb = await dockSpot(page);
  await page.mouse.click(bb.x, bb.y, { button: 'right' }); await nap(400);
  const item = page.locator('.wos-context-menu [role="menuitem"]').filter({ hasText: 'Move to left' }).first();
  await item.waitFor({ timeout: 4000 }); await item.click(); await nap(900);
  assert.equal(await barEdge(page), 'left', 'right-click › Move to left');
  if (SHOTS) await page.screenshot({ path: path.join(out, 'on-left-both.png') });
  const lb2 = await dockSpot(page);
  await page.mouse.move(lb2.x, lb2.y); await page.mouse.down();
  await page.mouse.move(700, 450, { steps: 6 }); await page.mouse.move(1430, 450, { steps: 6 }); await nap(150);
  r.drop = await page.evaluate(() => document.documentElement.dataset.dockDrop || '');
  await page.mouse.up(); await nap(900);
  assert.equal(r.drop, 'right'); assert.equal(await barEdge(page), 'right', 'dragged to the right edge');
  // A window under 700 px keeps a side dock a rail; desktop full screen (⌥F) gives the app the whole window.
  await page.setViewportSize({ width: 640, height: 800 }); await nap(800);
  assert.equal(await barEdge(page), 'right', 'under 700 px the side dock stays a rail');
  r.narrowBar = await page.evaluate(() => getComputedStyle(document.getElementById('bar')).display);
  r.narrowDock = await box(page, '#bar .bar-l');
  await page.setViewportSize({ width: 1440, height: 900 }); await nap(800);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(900);
  await page.keyboard.press('Alt+KeyF'); await nap(700);
  const full = await box(page, '#stage'); r.fullStage = full;
  assert.ok(full.x === 0 && near(full.width, 1440) && full.y === 0, 'full screen: no dock strip: ' + JSON.stringify(full));
  await page.keyboard.press('Alt+KeyF'); await nap(700);
  // Messenger pinned alone: Messenger right, Chats is an app again (in the dock, opens in the centre).
  await settingsDial(page, 'data-dial-pinned', 'messenger');
  c = await cols(page); r.msg = c; assert.ok(c.right && !c.left, 'only Messenger pinned: ' + JSON.stringify(c));
  await page.evaluate(() => window.__wux.openThread('qa-1')); await nap(900);
  assert.ok(await page.locator('#stage > .wsp:not([hidden]) .dchats').count(), 'a chat opens in the centre');
  assert.ok((await dockDesks(page)).some(l => /Chats|Launch/.test(l)), 'Chats is in the dock');
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.messenger)); await nap(700);
  assert.equal(await page.evaluate(() => document.activeElement?.closest?.('#twinLayer > .win')?.dataset.twin || ''), 'right', 'Messenger focuses its column');
  if (SHOTS) await page.screenshot({ path: path.join(out, 'on-right-messenger.png') });
  // 7. Presets: Desks = top, nothing pinned.
  await settingsDial(page, 'data-dial-preset', 'classic');
  r.desks = await marks(page); assert.deepEqual([r.desks.dock, r.desks.pinned], ['top', 'none']);
  assert.equal(await barEdge(page), 'top'); assert.deepEqual(await cols(page), {}, 'no columns');
  // Kept after a reload.
  await settingsDial(page, 'data-dial-preset', 'ai-apps'); await page.reload(); await page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(1800);
  r.reload = await marks(page); assert.deepEqual([r.reload.dock, r.reload.pinned], ['right', 'ai'], 'dials kept after a reload');
  // Switch off: AI apps as it was.
  await page.evaluate(() => window.WosExperience.toggle('wizard/desktop-dials')); await nap(2000);
  r.offAgain = await marks(page);
  assert.deepEqual([r.offAgain.dock, r.offAgain.pinned, r.offAgain.layout], ['', '', 'ai-apps'], 'switch off: AI apps again');
  assert.deepEqual(await cols(page), {}, 'switch off: no columns');
}
// Wizard for Mac: the bottom dock hides until the pointer reaches it.
async function caseMac(page, r) {
  const hidden = () => page.evaluate(() => getComputedStyle(document.querySelector('#bar .bar-l')).opacity < 0.5);
  r.topBar = await box(page, '#bar'); assert.ok(r.topBar.y === 0 && r.topBar.height < 60, 'the top bar stays at the top: ' + JSON.stringify(r.topBar));
  await page.evaluate(() => { document.documentElement.dataset.nativeChrome = 'mac'; }); await page.mouse.move(700, 300); await nap(800); r.macHidden = await hidden();
  assert.equal(r.macHidden, true, 'Mac bottom dock hidden');
  const W = page.viewportSize().width, H = page.viewportSize().height;
  await page.mouse.move(W * 0.2, H - 2); await nap(600); r.macShown = !(await hidden());
  assert.equal(r.macShown, true, 'shown at the bottom edge');
  assert.equal(await barEdge(page), 'bottom', 'shown as a centred dock at the bottom');
  await nap(900); assert.equal(await hidden(), false, 'stays shown while the pointer rests on the bottom edge');
  // The reveal strip is the bottom edge only: just above it, at the side of the dock, the apps get the pointer.
  r.aboveEdge = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.bar-l'), [W * 0.2, H - 20]);
  assert.equal(r.aboveEdge, false, 'no full-width dock target over the apps');
  await page.mouse.move(W * 0.2, H - 120); await nap(800); assert.equal(await hidden(), true, 'hides again when the pointer leaves');
  // With several Wizards the workspace switcher sits in the dock; it fits in the pill.
  r.switcherFits = await page.evaluate(() => { const l = document.querySelector('#bar .bar-l'), b = document.createElement('button'); b.className = 'wz-workspaces-control'; l.querySelector('.bar-start').append(b);
    const a = l.getBoundingClientRect(), c = b.getBoundingClientRect(); b.remove(); return c.height <= a.height - 8 && c.top >= a.top; });
  assert.equal(r.switcherFits, true, 'the workspace switcher fits the dock');
}
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [];
  const only = process.env.QA_ONLY || '';
  try {
    if (!only || only === 'off') for (const start of ['ai-apps', 'classic']) {
      const { context, page, entry } = await boot(browser, { view: start, on: false }); const r = { case: 'off', start }; report.push(r);
      try { await caseOff(page, r, start); } finally { r.errors = entry.errors; r.refused = entry.refused; await context.close(); }
    }
    if (!only || only === 'on') {
      const { context, page, entry } = await boot(browser, { view: 'ai-apps', on: true }); const r = { case: 'on' }; report.push(r);
      try { await caseOn(page, r); } finally { r.errors = entry.errors; r.refused = entry.refused; await context.close(); }
    }
    if (!only || only === 'mac') {
      const { context, page, entry } = await boot(browser, { view: 'classic', on: true, mac: true, dials: { dock: 'bottom', pinned: 'none' } }); const r = { case: 'mac' }; report.push(r);
      try { await caseMac(page, r); } finally { r.errors = entry.errors; r.refused = entry.refused; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 1)); }
  for (const r of report) assert.deepEqual(r.errors, [], 'no page errors');
})().catch(e => { console.error(e); process.exit(1); });
