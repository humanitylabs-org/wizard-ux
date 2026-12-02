'use strict';
// The Apps column on the left (wizard-ux issues 2237, 2257 and 2265, switch wizard/app-rail) in a real browser at
// 1440x900, on a synthetic box (no owner reads or writes reach a real one) with synthetic Messenger, Notes, Calendar
// and Money, in two skins. Case aad (James's setup: the AI apps view): turning the switch on moves the view's own Apps
// column from the right edge to the left edge, unchanged (issue 2265: a crop of the column with the switch off and on
// is pixel-identical; the same heading, names, favourites, Add an app and Tidy); the chats sidebar sits to its right
// and the main area shifts right by the column's width; nothing else changes (no icon-only rail of its own).
// Issue 2282: the column is collapsed to its favourites' icons (a 56 px strip, each icon pixel-identical to the same icon
// in the switch-off column), the chats sidebar right next to it; hover slides the whole column out over the content
// (pixel-identical to the switch-off column, the chats pane and the app unmoved); a click in the strip opens the app.
// Then split view from the column's own right-click menu, Lock left / right, the column's clicks following the lock,
// ✕, the header menus and Back; off again puts the column back on the right. Case desks (a Desks desktop): the switch
// changes nothing there. Screenshots (and the two column crops) in QA_OUT.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-app-rail.cjs   (QA_WEB=<web> for another build,
// QA_SKINS=nebula,obsidian-light, QA_ONLY=aad|folded|desks)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-dials.cjs');
const fs = require('node:fs'), path = require('node:path');
const RAIL = 'wizard/app-rail';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const shot = (page, name, clip) => page.screenshot({ path: path.join(out, name + '.png'), ...(clip ? { clip } : {}) });
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json' }, { id: 'calendar', name: 'Calendar', url: '/calendar/', source: 'apps.json' }, { id: 'money', name: 'Money', url: '/money/', source: 'apps.json' }];
async function start(browser, { skin, view = 'ai-apps' }) {
  const init = `if (window === top && !sessionStorage.getItem('qaSkin')) { sessionStorage.setItem('qaSkin', '1'); localStorage.setItem('wos.skin', ${JSON.stringify(skin)}); }`;
  const b = await boot(browser, { view, on: false, init });
  // Calendar and Money next to the dials harness's Messenger and Notes
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  await b.context.route('**/calendar/**', r => r.fulfill({ body: '<!doctype html><title>Calendar</title><body style="margin:0;font:15px system-ui;background:#e8f0ff"><h3>Calendar</h3></body>', contentType: 'text/html' }));
  await b.context.route('**/money/**', r => r.fulfill({ body: '<!doctype html><title>Money</title><body style="margin:0;font:15px system-ui;background:#e8ffe8"><h3>Money</h3></body>', contentType: 'text/html' }));
  await b.page.reload(); await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await b.page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.calendar, null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  return b;
}
const toggle = async page => { await page.evaluate(id => window.WosExperience.toggle(id), RAIL); await page.waitForFunction(() => !window.WosExperience.state.busy); await nap(1500); await page.mouse.move(900, 500); await nap(600); };
const settle = async page => { await nap(900); await page.mouse.move(900, 500); await nap(500); };
// What the AI apps view shows: its sidebar, the app panel (left of a split), the second app (right), the Apps column
// (its box, heading, rows and foot), any icon-only rail, the backdrop, and which app each side holds.
const aadLook = page => page.evaluate(() => {
  const r = n => { if (!n || !n.getClientRects().length || getComputedStyle(n).display === 'none') return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const x = window.__wux, idOf = n => { const d = n && x.ws[Number(n.dataset.ws)]; const w = d && (x.wins[d.focus] || x.wins[d.wins[0]]); return w ? (w.app === 'chats' ? 'wizard' : w.appId || w.app) : null; };
  const app = document.querySelector('#stage > .wsp[data-aad-role="app"]'), app2 = document.querySelector('#stage > .wsp[data-aad-role="app2"]');
  const de = document.documentElement, bg = n => n ? getComputedStyle(n).backgroundImage + '|' + getComputedStyle(n).backgroundColor : '';
  const vt = document.querySelector('.aad-vt');
  return { layout: de.dataset.layout || '', view: window.WosExperience.desktopView, side: r(document.querySelector('.aad-side')), app: r(app), app2: r(app2), left: idOf(app), right: app2 ? idOf(app2) : null,
    vt: r(vt), title: vt?.querySelector('.aad-vtt')?.textContent || '', rows: [...(vt?.querySelectorAll('.aad-vtab') || [])].map(b => b.dataset.app + ':' + b.querySelector('.aad-vtn')?.textContent),
    foot: [...(vt?.querySelectorAll('.aad-vtf > button') || [])].filter(b => b.getClientRects().length).map(b => b.textContent.trim()), vtBg: vt ? getComputedStyle(vt).backgroundColor + '|' + getComputedStyle(vt).opacity : '',
    tile: r(vt?.querySelector('.aad-vtab .aad-tile')), rail: r(document.getElementById('appRail')), backdrop: bg(document.body),
    head: r(document.querySelector('#stage > .wsp[data-aad-role="app"] > .aad-ptop')), top: r(document.querySelector('.aad-top')), state: window.WosAppRail?.state || null };
});
// How many pixels differ between two PNGs of the same size (decoded in the page), by more than tol in any channel.
// (Chromium dithers a gradient by its place on the screen, so the column's icon tiles may differ by one colour step,
// invisibly, when the column moves: tol 2 counts only real differences; the exact count is reported too.)
const pxDiff = (page, a, b, tol = 0, skip = null) => page.evaluate(async ([a, b, tol, skip]) => {
  const load = async s => { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
  const A = await load(a), B = await load(b); if (A.width !== B.width || A.height !== B.height) return -1;
  const out = i => { if (!skip) return false; const x = (i / 4) % A.width, y = Math.floor(i / 4 / A.width); return x >= skip.x && x < skip.x + skip.w && y >= skip.y && y < skip.y + skip.h; };
  let n = 0; for (let i = 0; i < A.data.length; i += 4) if (!out(i) && [0, 1, 2].some(k => Math.abs(A.data[i + k] - B.data[i + k]) > tol)) n++; return n;
}, [a.toString('base64'), b.toString('base64'), tol, skip]);
// (the column on the left is collapsed until hovered, wizard-ux issue 2282: point at it first, as a person does)
const reach = async page => { if (await page.evaluate(() => document.documentElement.dataset.aadDockEdge === 'start')) { await page.mouse.move(28, 400); await nap(400); } };
async function colMenu(page, id, item) {
  await reach(page); await page.locator(`.aad-vt .aad-vtab[data-app="${id}"]`).click({ button: 'right' }); await nap(400);
  const it = page.locator('.aad-appmenu [role="menuitem"]').filter({ hasText: item }).first();
  await it.waitFor({ timeout: 4000 }); await it.click(); await nap(1000); await page.mouse.move(900, 500); await nap(400);
}
const colMenuItems = async (page, id) => { await reach(page); await page.locator(`.aad-vt .aad-vtab[data-app="${id}"]`).click({ button: 'right' }); await nap(400); const t = await page.locator('.aad-appmenu [role="menuitem"]').allInnerTexts(); await page.keyboard.press('Escape'); await nap(300); return t; };
const colClick = async (page, id) => { await reach(page); await page.locator(`.aad-vt .aad-vtab[data-app="${id}"]`).click(); await nap(1200); await page.mouse.move(900, 500); await nap(400); };
async function caseAad(page, r, skin) {
  const notes = () => page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes));
  await notes(); await settle(page);
  const off = await aadLook(page); r.off = off;
  assert.equal(off.layout, 'ai-apps'); assert.equal(off.left, 'notes'); assert.ok(off.vt && !off.rail, 'off: the Apps column, no rail');
  assert.equal(off.vt.x + off.vt.w, 1440, 'off: the Apps column on the right edge');
  await shot(page, `aad-${skin}-0-off`);
  const crop0 = await page.screenshot({ clip: { x: off.vt.x, y: 0, width: off.vt.w, height: 900 } }); fs.writeFileSync(path.join(out, `aad-${skin}-0-off-column.png`), crop0);
  // (the column as the switch shows it is the same without its fold button, wizard-ux issue 2293: hover is the only way
  // open; the button's box is left out of the comparison below)
  const togBox = await page.evaluate(x0 => { const b = document.querySelector('.aad-vtog').getBoundingClientRect(); return { x: Math.floor(b.x - x0), y: Math.floor(b.y), w: Math.ceil(b.width) + 1, h: Math.ceil(b.height) + 1 }; }, off.vt.x);
  const tileBox = id => page.evaluate(id => { const b = document.querySelector(`.aad-vt .aad-vtab[data-app="${id}"] .aad-tile`).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }, id);
  const pinnedIds = await page.evaluate(() => [...document.querySelectorAll('.aad-vt .aad-vtab.is-pinned')].map(t => t.dataset.app));
  const iconsOff = {}; for (const id of pinnedIds) iconsOff[id] = await page.screenshot({ clip: await tileBox(id) });
  // 1. Switch on (as the Tracker's Try it does): the column on the left edge, collapsed to its icon strip
  // (wizard-ux issue 2282: "collapsed by default and to open when hovered over").
  await toggle(page);
  const on = await aadLook(page); r.on = on;
  assert.equal(on.layout, 'ai-apps', 'the AI apps view stays'); assert.equal(on.view, 'ai-apps');
  assert.equal(on.rail, null, 'no icon-only rail of its own: the same column');
  assert.deepEqual(on.vt, { x: 0, y: off.vt.y, w: 56, h: off.vt.h }, 'collapsed: the column is a 56 px strip on the left edge: ' + JSON.stringify([off.vt, on.vt]));
  // (its background is compared by pixels below: the strip's icons and the slid-out column against the switch-off column)
  assert.deepEqual([on.title, on.rows, { ...on.tile, x: on.tile.x - on.vt.x }], [off.title, off.rows, { ...off.tile, x: off.tile.x - off.vt.x }], 'the same column inside: heading, apps, order and icon size');
  assert.equal(on.backdrop, off.backdrop, 'the same backdrop');
  // what the strip shows: the favourites' icons only (no heading, names, open apps below the line, Add an app or Tidy)
  r.strip = await page.evaluate(() => { const vt = document.querySelector('.aad-vt'), b = vt.getBoundingClientRect(), vis = n => { if (!n.getClientRects().length || n.getBoundingClientRect().left >= b.right) return false; for (let e = n; e && e !== vt; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility !== 'visible' || cs.opacity === '0' || cs.display === 'none') return false; } return true; };
    return { icons: [...vt.querySelectorAll('.aad-vtab')].filter(t => vis(t.querySelector('.aad-tile'))).map(t => t.dataset.app), pinned: [...vt.querySelectorAll('.aad-vtab.is-pinned')].map(t => t.dataset.app),
      words: [...vt.querySelectorAll('.aad-vtt, .aad-vtn, .aad-vtf button, .aad-vth button')].filter(vis).map(n => n.textContent.trim() || n.className) }; });
  assert.deepEqual(r.strip.icons, r.strip.pinned, 'the strip shows the favourites: ' + JSON.stringify(r.strip)); assert.ok(r.strip.pinned.length >= 3, 'favourites to show');
  assert.deepEqual(r.strip.words, [], 'no heading, names, Add an app or Tidy while collapsed');
  assert.equal(on.side.x, 56, 'the chats sidebar sits right next to the strip'); assert.deepEqual([on.side.w, on.side.h], [off.side.w, off.side.h], 'the chats sidebar keeps its size');
  assert.deepEqual([on.app.w, on.app.h, on.app.y, on.app.x + on.app.w], [off.app.w, off.app.h, off.app.y, 1440], 'the app panel keeps its size and now docks to the right edge');
  assert.deepEqual([on.head.h, on.head.w], [off.head.h, off.head.w], 'the same app header');
  assert.equal(on.left, 'notes', 'Notes is still the app panel');
  await shot(page, `aad-${skin}-1-on-collapsed`);
  // each favourite's icon in the strip is pixel-identical to the same icon in the expanded column (switch off)
  const iconsStrip = {}; r.iconDiff = {};
  for (const id of r.strip.pinned) {
    iconsStrip[id] = await page.screenshot({ clip: await tileBox(id) }); fs.writeFileSync(path.join(out, `aad-${skin}-icon-${id}-strip.png`), iconsStrip[id]);
    fs.writeFileSync(path.join(out, `aad-${skin}-icon-${id}-off.png`), iconsOff[id]);
    // (moved across the screen, Chromium dithers the icon tile's gradient by its new place: one or two colour steps on
    // single pixels, none visible; anything more counts. The exact count is reported.)
    r.iconDiff[id] = await pxDiff(page, iconsStrip[id], iconsOff[id], 3); r.iconDiffExact = { ...r.iconDiffExact, [id]: await pxDiff(page, iconsStrip[id], iconsOff[id]) };
    assert.equal(r.iconDiff[id], 0, `the ${id} icon in the strip is pixel-identical to the same icon in the switch-off column (${r.iconDiff[id]} pixels differ)`);
  }
  // 1b. Hover: the whole column slides out over the content; nothing else moves or changes size.
  await page.mouse.move(28, 400); await nap(700); const hov = await aadLook(page); r.hover = hov;
  assert.deepEqual(hov.vt, { ...off.vt, x: 0 }, 'hover: the full column, its own width, on the left edge: ' + JSON.stringify(hov.vt));
  assert.deepEqual([hov.side, hov.app, hov.head], [on.side, on.app, on.head], 'hover: the chats pane and the open app keep their place and size');
  assert.deepEqual([hov.title, hov.rows, hov.foot], [off.title, off.rows, off.foot], 'hover: the same heading, names, apps and foot as the column with the switch off');
  assert.equal((await vtTogLook(page))?.shown || false, false, 'hover: no fold / Expand button (wizard-ux issue 2293)');
  await shot(page, `aad-${skin}-1-on-hover`);
  const crop1 = await page.screenshot({ clip: { x: 0, y: 0, width: off.vt.w, height: 900 } }); fs.writeFileSync(path.join(out, `aad-${skin}-1-on-hover-column.png`), crop1);
  r.cropDiff = await pxDiff(page, crop0, crop1, 3, togBox); r.cropDiffExact = await pxDiff(page, crop0, crop1, 0, togBox);
  assert.equal(r.cropDiff, 0, 'the slid-out column is pixel-identical to the switch-off column (pixels differing by more than the dither\'s colour steps: ' + r.cropDiff + ')');
  // the strip's icons against the same icons in the slid-out column
  r.iconDiffHover = {};
  for (const id of r.strip.pinned) { r.iconDiffHover[id] = await pxDiff(page, iconsStrip[id], await page.screenshot({ clip: await tileBox(id) })); assert.equal(r.iconDiffHover[id], 0, `the ${id} icon: strip and slid-out column the same`); }
  // moving away collapses it
  await page.mouse.move(900, 500); await nap(700); const back = await aadLook(page);
  assert.deepEqual([back.vt, back.side, back.app], [on.vt, on.side, on.app], 'moving away: collapsed again, nothing moved');
  // 1b'. The keyboard reaches the strip (its one tab stop may be an open app that is not a favourite): a tab focused
  // from the keyboard opens the column; focus gone, it collapses again.
  await page.keyboard.press('Shift');
  await page.evaluate(() => document.querySelector('.aad-vt .aad-vtab[tabindex="0"]')?.focus()); await nap(500);
  r.keyboard = await page.evaluate(() => ({ focus: !!document.activeElement?.closest?.('.aad-vt'), visible: !!document.querySelector('.aad-vt :focus-visible'), w: Math.round(document.querySelector('.aad-vt').getBoundingClientRect().width) }));
  assert.ok(r.keyboard.focus && r.keyboard.w === off.vt.w, 'the keyboard in the strip opens the column: ' + JSON.stringify(r.keyboard));
  await page.evaluate(() => document.activeElement?.blur?.()); await nap(500);
  assert.equal(Math.round(await page.evaluate(() => document.querySelector('.aad-vt').getBoundingClientRect().width)), 56, 'the keyboard gone: collapsed again');
  // 1c. A click on an icon in the collapsed strip opens that app (as the column's click does).
  await page.mouse.move(28, 400); await nap(400);
  await page.locator('.aad-vt .aad-vtab[data-app="money"] .aad-tile').click(); await nap(1200); await page.mouse.move(900, 500); await nap(600);
  assert.equal((await aadLook(page)).left, 'money', 'a click in the strip opens Money');
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await settle(page);
  // a reload keeps it
  await page.reload(); await page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(1500);
  await notes(); await settle(page);
  r.reload = await aadLook(page); assert.ok(r.reload.layout === 'ai-apps' && r.reload.vt.x === 0 && r.reload.vt.w === 56 && !r.reload.rail, 'after a reload: the strip on the left');
  // 2. The column's own clicks, unchanged: a pinned app shows as the panel.
  await colClick(page, 'messenger'); assert.equal((await aadLook(page)).left, 'messenger', 'Messenger is the panel');
  await colClick(page, 'calendar'); assert.equal((await aadLook(page)).left, 'calendar', 'Calendar is the panel');
  // 3. The column's own right-click menu keeps its entries and adds Open in split view.
  r.menu = await colMenuItems(page, 'notes');
  assert.ok(['Open', 'Open in split view'].every(t => r.menu.includes(t)) && r.menu.some(t => /^(Pin|Unpin)$/.test(t)), 'column menu: ' + r.menu);
  await colMenu(page, 'notes', 'Open in split view'); await nap(1500); await settle(page);
  let a = await aadLook(page); r.split = a;
  assert.deepEqual([a.layout, a.left, a.right], ['ai-apps', 'calendar', 'notes'], 'two panes in the AI apps view: ' + JSON.stringify(a));
  assert.ok(a.app.x < a.app2.x && a.app.w > 300 && a.app2.w > 300, 'side by side');
  assert.equal(a.state.tip, true, 'the tip showed once');
  r.locks = await page.locator('#stage [data-rail-lock]').count(); assert.equal(r.locks, 2, 'a lock in each pane header');
  await shot(page, `aad-${skin}-2-split`);
  // Lock left (its header lock); three column clicks change only the right.
  await page.locator('#stage [data-rail-lock="left"]').click(); await nap(400);
  assert.equal((await aadLook(page)).state.lock, 'left');
  for (const id of ['money', 'messenger', 'notes']) { await colClick(page, id); await nap(600); a = await aadLook(page); assert.equal(a.left, 'calendar', 'left stays Calendar after ' + id); assert.equal(a.right, id, 'right is ' + id + ': ' + JSON.stringify(a)); }
  await shot(page, `aad-${skin}-3-locked`);
  // One lock at a time: Lock right from the column's menu moves it; then unlock.
  r.splitMenu = await colMenuItems(page, 'money');
  assert.ok(['Open on left', 'Open on right', 'Unlock left', 'Lock right'].every(t => r.splitMenu.includes(t)), 'split menu: ' + r.splitMenu);
  await colMenu(page, 'money', 'Lock right'); assert.equal((await aadLook(page)).state.lock, 'right', 'one lock at a time');
  await colClick(page, 'money'); await nap(600); a = await aadLook(page); assert.deepEqual([a.left, a.right], ['money', 'notes'], 'locked right: a click replaces the left');
  await colMenu(page, 'notes', 'Unlock right'); assert.equal((await aadLook(page)).state.lock, null, 'unlocked');
  // Unlocked: a click replaces the side last used (click into the left pane first).
  await page.mouse.click(a.app.x + a.app.w / 2, a.app.y + 300); await nap(1700);
  await colClick(page, 'calendar'); await nap(600); a = await aadLook(page); r.lastUsed = [a.left, a.right];
  assert.deepEqual(r.lastUsed, ['calendar', 'notes'], 'the left (last used) was replaced');
  // Open on left from the column's menu.
  await colMenu(page, 'money', 'Open on left'); await nap(800); a = await aadLook(page); assert.deepEqual([a.left, a.right], ['money', 'notes'], 'Open on left');
  // The open app's header right-click offers the locks.
  await page.locator('#stage > .wsp[data-aad-role="app2"] > .aad-stop').click({ button: 'right', position: { x: 60, y: 14 } }); await nap(400);
  r.headerMenu = await page.locator('.wos-context-menu [role="menuitem"]').allInnerTexts();
  assert.ok(r.headerMenu.includes('Lock left') && r.headerMenu.includes('Lock right'), 'header menu: ' + r.headerMenu);
  await page.keyboard.press('Escape'); await nap(300);
  // ✕ on the right pane: one app again (the left one).
  await page.locator('#stage [data-rail-close="right"]').click(); await nap(1200); a = await aadLook(page);
  assert.deepEqual([a.left, a.right, a.state.split], ['money', null, false], '✕ leaves one app: ' + JSON.stringify(a));
  // Header right-click with one app: Open in split view with another app.
  await page.locator('#stage > .wsp[data-aad-role="app"] > .aad-ptop').click({ button: 'right', position: { x: 120, y: 14 } }); await nap(400);
  r.headerSingle = await page.locator('.wos-context-menu [role="menuitem"]').allInnerTexts();
  assert.ok(r.headerSingle.some(t => /^Open in split view with /.test(t)), 'header: Open in split view: ' + r.headerSingle);
  await page.locator('.wos-context-menu [role="menuitem"]').first().click(); await nap(1800); await settle(page);
  a = await aadLook(page); assert.ok(a.state.split && a.left === 'money', 'split from the header: ' + JSON.stringify(a));
  // The left pane's hide button closes that side: the right app stays, alone, as the panel.
  const right = a.right;
  await page.locator('#stage > .wsp[data-aad-role="app"] .aad-px').click(); await nap(1500); a = await aadLook(page);
  assert.deepEqual([a.left, a.right], [right, null], 'hiding the left leaves the right app: ' + JSON.stringify(a));
  // Back never exits.
  for (let i = 0; i < 4; i++) { await page.goBack().catch(() => {}); await nap(300); }
  r.back = await page.evaluate(() => location.pathname); assert.ok(r.back.endsWith('/desktop.html'), 'Back stays in the shell: ' + r.back);
  // A split left behind goes with the switch: off = the AI apps view exactly as before, the Apps column on the right.
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.calendar)); await settle(page);
  await colMenu(page, 'money', 'Open in split view'); await nap(1500);
  assert.equal((await aadLook(page)).state.split, true, 'a split to leave behind');
  await toggle(page);
  a = await aadLook(page); r.offAgain = a;
  assert.ok(a.layout === 'ai-apps' && a.vt && a.vt.x + a.vt.w === 1440 && !a.rail && a.right === null && a.side.x === 0, 'switch off: the Apps column on the right again, one app: ' + JSON.stringify(a));
  assert.equal(await page.evaluate(() => window.WizCore.panes.get().app2), null, 'the second app slot is cleared');
  r.menuOff = await colMenuItems(page, 'notes'); assert.ok(!r.menuOff.some(t => /split|Lock/.test(t)), 'switch off: the column menu as before: ' + r.menuOff);
}
// Issue 2293 (James, 2 Dec 2026: "it doesn't slide over when I hover over it. It makes me click this expand button"):
// a column folded earlier with the old fold toggle (switch off) shows, with the switch on, the same 56 px strip and
// hover slide-out as an unfolded one, with no Expand button anywhere; the fold toggle and its ⌥ key change nothing
// while the switch is on; the switch off again brings the saved fold back exactly as before.
const vtTogLook = page => page.evaluate(() => { const t = document.querySelector('.aad-vtog'); if (!t) return null; const b = t.getBoundingClientRect(), cs = getComputedStyle(t);
  return { shown: !!t.getClientRects().length && cs.display !== 'none' && cs.visibility === 'visible' && cs.opacity !== '0' && b.width > 0, title: t.title }; });
async function caseFolded(page, r, skin) {
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await settle(page);
  // fold the column with the old toggle while the switch is off, as James did before the switch existed
  await page.locator('.aad-vtog').click(); await settle(page);
  const offFolded = await aadLook(page); r.offFolded = offFolded;
  assert.equal(await page.evaluate(() => document.documentElement.dataset.aadTabs), 'rail', 'switch off: the fold toggle folds the column');
  assert.equal(offFolded.vt.w, 52, 'switch off: the 52 px folded rail'); await shot(page, `folded-${skin}-0-off-folded`);
  await toggle(page);
  const check = async (label, n) => {
    const a = await aadLook(page);
    assert.deepEqual([a.vt?.x, a.vt?.w], [0, 56], `${label}: the 56 px strip on the left edge: ` + JSON.stringify(a.vt));
    assert.equal(a.side.x, 56, `${label}: the chats sidebar right next to the strip`);
    const icons = await page.evaluate(() => { const vt = document.querySelector('.aad-vt'), b = vt.getBoundingClientRect(); return [...vt.querySelectorAll('.aad-vtab')].filter(t => { const n = t.querySelector('.aad-tile'); if (!n || !n.getClientRects().length || n.getBoundingClientRect().left >= b.right) return false; for (let e = n; e && e !== vt; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.opacity === '0' || cs.display === 'none' || cs.visibility !== 'visible') return false; } return true; }).map(t => t.dataset.app).join() === [...vt.querySelectorAll('.aad-vtab.is-pinned')].map(t => t.dataset.app).join(); });
    assert.ok(icons, `${label}: the strip shows the favourites' icons only`);
    assert.equal((await vtTogLook(page))?.shown || false, false, `${label}: no Expand / fold button on the strip`);
    await shot(page, `folded-${skin}-${n}-collapsed`);
    await page.mouse.move(28, 400); await nap(700); const h = await aadLook(page);
    assert.deepEqual([h.vt.x, h.vt.w], [0, 200], `${label}: hover slides the full column out: ` + JSON.stringify(h.vt));
    assert.deepEqual([h.side, h.app], [a.side, a.app], `${label}: hover: the chats pane and the app unmoved`);
    assert.equal((await vtTogLook(page))?.shown || false, false, `${label}: no Expand / fold button in the slid-out column`);
    await shot(page, `folded-${skin}-${n}-hover`);
    await page.mouse.move(900, 500); await nap(700);
    return { a, h };
  };
  r.on = await check('saved folded, switch on', 1);
  // the fold key (⌥R: the column is on the left, the chats sidebar's ⌥L is its own) changes nothing visible while the switch is on
  await page.mouse.click(900, 500); await page.keyboard.press('Alt+KeyR'); await nap(800); await page.mouse.move(900, 500); await nap(500);
  const k = await aadLook(page); assert.deepEqual([k.vt.x, k.vt.w, k.side.x, k.side.w], [0, 56, 56, r.on.a.side.w], 'the fold keys change nothing: ' + JSON.stringify([k.vt, k.side]));
  // a reload keeps it
  await page.reload(); await page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(1500);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await settle(page);
  r.reload = await check('saved folded, after a reload', 2);
  // switch off: the saved fold is back, the toggle works as before
  await toggle(page);
  const offAgain = await aadLook(page); r.offAgain = offAgain;
  assert.deepEqual([offAgain.vt.w, offAgain.vt.x + offAgain.vt.w], [52, 1440], 'switch off: the folded rail on the right again: ' + JSON.stringify(offAgain.vt));
  assert.ok((await vtTogLook(page))?.shown, 'switch off: the Expand button is back');
  await page.locator('.aad-vtog').click(); await settle(page);
  assert.equal((await aadLook(page)).vt.w, 200, 'switch off: Expand unfolds the column as before');
}
// Desks has no Apps column: the switch changes nothing there.
const desksLook = page => page.evaluate(() => ({ layout: document.documentElement.dataset.layout || '', rail: !!document.getElementById('appRail'), wsList: getComputedStyle(document.getElementById('wsList')).display,
  stage: (() => { const b = document.querySelector('.stage')?.getBoundingClientRect(); return b ? [b.x, b.y, b.width, b.height].map(Math.round) : null; })(), desks: window.__wux.ws.map(d => d.wins.length) }));
async function caseDesks(page, r, skin) {
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await settle(page);
  r.off = await desksLook(page); await shot(page, `desks-${skin}-0-off`);
  await toggle(page);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.calendar)); await settle(page);
  r.on = await desksLook(page); await shot(page, `desks-${skin}-1-on`);
  assert.equal(r.on.layout, r.off.layout, 'Desks stays Desks'); assert.equal(r.on.rail, false, 'no rail on Desks');
  assert.equal(r.on.wsList, r.off.wsList, 'the desk dock as before'); assert.deepEqual(r.on.stage, r.off.stage, 'the stage as before');
  assert.deepEqual(r.on.desks, [...r.off.desks.slice(0, -1), r.off.desks.at(-1) + 1], 'an app opens on the desk in front, as before: ' + JSON.stringify([r.off.desks, r.on.desks]));
  await toggle(page);
}
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [], only = process.env.QA_ONLY || '';
  try {
    for (const skin of SKINS) for (const kase of ['aad', 'folded', 'desks']) {
      if (only && only !== kase) continue;
      const { context, page, entry } = await start(browser, { skin, view: kase === 'desks' ? 'classic' : 'ai-apps' }); const r = { case: kase, skin }; report.push(r);
      try { await ({ aad: caseAad, folded: caseFolded, desks: caseDesks })[kase](page, r, skin); r.ok = true; } catch (e) { r.fail = e.message; await shot(page, `fail-${r.case}-${skin}`).catch(() => {}); } finally { r.errors = entry.errors; r.refused = entry.refused; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report.map(r => ({ case: r.case, skin: r.skin, ok: r.ok, fail: r.fail, cropDiff: r.cropDiff, cropDiffExact: r.cropDiffExact, iconDiff: r.iconDiff, iconDiffExact: r.iconDiffExact, iconDiffHover: r.iconDiffHover, errors: r.errors })), null, 1)); }
  for (const r of report) { assert.equal(r.fail, undefined, `${r.case} ${r.skin}: ${r.fail}`); assert.deepEqual(r.errors, [], 'no page errors'); }
})().catch(e => { console.error(e); process.exit(1); });
