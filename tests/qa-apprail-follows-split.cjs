'use strict';
// The Apps column follows the split (wizard-ux issue 2913, switch wizard/apprail-follows-split, off by default) in a
// real browser at 1440x900 on a synthetic box (no owner reads or writes reach a real one), with synthetic Messenger,
// Notes, Calendar, Money and Music. Switch on: while a split shows, the AI apps view's Apps column sits between the two
// sides, at the left edge of the side a click in it fills (the right side; the left side with Lock right on, which is
// the far left); one app on screen, or the split closed: back at the far left. Its strip, hover slide-out, menus and
// clicks stay as they are. Two apps, AI chats on the left (Robert's), AI chats on the right. Wizard for Mac: the window
// buttons' room goes to the far left's header. Switch off: the column stays at the far left throughout.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-apprail-follows-split.cjs   (QA_SWITCH=off|on|both,
// QA_MAC=1 for the Mac window buttons; screenshots in QA_OUT)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { boot, nap, out } = require('./qa-desktop-boot.cjs');
const path = require('node:path');
const ID = 'wizard/apprail-follows-split', W = 56;
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json' }, { id: 'notes', name: 'Notes', url: '/notes/', source: 'apps.json' }, { id: 'calendar', name: 'Calendar', url: '/calendar/', source: 'apps.json' }, { id: 'money', name: 'Money', url: '/money/', source: 'apps.json' }, { id: 'music', name: 'Music', url: '/music/', source: 'apps.json' }];
const page0 = (t, bg) => `<!doctype html><title>${t}</title><body style="margin:0;font:15px system-ui;background:${bg}"><h3>${t}</h3></body>`;
async function start(browser, { on, mac }) {
  const init = mac ? 'window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };' : null;
  const b = await boot(browser, { view: 'ai-apps', more: on ? { [ID]: true } : {}, init });
  await b.context.route('**/wizard/v1/apps', r => r.fulfill({ json: { apps: APPS } }));
  for (const [id, bg] of [['calendar', '#e8f0ff'], ['money', '#e8ffe8'], ['music', '#ffe8f0']]) await b.context.route(`**/${id}/**`, r => r.fulfill({ body: page0(id[0].toUpperCase() + id.slice(1), bg), contentType: 'text/html' }));
  await b.page.reload(); await b.page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await b.page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.calendar, null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  return b;
}
const look = page => page.evaluate(() => {
  const r = n => { if (!n || !n.getClientRects().length || getComputedStyle(n).display === 'none') return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height) }; };
  const de = document.documentElement, vt = document.querySelector('.aad-vt');
  const side = r(document.querySelector('.aad-side')), chat = r(document.querySelector('#stage > .wsp[data-aad-role="chat"]'));
  return { vt: r(vt), side, chat, app: r(document.querySelector('#stage > .wsp[data-aad-role="app"]')), app2: r(document.querySelector('#stage > .wsp[data-aad-role="app2"]')),
    head: r(document.querySelector('#stage > .wsp[data-aad-role="app"] > .aad-ptop')), at: de.dataset.aadDockAt || '', mark: de.dataset.appRailAt || '', tweaks: de.dataset.tweaks || '',
    state: window.WosAppRail?.state || null, names: [...(vt?.querySelectorAll('.aad-vtab') || [])].map(b => b.dataset.app),
    vthTop: vt ? getComputedStyle(vt.querySelector('.aad-vth')).marginTop : '', shTop: document.querySelector('.aad-side .aad-sh') ? getComputedStyle(document.querySelector('.aad-side .aad-sh')).marginTop : '',
    ptopPad: document.querySelector('#stage > .wsp[data-aad-role="app"] > .aad-ptop') ? getComputedStyle(document.querySelector('#stage > .wsp[data-aad-role="app"] > .aad-ptop')).paddingLeft : '',
    chromeLeft: getComputedStyle(de).getPropertyValue('--wz-chrome-left').trim(),
    // the chat's message box and the orb: never under the column
    compose: r([...document.querySelectorAll('#stage > .wsp[data-aad-role="chat"] .ch-composer, #stage > .wsp[data-aad-role="chat"] .ch-compose')].find(n => n.getClientRects().length)),
    orb: r(document.querySelector('.aad-orb')), vars: ['--aad-app-w', '--aad-side', '--aad-rs', '--aad-chat-w'].map(k => getComputedStyle(de).getPropertyValue(k).trim()), chatAttr: 'aadChat' in de.dataset };
});
// (somewhere neither on the far left nor on a split's boundary, so the column stays collapsed)
const away = async page => { await page.mouse.move(300, 600); await nap(500); };
// point at the column where it is, as a person does (it is a 56 px strip until hovered)
const reach = async page => { const b = await page.locator('.aad-vt').boundingBox(); await page.mouse.move(b.x + 28, 400); await nap(450); };
const vrow = (page, id) => page.locator(id === 'wizard' ? '.aad-vt .aad-vchats' : `.aad-vt .aad-vtab[data-app="${id}"]`);
const rowMenu = async (page, id, item) => { await reach(page); await vrow(page, id).click({ button: 'right' }); await nap(400); const it = page.locator('.aad-appmenu [role="menuitem"]').filter({ hasText: item }).first(); await it.waitFor({ timeout: 4000 }); await it.click(); await nap(1600); await away(page); await nap(400); };
const rowClick = async (page, id) => { await reach(page); await vrow(page, id).click(); await nap(1600); await away(page); await nap(400); };
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png') });
// the column at the far left: a 56 px strip at x 0
const atLeft = (a, label) => assert.ok(a.vt && a.vt.x === 0 && a.vt.w === W && !a.at, `${label}: the column at the far left: ` + JSON.stringify({ vt: a.vt, at: a.at }));
// the column right before the right side; the left side starts at x 0 and ends where the column begins
function atSplit(a, rightX, leftBoxes, label) {
  assert.equal(a.at, 'split', `${label}: the view marks the column at the split`);
  assert.ok(a.vt && a.vt.w === W && a.vt.x + W === rightX, `${label}: the column ends where the right side starts (${rightX}): ` + JSON.stringify(a.vt));
  assert.ok(leftBoxes.every(b => b && b.x + b.w <= a.vt.x), `${label}: the left side ends at the column: ` + JSON.stringify(leftBoxes));
  assert.equal(Math.min(...leftBoxes.map(b => b.x)), 0, `${label}: the left side starts at the far left`);
}
// where AI chats starts as the right side: right after the app on the left (its Home or chat and its sidebar are that
// side together)
const rightOf = a => a.app.x + a.app.w + W;
// AI chats' message box and the orb never sit under the column
const apart = (b, c) => !b || !c || b.x + b.w <= c.x || c.x + c.w <= b.x;
const clear = (a, label) => { assert.ok(a.compose, `${label}: the message box shows`); for (const k of ['compose', 'orb']) assert.ok(apart(a[k], a.vt), `${label}: the ${k} clear of the column: ` + JSON.stringify({ [k]: a[k], vt: a.vt })); };
async function run(browser, on, mac) {
  const tag = `${on ? 'on' : 'off'}${mac ? '-mac' : ''}`, r = { tag };
  const { page, context, entry } = await start(browser, { on, mac });
  try {
    assert.equal(r.tweakOn = (await look(page)).tweaks.split(' ').includes(ID), on, 'the switch is ' + (on ? 'on' : 'off'));
    await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.notes)); await nap(1200); await away(page);
    await rowClick(page, 'calendar');
    let a = await look(page); r.one = a.vt; atLeft(a, 'one app');
    await shot(page, `${tag}-1-one-app`);
    // 1. Two apps: Calendar left, Music right (right-click › Open in split view)
    await rowMenu(page, 'music', 'Open in split view'); a = await look(page); r.split = { vt: a.vt, app: a.app, app2: a.app2, state: a.state };
    assert.deepEqual([a.state.left, a.state.right], ['calendar', 'music'], 'split: Calendar | Music');
    if (on) atSplit(a, a.app2.x, [a.app], 'two apps'); else atLeft(a, 'two apps, switch off');
    await shot(page, `${tag}-2-split-two-apps`);
    // hover where it is: slides out to its own width over the right side, the same apps; nothing else moves
    await reach(page); const h = await look(page); r.hover = h.vt;
    assert.ok(h.vt.x === a.vt.x && h.vt.w === 200, 'hover: the column slides out from where it is: ' + JSON.stringify(h.vt));
    assert.deepEqual([h.app, h.app2, h.names], [a.app, a.app2, a.names], 'hover: nothing else moves, the same apps');
    await shot(page, `${tag}-2b-split-hover`); await away(page);
    // a click in the column fills the right side; the column stays at the split
    await rowClick(page, 'money'); a = await look(page);
    assert.deepEqual([a.state.left, a.state.right], ['calendar', 'money'], 'a click replaces the right side');
    if (on) atSplit(a, a.app2.x, [a.app], 'after a click'); else atLeft(a, 'after a click, switch off');
    // 2. Lock right: a click fills the left side, so the column is at the far left; unlocked, back at the split
    await rowMenu(page, 'music', 'Lock right'); a = await look(page); r.lockRight = a.vt;
    atLeft(a, 'Lock right'); assert.ok(a.app.x === W, 'Lock right: the left side starts after the column: ' + JSON.stringify(a.app));
    await shot(page, `${tag}-3-lock-right`);
    await rowClick(page, 'music'); a = await look(page); assert.deepEqual([a.state.left, a.state.right], ['music', 'money'], 'Lock right: a click replaced the left'); atLeft(a, 'Lock right, after a click');
    await rowMenu(page, 'money', 'Unlock right'); a = await look(page);
    if (on) atSplit(a, a.app2.x, [a.app], 'unlocked'); else atLeft(a, 'unlocked, switch off');
    // Lock left: a click still fills the right side, the column stays at the split
    await rowMenu(page, 'money', 'Lock left'); a = await look(page);
    if (on) atSplit(a, a.app2.x, [a.app], 'Lock left'); else atLeft(a, 'Lock left, switch off');
    await rowMenu(page, 'money', 'Unlock left');
    // 3. The split closed (✕ on the right side): one app, the column back at the far left
    await page.locator('#stage .aad-stop [data-rail-close]').first().click(); await nap(1500); await away(page);
    a = await look(page); r.closed = a.vt; assert.equal(a.state.split, false, '✕: one app'); atLeft(a, 'split closed');
    assert.equal(a.app.x, W, 'split closed: the app after the column, as before');
    // 4. AI chats on the left (Robert's), an app on the right
    await rowClick(page, 'wizard'); await rowMenu(page, 'calendar', 'Open in split view'); a = await look(page); r.chatsLeft = { vt: a.vt, side: a.side, chat: a.chat, app: a.app, compose: a.compose, orb: a.orb, vars: a.vars, chatAttr: a.chatAttr, state: a.state };
    assert.deepEqual([a.state.left, a.state.right], ['wizard', 'calendar'], 'AI chats | Calendar');
    if (on) atSplit(a, a.app.x, [a.side], 'AI chats left'); else atLeft(a, 'AI chats left, switch off');
    if (mac) {
      if (on) { assert.equal(a.vthTop, '0px', 'Mac, at the split: the column header takes no window-button room'); assert.notEqual(a.shTop, '0px', 'Mac, at the split: AI chats on the far left keeps the window buttons\' room'); }
      else { assert.notEqual(a.vthTop, '0px', 'Mac, switch off: the column header keeps the room'); assert.equal(a.shTop, '0px', 'Mac, switch off: as today'); }
    }
    clear(a, 'AI chats left');
    await shot(page, `${tag}-4-chats-left`);
    if (mac && on) {
      // the sidebar folded to its rail: the rail's Open sidebar button clears the window buttons too (Codex, PR 2915)
      await page.locator('.aad-side .aad-sh .aad-tog').click(); await nap(1200); await away(page);
      const f = await page.evaluate(() => { const t = document.querySelector('.aad-rtog'), b = t?.getBoundingClientRect(); return { side: document.documentElement.dataset.aadSide, top: b ? Math.round(b.top) : null, x: b ? Math.round(b.x) : null }; });
      f.inset = parseFloat(a.shTop) || 0;   // the window buttons' room, as the unfolded AI chats header took it above
      r.folded = f; await shot(page, `${tag}-4b-chats-left-folded`);
      assert.ok(f.side === 'rail' && f.x < 60 && f.inset > 0 && f.top >= f.inset, 'Mac, folded: Open sidebar sits below the window buttons: ' + JSON.stringify(f));
      await page.locator('.aad-rtog').click(); await nap(1200); await away(page); a = await look(page);
    }
    // 5. AI chats on the right: Calendar on the left (Open on left), the column before AI chats
    await rowMenu(page, 'calendar', 'Open on left'); a = await look(page); r.chatsRight = { vt: a.vt, side: a.side, chat: a.chat, app: a.app, compose: a.compose, orb: a.orb, vars: a.vars, chatAttr: a.chatAttr, state: a.state };
    assert.deepEqual([a.state.left, a.state.right], ['calendar', 'wizard'], 'Calendar | AI chats');
    if (on) atSplit(a, rightOf(a), [a.app], 'AI chats right'); else atLeft(a, 'AI chats right, switch off');
    if (mac) {
      const px = parseFloat(a.ptopPad), cl = parseFloat(a.chromeLeft) || 0;
      if (on) { assert.equal(a.vthTop, '0px', 'Mac: the column header takes no room'); assert.ok(px >= cl && cl > 0, `Mac: the left app's header clears the window buttons: ${a.ptopPad} >= ${a.chromeLeft}`); }
    }
    clear(a, 'AI chats right');
    await shot(page, `${tag}-5-chats-right`);
    // 6. A reload keeps the split and the column's place
    await page.reload(); await page.waitForFunction(() => window.__wux && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(3500); await away(page);
    a = await look(page); r.reload = { vt: a.vt, state: a.state };
    if (on && a.state?.split) atSplit(a, rightOf(a), [a.app], 'after a reload'); else if (!on) atLeft(a, 'after a reload, switch off');
    // 7. A narrower window (the app bar): no column to move
    await page.setViewportSize({ width: 900, height: 900 }); await nap(1500); a = await look(page);
    r.narrow = { at: a.at, tabs: await page.evaluate(() => document.documentElement.dataset.aadTabs) }; assert.equal(a.at, '', 'narrow: nothing at the split');
    assert.deepEqual(entry.errors.filter(e => !/favicon|WebSocket/i.test(e)), [], 'no page errors');
  } catch (e) { await shot(page, `${tag}-fail`).catch(() => {}); r.error = String(e.stack || e); }
  await context.close();
  return r;
}
(async () => {
  const browser = await chromium.launch();
  const which = process.env.QA_SWITCH || 'both', mac = !!process.env.QA_MAC, res = [];
  for (const on of which === 'both' ? [false, true] : [which === 'on']) res.push(await run(browser, on, mac));
  await browser.close();
  require('node:fs').writeFileSync(path.join(out, `report-${mac ? 'mac' : 'plain'}.json`), JSON.stringify(res, null, 2));
  for (const r of res) console.log(r.tag, r.error ? 'FAIL ' + r.error : 'PASS', JSON.stringify({ split: r.split?.vt, lockRight: r.lockRight, closed: r.closed, chatsLeft: r.chatsLeft?.vt, chatsRight: r.chatsRight?.vt }));
  process.exit(res.some(r => r.error) ? 1 : 0);
})();
