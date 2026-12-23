'use strict';
// The Apps column on the left (wizard-ux issues 2237, 2257, 2265, 2282, 2293 and 2297; on for everyone, the switch
// wizard/app-rail is removed) in a real browser at 1440x900, on a synthetic box (no owner reads or writes reach a real
// one) with synthetic Messenger, Notes, Calendar, Money and Music, in two skins. Case aad (the AI apps view): the view's
// own Apps column sits on the left edge as a 56 px strip of AI chats and the favourites' icons; hover slides the whole
// column out over the content without moving the main area (each icon pixel-identical in the strip and slid out), no
// fold / Expand button. AI chats is the column's top item and there is no fixed chats column; the main area shows one
// app at a time and a click replaces it; right-click › Open in split view for anything not on screen (AI chats
// included); Lock left / right, the clicks replacing the right (the left with Lock right on), Open on left / right, ✕, the
// header menus, Robert's AI chats locked left (the chats-plus-app layout), a reload and Back. Case desks (a Desks
// desktop): no Apps column, nothing changes there. Screenshots in QA_OUT.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-app-rail.cjs   (QA_WEB=<web> for another build,
// QA_SKINS=nebula,obsidian-light, QA_ONLY=aad|lock|desks)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const fs = require('node:fs'), path = require('node:path');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const shot = (page, name, clip) => page.screenshot({ path: path.join(out, name + '.png'), ...(clip ? { clip } : {}) });
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json' }, { id: 'calendar', name: 'Calendar', url: '/calendar/', source: 'apps.json' }, { id: 'money', name: 'Money', url: '/money/', source: 'apps.json' }, { id: 'music', name: 'Music', url: '/music/', source: 'apps.json' }];
async function start(browser, { skin, view = 'ai-apps' }) {
  const init = `if (window === top && !sessionStorage.getItem('qaSkin')) { sessionStorage.setItem('qaSkin', '1'); localStorage.setItem('wos.skin', ${JSON.stringify(skin)}); }`;
  const b = await boot(browser, { view, init });
  // Calendar and Money next to the boot harness's Messenger and Notes
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  await b.context.route('**/calendar/**', r => r.fulfill({ body: '<!doctype html><title>Calendar</title><body style="margin:0;font:15px system-ui;background:#e8f0ff"><h3>Calendar</h3></body>', contentType: 'text/html' }));
  await b.context.route('**/money/**', r => r.fulfill({ body: '<!doctype html><title>Money</title><body style="margin:0;font:15px system-ui;background:#e8ffe8"><h3>Money</h3></body>', contentType: 'text/html' }));
  await b.context.route('**/music/**', r => r.fulfill({ body: '<!doctype html><title>Music</title><body style="margin:0;font:15px system-ui;background:#ffe8f0"><h3>Music</h3></body>', contentType: 'text/html' }));
  await b.page.reload(); await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await b.page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.calendar, null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  return b;
}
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
    head: r(document.querySelector('#stage > .wsp[data-aad-role="app"] > .aad-ptop')), top: r(document.querySelector('.aad-top')), state: window.WosAppRail?.state || null, one: de.dataset.aadOne || '' };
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
// Issue 2297 (James, 1 and 2 Dec 2026: "chats is just another icon in the list ... it's one app at a time. And then I
// guess it's just right click and add to right split"): AI chats is the column's top item, the main area shows one
// thing at a time and a click replaces it, and the right-click menu always offers Open in split view.
const vrow = (page, id) => page.locator(id === 'wizard' ? '.aad-vt .aad-vchats' : `.aad-vt .aad-vtab[data-app="${id}"]`);
const rowMenu = async (page, id, item) => { await reach(page); await vrow(page, id).click({ button: 'right' }); await nap(400); const it = page.locator('.aad-appmenu [role="menuitem"]').filter({ hasText: item }).first(); await it.waitFor({ timeout: 4000 }); await it.click(); await nap(1500); await page.mouse.move(900, 500); await nap(500); };
const rowMenuItems = async (page, id) => { await reach(page); await vrow(page, id).click({ button: 'right' }); await nap(400); const t = await page.locator('.aad-appmenu [role="menuitem"]').allInnerTexts(); await page.keyboard.press('Escape'); await nap(300); return t; };
const rowClick = async (page, id) => { await reach(page); await vrow(page, id).click(); await nap(1500); await page.mouse.move(900, 500); await nap(500); };
// what fills the main area: one app (its box), AI chats (the sidebar and the chat beside it), or a split
const MAIN = { x: 56, w: 1440 - 56 };
const alone = (a, id, label) => {
  if (id === 'wizard') {
    assert.ok(a.side && a.side.x === MAIN.x && !a.app && !a.app2 && a.one === 'chats', `${label}: AI chats alone, its list at the strip: ` + JSON.stringify(a));
  } else {
    assert.ok(a.app && !a.side && !a.app2, `${label}: ${id} alone, no fixed chats column: ` + JSON.stringify(a));
    assert.deepEqual([a.left, a.app.x, a.app.w], [id, MAIN.x, MAIN.w], `${label}: ${id} fills the main area: ` + JSON.stringify(a.app));
  }
};
const VT_W = 200;   // the Apps column's own width, slid out (layouts/ai-apps/desktop.js COLS.tabs)
// owner-correction: humanitylabs-org/wizard-ux#2661 · 2026-12-09 · "On desktop, in split view, let's default to just swapping the right app, not the left app. It's really disorienting."
async function splitOpensRight(page, r, skin, a) {
  // Unlocked (wizard-ux issue 2661): a click always replaces the right, whichever side was last pressed or focused.
  await page.mouse.click(a.app2.x + a.app2.w / 2, a.app2.y + 300); await nap(1700);
  await rowClick(page, 'calendar'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['money', 'calendar'], 'pressed in the right: the right was replaced');
  await page.mouse.click(a.app.x + a.app.w / 2, a.app.y + 300); await nap(1700);
  await rowClick(page, 'music'); a = await aadLook(page); r.pressedLeft = [a.state.left, a.state.right];
  await shot(page, `aad-${skin}-4-pressed-left`);
  assert.deepEqual(r.pressedLeft, ['money', 'music'], 'pressed in the left: still the right was replaced, the left untouched');
  await page.evaluate(() => document.querySelector('#stage > .wsp[data-aad-role="app"] iframe')?.focus()); await nap(1700);
  await rowClick(page, 'calendar'); a = await aadLook(page); r.focusLeft = [a.state.left, a.state.right];
  assert.deepEqual(r.focusLeft, ['money', 'calendar'], 'keyboard in the left: still the right was replaced');
  // an app already on screen: nothing swaps, its side gets the keyboard
  await rowClick(page, 'money'); a = await aadLook(page); r.onScreen = [a.state.left, a.state.right, await page.evaluate(() => !!document.activeElement?.closest?.('#stage > .wsp[data-aad-role="app"]'))];
  assert.deepEqual(r.onScreen, ['money', 'calendar', true], 'an app on screen: nothing swaps, its side has the keyboard');
  // Lock right: the left is replaced; unlocked again, the right
  await page.locator('#stage [data-rail-lock="right"]').click(); await nap(600); await rowClick(page, 'music'); a = await aadLook(page);
  assert.deepEqual([a.state.left, a.state.right], ['music', 'calendar'], 'Lock right: the left was replaced');
  await rowMenu(page, 'money', 'Unlock right'); await rowClick(page, 'money'); a = await aadLook(page);
  assert.deepEqual([a.state.left, a.state.right], ['music', 'money'], 'unlocked: the right again');
  return a;
}
async function caseAad(page, r, skin) {
  const notes = () => page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes));
  await notes(); await settle(page);
  const tileBox = id => page.evaluate(id => { const b = document.querySelector(`.aad-vt .aad-vtab[data-app="${id}"] .aad-tile`).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }, id);
  // 1. The column on the left edge, collapsed to its icon strip, AI chats its top item; Notes, in front, fills the main
  // area: no fixed chats column.
  const on = await aadLook(page); r.on = on;
  assert.equal(on.layout, 'ai-apps', 'the AI apps view'); assert.equal(on.view, 'ai-apps');
  assert.equal(on.rail, null, 'no icon-only rail of its own: the same column');
  assert.ok(on.vt && on.vt.x === 0 && on.vt.w === 56 && on.vt.h > 600, 'collapsed: the column is a 56 px strip on the left edge: ' + JSON.stringify(on.vt));
  assert.equal(on.title, 'Apps', 'its own heading'); assert.ok(on.rows.length >= 5, 'its apps: ' + on.rows);
  alone(on, 'notes', 'Notes');
  assert.equal(await page.evaluate(() => 'appRail' in document.documentElement.dataset || (document.documentElement.dataset.tweaks || '').includes('wizard/app-rail')), false, 'no switch, no mark');
  r.chatsRow = await page.evaluate(() => { const c = document.querySelector('.aad-vt .aad-vchats'), t = document.querySelector('.aad-vt .aad-vtab'), b = c?.getBoundingClientRect(), ti = c?.querySelector('.aad-tile')?.getBoundingClientRect(), t0 = t?.querySelector('.aad-tile')?.getBoundingClientRect();
    return c && c.getClientRects().length ? { name: c.querySelector('.aad-vtn')?.textContent, label: c.getAttribute('aria-label'), above: b.bottom <= t.getBoundingClientRect().top, tile: [Math.round(ti.x), Math.round(ti.width), Math.round(ti.height)], appTile: [Math.round(t0.x), Math.round(t0.width), Math.round(t0.height)] } : null; });
  assert.ok(r.chatsRow && r.chatsRow.name === 'AI Chats' && r.chatsRow.above, 'AI chats is the top rail item: ' + JSON.stringify(r.chatsRow));
  assert.deepEqual(r.chatsRow.tile, r.chatsRow.appTile, 'AI chats: the same icon size and place as the app rows');
  // what the strip shows now (wizard-ux issue 2620, on for everyone): AI chats, the pinned icons, a divider, then
  // the other open apps, + and the Tidy mini clock; no heading, names or the full Tidy words while collapsed
  r.strip = await page.evaluate(() => { const vt = document.querySelector('.aad-vt'), b = vt.getBoundingClientRect(), vis = n => { if (!n || !n.getClientRects().length || n.getBoundingClientRect().left >= b.right) return false; for (let e = n; e && e !== vt; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility !== 'visible' || cs.opacity === '0' || cs.display === 'none') return false; } return true; };
    return { icons: [...vt.querySelectorAll('.aad-vchats, .aad-vtab')].filter(t => vis(t.querySelector('.aad-tile'))).map(t => t.dataset.app), pinned: [...vt.querySelectorAll('.aad-vtab.is-pinned')].map(t => t.dataset.app),
      words: [...vt.querySelectorAll('.aad-vtt, .aad-vtn, .aad-tidy-w, .aad-tidy-i')].filter(vis).map(n => n.textContent.trim() || n.className),
      mini: vis(vt.querySelector('.aad-tidy-s')) ? vt.querySelector('.aad-tidy-s').textContent.trim() : null, plus: vis(vt.querySelector('.aad-vall')) }; });
  assert.deepEqual(r.strip.icons, ['wizard', ...r.strip.pinned, 'notes'], 'the strip shows AI chats, the pinned apps and the other open app: ' + JSON.stringify(r.strip)); assert.ok(r.strip.pinned.length >= 3, 'favourites to show');
  assert.deepEqual(r.strip.words, [], 'no heading, names, Add an app\'s or the full Tidy\'s words while collapsed');
  assert.ok(r.strip.mini, 'the mini Tidy clock\'s short time shows: ' + JSON.stringify(r.strip));
  assert.ok(r.strip.plus, 'the + (Add an app) shows on the strip: ' + JSON.stringify(r.strip));
  await shot(page, `aad-${skin}-1-on-collapsed`);
  const iconsStrip = {};
  for (const id of r.strip.pinned) { iconsStrip[id] = await page.screenshot({ clip: await tileBox(id) }); fs.writeFileSync(path.join(out, `aad-${skin}-icon-${id}-strip.png`), iconsStrip[id]); }
  // 1b. Hover: the whole column slides out over the content; nothing else moves or changes size.
  await page.mouse.move(28, 400); await nap(700); const hov = await aadLook(page); r.hover = hov;
  assert.deepEqual(hov.vt, { ...on.vt, w: VT_W }, 'hover: the full column, its own width, on the left edge: ' + JSON.stringify(hov.vt));
  assert.deepEqual([hov.side, hov.app, hov.head], [on.side, on.app, on.head], 'hover: the main area (the app in front) keeps its place and size');
  assert.deepEqual([hov.title, hov.rows], [on.title, on.rows], 'hover: the same heading, names and apps'); assert.ok(hov.foot.length >= 1, 'hover: the foot (Settings, Tidy): ' + hov.foot);
  r.hoverOpaque = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.aad-vt')).backgroundColor, m = c.match(/[\d.]+/g) || []; return c === 'transparent' ? 0 : m.length > 3 ? Number(m[3]) : 1; });
  assert.equal(r.hoverOpaque, 1, 'hover: the slid-out column is opaque over the content');
  assert.equal((await vtTogLook(page))?.shown || false, false, 'hover: no fold / Expand button (wizard-ux issue 2293)');
  await shot(page, `aad-${skin}-1-on-hover`);
  // (an icon tile's rounded corners blend with what is under the column in a see-through skin: counted apart)
  const corners = (page2, a, b, tol, tl) => page2.evaluate(async ([a, b, tol, tiles]) => {
    const load = async s => { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
    const A = await load(a), B = await load(b), corner = (x, y) => tiles.some(t => x >= t.x - 1 && x <= t.x + t.w && y >= t.y - 1 && y <= t.y + t.h && (x < t.x + 7 || x > t.x + t.w - 8) && (y < t.y + 7 || y > t.y + t.h - 8));
    let n = 0, c = 0; for (let i = 0; i < A.data.length; i += 4) if ([0, 1, 2].some(k => Math.abs(A.data[i + k] - B.data[i + k]) > tol)) { if (corner((i / 4) % A.width, Math.floor(i / 4 / A.width))) c++; else n++; } return [n, c];
  }, [a.toString('base64'), b.toString('base64'), tol, tl]);
  r.iconDiffHover = {};
  // (the strip's icons against the same icons slid out: the same place on the screen, the dither and the tile's rounded
  // corners aside, as above)
  for (const id of r.strip.pinned) { const tb = await tileBox(id), h0 = await page.screenshot({ clip: tb }); fs.writeFileSync(path.join(out, `aad-${skin}-icon-${id}-hover.png`), h0); r.iconDiffHover[id] = await pxDiff(page, iconsStrip[id], h0); r.iconDiffHover3 = { ...r.iconDiffHover3, [id]: await corners(page, iconsStrip[id], h0, 3, [{ x: 0, y: 0, w: Math.round(tb.width), h: Math.round(tb.height) }]) }; assert.equal(r.iconDiffHover3[id][0], 0, `the ${id} icon: strip and slid-out column the same, the dither aside (exact: ${r.iconDiffHover[id]}, corner pixels ${r.iconDiffHover3[id][1]})`); }
  await page.mouse.move(900, 500); await nap(700); const back = await aadLook(page);
  assert.deepEqual([back.vt, back.side, back.app], [on.vt, on.side, on.app], 'moving away: collapsed again, nothing moved');
  // 1c. The keyboard reaches the strip: a tab focused from the keyboard opens the column; focus gone, it collapses.
  await page.keyboard.press('Shift');
  await page.evaluate(() => document.querySelector('.aad-vt .aad-vtab[tabindex="0"]')?.focus()); await nap(500);
  r.keyboard = await page.evaluate(() => ({ focus: !!document.activeElement?.closest?.('.aad-vt'), w: Math.round(document.querySelector('.aad-vt').getBoundingClientRect().width) }));
  assert.ok(r.keyboard.focus && r.keyboard.w === VT_W, 'the keyboard in the strip opens the column: ' + JSON.stringify(r.keyboard));
  await page.evaluate(() => document.activeElement?.blur?.()); await nap(500);
  // 2. One app at a time: Calendar, then Music, then AI chats, each alone filling the main area.
  r.one = [];
  for (const id of ['calendar', 'music', 'wizard']) { await rowClick(page, id); const a = await aadLook(page); r.one.push([id, a.left, a.app, a.side]); alone(a, id, `a click on ${id}`); await shot(page, `aad-${skin}-2-one-${id}`); }
  // apps opened from elsewhere (the launcher, a link, a key) replace it too
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.money)); await settle(page); alone(await aadLook(page), 'money', 'Money opened from elsewhere');
  await rowClick(page, 'calendar'); alone(await aadLook(page), 'calendar', 'Calendar again');
  // 3. Right-click: Open in split view whenever it isn't what shows (AI chats included); never for the app on screen.
  r.menuCal = await rowMenuItems(page, 'calendar'); assert.ok(!r.menuCal.includes('Open in split view'), 'the app on screen: no Open in split view: ' + r.menuCal);
  r.menuChats = await rowMenuItems(page, 'wizard'); assert.ok(r.menuChats.includes('Open in split view'), 'AI chats: Open in split view: ' + r.menuChats);
  r.menu = await rowMenuItems(page, 'music');
  assert.ok(['Open', 'Open in split view'].every(t => r.menu.includes(t)) && r.menu.some(t => /^(Pin|Unpin)$/.test(t)), 'column menu: ' + r.menu);
  await rowMenu(page, 'music', 'Open in split view');
  let a = await aadLook(page); r.split = a;
  assert.deepEqual([a.layout, a.left, a.right], ['ai-apps', 'calendar', 'music'], 'Calendar left, Music right: ' + JSON.stringify(a));
  assert.ok(a.app.x === MAIN.x && a.app.x + a.app.w <= a.app2.x && a.app2.x + a.app2.w === 1440 && a.app.w > 600 && a.app2.w > 600, 'side by side, filling the main area: ' + JSON.stringify([a.app, a.app2]));
  assert.equal(a.state.tip, true, 'the tip showed once');
  r.locks = await page.locator('#stage [data-rail-lock]').count(); assert.equal(r.locks, 2, 'a lock in each pane header');
  await shot(page, `aad-${skin}-3-split`);
  // 4. Lock left (its header lock); three rail clicks change only the right (AI chats among them).
  await page.locator('#stage [data-rail-lock="left"]').click(); await nap(400);
  assert.equal((await aadLook(page)).state.lock, 'left');
  for (const id of ['money', 'wizard', 'messenger']) { await rowClick(page, id); a = await aadLook(page); assert.equal(a.state.left, 'calendar', 'left stays Calendar after ' + id); assert.equal(a.state.right, id, 'right is ' + id + ': ' + JSON.stringify(a.state)); if (id === 'wizard') await shot(page, `aad-${skin}-4-locked-chats-right`); }
  assert.equal((await aadLook(page)).state.lock, 'left', 'still locked left');
  await shot(page, `aad-${skin}-4-locked`);
  // One lock at a time: Lock right from the column's menu opens that app on the right and moves the lock there
  // (wizard-ux issue 3236); Lock left on an app on the right moves it over; then unlock.
  r.splitMenu = await rowMenuItems(page, 'money');
  assert.ok(['Open on left', 'Open on right', 'Unlock left', 'Lock right'].every(t => r.splitMenu.includes(t)), 'split menu: ' + r.splitMenu);
  await rowMenu(page, 'money', 'Lock right'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right, a.state.lock], ['calendar', 'money', 'right'], 'one lock at a time, Money on the right: ' + JSON.stringify(a.state));
  await rowClick(page, 'messenger'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['messenger', 'money'], 'locked right: a click replaces the left');
  await rowMenu(page, 'money', 'Lock left'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right, a.state.lock], ['money', 'messenger', 'left'], 'Money moved to the left and locked: ' + JSON.stringify(a.state));
  await rowMenu(page, 'messenger', 'Unlock left'); assert.equal((await aadLook(page)).state.lock, null, 'unlocked');
  a = await splitOpensRight(page, r, skin, a);
  // Open on left from the column's menu (AI chats on the left: the chats sidebar beside the strip).
  await rowMenu(page, 'wizard', 'Open on left'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['wizard', 'money'], 'Open on left: ' + JSON.stringify(a.state));
  // AI chats on the left counts like any app: a click on an app replaces the right
  await rowClick(page, 'calendar'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['wizard', 'calendar'], 'AI chats left: the right replaced: ' + JSON.stringify(a.state));
  assert.ok(a.side && a.side.x === MAIN.x && a.app && a.app.x + a.app.w === 1440, 'AI chats on the left, Calendar on the right: ' + JSON.stringify([a.side, a.app]));
  // The open app's header right-click offers the locks.
  await page.locator('#stage > .wsp[data-aad-role="app"] > .aad-ptop').click({ button: 'right', position: { x: 120, y: 14 } }); await nap(400);
  r.headerMenu = await page.locator('.wos-context-menu [role="menuitem"]').allInnerTexts();
  assert.ok(r.headerMenu.includes('Lock left') && r.headerMenu.includes('Lock right'), 'header menu: ' + r.headerMenu);
  await page.keyboard.press('Escape'); await nap(300);
  // ✕ on AI chats' side: one app again (Calendar, filling the main area).
  await page.locator('[data-rail-close="left"]').click(); await nap(1500); await settle(page); a = await aadLook(page);
  assert.equal(a.state.split, false, '✕ leaves one app'); alone(a, 'calendar', '✕ on the left');
  // Header right-click with one app: Open in split view with another app (AI chats first).
  await page.locator('#stage > .wsp[data-aad-role="app"] > .aad-ptop').click({ button: 'right', position: { x: 120, y: 14 } }); await nap(400);
  r.headerSingle = await page.locator('.wos-context-menu [role="menuitem"]').allInnerTexts();
  assert.ok(r.headerSingle.some(t => /^Open in split view with /.test(t)), 'header: Open in split view: ' + r.headerSingle);
  await page.locator('.wos-context-menu [role="menuitem"]').filter({ hasText: 'Music' }).first().click(); await nap(1800); await settle(page);
  a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['calendar', 'music'], 'split from the header: ' + JSON.stringify(a.state));
  // The left pane's hide button closes that side: the right app stays, alone.
  await page.locator('#stage > .wsp[data-aad-role="app"] .aad-px').click(); await nap(1500); await settle(page); a = await aadLook(page);
  alone(a, 'music', 'hiding the left');
  // 5. Robert's case: from AI chats, one right-click gives the chats-plus-app layout of before; Lock left keeps it.
  await rowClick(page, 'wizard'); alone(await aadLook(page), 'wizard', 'AI Chats');
  await rowMenu(page, 'calendar', 'Open in split view'); a = await aadLook(page); r.robert = a;
  assert.deepEqual([a.state.left, a.state.right], ['wizard', 'calendar'], 'AI chats left, Calendar right: ' + JSON.stringify(a.state));
  assert.ok(a.side.x === MAIN.x && a.side.w >= 220 && a.app.w >= 360 && a.app.x + a.app.w === 1440, 'the chats-plus-app layout (sidebar, chat, the app panel at its width): ' + JSON.stringify([a.side, a.app]));
  await rowMenu(page, 'wizard', 'Lock left'); assert.equal((await aadLook(page)).state.lock, 'left');
  for (const id of ['music', 'money']) { await rowClick(page, id); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['wizard', id], 'AI chats stays on the left: ' + JSON.stringify(a.state)); }
  await shot(page, `aad-${skin}-5-robert`);
  // a reload keeps it
  await page.reload(); await page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(2500); await settle(page);
  r.reload = await aadLook(page); assert.ok(r.reload.vt.x === 0 && r.reload.vt.w === 56 && r.reload.state.left === 'wizard' && r.reload.state.right === 'money', 'after a reload: the same split: ' + JSON.stringify(r.reload.state));
  // Back never exits.
  for (let i = 0; i < 4; i++) { await page.goBack().catch(() => {}); await nap(300); }
  r.back = await page.evaluate(() => location.pathname); assert.ok(r.back.endsWith('/desktop.html'), 'Back stays in the shell: ' + r.back);
  // The window made narrower than the one-app width (the app bar at the bottom): AI chats in the bar still shows AI
  // chats (the AI chats side kept from the wide split is not a split there); wide again, AI chats alone.
  await page.setViewportSize({ width: 1000, height: 900 }); await nap(1500); await page.mouse.move(500, 300); await nap(300);
  await page.locator('.aad-vt .aad-vchats').click(); await nap(1500);
  r.narrow = await page.evaluate(() => ({ tabs: document.documentElement.dataset.aadTabs, one: document.documentElement.dataset.aadOne, app: !!document.querySelector('#stage > .wsp[data-aad-role="app"]'), split: window.WosAppRail?.state?.split }));
  assert.deepEqual(r.narrow, { tabs: 'bar', one: 'chats', app: false, split: false }, 'narrow window: AI chats in the bar shows AI chats: ' + JSON.stringify(r.narrow));
  await page.setViewportSize({ width: 1440, height: 900 }); await nap(1500); await settle(page);
  a = await aadLook(page); alone(a, 'wizard', 'wide again');
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.money)); await settle(page); alone(await aadLook(page), 'money', 'Money again');
}
// wizard-ux issue 3236 (James and Robert, 22 Dec 2026: "it should open this on the left and lock it to the left"):
// Lock left / Lock right in an app's right-click menu in the Apps column opens that app on that side and locks it, in
// one step (already there: only locked; on the other side: moved over). Unlock only unlocks, and a side's own header
// lock still locks the app it belongs to without opening anything.
const sides = a => [a.state.left, a.state.right, a.state.lock];
async function caseLock(page, r, skin) {
  await rowClick(page, 'wizard'); alone(await aadLook(page), 'wizard', 'AI chats');
  await rowMenu(page, 'messenger', 'Open in split view'); let a = await aadLook(page);
  assert.deepEqual(sides(a), ['wizard', 'messenger', null], 'AI chats | Messenger: ' + JSON.stringify(a.state));
  await shot(page, `lock-${skin}-0-split`);
  // 1. Calendar › Lock left: Calendar | Messenger, locked left; a later click replaces the right, not Calendar
  await rowMenu(page, 'calendar', 'Lock left'); a = await aadLook(page); r.lockLeft = sides(a);
  await shot(page, `lock-${skin}-1-calendar-lock-left`);
  assert.deepEqual(r.lockLeft, ['calendar', 'messenger', 'left'], 'Lock left opened Calendar on the left and locked it: ' + JSON.stringify(a.state));
  assert.ok(a.app && a.app2 && a.app.x < a.app2.x && !a.side, 'Calendar on the left, Messenger on the right: ' + JSON.stringify([a.app, a.app2, a.side]));
  await rowClick(page, 'money'); a = await aadLook(page);
  assert.deepEqual(sides(a), ['calendar', 'money', 'left'], 'a click replaced the right: ' + JSON.stringify(a.state));
  // 3. the app on the locked side shows Unlock left, which only unlocks
  r.lockedMenu = await rowMenuItems(page, 'calendar');
  assert.ok(r.lockedMenu.includes('Unlock left') && !r.lockedMenu.includes('Lock left'), 'locked side: Unlock left: ' + r.lockedMenu);
  await rowMenu(page, 'calendar', 'Unlock left'); a = await aadLook(page);
  assert.deepEqual(sides(a), ['calendar', 'money', null], 'Unlock left only unlocked: ' + JSON.stringify(a.state));
  // 2. Music › Lock right: Calendar | Music, locked right; a later click fills the left
  await rowMenu(page, 'music', 'Lock right'); a = await aadLook(page); r.lockRight = sides(a);
  assert.deepEqual(r.lockRight, ['calendar', 'music', 'right'], 'Lock right opened Music on the right and locked it: ' + JSON.stringify(a.state));
  await rowClick(page, 'notes'); a = await aadLook(page);
  assert.deepEqual(sides(a), ['notes', 'music', 'right'], 'locked right: a click fills the left: ' + JSON.stringify(a.state));
  // the app showing on the other side moves over and is locked there
  await rowMenu(page, 'music', 'Lock left'); a = await aadLook(page);
  assert.deepEqual(sides(a), ['music', 'notes', 'left'], 'Music moved to the left and locked: ' + JSON.stringify(a.state));
  // AI chats from the column: on the right, locked there
  await rowMenu(page, 'wizard', 'Lock right'); a = await aadLook(page);
  assert.deepEqual(sides(a), ['music', 'wizard', 'right'], 'AI chats opened on the right and locked: ' + JSON.stringify(a.state));
  await shot(page, `lock-${skin}-2-chats-lock-right`);
  // 4. a side's header lock locks that side's own app, opening nothing
  await rowMenu(page, 'wizard', 'Unlock right'); a = await aadLook(page);
  assert.deepEqual(sides(a), ['music', 'wizard', null], 'unlocked: ' + JSON.stringify(a.state));
  await page.locator('#stage [data-rail-lock="left"]').click(); await nap(600); a = await aadLook(page);
  assert.deepEqual(sides(a), ['music', 'wizard', 'left'], 'header lock: the left locked as it is: ' + JSON.stringify(a.state));
}
// (no fold / Expand button: wizard-ux issue 2293)
const vtTogLook = page => page.evaluate(() => { const t = document.querySelector('.aad-vtog'); if (!t) return null; const b = t.getBoundingClientRect(), cs = getComputedStyle(t);
  return { shown: !!t.getClientRects().length && cs.display !== 'none' && cs.visibility === 'visible' && cs.opacity !== '0' && b.width > 0, title: t.title }; });
// Desks has no Apps column: the switch changes nothing there.
const desksLook = page => page.evaluate(() => ({ layout: document.documentElement.dataset.layout || '', rail: !!document.getElementById('appRail'), wsList: getComputedStyle(document.getElementById('wsList')).display,
  stage: (() => { const b = document.querySelector('.stage')?.getBoundingClientRect(); return b ? [b.x, b.y, b.width, b.height].map(Math.round) : null; })(), desks: window.__wux.ws.map(d => d.wins.length) }));
async function caseDesks(page, r, skin) {
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await settle(page);
  r.before = await desksLook(page); await shot(page, `desks-${skin}-0`);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.calendar)); await settle(page);
  r.after = await desksLook(page); await shot(page, `desks-${skin}-1`);
  assert.equal(r.after.layout, r.before.layout, 'Desks stays Desks'); assert.equal(r.after.rail, false, 'no rail on Desks');
  assert.equal(await page.evaluate(() => !!document.querySelector('.aad-vt')), false, 'no Apps column on Desks');
  assert.equal(r.after.wsList, r.before.wsList, 'the desk dock as before'); assert.deepEqual(r.after.stage, r.before.stage, 'the stage as before');
  assert.deepEqual(r.after.desks, [...r.before.desks.slice(0, -1), r.before.desks.at(-1) + 1], 'an app opens on the desk in front, as before: ' + JSON.stringify([r.before.desks, r.after.desks]));
}
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [], only = process.env.QA_ONLY || '';
  try {
    for (const skin of SKINS) for (const kase of ['aad', 'lock', 'desks']) {
      if (only && only !== kase) continue;
      const { context, page, entry } = await start(browser, { skin, view: kase === 'desks' ? 'classic' : 'ai-apps' }); const r = { case: kase, skin }; report.push(r);
      try { await ({ aad: caseAad, lock: caseLock, desks: caseDesks })[kase](page, r, skin); r.ok = true; } catch (e) { r.fail = e.message; await shot(page, `fail-${r.case}-${skin}`).catch(() => {}); } finally { r.errors = entry.errors; r.refused = entry.refused; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report.map(r => ({ case: r.case, skin: r.skin, ok: r.ok, fail: r.fail, iconDiffHover: r.iconDiffHover, errors: r.errors })), null, 1)); }
  for (const r of report) { assert.equal(r.fail, undefined, `${r.case} ${r.skin}: ${r.fail}`); assert.deepEqual(r.errors, [], 'no page errors'); }
})().catch(e => { console.error(e); process.exit(1); });
