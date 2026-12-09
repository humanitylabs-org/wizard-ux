'use strict';
// Bottom bar in apps on their own icon (wizard-ux issue 2648, switch wizard/standalone-app-bottom-navigation, off by
// default). Real app-session page (index.html?app-session=<app>) in headless Chromium on the made-up box of
// tests/qa-app-orb-chats.cjs, with a made-up "Calendar" that declares three places (WizardApp.tabs.set), a Settings
// header action and its own composer along the bottom. For each width (QA_WIDTHS, default 360,412) and skin
// (QA_SKINS, default nebula,grove), with the switch on: the bar holds only the app's places plus the orb and AI Chats;
// each place opens that place in the app; the orb is the only orb and its centre is within 1 px of the safe-width
// middle; a tap on it talks to the open app; AI Chats is the far right and opens the app's own chats; Settings stays in
// the header; nothing is clipped or under the bar (the composer is fully visible); a skin change keeps the geometry.
// An app that takes its places away keeps the floating orb. QA_SWITCH=0: no bar, tabs.set answers false, the orb floats
// at the right as before.
// Also: the same app in the main Wizard shell shows no such bar. QA_OUT=<dir> saves screenshots.
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, ORIGIN, PREFIX, BASE, nap, shellPage, openApp } = require('./qa-app-orb-chats.cjs');
const assert = require('assert/strict'), fs = require('fs'), path = require('path');
const SWITCH = 'wizard/standalone-app-bottom-navigation', ON = process.env.QA_SWITCH !== '0';
const out = process.env.QA_OUT || '';
// QA_PLACES=4: a fourth place (Agenda), so five items share the bar (two left of the orb, three right).
const FOUR = process.env.QA_PLACES === '4';
const calPage = `<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>Calendar</title>
<link rel=stylesheet href="/wizard-os-home/kit/wizard-tokens.css"><link rel=stylesheet href="/wizard-os-home/kit/wizard-ui.css">
<script src="/wizard-os-home/core/app-client.js"></script><style>html,body{height:100%;margin:0}body{display:flex;flex-direction:column}
#view{flex:1;padding:16px}#own{display:flex;gap:8px;padding:8px}#own[hidden]{display:none}#composer{display:flex;gap:8px;padding:8px 12px}#composer input{flex:1;height:44px}</style></head><body>
<nav id="own"><button data-v="today">Today</button><button data-v="week">Week</button><button data-v="month">Month</button></nav>
<div id="view">today</div><form id="composer" onsubmit="return false"><input id="say" placeholder="New event"><button id="add">Add</button></form>
<script>
const places = [['today', 'Today'], ['week', 'Week'], ['month', 'Month']${FOUR ? ", ['agenda', 'Agenda']" : ''}]; let cur = 'today'; window.tabsShown = null; window.settingsTaps = 0;
const show = v => { cur = v; document.getElementById('view').textContent = v; send(); };
for (const b of document.querySelectorAll('#own button')) b.onclick = () => show(b.dataset.v);
function send() { WizardApp.tabs.set(places.map(([id, label]) => ({ id, label, on: id === cur, count: id === 'today' ? 3 : undefined })), ({ id }) => show(id))
  .then(ok => { window.tabsShown = ok; document.getElementById('own').hidden = ok; }); }
WizardApp.titlebar.set([{ id: 'settings', kind: 'button', icon: 'settings', label: 'Settings' }], ({ id }) => { if (id === 'settings') window.settingsTaps++; });
send();
</script></body></html>`;

async function standalone(b, skin, width, r) {
  const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
  const extra = ON ? [SWITCH] : [];
  const ctx = await context(b, { skin, entry, extra });
  await ctx.addInitScript(ids => { if (window === top) localStorage.setItem('wos.tweaks.expect', JSON.stringify(ids)); }, extra);
  await ctx.route(`${ORIGIN}${CAL.url}**`, rt => new URL(rt.request().url()).pathname.includes('/api/') ? rt.fulfill({ status: 200, contentType: 'application/json', body: '{}' }) : rt.fulfill({ status: 200, contentType: 'text/html', body: calPage }));
  const q = await ctx.newPage(), errs = []; q.on('pageerror', e => errs.push(String(e)));
  await q.setViewportSize({ width, height: 800 });
  await q.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
  await q.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
  await q.waitForSelector('#singleApp > .wapp-orb', { timeout: 15000 });
  await q.waitForFunction(() => document.querySelector('#singleApp > iframe')?.contentWindow?.tabsShown !== null, null, { timeout: 15000 });
  await nap(1500);
  const tag = `${skin}-${width}-${ON ? 'on' : 'off'}`;
  const look = () => q.evaluate(() => {
    const W = document.getElementById('singleApp'), nav = W.querySelector(':scope > .wapp-nav'), f = W.querySelector(':scope > iframe'), fr = f.getBoundingClientRect();
    const orbs = [...document.querySelectorAll('.wapp-orb, #orb:not([hidden])')].filter(e => e.getClientRects().length && !e.closest('[hidden],[data-orb-stand-in]'));
    const o = W.querySelector(':scope > .wapp-orb').getBoundingClientRect();
    const rect = e => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left * 10) / 10, r: Math.round(b.right * 10) / 10, t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
    const items = nav ? [...nav.querySelectorAll('button')].map(x => ({ tab: x.dataset.tab || '', chats: x.dataset.wact === 'appchats', text: x.dataset.tab ? x.textContent : getComputedStyle(x, '::after').content, on: x.classList.contains('on'), ...rect(x),
      clipped: [...x.querySelectorAll('.wapp-nav-t')].some(t => t.scrollWidth > t.clientWidth + 1) || (x.dataset.wact === 'appchats' && (() => { const cs = getComputedStyle(x, '::after'), c = document.createElement('canvas').getContext('2d'); c.font = cs.font; return c.measureText('AI Chats').width > x.clientWidth - parseFloat(getComputedStyle(x).paddingLeft) - parseFloat(getComputedStyle(x).paddingRight) + 0.5; })()), hit: (() => { const b = x.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!e && x.contains(e); })() })) : [];
    const cd = f.contentDocument, comp = cd?.getElementById('composer')?.getBoundingClientRect();
    return { bg: nav ? getComputedStyle(nav).backgroundColor : '', nav: nav ? rect(nav) : null, items, orbs: orbs.length, orb: { cx: Math.round((o.left + o.width / 2) * 10) / 10, cy: Math.round(o.top + o.height / 2), w: o.width, right: Math.round(innerWidth - o.right), bottom: Math.round(innerHeight - o.bottom) },
      vw: innerWidth, vh: innerHeight, frameBottom: Math.round(fr.bottom), composerBottom: comp ? Math.round(fr.top + comp.bottom) : null,
      headChats: !!W.querySelector(':scope > .wapp-head [data-wact="appchats"]'), headSettings: !!W.querySelector(':scope > .wapp-head .wtool[data-tool="settings"], :scope > .wapp-head [aria-label="Settings"]'),
      tabsShown: f.contentWindow.tabsShown, ownNavHidden: !!cd?.getElementById('own')?.hidden, view: cd?.getElementById('view')?.textContent };
  });
  const s = await look(); r[tag] = s;
  if (out) await q.screenshot({ path: path.join(out, tag + '.png') });
  if (!ON) {
    assert.equal(s.nav, null, `${tag}: switch off draws no bar`);
    assert.equal(s.tabsShown, false, `${tag}: switch off, tabs.set answers false (the app keeps its own)`);
    assert.ok(s.orb.right <= 24, `${tag}: switch off, the orb floats at the right (lifted over the app's own bar, as before) ${JSON.stringify(s.orb)}`);
    assert.ok(s.headChats, `${tag}: switch off, the app's chats button stays in the header`);
    assert.deepEqual(errs, []); await ctx.close(); return;
  }
  // 1. only the app's places plus AI Chats
  assert.ok(s.nav, `${tag}: the bar is drawn`);
  assert.deepEqual(s.items.map(i => i.tab || (i.chats ? 'ai-chats' : '?')), ['today', 'week', 'month', ...(FOUR ? ['agenda'] : []), 'ai-chats'], `${tag}: the app's places, then AI Chats ${JSON.stringify(s.items)}`);
  assert.equal(s.tabsShown, true, `${tag}: tabs.set answers true while Wizard draws them`);
  assert.ok(s.ownNavHidden, `${tag}: the app hides its own copy`);
  // 2. one orb, centred on the safe width (no side insets here)
  assert.equal(s.orbs, 1, `${tag}: one orb`);
  assert.ok(Math.abs(s.orb.cx - s.vw / 2) <= 1, `${tag}: orb centre ${s.orb.cx} within 1 px of ${s.vw / 2}`);
  assert.ok(s.orb.cy > s.nav.t && s.orb.cy < s.nav.b, `${tag}: the orb sits in the bar ${JSON.stringify([s.orb, s.nav])}`);
  // 3. AI Chats far right
  const last = s.items.at(-1); assert.ok(last.chats && last.r >= Math.max(...s.items.map(i => i.r)) && /AI Chats/.test(last.text), `${tag}: AI Chats is the far right ${JSON.stringify(last)}`);
  // 4. Settings in the header
  assert.ok(s.headSettings, `${tag}: Settings stays a header action`);
  assert.ok(!s.headChats, `${tag}: no second chats button in the header`);
  // 5. tappable, not clipped, the app's composer fully above the bar, bar inside the screen
  for (const i of s.items) { assert.ok(i.hit && i.h >= 44 && i.w >= 44 && !i.clipped, `${tag}: tappable, not clipped ${JSON.stringify(i)}`); assert.ok(i.r <= s.vw && i.l >= 0 && i.b <= s.vh, `${tag}: inside the screen`); }
  assert.ok(s.frameBottom <= s.nav.t + 1 && s.composerBottom <= s.nav.t + 1, `${tag}: the app (and its composer) ends above the bar ${JSON.stringify(s)}`);
  // each place opens that place in the app
  for (const id of ['week', 'month', 'today']) {
    await q.locator(`#singleApp > .wapp-nav button[data-tab="${id}"]`).tap(); await nap(500);
    const v = await look(); assert.equal(v.view, id, `${tag}: ${id} opens in the app`); assert.ok(v.items.find(i => i.tab === id).on, `${tag}: ${id} is lit`);
  }
  // orb tap talks to the app (listening for Calendar), then cancel
  await q.locator('#singleApp > .wapp-orb').tap(); await nap(1500);
  r[tag + '-orb'] = await q.evaluate(() => { const o = document.querySelector('#singleApp > .wapp-orb'); return { state: o.dataset.state, label: o.getAttribute('aria-label') }; });
  assert.ok(/Calendar/.test(r[tag + '-orb'].label) && r[tag + '-orb'].state !== 'idle', `${tag}: the orb talks to the open app ${JSON.stringify(r[tag + '-orb'])}`);
  if (out) await q.screenshot({ path: path.join(out, tag + '-recording.png') });
  await q.evaluate(() => document.querySelector('#singleApp > .wapp-rec .wapp-rec-cancel')?.click()); await nap(800);
  // AI Chats opens this app's chats
  await q.locator('#singleApp > .wapp-nav [data-wact="appchats"]').tap(); await nap(1200);
  r[tag + '-chats'] = await q.evaluate(() => !!document.querySelector('#singleApp > .hosted-thread.app-chats-list'));
  assert.ok(r[tag + '-chats'], `${tag}: AI Chats opens the app's own chats`);
  if (out) await q.screenshot({ path: path.join(out, tag + '-chats.png') });
  // With the list open the whole bar stays: the list ends above it, the orb shows (centred, tappable) in its middle,
  // AI Chats is lit and closes the list again, and a place closes the list and opens that place.
  const listLook = () => q.evaluate(() => {
    const W = document.getElementById('singleApp'), L = W.querySelector(':scope > .hosted-thread.app-chats-list'), nav = W.querySelector(':scope > .wapp-nav');
    const o = W.querySelector(':scope > .wapp-orb'), ob = o?.getBoundingClientRect(), ai = nav?.querySelector('[data-wact="appchats"]');
    const hit = x => { if (!x) return false; const b = x.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!e && x.contains(e); };
    return { list: !!L, listBottom: L ? Math.round(L.getBoundingClientRect().bottom) : null, navTop: nav ? Math.round(nav.getBoundingClientRect().top) : null,
      orbShown: !!o && getComputedStyle(o).display !== 'none' && ob.width > 0, orbCx: ob ? Math.round((ob.left + ob.width / 2) * 10) / 10 : null, orbHit: hit(o),
      aiHit: hit(ai), aiLit: !!ai && getComputedStyle(ai).color !== getComputedStyle(nav.querySelector('.wapp-nav-b:not(.on)') || nav).color,
      placesHit: [...(nav?.querySelectorAll('[data-tab]') || [])].every(hit), vw: innerWidth, view: W.querySelector(':scope > iframe').contentDocument?.getElementById('view')?.textContent };
  });
  const lo = await listLook(); r[tag + '-list'] = lo;
  assert.ok(lo.list && lo.listBottom <= lo.navTop + 1, `${tag}: the chats list ends above the bar ${JSON.stringify(lo)}`);
  assert.ok(lo.orbShown && lo.orbHit && Math.abs(lo.orbCx - lo.vw / 2) <= 1, `${tag}: with the list open the orb is in the bar's middle and tappable ${JSON.stringify(lo)}`);
  assert.ok(lo.aiHit && lo.aiLit && lo.placesHit, `${tag}: with the list open AI Chats (lit) and the places are tappable ${JSON.stringify(lo)}`);
  await q.locator('#singleApp > .wapp-orb').tap(); await nap(1500);
  const lr = await q.evaluate(() => { const o = document.querySelector('#singleApp > .wapp-orb'), rec = document.querySelector('#singleApp > .wapp-rec'), c = rec?.querySelector('.wapp-rec-cancel'), b = c?.getBoundingClientRect(), e = b && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { state: o.dataset.state, label: o.getAttribute('aria-label'), rec: !!rec && getComputedStyle(rec).display !== 'none', cancelHit: !!e && !!c?.contains(e) }; });
  r[tag + '-list-orb'] = lr;
  assert.ok(lr.state !== 'idle' && /Calendar/.test(lr.label) && lr.rec && lr.cancelHit, `${tag}: the orb with the list open talks to the app, its recording bar shows ${JSON.stringify(lr)}`);
  if (out) await q.screenshot({ path: path.join(out, tag + '-chats-orb.png') });
  await q.evaluate(() => document.querySelector('#singleApp > .wapp-rec .wapp-rec-cancel')?.click()); await nap(800);
  await q.locator('#singleApp > .wapp-nav [data-wact="appchats"]').tap(); await nap(800);
  assert.equal((await listLook()).list, false, `${tag}: AI Chats again closes the list`);
  await q.locator('#singleApp > .wapp-nav [data-wact="appchats"]').tap(); await nap(1200);
  assert.ok((await listLook()).list, `${tag}: AI Chats opens the list again`);
  await q.locator('#singleApp > .wapp-nav button[data-tab="week"]').tap(); await nap(800);
  const lp = await listLook(); r[tag + '-list-place'] = { list: lp.list, view: lp.view };
  assert.ok(!lp.list && lp.view === 'week', `${tag}: a place with the list open closes it and opens that place ${JSON.stringify(lp)}`);
  await q.locator('#singleApp > .wapp-nav button[data-tab="today"]').tap(); await nap(500);
  // 6. a skin change keeps the geometry and the count
  const other = skin === 'grove' ? 'nebula' : 'grove';
  const before = await look();
  await q.evaluate(k => window.WosSkin.set(k), other); await nap(2000);
  const after = await look(); r[tag + '-skin'] = { skin: await q.evaluate(() => document.documentElement.dataset.skin), bg: await q.evaluate(() => getComputedStyle(document.querySelector('.wapp-nav')).backgroundColor) };
  assert.deepEqual(after.items.map(i => [i.tab, i.l, i.w]), before.items.map(i => [i.tab, i.l, i.w]), `${tag}: no drift after a skin change`);
  assert.equal(after.orbs, 1); assert.equal(after.orb.cx, before.orb.cx);
  assert.equal(r[tag + '-skin'].skin, other, `${tag}: the skin changed`);
  assert.notEqual(r[tag + '-skin'].bg, before.bg, `${tag}: the bar took the new skin's colours`);
  // an app that declares no places (here: takes them away) keeps the floating orb, never a bar holding only the orb
  await q.evaluate(() => document.querySelector('#singleApp > iframe').contentWindow.WizardApp.tabs.set(null)); await nap(800);
  const none = await look(); r[tag + '-none'] = { nav: none.nav, orb: none.orb };
  assert.ok(!none.nav && none.orb.right <= 24, `${tag}: no places, no bar: the orb floats at the right ${JSON.stringify(r[tag + '-none'])}`);
  assert.deepEqual(errs, [], `${tag}: no page errors`);
  await ctx.close();
}
// The switch flipped with the app open: the app is reloaded
// at its place and asks again, so its places are never shown twice (off -> on) or nowhere (on -> off).
async function flipOpen(b, r) {
  const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
  const ctx = await context(b, { skin: 'nebula', entry, extra: [SWITCH] });
  await ctx.addInitScript(ids => { if (window === top) localStorage.setItem('wos.tweaks.expect', JSON.stringify(ids)); }, [SWITCH]);
  await ctx.route(`${ORIGIN}${CAL.url}**`, rt => new URL(rt.request().url()).pathname.includes('/api/') ? rt.fulfill({ status: 200, contentType: 'application/json', body: '{}' }) : rt.fulfill({ status: 200, contentType: 'text/html', body: calPage }));
  const q = await ctx.newPage(), errs = []; q.on('pageerror', e => errs.push(String(e)));
  await q.setViewportSize({ width: 412, height: 800 });
  await q.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
  await q.waitForFunction(() => document.querySelector('#singleApp > iframe')?.contentWindow?.tabsShown === true, null, { timeout: 30000 });
  const state = () => q.evaluate(() => { const f = document.querySelector('#singleApp > iframe'), w = f.contentWindow; return { bar: !!document.querySelector('#singleApp > .wapp-nav'), shown: w.tabsShown, own: !w.document.getElementById('own')?.hidden, on: (document.documentElement.dataset.tweaks || '').split(/\s+/).includes('wizard/standalone-app-bottom-navigation') }; });
  // What experience.js ends in when it applies a new list (WosSkinHost.loadTweaks), so the page's data-tweaks gains or
  // loses the switch with the app open.
  const toggle = async want => { await q.evaluate(([id, on]) => { const ids = on ? [id] : []; localStorage.setItem('wos.tweaks.expect', JSON.stringify(ids)); window.WosSkinHost.loadTweaks(ids, null).catch(() => {}); }, [SWITCH, want]); await q.waitForFunction(w => (document.documentElement.dataset.tweaks || '').split(/\s+/).includes('wizard/standalone-app-bottom-navigation') === w, want, { timeout: 15000 }); await nap(2500); return state(); };
  await q.waitForFunction(() => !!window.WosSkinHost?.loadTweaks, null, { timeout: 30000 }); await nap(1500);
  // The switch holds past the skin host's 20 s boot guess (the owner's real list is applied on this page too).
  await nap(25000); r.after25s = await state(); assert.deepEqual(r.after25s, { bar: true, shown: true, own: false, on: true }, `still on after 25 s ${JSON.stringify(r.after25s)}`);
  r.flipStart = await state(); assert.deepEqual(r.flipStart, { bar: true, shown: true, own: false, on: true });
  r.flipOff = await toggle(false);
  assert.deepEqual(r.flipOff, { bar: false, shown: false, own: true, on: false }, `on -> off with the app open: no bar, the app's own places back ${JSON.stringify(r.flipOff)}`);
  r.flipOn = await toggle(true);
  assert.deepEqual(r.flipOn, { bar: true, shown: true, own: false, on: true }, `off -> on with the app open: the bar, the app's own copy hidden (never twice) ${JSON.stringify(r.flipOn)}`);
  assert.deepEqual(errs, [], 'flip: no page errors'); await ctx.close();
}
async function inShell(b, r) {
  const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
  const ctx = await context(b, { skin: 'nebula', entry, extra: ON ? [SWITCH] : [] });
  await ctx.route(`${ORIGIN}${CAL.url}**`, rt => rt.fulfill({ status: 200, contentType: 'text/html', body: calPage }));
  const { p, errors } = await shellPage(ctx); await openApp(p, CAL); await nap(1500);
  r.inShell = await p.evaluate(() => ({ nav: document.querySelectorAll('.wapp-nav').length, tabsShown: [...document.querySelectorAll('iframe')].map(f => { try { return f.contentWindow.tabsShown; } catch (_) { return 'x'; } }).filter(v => v !== undefined) }));
  if (out) await p.screenshot({ path: path.join(out, 'in-shell.png') });
  assert.equal(r.inShell.nav, 0, 'in the main shell: no standalone bar');
  assert.ok(!r.inShell.tabsShown.includes(true), 'in the main shell: tabs are not taken (not a standalone icon)');
  assert.deepEqual(errors, []); await ctx.close();
}
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }), r = {};
  try {
    for (const width of (process.env.QA_WIDTHS || '360,412').split(',').map(Number)) for (const skin of (process.env.QA_SKINS || 'nebula,grove').split(',')) await standalone(b, skin, width, r);
    if (ON) await flipOpen(b, r);
    if (process.env.QA_SHELL !== '0') await inShell(b, r);
  } finally { console.log(JSON.stringify(r, null, 1).slice(0, 6000)); await b.close(); }
  console.log(`ok: standalone bottom bar (issue 2648), switch ${ON ? 'on' : 'off'}`);
})().catch(e => { console.error(e); process.exit(1); });
