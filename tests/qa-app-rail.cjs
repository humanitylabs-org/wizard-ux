'use strict';
// The Apps column on the left (wizard-ux issues 2237, 2257, 2265, 2282, 2293 and 2297, switch wizard/app-rail) in a
// real browser at 1440x900, on a synthetic box (no owner reads or writes reach a real one) with synthetic Messenger,
// Notes, Calendar, Money and Music, in two skins. Case aad (James's setup: the AI apps view): turning the switch on moves
// the view's own Apps column to the left edge as a 56 px strip of AI chats and the favourites' icons (each icon
// pixel-identical to the switch-off column's); hover slides the whole column out over the content without moving the
// main area, pixel-identical to the switch-off column with the AI chats row added on top. Issue 2297: AI chats is the
// column's top item and there is no fixed chats column; the main area shows one app at a time and a click replaces it;
// right-click › Open in split view for anything not on screen (AI chats included); Lock left / right, the clicks
// following the lock or the side last used, Open on left / right, ✕, the header menus, Robert's AI chats locked left
// (the chats-plus-app layout of before), a reload and Back; off again puts the view back exactly as it was. Case folded
// (issue 2293): a fold saved earlier shows the same strip. Case desks (a Desks desktop): the switch changes nothing
// there. Screenshots (and the two column crops) in QA_OUT.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-app-rail.cjs   (QA_WEB=<web> for another build,
// QA_SKINS=nebula,obsidian-light, QA_ONLY=aad|folded|desks)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-dials.cjs');
const fs = require('node:fs'), path = require('node:path');
const RAIL = 'wizard/app-rail';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const shot = (page, name, clip) => page.screenshot({ path: path.join(out, name + '.png'), ...(clip ? { clip } : {}) });
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json' }, { id: 'calendar', name: 'Calendar', url: '/calendar/', source: 'apps.json' }, { id: 'money', name: 'Money', url: '/money/', source: 'apps.json' }, { id: 'music', name: 'Music', url: '/music/', source: 'apps.json' }];
async function start(browser, { skin, view = 'ai-apps' }) {
  const init = `if (window === top && !sessionStorage.getItem('qaSkin')) { sessionStorage.setItem('qaSkin', '1'); localStorage.setItem('wos.skin', ${JSON.stringify(skin)}); }`;
  const b = await boot(browser, { view, on: false, init });
  // Calendar and Money next to the dials harness's Messenger and Notes
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  await b.context.route('**/calendar/**', r => r.fulfill({ body: '<!doctype html><title>Calendar</title><body style="margin:0;font:15px system-ui;background:#e8f0ff"><h3>Calendar</h3></body>', contentType: 'text/html' }));
  await b.context.route('**/money/**', r => r.fulfill({ body: '<!doctype html><title>Money</title><body style="margin:0;font:15px system-ui;background:#e8ffe8"><h3>Money</h3></body>', contentType: 'text/html' }));
  await b.context.route('**/music/**', r => r.fulfill({ body: '<!doctype html><title>Music</title><body style="margin:0;font:15px system-ui;background:#ffe8f0"><h3>Music</h3></body>', contentType: 'text/html' }));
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
async function caseAad(page, r, skin) {
  const notes = () => page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes));
  await notes(); await settle(page);
  const off = await aadLook(page); r.off = off;
  assert.equal(off.layout, 'ai-apps'); assert.equal(off.left, 'notes'); assert.ok(off.vt && !off.rail, 'off: the Apps column, no rail');
  assert.equal(off.vt.x + off.vt.w, 1440, 'off: the Apps column on the right edge');
  await shot(page, `aad-${skin}-0-off`);
  const crop0 = await page.screenshot({ clip: { x: off.vt.x, y: 0, width: off.vt.w, height: 900 } }); fs.writeFileSync(path.join(out, `aad-${skin}-0-off-column.png`), crop0);
  const parts = x0 => page.evaluate(x0 => { const q = s => document.querySelector(s)?.getBoundingClientRect(), tabs = [...document.querySelectorAll('.aad-vt .aad-vtl > .aad-vtab, .aad-vt .aad-vtl > .aad-vtsep')].map(n => n.getBoundingClientRect());
    const v = q('.aad-vt .aad-vone'); return { list: tabs.length ? { top: Math.round(tabs[0].top), bottom: Math.round(tabs.at(-1).bottom) } : null, foot: Math.round(q('.aad-vt .aad-vtf').top), vone: v && v.height ? { top: Math.round(v.top), h: Math.round(v.height) } : null, x0 }; }, x0);
  const off0 = await parts(off.vt.x);
  const togBox = await page.evaluate(x0 => { const b = document.querySelector('.aad-vtog').getBoundingClientRect(); return { x: Math.floor(b.x - x0), y: Math.floor(b.y), w: Math.ceil(b.width) + 1, h: Math.ceil(b.height) + 1 }; }, off.vt.x);
  const tileBox = id => page.evaluate(id => { const b = document.querySelector(`.aad-vt .aad-vtab[data-app="${id}"] .aad-tile`).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }, id);
  const pinnedIds = await page.evaluate(() => [...document.querySelectorAll('.aad-vt .aad-vtab.is-pinned')].map(t => t.dataset.app));
  const iconsOff = {}; for (const id of pinnedIds) iconsOff[id] = await page.screenshot({ clip: await tileBox(id) });
  // 1. Switch on (as the Tracker's Try it does): the column on the left edge, collapsed to its icon strip, AI chats its
  // top item; Notes, in front, fills the main area: no fixed chats column.
  await toggle(page);
  const on = await aadLook(page); r.on = on;
  assert.equal(on.layout, 'ai-apps', 'the AI apps view stays'); assert.equal(on.view, 'ai-apps');
  assert.equal(on.rail, null, 'no icon-only rail of its own: the same column');
  assert.deepEqual(on.vt, { x: 0, y: off.vt.y, w: 56, h: off.vt.h }, 'collapsed: the column is a 56 px strip on the left edge: ' + JSON.stringify([off.vt, on.vt]));
  // (the apps sit lower by the AI chats row's height, checked with the crops below)
  assert.deepEqual([on.title, on.rows, { ...on.tile, x: on.tile.x - on.vt.x, y: 0 }], [off.title, off.rows, { ...off.tile, x: off.tile.x - off.vt.x, y: 0 }], 'the same column inside: heading, apps, order and icon size');
  assert.equal(on.backdrop, off.backdrop, 'the same backdrop');
  alone(on, 'notes', 'switch on');
  // AI chats: the column's top item, above the favourites, the same icon style
  r.chatsRow = await page.evaluate(() => { const c = document.querySelector('.aad-vt .aad-vchats'), t = document.querySelector('.aad-vt .aad-vtab'), b = c?.getBoundingClientRect(), ti = c?.querySelector('.aad-tile')?.getBoundingClientRect(), t0 = t?.querySelector('.aad-tile')?.getBoundingClientRect();
    return c && c.getClientRects().length ? { name: c.querySelector('.aad-vtn')?.textContent, label: c.getAttribute('aria-label'), above: b.bottom <= t.getBoundingClientRect().top, tile: [Math.round(ti.x), Math.round(ti.width), Math.round(ti.height)], appTile: [Math.round(t0.x), Math.round(t0.width), Math.round(t0.height)] } : null; });
  assert.ok(r.chatsRow && r.chatsRow.name === 'AI chats' && r.chatsRow.above, 'AI chats is the top rail item: ' + JSON.stringify(r.chatsRow));
  assert.deepEqual(r.chatsRow.tile, r.chatsRow.appTile, 'AI chats: the same icon size and place as the app rows');
  // what the strip shows: AI chats and the favourites' icons only (no heading, names, open apps below the line, Add an app or Tidy)
  r.strip = await page.evaluate(() => { const vt = document.querySelector('.aad-vt'), b = vt.getBoundingClientRect(), vis = n => { if (!n || !n.getClientRects().length || n.getBoundingClientRect().left >= b.right) return false; for (let e = n; e && e !== vt; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility !== 'visible' || cs.opacity === '0' || cs.display === 'none') return false; } return true; };
    return { icons: [...vt.querySelectorAll('.aad-vchats, .aad-vtab')].filter(t => vis(t.querySelector('.aad-tile'))).map(t => t.dataset.app), pinned: [...vt.querySelectorAll('.aad-vtab.is-pinned')].map(t => t.dataset.app),
      words: [...vt.querySelectorAll('.aad-vtt, .aad-vtn, .aad-vtf button, .aad-vth button')].filter(vis).map(n => n.textContent.trim() || n.className) }; });
  assert.deepEqual(r.strip.icons, ['wizard', ...r.strip.pinned], 'the strip shows AI chats and the favourites: ' + JSON.stringify(r.strip)); assert.ok(r.strip.pinned.length >= 3, 'favourites to show');
  assert.deepEqual(r.strip.words, [], 'no heading, names, Add an app or Tidy while collapsed');
  await shot(page, `aad-${skin}-1-on-collapsed`);
  // each favourite's icon in the strip is pixel-identical to the same icon in the expanded column (switch off)
  const iconsStrip = {}; r.iconDiff = {};
  for (const id of r.strip.pinned) {
    iconsStrip[id] = await page.screenshot({ clip: await tileBox(id) }); fs.writeFileSync(path.join(out, `aad-${skin}-icon-${id}-strip.png`), iconsStrip[id]);
    fs.writeFileSync(path.join(out, `aad-${skin}-icon-${id}-off.png`), iconsOff[id]);
    r.iconDiff[id] = await pxDiff(page, iconsStrip[id], iconsOff[id], 3); r.iconDiffExact = { ...r.iconDiffExact, [id]: await pxDiff(page, iconsStrip[id], iconsOff[id]) };
    assert.equal(r.iconDiff[id], 0, `the ${id} icon in the strip is pixel-identical to the same icon in the switch-off column (${r.iconDiff[id]} pixels differ)`);
  }
  // 1b. Hover: the whole column slides out over the content; nothing else moves or changes size.
  await page.mouse.move(28, 400); await nap(700); const hov = await aadLook(page); r.hover = hov;
  assert.deepEqual(hov.vt, { ...off.vt, x: 0 }, 'hover: the full column, its own width, on the left edge: ' + JSON.stringify(hov.vt));
  assert.deepEqual([hov.side, hov.app, hov.head], [on.side, on.app, on.head], 'hover: the main area (the app in front) keeps its place and size');
  assert.deepEqual([hov.title, hov.rows, hov.foot], [off.title, off.rows, off.foot], 'hover: the same heading, names, apps and foot as the column with the switch off');
  assert.equal((await vtTogLook(page))?.shown || false, false, 'hover: no fold / Expand button (wizard-ux issue 2293)');
  await shot(page, `aad-${skin}-1-on-hover`);
  const crop1 = await page.screenshot({ clip: { x: 0, y: 0, width: off.vt.w, height: 900 } }); fs.writeFileSync(path.join(out, `aad-${skin}-1-on-hover-column.png`), crop1);
  // The column crop against today's: the same pixels, with the AI chats row added at its top (the heading above it and
  // the foot below are where they were; the apps below it sit lower by its height). Compared part by part.
  const on0 = await parts(0);
  assert.ok(on0.vone && off0.list && on0.list && on0.list.top === off0.list.top + on0.vone.h && on0.foot === off0.foot, 'the column: AI chats added on top, the rest as before: ' + JSON.stringify([off0, on0]));
  const band = async (png, y, h) => (await page.evaluate(async ([s, y, h]) => { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = h; c.getContext('2d').drawImage(im, 0, -y); return c.toDataURL('image/png').split(',')[1]; }, [png.toString('base64'), y, h]));
  const cmp = async (y0, y1, h, tol = 3) => { const A = Buffer.from(await band(crop0, y0, h), 'base64'), B = Buffer.from(await band(crop1, y1, h), 'base64'); return [await pxDiff(page, A, B, tol, { ...togBox, y: togBox.y - y0 }), await pxDiff(page, A, B, 0, { ...togBox, y: togBox.y - y0 })]; };
  // (in a see-through skin, Obsidian light, an icon tile's rounded corners blend with what is under the column at their
  // new height: corner pixels are counted apart, everything else must match)
  const tiles = await page.evaluate(([x0, y0]) => [...document.querySelectorAll('.aad-vt .aad-vtl .aad-tile')].map(t => { const b = t.getBoundingClientRect(); return { x: Math.round(b.x - x0), y: Math.round(b.y - y0), w: Math.round(b.width), h: Math.round(b.height) }; }), [0, on0.list.top]);
  const corners = (page2, a, b, tol, tl = tiles) => page2.evaluate(async ([a, b, tol, tiles]) => {
    const load = async s => { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
    const A = await load(a), B = await load(b), corner = (x, y) => tiles.some(t => x >= t.x - 1 && x <= t.x + t.w && y >= t.y - 1 && y <= t.y + t.h && (x < t.x + 7 || x > t.x + t.w - 8) && (y < t.y + 7 || y > t.y + t.h - 8));
    let n = 0, c = 0; for (let i = 0; i < A.data.length; i += 4) if ([0, 1, 2].some(k => Math.abs(A.data[i + k] - B.data[i + k]) > tol)) { if (corner((i / 4) % A.width, Math.floor(i / 4 / A.width))) c++; else n++; } return [n, c];
  }, [a.toString('base64'), b.toString('base64'), tol, tl]);
  const listBand = [Buffer.from(await band(crop0, off0.list.top, off0.list.bottom - off0.list.top), 'base64'), Buffer.from(await band(crop1, on0.list.top, off0.list.bottom - off0.list.top), 'base64')];
  const [listOff, listCorners] = await corners(page, ...listBand, 3); r.cropCornerPixels = listCorners;
  const head = await cmp(0, 0, on0.vone.top), list = [listOff, await pxDiff(page, ...listBand, 0)], foot = await cmp(off0.foot, on0.foot, 900 - off0.foot);
  r.cropDiff = head[0] + list[0] + foot[0]; r.cropDiffExact = head[1] + list[1] + foot[1];
  assert.equal(r.cropDiff, 0, 'the slid-out column is pixel-identical to the switch-off column, the AI chats row aside (pixels differing by more than the dither\'s colour steps: ' + JSON.stringify({ head, list, foot }) + ')');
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
  assert.ok(r.keyboard.focus && r.keyboard.w === off.vt.w, 'the keyboard in the strip opens the column: ' + JSON.stringify(r.keyboard));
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
  // One lock at a time: Lock right from the column's menu moves it; then unlock.
  r.splitMenu = await rowMenuItems(page, 'money');
  assert.ok(['Open on left', 'Open on right', 'Unlock left', 'Lock right'].every(t => r.splitMenu.includes(t)), 'split menu: ' + r.splitMenu);
  await rowMenu(page, 'money', 'Lock right'); assert.equal((await aadLook(page)).state.lock, 'right', 'one lock at a time');
  await rowClick(page, 'money'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['money', 'messenger'], 'locked right: a click replaces the left');
  await rowMenu(page, 'messenger', 'Unlock right'); assert.equal((await aadLook(page)).state.lock, null, 'unlocked');
  // Unlocked: a click replaces the side last used (click into the right pane first, then the left).
  await page.mouse.click(a.app2.x + a.app2.w / 2, a.app2.y + 300); await nap(1700);
  await rowClick(page, 'calendar'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['money', 'calendar'], 'the right (last used) was replaced');
  await page.mouse.click(a.app.x + a.app.w / 2, a.app.y + 300); await nap(1700);
  await rowClick(page, 'music'); a = await aadLook(page); r.lastUsed = [a.state.left, a.state.right];
  assert.deepEqual(r.lastUsed, ['music', 'calendar'], 'the left (last used) was replaced');
  // Open on left from the column's menu (AI chats on the left: the chats sidebar beside the strip).
  await rowMenu(page, 'wizard', 'Open on left'); a = await aadLook(page); assert.deepEqual([a.state.left, a.state.right], ['wizard', 'calendar'], 'Open on left: ' + JSON.stringify(a.state));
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
  await rowClick(page, 'wizard'); alone(await aadLook(page), 'wizard', 'AI chats');
  await rowMenu(page, 'calendar', 'Open in split view'); a = await aadLook(page); r.robert = a;
  assert.deepEqual([a.state.left, a.state.right], ['wizard', 'calendar'], 'AI chats left, Calendar right: ' + JSON.stringify(a.state));
  assert.ok(a.side.x === MAIN.x && a.side.w === off.side.w && a.app.w === off.app.w && a.app.x + a.app.w === 1440, 'the chats-plus-app layout of before (sidebar, chat, the app panel at its width): ' + JSON.stringify([off.side, off.app, a.side, a.app]));
  await rowMenu(page, 'calendar', 'Lock left'); assert.equal((await aadLook(page)).state.lock, 'left');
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
  // A split left behind goes with the switch: off = the AI apps view exactly as before, the Apps column on the right.
  await colMenu(page, 'calendar', 'Open in split view'); await colMenu(page, 'calendar', 'Lock right');
  assert.deepEqual([(await aadLook(page)).state.right, (await aadLook(page)).state.lock], ['calendar', 'right'], 'a locked split to leave behind');
  await toggle(page);
  a = await aadLook(page); r.offAgain = a;
  assert.ok(a.layout === 'ai-apps' && a.vt && a.vt.x + a.vt.w === 1440 && !a.rail && a.right === null && a.side.x === 0 && a.app && a.app.x + a.app.w === a.vt.x, 'switch off: the Apps column on the right again, the chats and one app panel: ' + JSON.stringify(a));
  assert.deepEqual([a.side.w, a.app.w], [off.side.w, off.app.w], 'switch off: the same sizes as before');
  assert.equal(await page.evaluate(() => window.WizCore.panes.get().app2 ?? null), null, 'the second app slot is cleared');
  assert.equal(await page.evaluate(() => 'appRailChats' in document.documentElement.dataset || !!document.querySelector('.aad-vt .aad-vchats')?.getClientRects().length), false, 'no AI chats row, no chats side');
  r.menuOff = await colMenuItems(page, 'notes'); assert.ok(!r.menuOff.some(t => /split|Lock/.test(t)), 'switch off: the column menu as before: ' + r.menuOff);
  // on again: a new split starts unlocked (the lock went with the switch)
  await toggle(page); await rowMenu(page, 'calendar', 'Open in split view'); a = await aadLook(page);
  assert.deepEqual([a.state.split, a.state.lock], [true, null], 'on again: a new split, unlocked: ' + JSON.stringify(a.state));
  await toggle(page);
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
    assert.equal((a.side || a.app).x, 56, `${label}: the main area right next to the strip`);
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
  const k = await aadLook(page); assert.deepEqual([k.vt.x, k.vt.w, k.side, k.app], [0, 56, r.on.a.side, r.on.a.app], 'the fold keys change nothing: ' + JSON.stringify([k.vt, k.side, k.app]));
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
