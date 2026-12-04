'use strict';
// The chats pane's top row always shows the box name in full (wizard-ux issue 2359; James, 3 Dec 2026: at a 330 px pane
// the row read "A ▾ | E ▮▮▮▮▮▮▮▮▮▮ F | ⚙ | 🔒 | ✕ | ◫"), in a real Chromium on a synthetic box named Athena with an AI
// usage feed, AI chats split beside Notes (the split view's lock and ✕ in the row), in two skins:
//   1. the fuel gauge is a small ring by the name, the same level and green / amber / red as the bar; hovering it, or a
//      tap, shows the full E…F bar on an opaque card, and the bar opens Settings as before;
//   2. no cog in the row: Settings is in the name's menu (the single-Wizard menu and the Wizards switcher) and ⌥S still
//      opens it; lock, ✕ and ◫ stay on the right and work;
//   3. too narrow: the right-hand icons fold into ⋯ before the name shrinks; at the narrowest pane (320 px) a long name
//      shows with ⋯ alone, never one letter, and every control works from ⋯.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-chats-top-row-fit.cjs
//   (QA_WEB=<web> for another build; QA_EXPECT=broken: main, where the name is cut; QA_SKINS=nebula,obsidian-light)
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-dials.cjs');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean), BROKEN = process.env.QA_EXPECT === 'broken';
const at = new Date().toISOString();
const usage = left => ({ fetchedAt: at, providers: [{ id: 'openai-codex', name: 'ChatGPT', status: 'ok', fetchedAt: at, limits: [{ id: 'w', label: 'Weekly', usedPercent: 100 - left, remainingPercent: left }] }] });
async function start(browser, { skin, side, name, left = 60, wizards = null }) {
  const seed = { 'wos.skin': skin, 'wos.skin.layout:ai-apps.widths': JSON.stringify({ side }), ...(wizards ? { 'wos.workspaces.v1': JSON.stringify(wizards) } : {}) };
  const init = `if (window === top && !sessionStorage.getItem('qaTop')) { sessionStorage.setItem('qaTop', '1'); for (const [k, v] of Object.entries(${JSON.stringify(seed)})) localStorage.setItem(k, v); }`;
  const b = await boot(browser, { view: 'ai-apps', on: false, init });
  await b.context.route('**/api/system/devices', r => r.fulfill({ json: { devices: [], this: { wizard: name }, managed: [] } }));
  await b.context.route('**/wizard/ai-usage', r => r.fulfill({ json: usage(left) }));
  await b.page.reload(); await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await b.page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.notes, null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  // AI chats split beside Notes (the split view puts its lock and ✕ in the pane's row)
  const { page } = b;
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1500);
  await page.mouse.move(28, 400); await nap(500);
  await page.locator('.aad-vt .aad-vchats').click({ button: 'right' }); await nap(500);
  await page.locator('.aad-appmenu [role="menuitem"]').filter({ hasText: 'Open in split view' }).first().click(); await nap(1500);
  await page.mouse.move(700, 600); await nap(800);
  await page.waitForFunction(() => document.querySelector('.aad-side .aad-sh .aad-wsn')?.textContent && document.querySelector('.aad-side .aad-sh [data-rail-lock]'), null, { timeout: 8000 });
  await nap(400);
  return b;
}
// what the row shows: the name (drawn vs full width), the controls drawn in it left to right, the ring and the ⋯
const row = page => page.evaluate(() => {
  const h = document.querySelector('.aad-side .aad-sh'), seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  const box = n => { const r = n.getBoundingClientRect(); return { x: Math.round(r.x), r: Math.round(r.right), w: Math.round(r.width), y: Math.round(r.y), h: Math.round(r.height) }; };
  const n = h.querySelector('.aad-wsn'), ring = h.querySelector('.aad-fring'), more = h.querySelector('.aad-shmore');
  return { pane: box(h.closest('.aad-side')), head: box(h), name: n.textContent, drawn: n.clientWidth, full: n.scrollWidth, nameBox: box(h.querySelector('.aad-ws')),
    shown: [...h.children].filter(seen).map(c => c.getAttribute('aria-label') ? c.getAttribute('aria-label').replace(/^Workspace: .*/, 'name') : c.className.split(' ').pop()),
    cog: !!h.querySelector('.aad-set') && seen(h.querySelector('.aad-set')), ring: seen(ring) ? { ...box(ring), s: ring.dataset.s, fl: ring.style.getPropertyValue('--aad-fl'), fc: getComputedStyle(ring).getPropertyValue('--aad-fc').trim() } : null,
    more: seen(more), bar: !!h.querySelector('.aad-fuel .vw-gauge') && seen(h.querySelector('.aad-fuel .vw-gauge')) };
});
const settingsOpen = page => page.evaluate(() => !!window.WizDesktop?.host?.settings?.isOpen?.());
const closeSettings = async page => { for (let i = 0; i < 3 && await settingsOpen(page); i++) { await page.keyboard.press('Escape'); await nap(500); } assert.equal(await settingsOpen(page), false, 'Settings closed again'); };
const alpha = c => { const m = String(c).match(/[\d.]+/g) || []; return c === 'transparent' ? 0 : /^(rgba|color)/.test(c) && m.length > 3 ? Number(m.at(-1)) : 1; };
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png') });

async function caseFits(browser, skin, r) {
  // 1. ~330 px (the report): the full name, its ▾ and the ring by it; no cog; lock, ✕ and ◫ on the right, no ⋯
  const b = await start(browser, { skin, side: 330, name: 'Athena' }), { page } = b;
  try {
    const a = await row(page); r.at330 = a; await shot(page, `${skin}-330`);
    assert.equal(a.pane.w, 330, 'the pane at 330 px: ' + JSON.stringify(a.pane));
    assert.equal(a.name, 'Athena');
    assert.ok(a.full <= a.drawn + 1, `the full box name shows (${a.drawn} of ${a.full} px drawn): ` + JSON.stringify(a.shown));
    if (BROKEN) return;
    assert.ok(a.ring && a.ring.x >= a.nameBox.r && a.ring.x - a.nameBox.r <= 12 && a.ring.w <= 28, 'a small ring right by the name: ' + JSON.stringify([a.nameBox, a.ring]));
    assert.equal(a.bar, false, 'the E…F bar is not in the row');
    assert.equal(a.cog, false, 'no cog in the row');
    assert.deepEqual(a.shown, ['name', 'aad-fuel', 'Lock right', 'Close this side', 'Close sidebar'], 'the name, the ring, then lock, ✕ and ◫ together on the right');
    assert.equal(a.more, false, 'nothing folded: no ⋯');
    // the ring: 60% left, the bar's own colour
    assert.equal(a.ring.fl, '60%'); assert.equal(a.ring.s, 'ok');
    // 1b. hover: the full E…F bar under the ring, opaque, the same readout and colour
    await page.hover('.aad-sh .aad-fring'); await nap(400);
    const pop = await page.evaluate(() => { const g = document.querySelector('.aad-sh .aad-fpop .vw-gauge'), on = g?.querySelector('.mh-g-cells i.on');
      return g && g.getClientRects().length ? { text: g.textContent.replace(/\s+/g, ''), on: g.querySelectorAll('.mh-g-cells i.on').length, cells: g.querySelectorAll('.mh-g-cells i').length, bg: getComputedStyle(g).backgroundColor, cell: getComputedStyle(on).backgroundColor, label: g.getAttribute('aria-label') } : null; });
    r.pop = pop; await shot(page, `${skin}-330-hover`);
    assert.ok(pop && pop.text === 'EF' && pop.on === 6 && pop.cells === 10, 'hover: the full E…F bar, 6 of 10 cells: ' + JSON.stringify(pop));
    assert.equal(alpha(pop.bg), 1, 'on an opaque card: ' + pop.bg);
    const ringColour = await page.evaluate(() => { const i = document.createElement('i'); i.style.color = getComputedStyle(document.querySelector('.aad-sh .aad-fring')).getPropertyValue('--aad-fc'); document.querySelector('.aad-sh').append(i); const c = getComputedStyle(i).color; i.remove(); return c; });
    assert.equal(ringColour, pop.cell, 'the ring is the bar\'s green');
    // the bar opens Settings as it did
    await page.locator('.aad-sh .aad-fpop .vw-gauge').click(); await nap(900);
    assert.equal(await settingsOpen(page), true, 'the bar opens Settings (AI usage)'); await closeSettings(page);
    // 1c. a tap on the ring shows the bar (and keeps it while the pointer is away); Esc hides it
    await page.mouse.move(700, 600); await nap(300);
    await page.locator('.aad-sh .aad-fring').click(); await page.mouse.move(700, 600); await nap(400);
    assert.equal(await page.locator('.aad-sh .aad-fpop .vw-gauge').isVisible(), true, 'a tap on the ring shows the bar');
    await page.keyboard.press('Escape'); await nap(300);
    assert.equal(await page.locator('.aad-sh .aad-fpop .vw-gauge').isVisible(), false, 'Esc hides it');
    // from the keyboard: Enter on the ring shows the bar, Tab reaches it, Esc hides it again
    await page.locator('.aad-sh .aad-fring').focus(); await page.keyboard.press('Enter'); await nap(300);
    assert.equal(await page.locator('.aad-sh .aad-fpop .vw-gauge').isVisible(), true, 'Enter on the ring shows the bar');
    await page.keyboard.press('Tab'); await nap(200);
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('vw-gauge')), true, 'Tab reaches the bar');
    await page.keyboard.press('Escape'); await nap(300);
    assert.equal(await page.locator('.aad-sh .aad-fpop .vw-gauge').isVisible(), false, 'Esc hides it from the keyboard too');
    // 2. Settings from the name's menu; ⌥S still opens it
    await page.locator('.aad-sh .aad-ws').click(); await nap(500);
    const items = await page.locator('.aad-wspop button').allInnerTexts(); r.menu = items; await shot(page, `${skin}-330-name-menu`);
    assert.ok(items.some(t => /^Settings/.test(t)), 'the name\'s menu has Settings: ' + items);
    const menuBg = await page.evaluate(() => getComputedStyle(document.querySelector('.aad-wspop')).backgroundColor); assert.equal(alpha(menuBg), 1, 'an opaque menu: ' + menuBg);
    await page.locator('.aad-wspop button').filter({ hasText: 'Settings' }).click(); await nap(900);
    assert.equal(await settingsOpen(page), true, 'Settings opens from the name\'s menu'); await closeSettings(page);
    await page.mouse.click(700, 600); await nap(300);
    await page.keyboard.press('Alt+KeyS'); await nap(900);
    assert.equal(await settingsOpen(page), true, '⌥S opens Settings'); await closeSettings(page);
    // lock, ✕ and ◫ work from the row
    await page.locator('.aad-sh [data-rail-lock="right"]').click(); await nap(500);
    assert.equal(await page.evaluate(() => window.WosAppRail.state.lock), 'right', 'Lock right works from the row');
    await page.locator('.aad-sh [data-rail-lock="right"]').click(); await nap(500);
    assert.equal(await page.evaluate(() => window.WosAppRail.state.lock), null, 'and unlocks');
    // gauge states: amber and red as the bar
    for (const [left, s] of [[20, 'tight'], [5, 'no']]) {
      await b.context.route('**/wizard/ai-usage', q => q.fulfill({ json: usage(left) }));
      await page.evaluate(() => window.WosResources?.update?.(true)); await nap(1500);
      const w = await row(page); await page.hover('.aad-sh .aad-fring'); await nap(300);
      const cell = await page.evaluate(() => getComputedStyle(document.querySelector('.aad-sh .aad-fpop .vw-gauge .mh-g-cells i.on')).backgroundColor);
      const rc = await page.evaluate(() => { const i = document.createElement('i'); i.style.color = getComputedStyle(document.querySelector('.aad-sh .aad-fring')).getPropertyValue('--aad-fc'); document.querySelector('.aad-sh').append(i); const c = getComputedStyle(i).color; i.remove(); return c; });
      await shot(page, `${skin}-330-${s}`); await page.mouse.move(700, 600);
      assert.ok(w.ring.s === s && w.ring.fl === Math.round(left / 10) * 10 + '%', `${left}% left: the ring says ${s}: ` + JSON.stringify(w.ring));
      assert.equal(rc, cell, `${s}: the ring is the bar's colour`);
    }
  } finally { await b.context.close(); }
}

async function caseNarrow(browser, skin, r) {
  // 3. the narrowest pane (320 px) and a long name: the icons fold into ⋯ first; the name plus ⋯, never one letter
  const name = 'Athena Workshop Server Room';
  const b = await start(browser, { skin, side: 320, name }), { page } = b;
  try {
    const a = await row(page); r.narrow = a; await shot(page, `${skin}-320-long`);
    assert.equal(a.pane.w, 320, 'the narrowest pane: ' + JSON.stringify(a.pane));
    assert.ok(a.drawn >= Math.min(a.full, a.head.w - 120), `the name keeps the row (${a.drawn} of ${a.full} px drawn)`);
    if (BROKEN) return;
    assert.deepEqual(a.shown, ['name', 'More'], 'the name and ⋯ only: ' + JSON.stringify(a.shown));
    assert.ok(a.drawn > 150, 'the name takes the row (an ellipsis only now): ' + a.drawn);
    await page.locator('.aad-sh .aad-shmore').click(); await nap(400);
    const items = await page.locator('.aad-shpop [role="menuitem"]').allInnerTexts(); r.moreItems = items; await shot(page, `${skin}-320-long-more`);
    assert.deepEqual(items.map(t => t.trim()), ['AI fuel · ChatGPT · 60% left', 'Lock right', 'Close this side', 'Close sidebar'], 'every control from ⋯');
    assert.equal(alpha(await page.evaluate(() => getComputedStyle(document.querySelector('.aad-shpop')).backgroundColor)), 1, 'an opaque ⋯ menu');
    await page.locator('.aad-shpop [role="menuitem"]').filter({ hasText: 'Lock right' }).click(); await nap(500);
    assert.equal(await page.evaluate(() => window.WosAppRail.state.lock), 'right', 'Lock right from ⋯');
    await page.locator('.aad-sh .aad-shmore').click(); await nap(400);
    assert.equal((await page.locator('.aad-shpop [role="menuitem"][aria-checked="true"]').allInnerTexts()).join(), 'Unlock right', 'the lock shows as on in ⋯');
    await page.locator('.aad-shpop [role="menuitem"]').filter({ hasText: 'AI fuel' }).click(); await nap(900);
    assert.equal(await settingsOpen(page), true, 'AI fuel from ⋯ opens Settings, like the bar'); await closeSettings(page);
    await page.locator('.aad-sh .aad-shmore').click(); await nap(400);
    await page.locator('.aad-shpop [role="menuitem"]').filter({ hasText: 'Close this side' }).click(); await nap(1500);
    assert.equal(await page.evaluate(() => window.WosAppRail.state.split), false, 'Close this side from ⋯: one app again');
  } finally { await b.context.close(); }
}

async function caseWizards(browser, skin, r) {
  // 2b. with more than one Wizard the name opens the Wizards switcher (core/workspaces.js): Settings is there too
  const wizards = [{ id: 'remote-qa', name: 'Studio', url: 'https://studio.invalid/', kind: 'remote' }];
  const b = await start(browser, { skin, side: 330, name: 'Athena', wizards }), { page } = b;
  try {
    if (BROKEN) return;
    const vis = await page.evaluate(() => !!window.WizWorkspaces?.visible); r.switcher = vis;
    assert.equal(vis, true, 'two Wizards: the switcher');
    await page.locator('.aad-sh .aad-ws').click(); await nap(500);
    const items = await page.locator('.wz-workspaces-panel button').allInnerTexts(); r.switcherItems = items; await shot(page, `${skin}-330-switcher`);
    assert.ok(items.some(t => /^Settings/.test(t.trim())), 'Settings in the Wizards switcher: ' + items);
    await page.locator('.wz-workspaces-panel button').filter({ hasText: 'Settings' }).click(); await nap(900);
    assert.equal(await settingsOpen(page), true, 'Settings opens from the switcher'); await closeSettings(page);
  } finally { await b.context.close(); }
}

(async () => {
  const browser = await chromium.launch(), report = {};
  let failed = 0;
  try {
    for (const skin of SKINS) for (const [k, fn] of [['fits', caseFits], ['narrow', caseNarrow], ['wizards', caseWizards]]) {
      const r = report[`${skin}/${k}`] = {};
      try { await fn(browser, skin, r); console.log(`ok   ${skin} ${k}`); }
      catch (e) { failed++; r.error = e.message; console.log(`FAIL ${skin} ${k}: ${e.message}`); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'chats-top-row-fit.json'), JSON.stringify(report, null, 2));
  if (BROKEN) { if (!failed) { console.log('QA_EXPECT=broken: but every case passed'); process.exit(1); } console.log(`QA_EXPECT=broken: ${failed} case(s) fail as expected`); return; }
  if (failed) process.exit(1);
  console.log('all cases passed');
})();
