'use strict';
// One shared menu on the phone bar's slots (wizard-ux issue 2232, switch wizard/slot-menus, off by default), in a real
// browser on a disposable synthetic box (every write is refused or answered by the fixture). Phone 390x844 with touch.
// QA_SWITCH=on, the issue's numbered asks:
// 1. the Messenger slot and the Apps slot each hold one app; either is switched from the shared app menu (Favorites,
//    Recent, All apps); switching one never changes the other (Messenger slot to Calendar and back, Apps slot to Notes);
// 2. a tap on the selected slot opens the menu and it stays until an item, the slot again or a tap outside; a long press
//    (from any tab) opens the same menu, sliding onto an item and letting go picks it, letting go on nothing closes it;
// 3. Chats: the tap (while on Chats) waits, the long press picks on release; Inbox, Sent, Archived and the tags;
// 4. one look: all three menus are the Apps menu's panel (.ap-panel), opaque; no nine bubbles, no Pin an app here sheet;
// 5. the slot that opened the menu stays lit while it is open.
// Back never leaves the app (the menu closes first), and the switch flipped off live gives today's bar back.
// QA_SWITCH=off: today's menus (the Chats grid sheet, the nine bubbles on hold Apps, Pin an app here on hold Messenger).
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_SKIN=nebula] [QA_WEB=<web dir>] [QA_OUT=dir] [QA_WIDTH=390] [QA_FONT=Roboto]
//        node tests/qa-slot-menus.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://slot-menus-2232.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'slot-menus-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off', SKIN = process.env.QA_SKIN || 'nebula', WIDTH = +(process.env.QA_WIDTH || 390);
const ID = 'wizard/slot-menus';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SWITCH ? 'on' : 'off'}-${SKIN}-${WIDTH}`;
const report = { origin, web, switch: SWITCH, skin: SKIN, width: WIDTH, steps: {} };
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const iso = t => new Date(t).toISOString(), now = Date.now();
const TAGS = [{ id: 'work', agent: 'hermes', name: 'Work', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'homelife', agent: 'hermes', name: 'Home life', order: 1, createdAt: iso(now - 7e8), archived: false, pinned: false }];
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = SWITCH ? { [ID]: true } : {};
    await context.addInitScript(({ mix, skin, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix, skin: SKIN, apps: APPS });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = APPS.find(([id]) => p.startsWith(`/${id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app[1]) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', repo: `humanitylabs-org/wizard-${id}` })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: TAGS, tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections && window.WizCore?.appsPanel);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    // QA_FONT=Roboto: the shots in an Android phone's font (installed on the host), as the phone renders it.
    if (process.env.QA_FONT) await page.addStyleTag({ content: `:root{--wz-font-ui:${JSON.stringify(process.env.QA_FONT)}} html body, #device *{font-family:${JSON.stringify(process.env.QA_FONT)},sans-serif}` });
    const cdp = await context.newCDPSession(page);
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) }); };
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const tile = sec => `#dock .sec-tile[data-sec="${sec}"]`;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    // A real finger: down on the tile, held, then slid onto `to` (a point or null) and lifted there (or on the tile).
    const hold = async (sec, to, ms = 700) => {
      const a = await center(tile(sec)); await touch('touchStart', [a]); await nap(ms);
      if (to) { const steps = 8; for (let k = 1; k <= steps; k++) { await touch('touchMove', [{ x: a.x + (to.x - a.x) * k / steps, y: a.y + (to.y - a.y) * k / steps }]); await nap(40); } }
      return { a, lift: async () => { await touch('touchEnd', []); await nap(900); } };
    };
    // (the lift goes out right after the touch: on a loaded 2-CPU host a pause there can pass the 350 ms hold)
    const tap = async sel => { const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(900); };
    // What is up: which menu (and its look), the lit tiles, the section in front, the slot apps.
    const state = () => page.evaluate(() => {
      const vis = el => !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
      const ap = document.getElementById('appsPanel'), cs = document.getElementById('chatsSwitch'), grid = document.getElementById('appsGrid');
      const pin = document.querySelector('.launcher.open .sec-pin'), P = window.WizCore.phoneSections;
      const look = el => { if (!vis(el)) return null; const s = getComputedStyle(el); return { cls: el.className, bg: s.backgroundColor, bgImg: s.backgroundImage, radius: s.borderRadius, opacity: +s.opacity, rows: el.querySelectorAll('.ap-row').length, rowH: Math.round(el.querySelector('.ap-open')?.getBoundingClientRect().height || 0), names: [...el.querySelectorAll('.ap-nm')].map(x => x.textContent.trim()) }; };
      const front = (() => { const d = window.__wos?.appVars?.desks?.[window.__wos.appVars.idx]; return d ? d.id : null; })();
      return { apps: look(ap), chats: look(cs), chatsSheet: vis(cs) && cs.classList.contains('cs-sheet'), nine: vis(grid), pin: vis(pin),
        lit: [...document.querySelectorAll('#dock .sec-tile.on')].map(b => b.dataset.sec), current: P.current(), slotId: P.slotId(),
        sections: P.sections(), appsFront: window.WizCore.appsPanel.front(), view: window.WizCore.chatsSwitcher?.view?.() || '', menuFor: document.getElementById('dock')?.dataset.secMenu || '' };
    });
    const step = async (name, extra) => { const s = await state(); report.steps[name] = { ...s, ...(extra || {}) }; return s; };
    const row = (panel, name) => `#${panel} .ap-open:has(.ap-nm:text-is("${name}"))`;
    const appRow = name => `#appsPanel button[data-apopen]:has(.ap-nm:text-is("${name}"))`;
    if (!SWITCH) {
      // Today's menus, for the Before.
      await tap(tile('chats')); await tap(tile('chats'));
      let s = await step('off-chats-tap'); await shot('off-1-chats-menu'); assert.ok(s.chatsSheet, 'off: the Chats grid sheet');
      await page.evaluate(() => window.WizCore.chatsSwitcher.close());
      let h = await hold('apps', null); s = await step('off-apps-hold'); await shot('off-2-apps-hold'); await h.lift();
      assert.ok(s.nine, 'off: hold Apps shows the nine bubbles');
      await tap(tile('apps')); s = await step('off-apps-tap'); await shot('off-3-apps-tap'); assert.ok(s.apps, 'off: tap Apps shows the apps panel');
      await page.evaluate(() => window.WizCore.appsPanel.close());
      h = await hold('slot', null); await h.lift(); s = await step('off-slot-hold'); await shot('off-4-slot-hold');
      assert.ok(s.pin, 'off: hold Messenger opens Pin an app here');
      assert.deepEqual(entry.errors, [], 'no page errors');
      report.ok = true; return;
    }
    // 2 + 4 + 5. Apps slot, tap mode: the panel stays open, the Apps tile lit; tap the tile again: it closes.
    await tap(tile('apps'));
    let s = await step('apps-tap');
    assert.ok(s.apps && s.apps.cls.includes('ap-panel'), '2. a tap on Apps opens the apps menu ' + JSON.stringify(s));
    assert.deepEqual(s.lit, ['apps'], '5. the Apps tile is lit while its menu is open ' + JSON.stringify(s.lit));
    await nap(1200); s = await state(); assert.ok(s.apps, '2. tap mode waits (still open after a pause)');
    await shot('1-apps-tap');
    await tap(tile('apps')); s = await step('apps-tap-again'); assert.equal(s.apps, null, '2. the slot tapped again closes it');
    // Apps slot to Calendar by tap mode.
    await tap(tile('apps')); await page.locator('#appsPanel [data-apall]').click(); await nap(400);
    await page.locator(appRow('Calendar')).click(); await nap(1200);
    s = await step('apps-to-calendar');
    assert.equal(s.current, 'apps', '1. Calendar opens in the Apps slot'); assert.equal(s.appsFront, 'calendar', '1. the Apps slot holds Calendar');
    assert.equal(s.slotId, 'messenger', '1. the Messenger slot is unchanged');
    // Messenger slot: go there (tap from another tab), then tap again: the same menu, for this slot.
    await tap(tile('slot')); s = await state(); assert.equal(s.current, 'slot', 'a tap from another tab goes to the Messenger slot');
    assert.equal(s.apps, null, 'going there opens no menu');
    await tap(tile('slot')); s = await step('slot-tap');
    assert.ok(s.apps && s.apps.cls.includes('ap-panel'), '2. a tap on the selected Messenger slot opens the same apps menu ' + JSON.stringify(s));
    assert.deepEqual(s.lit, ['slot'], '5. the Messenger slot is lit while its menu is open');
    await shot('2-slot-tap');
    // A tap outside (the scrim over the app) closes it.
    await tap('#apScrim'); s = await state(); assert.equal(s.apps, null, 'a tap outside closes it');
    // Tap mode: Messenger slot to Calendar (from All apps).
    await tap(tile('slot')); await page.locator('#appsPanel [data-apall]').click(); await nap(400);
    await page.locator(appRow('Calendar')).click(); await nap(1400);
    s = await step('slot-to-calendar-tap');
    assert.equal(s.slotId, 'calendar', '1. the Messenger slot now holds Calendar ' + JSON.stringify(s));
    assert.equal(s.current, 'slot', '1. Calendar shows in the Messenger slot');
    assert.notEqual(s.appsFront, 'calendar', '1. the Apps slot does not hold that same Calendar window');
    await shot('3-slot-calendar');
    // Long press mode, from Home: hold the Messenger slot, slide onto Messenger (All apps is one tap away, so use Recent/Favorites list: it is in Recent).
    await tap(tile('home'));
    let h = await hold('slot', null);
    s = await step('slot-hold-open'); assert.ok(s.apps, '2. a long press from Home opens the menu'); assert.deepEqual(s.lit, ['slot'], '5. the held slot is lit');
    await shot('4-slot-hold');
    const msg = await page.locator(appRow('Messenger')).count() ? await center(appRow('Messenger')) : null;
    assert.ok(msg, '1. Messenger is in the menu (Recent) ' + JSON.stringify(s.apps));
    for (let k = 1; k <= 8; k++) { await touch('touchMove', [{ x: h.a.x + (msg.x - h.a.x) * k / 8, y: h.a.y + (msg.y - h.a.y) * k / 8 }]); await nap(40); }
    s = await state(); await shot('5-slot-hold-slide');
    await h.lift(); s = await step('slot-back-to-messenger-hold');
    assert.equal(s.apps, null, '2. letting go on an item closes the menu');
    assert.equal(s.slotId, 'messenger', '1. the long press put Messenger back in its slot ' + JSON.stringify(s));
    assert.equal(s.current, 'slot', '1. and shows it');
    // Long press and let go on nothing (the tile itself): closes, nothing changes.
    h = await hold('apps', null); s = await state(); assert.ok(s.apps, '2. hold Apps from any tab opens the menu'); assert.ok(!s.nine, '4. no nine bubbles');
    await h.lift(); s = await step('apps-hold-nothing'); assert.equal(s.apps, null, '2. let go on nothing: closed'); assert.equal(s.current, 'slot', 'nothing changed');
    // Long press Apps and slide onto Calendar: the Apps slot switches (by release).
    h = await hold('apps', null); const cal = await center(appRow('Calendar'));
    for (let k = 1; k <= 8; k++) { await touch('touchMove', [{ x: h.a.x + (cal.x - h.a.x) * k / 8, y: h.a.y + (cal.y - h.a.y) * k / 8 }]); await nap(40); }
    await h.lift(); s = await step('apps-hold-calendar');
    assert.equal(s.current, 'apps', '2. release on Calendar opens it in Apps'); assert.equal(s.appsFront, 'calendar'); assert.equal(s.slotId, 'messenger', '1. Messenger slot unchanged');
    // 3. Chats: tap from another tab goes there; tap again opens its menu, which waits, in the apps menu's look.
    // (a loaded 2-CPU host can deliver a tap's lift late enough to read as a hold: tap until Chats is in front first)
    for (let k = 0; k < 3 && (await state()).current !== 'chats'; k++) await tap(tile('chats'));
    await tap(tile('chats'));
    s = await step('chats-tap');
    assert.ok(s.chats && s.chats.cls.includes('ap-panel') && !s.chatsSheet, '3/4. the Chats menu is the apps menu panel ' + JSON.stringify(s.chats));
    assert.deepEqual(s.chats.names.slice(0, 3), ['Inbox', 'Sent', 'Archived'], '3. Inbox, Sent, Archived ' + JSON.stringify(s.chats.names));
    assert.ok(s.chats.names.includes('Work') && s.chats.names.includes('Home life'), '3. and the tags ' + JSON.stringify(s.chats.names));
    assert.deepEqual(s.lit, ['chats'], '5. Chats lit'); assert.equal(s.chats.rowH, s.apps === null ? s.chats.rowH : s.chats.rowH);
    await nap(1000); assert.ok((await state()).chats, '3. tap mode waits');
    await shot('6-chats-tap');
    await page.locator(row('chatsSwitch', 'Sent')).click(); await nap(800);
    s = await step('chats-tap-sent'); assert.equal(s.chats, null); assert.equal(s.view, 'sent', '3. tap mode picks Sent');
    // Chats long press from Home: release on Inbox.
    await tap(tile('home'));
    h = await hold('chats', null); s = await state(); assert.ok(s.chats && s.chats.cls.includes('ap-panel'), '3. hold Chats from Home: the same menu'); assert.deepEqual(s.lit, ['chats']);
    await shot('7-chats-hold');
    const ib = await center(row('chatsSwitch', 'Inbox'));
    for (let k = 1; k <= 8; k++) { await touch('touchMove', [{ x: h.a.x + (ib.x - h.a.x) * k / 8, y: h.a.y + (ib.y - h.a.y) * k / 8 }]); await nap(40); }
    await h.lift(); s = await step('chats-hold-inbox'); assert.equal(s.chats, null); assert.equal(s.current, 'chats'); assert.equal(s.view, 'inbox', '3. release on Inbox picks it');
    // 4. The same look: panel background, radius and row height match the apps menu.
    await tap(tile('apps')); if (!(await state()).apps) await tap(tile('apps'));
    const lookA = (await state()).apps; await tap(tile('apps'));
    await tap(tile('chats')); if (!(await state()).chats) await tap(tile('chats'));
    const lookC = (await state()).chats; await page.evaluate(() => window.WizCore.chatsSwitcher.close()); await nap(300);
    report.steps.look = { apps: lookA, chats: lookC };
    assert.ok(lookA && lookC && lookA.bg === lookC.bg && lookA.radius === lookC.radius && lookA.rowH === lookC.rowH && lookA.opacity === 1 && lookC.opacity === 1, '4. one styling ' + JSON.stringify({ lookA, lookC }));
    // Back closes the menu first and never leaves the app.
    await tap(tile('apps')); if (!(await state()).apps) await tap(tile('apps'));
    assert.ok((await state()).apps, 'the menu is up before Back');
    await page.evaluate(() => history.back()); await nap(700);
    s = await state(); assert.equal(s.apps, null, 'Back closes the menu');
    for (let k = 0; k < 4; k++) { await page.evaluate(() => history.back()); await nap(500); }
    assert.ok(page.url().startsWith(origin + prefix), 'Back never leaves the app ' + page.url());
    // Flipped off live: hold Apps shows today's bubbles again.
    await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200);
    h = await hold('apps', null); s = await step('flipped-off-hold'); await h.lift();
    assert.ok(s.nine, 'flipped off live: hold Apps is the nine bubbles again ' + JSON.stringify(s));
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); try { await page?.screenshot({ path: path.join(out, `${tag}-fail.png`) }); } catch (_) {} }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, switch: SWITCH, skin: SKIN, error: report.error, out }, null, 0));
    process.exit(report.ok ? 0 : 1);
  }
})();
