'use strict';
// App rail on the left (wizard-ux issue 2237, switch wizard/app-rail) in a real browser at 1440x900, on a synthetic box
// (no owner reads or writes reach a real one) with a synthetic Messenger, Notes and Calendar, in two skins.
// Switch off: the desktop exactly as before (no rail, AI apps view). On: the rail on the left, collapsed; hovering it
// overlays the names without moving the app; a click switches the app; right-click › Open in split view gives two panes;
// lock left + three rail clicks change only the right; unlocked, a click replaces the last-used side; ✕ on a pane
// leaves one app; Back never leaves the shell. Screenshots in QA_OUT.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-app-rail.cjs   (QA_WEB=<web> for another build,
// QA_SKINS=nebula,obsidian-light, QA_ONLY=off|on)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-dials.cjs');
const fs = require('node:fs'), path = require('node:path');
const RAIL = 'wizard/app-rail';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png') });
const box = (page, sel) => page.locator(sel).first().boundingBox();
const near = (a, b, d = 2) => Math.abs(a - b) <= d;
// The desks as app ids, the desk in front, and what the rail says.
const desks = page => page.evaluate(() => { const x = window.__wux, id = w => w.app === 'chats' ? 'chats' : w.appId || w.app;
  return { ws: x.ws.map(d => d.wins.map(k => id(x.wins[k]))), cur: x.cur, home: x.homeOpen, state: window.WosAppRail?.state || null,
    url: location.pathname, rail: !!document.getElementById('appRail') }; });
const front = async page => { const d = await desks(page); return d.home ? [] : d.ws[d.cur]; };
// Geometry of the windows on the desk in front (the app area), in page pixels.
const geom = page => page.evaluate(() => [...document.querySelectorAll('#stage > .wsp:not([hidden]) > .win')].map(e => { const r = e.getBoundingClientRect(); return [e.dataset.win, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(':'); }).join('|'));
const railClick = async (page, id) => { await page.click(`#appRail [data-rail-app="${id}"]`); await nap(900); await page.mouse.move(900, 500); await nap(400); };
async function railMenu(page, id, item) {
  await page.click(`#appRail [data-rail-app="${id}"]`, { button: 'right' }); await nap(400);
  const it = page.locator('.wos-context-menu [role="menuitem"]').filter({ hasText: item }).first();
  await it.waitFor({ timeout: 4000 }); await it.click(); await nap(1000); await page.mouse.move(900, 500); await nap(400);
}
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json' }, { id: 'calendar', name: 'Calendar', url: '/calendar/', source: 'apps.json' }];
async function start(browser, { on, skin }) {
  const init = `if (window === top && !sessionStorage.getItem('qaSkin')) { sessionStorage.setItem('qaSkin', '1'); localStorage.setItem('wos.skin', ${JSON.stringify(skin)}); }`;
  const b = await boot(browser, { view: 'ai-apps', on: false, more: on ? { [RAIL]: true } : {}, init });
  // a third synthetic app (Calendar) next to the dials harness's Messenger and Notes
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  await b.context.route('**/calendar/**', r => r.fulfill({ body: '<!doctype html><title>Calendar</title><body style="margin:0;font:15px system-ui;background:#e8f0ff"><h3>Calendar</h3></body>', contentType: 'text/html' }));
  await b.page.reload(); await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await b.page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.calendar, null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  return b;
}
async function caseOff(page, r, skin) {
  r.marks = await page.evaluate(() => ({ rail: document.getElementById('appRail') ? 1 : 0, mark: 'appRail' in document.documentElement.dataset, layout: document.documentElement.dataset.layout || '', state: window.WosAppRail?.state ?? null }));
  assert.deepEqual(r.marks, { rail: 0, mark: false, layout: 'ai-apps', state: null }, 'off: no rail, the AI apps view as before');
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1000);
  await shot(page, `off-${skin}`);
}
async function caseOn(page, r, skin) {
  // 1. The rail on the left, collapsed: AI chats first, then the pinned apps, then the rest; Desks underneath.
  r.layout = await page.evaluate(() => document.documentElement.dataset.layout || '');
  assert.equal(r.layout, '', 'the desktop wears Desks');
  const rb = await box(page, '#appRail'); r.rail = rb;
  assert.ok(rb.x === 0 && rb.width <= 60 && rb.height > 700, 'a collapsed rail on the left edge: ' + JSON.stringify(rb));
  r.items = await page.locator('#appRail [data-rail-app]').evaluateAll(l => l.map(b => b.dataset.railApp));
  assert.equal(r.items[0], 'wizard', 'AI chats first'); assert.equal(r.items[1], 'messenger', 'then the pinned apps (Messenger)');
  assert.ok(['notes', 'calendar'].every(id => r.items.includes(id)), 'every app is in the rail: ' + r.items);
  r.dock = await page.evaluate(() => getComputedStyle(document.getElementById('wsList')).display);
  assert.equal(r.dock, 'none', 'no desk dock: the rail is the one way between apps');
  // 3. Click switches; one app at a time.
  await railClick(page, 'notes'); assert.deepEqual(await front(page), ['notes'], 'Notes alone');
  await railClick(page, 'messenger'); assert.deepEqual(await front(page), ['messenger'], 'Messenger alone');
  await railClick(page, 'wizard'); assert.deepEqual(await front(page), ['chats'], 'AI chats alone');
  r.chatsPanes = await page.evaluate(() => { const w = document.querySelector('#stage > .wsp:not([hidden]) > .win .dchats'); return !!w && !!w.querySelector('.pane-list') && w.getBoundingClientRect().width > 1000; });
  assert.ok(r.chatsPanes, 'AI chats fills the main area with its list and thread');
  await railClick(page, 'notes'); assert.deepEqual(await front(page), ['notes'], 'back to Notes, still one app');
  // 2. Hover slides out over the content with names; the app keeps its geometry.
  const g0 = await geom(page); await shot(page, `on-${skin}-1-collapsed`);
  await page.mouse.move(24, 400); await nap(700);
  const g1 = await geom(page), open = await box(page, '#appRail');
  r.hover = { g0, g1, w: open.width, names: await page.locator('#appRail .ar-name').first().evaluate(e => getComputedStyle(e).opacity) };
  assert.equal(g1, g0, 'hovering never moves or resizes the app'); assert.ok(open.width >= 200, 'the rail slides out: ' + open.width);
  assert.equal(r.hover.names, '1', 'the names show');
  r.opaque = await page.evaluate(() => getComputedStyle(document.getElementById('appRail')).backgroundColor);
  assert.ok(!/rgba\(.*, 0(\.\d+)?\)$/.test(r.opaque), 'the rail is opaque over the app: ' + r.opaque);
  await shot(page, `on-${skin}-2-hover`);
  await page.mouse.move(900, 400); await nap(700);
  assert.ok((await box(page, '#appRail')).width <= 60, 'moving away collapses it');
  // 4. Right-click › Open in split view: Messenger on the right of Notes.
  await railMenu(page, 'messenger', 'Open in split view');
  assert.deepEqual(await front(page), ['notes', 'messenger'], 'two panes: Notes left, Messenger right');
  r.tip = (await desks(page)).state.tip; assert.equal(r.tip, true, 'the split-view tip showed once');
  r.locks = await page.locator('#stage .wbar > [data-rail-lock]').count(); assert.equal(r.locks, 2, 'a lock in each pane header');
  r.lockVisible = await page.locator('#stage .wbar > [data-rail-lock]').evaluateAll(l => l.every(b => b.getClientRects().length && getComputedStyle(b).display !== 'none'));
  assert.ok(r.lockVisible, 'the locks show in this skin');
  await shot(page, `on-${skin}-3-split`);
  // Lock left (its header lock), then three rail clicks change only the right.
  await page.locator('#stage .wbar > [data-rail-lock="left"]').click(); await nap(400);
  assert.equal((await desks(page)).state.lock, 'left');
  for (const id of ['calendar', 'wizard', 'messenger']) { await railClick(page, id); const f = await front(page); assert.equal(f[0], 'notes', 'left stays Notes after ' + id); assert.equal(f[1], id === 'wizard' ? 'chats' : id, 'right is ' + id); }
  await shot(page, `on-${skin}-4-locked`);
  // Only one side locks at a time: Lock right from the menu moves the lock.
  await railMenu(page, 'notes', 'Lock right'); assert.equal((await desks(page)).state.lock, 'right', 'one lock at a time');
  await railMenu(page, 'notes', 'Unlock right'); assert.equal((await desks(page)).state.lock, null, 'unlocked');
  // Unlocked: a click replaces the side last used (click into the left pane first).
  const lb = await box(page, '#stage > .wsp:not([hidden]) > .win >> nth=0'); await page.mouse.click(lb.x + lb.width / 2, lb.y + 200); await nap(300);
  await railClick(page, 'calendar'); r.lastUsed = await front(page);
  assert.deepEqual(r.lastUsed, ['calendar', 'messenger'], 'the left (last used) side was replaced');
  // Open on left / Open on right from the rail menu.
  await railMenu(page, 'notes', 'Open on right'); assert.deepEqual(await front(page), ['calendar', 'notes'], 'Open on right');
  // The open app's header right-click offers the locks.
  await page.locator('#stage > .wsp:not([hidden]) > .win >> nth=1').locator('.wbar').click({ button: 'right', position: { x: 60, y: 12 } }); await nap(400);
  r.headerMenu = await page.locator('.wos-context-menu [role="menuitem"]').allInnerTexts();
  assert.ok(r.headerMenu.includes('Lock left') && r.headerMenu.includes('Lock right'), 'header menu: ' + r.headerMenu);
  await page.keyboard.press('Escape'); await nap(300);
  // ✕ on a pane returns to one app.
  await page.locator('#stage > .wsp:not([hidden]) > .win >> nth=1').locator('.wbar [data-wact="close"]').click(); await nap(900);
  assert.deepEqual(await front(page), ['calendar'], '✕ leaves one app');
  assert.equal((await desks(page)).state.split, false);
  // Header right-click with one app: Open in split view with another app.
  await page.locator('#stage > .wsp:not([hidden]) > .win >> nth=0').locator('.wbar').click({ button: 'right', position: { x: 80, y: 12 } }); await nap(400);
  r.headerSingle = await page.locator('.wos-context-menu [role="menuitem"]').allInnerTexts();
  assert.ok(r.headerSingle.some(t => /^Open in split view with /.test(t)), 'header: Open in split view: ' + r.headerSingle);
  await page.locator('.wos-context-menu [role="menuitem"]').first().click(); await nap(1000);
  assert.equal((await front(page)).length, 2, 'split from the header');
  // Opens from elsewhere (the palette, a link) still give one app at a time.
  await page.evaluate(() => window.__wux.goWs(0)); await nap(600);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes, { fresh: true })); await nap(900);
  assert.equal((await front(page)).length, 1, 'an open from elsewhere gets a desk of its own: ' + JSON.stringify(await desks(page)));
  // Pages (the shell's own window, not a frame) splits and shows as open like any app.
  await railClick(page, 'notes'); await railMenu(page, 'pages', 'Open in split view');
  assert.deepEqual(await front(page), ['notes', 'pages'], 'Pages on the right');
  r.pagesOn = await page.locator('#appRail [data-rail-app="pages"].is-on').count(); assert.equal(r.pagesOn, 1, 'Pages marked open');
  // A desk saved with three windows (from before the rail): a rail click leaves that app alone, the others keep running.
  await page.evaluate(() => { const x = window.__wux, d = x.ws[x.cur], k = Object.keys(x.wins).find(id => x.wins[id].appId === 'calendar'); x.arrange(v => { for (const e of v.ws) e.wins = e.wins.filter(id => id !== k); v.ws = v.ws.filter(e => e.wins.length || e === d); d.wins.push(k); v.cur = v.ws.indexOf(d); }); });
  await nap(600); assert.equal((await front(page)).length, 3, 'three windows on one desk');
  await railClick(page, 'calendar'); r.three = await desks(page);
  assert.deepEqual(await front(page), ['calendar'], 'one app at a time again: ' + JSON.stringify(r.three));
  assert.ok(['notes', 'pages'].every(id => r.three.ws.some(d => d.length === 1 && d[0] === id)), 'the others kept on desks of their own');
  // Back never exits.
  for (let i = 0; i < 4; i++) { await page.goBack().catch(() => {}); await nap(300); }
  r.back = await page.evaluate(() => location.pathname);
  assert.ok(r.back.endsWith('/desktop.html'), 'Back stays in the shell: ' + r.back);
  // Switch off: the AI apps view again, no rail.
  await page.evaluate(id => window.WosExperience.toggle(id), RAIL); await nap(2000);
  r.offAgain = await page.evaluate(() => ({ rail: !!document.getElementById('appRail'), mark: 'appRail' in document.documentElement.dataset, layout: document.documentElement.dataset.layout || '' }));
  assert.deepEqual(r.offAgain, { rail: false, mark: false, layout: 'ai-apps' }, 'switch off: AI apps again');
}
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [], only = process.env.QA_ONLY || '';
  try {
    for (const skin of SKINS) for (const on of [false, true]) {
      if (only && only !== (on ? 'on' : 'off')) continue;
      const { context, page, entry } = await start(browser, { on, skin }); const r = { case: on ? 'on' : 'off', skin }; report.push(r);
      try { await (on ? caseOn : caseOff)(page, r, skin); r.ok = true; } catch (e) { r.fail = e.message; await shot(page, `fail-${r.case}-${skin}`).catch(() => {}); } finally { r.errors = entry.errors; r.refused = entry.refused; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 1)); }
  for (const r of report) { assert.equal(r.fail, undefined, `${r.case} ${r.skin}: ${r.fail}`); assert.deepEqual(r.errors, [], 'no page errors'); }
})().catch(e => { console.error(e); process.exit(1); });
