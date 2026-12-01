'use strict';
// Centred top dock (wizard-ux issue 2228, switch wizard/centre-dock, off by default) in a real browser, on the synthetic
// box of tests/qa-desktop-dials.cjs (no owner reads or writes reach a real one). In the Chats + Messenger view the dock
// (.bar-l) sits centred in the top bar, the time and date top left, the buttons right; there is no other dock place
// (no Dock position in Settings, no right-click › Move to…, no drag to an edge, a saved left dock reads as top).
// Desks keeps its bar. Off: the dials' four dock places exactly as before.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-centre-dock.cjs   (QA_WEB=<web> for another build;
//      QA_ONLY=off|on|cm|desks|slot|mac|narrow; QA_SHOTS=0 for no screenshots)
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-dials.cjs');
const CENTRE = { 'wizard/centre-dock': true };
const SHOTS = process.env.QA_SHOTS !== '0';
// Every html[data-dock] value from the first paint on.
const watchDock = () => { if (window !== top) return; const seen = window.__docks = []; const note = () => { const d = document.documentElement?.dataset.dock; if (d && seen[seen.length - 1] !== d) seen.push(d); };
  new MutationObserver(note).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-dock'] }); note(); };
const geo = page => page.evaluate(() => {
  const bx = s => { const e = document.querySelector(s); if (!e || !e.getClientRects().length || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return { x: r.x, r: r.right, y: r.y, b: r.bottom, w: r.width, c: r.x + r.width / 2 }; };
  const root = document.documentElement.dataset;
  return { W: innerWidth, deskView: root.deskView || '', dock: root.dock || '', bar: bx('#bar'), l: bx('#bar .bar-l'), clock: bx('#clock'), c: bx('#bar .bar-c'), r: bx('#bar .bar-r'), slot: bx('#bar .bar-center > *'), docks: window.WosExperience.dials?.docks || null, lPos: getComputedStyle(document.querySelector('#bar .bar-l')).position };
});
const apart = (a, b) => a.r <= b.x + 0.5 || b.r <= a.x + 0.5;
function centred(g, r, what = 'clock') {
  const left = what === 'slot' ? g.slot : g.clock;
  assert.equal(g.deskView, 'chats-messenger', 'the Chats + Messenger view');
  assert.ok(['top', ''].includes(g.dock), 'a top dock (no mark without the dials): ' + g.dock); assert.equal(g.lPos, 'static', 'the dock is in the top bar');
  assert.ok(g.l.y < g.bar.b && g.l.b <= g.bar.b + 1, 'the dock is in the bar: ' + JSON.stringify(g.l));
  r.dockOff = +(g.l.c - (g.bar.x + g.bar.w / 2)).toFixed(2);
  assert.ok(Math.abs(r.dockOff) <= 2, `the dock's centre within 2 px of the bar's centre (${r.dockOff})`);
  assert.ok(left && left.x >= 0 && left.r <= g.W && left.r <= g.l.x, `${what} top left, left of the dock, inside the window: ` + JSON.stringify(left));
  assert.ok(left.x < g.W / 4, `${what} at the left: ` + left.x);
  assert.ok(apart(left, g.l) && apart(g.l, g.r) && apart(left, g.r), 'no overlap between clock, dock and buttons');
  assert.ok(g.W - g.r.r < 12, 'the buttons stay right: ' + g.r.r);
}
async function noDockChoice(page, r) {
  assert.deepEqual(r.docks, ['top'], 'dials.docks is [top]');
  await page.evaluate(() => window.__wux.openSettings('look')); await nap(900);
  r.settings = { dockGroup: await page.locator('[aria-label="Dock position"]').count(), dockRadios: await page.locator('[data-dial-dock]').count(), pinned: await page.locator('[aria-label="Pinned chats"]').count() };
  assert.deepEqual([r.settings.dockGroup, r.settings.dockRadios], [0, 0], 'Settings has no Dock position');
  assert.equal(r.settings.pinned, 1, 'Pinned chats stays');
  await page.evaluate(() => window.__wux.closeSettings()); await nap(500);
  // Right-click an empty part of the bar and of the dock: no Move to…
  const g = await geo(page);
  for (const [x, y] of [[g.l.x + 2, g.l.y + 2], [g.W * 0.3, 6]]) { await page.mouse.click(x, y, { button: 'right' }); await nap(300); }
  r.moveTo = await page.locator('.wos-context-menu [role="menuitem"]').filter({ hasText: /Move to/ }).count();
  assert.equal(r.moveTo, 0, 'right-click on the bar shows no Move to…');
  await page.keyboard.press('Escape'); await nap(200);
  // Drag the dock by its edge to the left edge of the window: it stays where it is.
  await page.mouse.move(g.l.x + 2, g.l.y + 2); await page.mouse.down();
  await page.mouse.move(400, 450, { steps: 6 }); await page.mouse.move(4, 450, { steps: 6 }); await nap(150);
  r.dragMark = await page.evaluate(() => [document.documentElement.hasAttribute('data-dock-dragging'), document.documentElement.dataset.dockDrop || '']);
  await page.mouse.up(); await nap(700);
  assert.deepEqual(r.dragMark, [false, ''], 'no drag-to-edge');
  assert.equal((await geo(page)).dock, 'top', 'still at the top');
}
// The owner switched the dials off himself (Settings): kept in the Look file's chosenOff.
const dialsOff = () => { if (window !== top || sessionStorage.getItem('qaOff')) return; sessionStorage.setItem('qaOff', '1');
  const k = 'wos.skin-tweaks.v1', v = JSON.parse(localStorage.getItem(k)); v.chosenOff = ['wizard/desktop-dials']; delete v.mix['wizard/desktop-dials']; localStorage.setItem(k, JSON.stringify(v)); };
async function run(browser, name, opts, fn) {
  const { context, page, entry } = await boot(browser, { view: 'classic', ...opts, init: opts.init || watchDock }); const r = { case: name, width: opts.width || 1440 };
  try { await fn(page, r); } finally { r.errors = entry.errors; r.refused = entry.refused; await context.close(); }
  return r;
}
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [], only = process.env.QA_ONLY || '';
  const saved = { dock: 'left', pinned: 'both', on: true };
  try {
    // Off (dials alone): a saved left dock stays a left rail, the clock centred, four dock places.
    if (!only || only === 'off') report.push(await run(browser, 'off', { on: true, dials: saved }, async (page, r) => {
      const g = await geo(page); r.docks = g.docks; r.dock = g.dock;
      assert.deepEqual(r.docks, ['top', 'bottom', 'left', 'right']); assert.equal(g.dock, 'left'); assert.equal(g.lPos, 'fixed');
      assert.ok(Math.abs(g.clock.c - g.W / 2) <= 2, 'off: the clock centred');
      if (SHOTS) await page.screenshot({ path: path.join(out, 'centre-dock-off-1440.png') });
    }));
    // On: 1280 / 1440 / 1920, a saved left dock never shows.
    if (!only || only === 'on') for (const width of [1280, 1440, 1920]) report.push(await run(browser, 'on', { on: true, width, more: CENTRE, dials: saved }, async (page, r) => {
      const g = await geo(page); r.docks = g.docks; r.seen = await page.evaluate(() => window.__docks);
      // The first load after the switch came on elsewhere (the Tracker) wears the kept dock until the switches are read.
      assert.equal(r.seen[r.seen.length - 1], 'top', 'a top dock once the switches are read: ' + r.seen);
      centred(g, r);
      if (SHOTS) await page.screenshot({ path: path.join(out, `centre-dock-on-${width}.png`) });
      if (width === 1440) await noDockChoice(page, r);
      r.reloadSeen = await (async () => { await page.reload(); await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(1200); return page.evaluate(() => window.__docks); })();
      assert.deepEqual(r.reloadSeen, ['top'], 'from then on only ever top, from the first paint (the boot paints top): ' + r.reloadSeen);
      centred(await geo(page), r);
    }));
    // The Chats + Messenger view without the dials (the owner switched them off himself; a bundle never overrides
    // that): no dock choice exists there, and the dock is still centred, the clock top left.
    if (!only || only === 'cm') report.push(await run(browser, 'cm', { on: false, cm: true, init: dialsOff, more: { ...CENTRE, 'wizard/chats-messenger-view': true } }, async (page, r) => {
      const g = await geo(page); r.docks = g.docks; r.tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks.split(' ').filter(t => /centre-dock|desktop-dials|chats-messenger/.test(t)));
      assert.equal(g.docks, null, 'no dials'); assert.ok(!r.tweaks.includes('wizard/desktop-dials'), 'the owner\'s own off stays');
      centred(g, r);
      await page.mouse.click(g.l.x + 2, g.l.y + 2, { button: 'right' }); await nap(300);
      assert.equal(await page.locator('.wos-context-menu [role="menuitem"]').filter({ hasText: /Move to/ }).count(), 0, 'no Move to…');
      await page.keyboard.press('Escape');
    }));
    // Desks (nothing pinned) keeps its bar: dock left in the bar, clock centred.
    if (!only || only === 'desks') report.push(await run(browser, 'desks', { on: true, more: CENTRE, dials: { dock: 'top', pinned: 'none', on: true } }, async (page, r) => {
      const g = await geo(page); r.deskView = g.deskView;
      assert.equal(g.deskView, ''); assert.ok(g.l.x < 20, 'Desks: the dock at the left of the bar'); assert.ok(Math.abs(g.clock.c - g.W / 2) <= 2, 'Desks: the clock centred');
      if (SHOTS) await page.screenshot({ path: path.join(out, 'centre-dock-desks-1440.png') });
    }));
    // A tweak control in the bar-center slot takes the clock's place top left, clear of the dock.
    if (!only || only === 'slot') report.push(await run(browser, 'slot', { on: true, more: CENTRE, dials: saved }, async (page, r) => {
      await page.evaluate(() => { const b = document.createElement('button'); b.textContent = 'A wide tweak control here'; b.style.padding = '4px 12px'; document.querySelector('#bar .bar-center').append(b); }); await nap(300);
      centred(await geo(page), r, 'slot');
    }));
    // Wizard for Mac: room for the window buttons on the left; the dock still centred on the window.
    if (!only || only === 'mac') report.push(await run(browser, 'mac', { on: true, more: CENTRE, dials: saved }, async (page, r) => {
      await page.evaluate(() => { document.documentElement.dataset.nativeChrome = 'mac'; document.documentElement.style.setProperty('--wz-titlebar-left', '92px'); }); await nap(400);
      const g = await geo(page); centred(g, r); assert.ok(g.clock.x >= 92, 'the clock clears the window buttons: ' + g.clock.x);
    }));
    // A narrow window: one scrolling row, time and date first, then the dock, the buttons last.
    if (!only || only === 'narrow') report.push(await run(browser, 'narrow', { on: true, more: CENTRE, dials: saved, width: 680 }, async (page, r) => {
      const g = await geo(page); r.order = [g.c.x, g.l.x, g.r.x].map(Math.round);
      assert.ok(g.c.x <= g.l.x && g.l.r <= g.r.x + 0.5, 'order: time, dock, buttons: ' + r.order);
    }));
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'centre-dock-report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 1)); }
  for (const r of report) assert.deepEqual(r.errors, [], 'no page errors');
})().catch(e => { console.error(e); process.exit(1); });
