'use strict';
// App chats are AI chats (wizard-ux issue 2584, switch wizard/app-chats-list, off by default). Real phone shell in
// headless Chromium on the made-up box and apps of tests/qa-app-orb-chats.cjs (never a live API). In two skins at
// phone size, with the switch on: an app's chats button opens the AI chats list itself over the app (the same list
// element, rows, header, New chat and pill bar as AI chats, measured against AI chats' own rows), holding only that
// app's chats; a waiting reply opens with the list under it; Back steps chat -> the app's list -> the app; a row
// opens its thread there; New chat opens a new chat there; the button again closes the list; the same app opened from
// its home-screen icon does the same. With the switch off: the old panel, untouched.
// QA_OUT=<dir> saves screenshots; QA_SKINS=nebula,grove picks skins; QA_WIDTH=412 the phone width; QA_WEB another build.
const path = require('path'), fs = require('fs'), assert = require('assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, shellPage, openApp, CAL, NOTES, ORIGIN, PREFIX, BASE, row, now, nap } = require('./qa-app-orb-chats.cjs');
const out = process.env.QA_OUT || '', SWITCH = 'wizard/app-chats-list';
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
// Two Calendar chats (one with a reply not read yet), one Notes chat, one plain AI chat.
const ROWS = () => [...BASE, row('cal-1', 'Dentist on Tuesday', now - 5 * 6e4, 'Booked for 9:00.', { wizard_last_user_at: new Date(now - 6 * 6e4).toISOString(), wizard_last_assistant_at: new Date(now - 5 * 6e4).toISOString() }),
  row('cal-2', 'Lunch with Ana', now - 50 * 6e4, 'Friday 13:00 works.'), row('notes-1', 'Shopping list', now - 30 * 6e4, 'Milk, eggs.')];
const TAGS = { 'cal-1': CAL.id, 'cal-2': CAL.id, 'notes-1': NOTES.id };
const seed = p => p.evaluate(tags => { for (const [sid, app] of Object.entries(tags)) WosAppChats.tag(sid, app); localStorage.setItem('wos.app-chats.tip.v1', '1'); for (const id of ['cal-2']) WizLive.markSeen?.(id); }, TAGS);
// What a list shows: its element's classes, its rows, the header's words and buttons, a row's look.
const listFacts = (p, sel) => p.evaluate(sel => {
  const root = document.querySelector(sel); if (!root) return null;
  const list = root.querySelector('.ch-list'), first = root.querySelector('[data-chopen]:not(.unread)');
  const cs = first && getComputedStyle(first), t = first?.querySelector('.ch-ib-t'), tcs = t && getComputedStyle(t);
  return { listClass: list?.className || '', rows: [...root.querySelectorAll('[data-chopen]')].map(b => b.dataset.chopen),
    head: root.querySelector('.ch-tbar-t > span')?.textContent || '', count: root.querySelector('.ch-tbar-n')?.textContent || '', headButtons: [...root.querySelectorAll('.ch-tbar .ch-tbar-b')].map(b => b.getAttribute('aria-label')),
    newChat: !!root.querySelector('[data-chnew]'), pills: [...root.querySelectorAll('[data-chpill]')].map(b => b.dataset.chpill),
    rowLook: cs ? { cls: first.className.replace(/\bunread\b/, '').trim(), h: Math.round(first.getBoundingClientRect().height), font: tcs ? tcs.fontSize + ' ' + tcs.fontWeight : '', color: tcs ? tcs.color : '', bg: cs.backgroundColor } : null,
    unreadDots: root.querySelectorAll('[data-chopen] .ch-chan-dot.new').length, thread: !!root.querySelector('.ch-thread') };
}, sel);
const HOST = '.win.app-frame .hosted-thread';
const back = p => p.evaluate(() => window.__wosNativeBack ? window.__wosNativeBack() : history.back()); // (Android's Back)

async function phone(b, skin) {
  const r = {}, entry = { writes: [], routes: [], created: [], runs: [], rows: ROWS(), routed: {} };
  const ctx = await context(b, { skin, entry, extra: [SWITCH] });
  const { p, errors } = await shellPage(ctx);
  await seed(p);
  // AI chats' own list first: the measure the app's list must match.
  await p.evaluate(() => __wos.openApp(WizCore.apps('mobile').APP.wizard)); await nap(2000);
  r.ai = await listFacts(p, '.win [data-chats]');
  await shot(p, `${skin}-1-ai-chats`);
  await openApp(p, CAL);
  // 1. The chats button: cal-1's reply waits, so it opens with Calendar's list under it.
  await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(1500);
  r.reply = await listFacts(p, HOST);
  assert.ok(r.reply?.thread, `${skin}: a waiting reply opens over the app ${JSON.stringify(r.reply)}`);
  assert.equal(await p.evaluate(() => !!document.querySelector('.wapp-chats-panel')), false, `${skin}: no panel of its own`);
  await shot(p, `${skin}-2-reply`);
  // 2. Back: the app's list, the AI chats list itself, only Calendar's chats.
  await back(p); await nap(1200);
  r.list = await listFacts(p, HOST);
  await shot(p, `${skin}-3-calendar-list`);
  assert.ok(r.list && !r.list.thread, `${skin}: Back from the chat shows Calendar's list ${JSON.stringify(r.list)}`);
  assert.deepEqual([...r.list.rows].sort(), ['cal-1', 'cal-2'], `${skin}: only Calendar's chats ${JSON.stringify(r.list.rows)}`);
  assert.ok(r.ai.rows.includes('cal-1') && r.ai.rows.includes('notes-1') && r.ai.rows.includes('qa-chat-1'), `${skin}: AI chats still lists every chat ${JSON.stringify(r.ai.rows)}`);
  for (const k of ['listClass', 'head', 'newChat']) assert.deepEqual(r.list[k], r.ai[k], `${skin}: the same ${k} as AI chats (${JSON.stringify(r.list[k])} vs ${JSON.stringify(r.ai[k])})`);
  assert.deepEqual(r.list.headButtons, r.ai.headButtons, `${skin}: the same header buttons`);
  assert.deepEqual(r.list.pills, r.ai.pills, `${skin}: the same Inbox / Sent bar`);
  assert.deepEqual(r.list.rowLook, r.ai.rowLook, `${skin}: rows look exactly like AI chats' rows`);
  // 3. Sent holds only Calendar's chats too (none were sent from here in this box).
  await p.locator(`${HOST} [data-chpill="sent"]`).tap(); await nap(900);
  r.sent = await listFacts(p, HOST);
  assert.equal(r.sent.rows.some(id => !['cal-1', 'cal-2'].includes(id)), false, `${skin}: Sent shows no other app's chat ${JSON.stringify(r.sent.rows)}`);
  await p.locator(`${HOST} [data-chpill="inbox"]`).tap(); await nap(900);
  // 3b. Search inside it finds only Calendar's chats (never another app's or a plain AI chat with the words).
  await p.locator(`${HOST} [data-chtbsearch]`).tap(); await nap(500);
  r.search = {};
  for (const q of ['Weekend', 'Shopping', 'Lunch']) {
    await p.locator(`${HOST} input[type="search"], ${HOST} .ch-search input`).first().fill(q); await nap(1200);
    r.search[q] = (await listFacts(p, HOST)).rows;
  }
  assert.ok(!r.search.Weekend.includes('qa-chat-1') && !r.search.Shopping.includes('notes-1') && r.search.Lunch.includes('cal-2'), `${skin}: search stays in Calendar's chats ${JSON.stringify(r.search)}`);
  await back(p); await nap(500); if ((await listFacts(p, HOST))?.rows.length !== 2) { await back(p); await nap(600); }
  assert.deepEqual([...(await listFacts(p, HOST))?.rows || []].sort(), ['cal-1', 'cal-2'], `${skin}: Back from search is Calendar's list`);
  // 3c. The title's views menu (when the list has one) switches this list's view, over the app, still only Calendar's.
  r.menu = await p.evaluate(sel => !!document.querySelector(sel + ' [data-chswitch]'), HOST);
  if (r.menu) {
    await p.locator(`${HOST} [data-chswitch]`).first().tap(); await nap(700);
    const pick = await p.evaluate(() => [...document.querySelectorAll('[data-csview]')].map(b => b.dataset.csview));
    r.menuViews = pick;
    if (pick.includes('archived')) { await p.locator('[data-csview="archived"]').first().tap(); await nap(900); }
    else await p.evaluate(() => window.__wosNativeBack());
    r.afterMenu = await listFacts(p, HOST);
    assert.ok(r.afterMenu && !r.afterMenu.rows.some(id => !['cal-1', 'cal-2'].includes(id)), `${skin}: the views menu keeps Calendar's list over the app ${JSON.stringify(r.afterMenu)}`);
    while ((await listFacts(p, HOST))?.head !== 'Inbox' && await p.evaluate(sel => !!document.querySelector(sel), HOST)) { await back(p); await nap(600); }
    if (!(await p.evaluate(sel => !!document.querySelector(sel), HOST))) { await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(1000); }
  }
  // 4. A row opens its thread there; Back returns to the list; Back again leaves it, back in Calendar.
  await p.locator(`${HOST} [data-chopen="cal-2"]`).tap(); await nap(1200);
  r.row = await p.evaluate(sel => ({ thread: !!document.querySelector(sel + ' .ch-thread'), title: document.querySelector(sel + ' .ch-head .ti')?.textContent || '' }), HOST);
  assert.ok(r.row.thread && /Lunch with Ana/.test(r.row.title), `${skin}: a row opens its chat over the app ${JSON.stringify(r.row)}`);
  await back(p); await nap(1000);
  assert.deepEqual([...(await listFacts(p, HOST)).rows].sort(), ['cal-1', 'cal-2'], `${skin}: Back from the chat is the list`);
  // 5. New chat: a new chat opens there (its first message makes it Calendar's chat).
  await p.locator(`${HOST} [data-chnew]`).first().tap(); await nap(1000);
  r.newChat = await p.evaluate(sel => ({ thread: !!document.querySelector(sel + ' .ch-thread'), box: !!document.querySelector(sel + ' .ch-compose textarea') }), HOST);
  assert.ok(r.newChat.thread && r.newChat.box, `${skin}: New chat opens a new chat over the app ${JSON.stringify(r.newChat)}`);
  await shot(p, `${skin}-4-new-chat`);
  await back(p); await nap(900);
  assert.ok((await listFacts(p, HOST))?.rows.length === 2, `${skin}: Back from the new chat is the list`);
  await back(p); await nap(900);
  assert.equal(await p.evaluate(() => !!document.querySelector('.hosted-thread')), false, `${skin}: Back from the list is the app`);
  // 6. The header button opens the list and closes it again.
  await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(1000);
  assert.ok((await listFacts(p, HOST))?.rows.length === 2, `${skin}: the button opens Calendar's list`);
  await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(800);
  assert.equal(await p.evaluate(() => !!document.querySelector('.hosted-thread')), false, `${skin}: the button again closes it`);
  // 7. Notes lists only its own chat.
  await openApp(p, NOTES);
  await p.locator('.win.app-frame:not(.leaving) [data-wact="appchats"]').last().tap(); await nap(1200);
  // (its chat's reply waits: it opens with Notes' list under it)
  assert.ok((await listFacts(p, '.win.app-frame:not(.leaving) .hosted-thread'))?.thread, `${skin}: Notes' waiting reply opens`);
  await back(p); await nap(1000);
  r.notes = await listFacts(p, '.win.app-frame:not(.leaving) .hosted-thread');
  assert.deepEqual(r.notes?.rows, ['notes-1'], `${skin}: Notes lists only its chat ${JSON.stringify(r.notes)}`);
  await shot(p, `${skin}-5-notes-list`);
  assert.deepEqual(errors, [], `${skin}: no page errors`);
  await ctx.close();
  // 8. The same app opened from its own home-screen icon.
  const ctx2 = await context(b, { skin, entry: { ...entry, rows: ROWS() }, extra: [SWITCH] });
  const s = await ctx2.newPage(), errs = []; s.on('pageerror', e => errs.push(String(e)));
  await s.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
  await s.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
  await s.waitForSelector('#singleApp [data-wact="appchats"]', { timeout: 20000 }); await nap(1500);
  await seed(s); await s.evaluate(() => WizLive.markSeen?.('cal-1')); await nap(500);
  await s.locator('#singleApp [data-wact="appchats"]').tap(); await nap(2000);
  r.single = await listFacts(s, '#singleApp .hosted-thread');
  await shot(s, `${skin}-6-home-screen-app`);
  assert.deepEqual([...(r.single?.rows || [])].sort(), ['cal-1', 'cal-2'], `${skin}: from its home-screen icon, Calendar's list ${JSON.stringify(r.single)}`);
  await s.locator('#singleApp .hosted-thread [data-chopen="cal-2"]').tap(); await nap(1200);
  assert.ok(await s.evaluate(() => !!document.querySelector('#singleApp .hosted-thread .ch-thread')), `${skin}: home-screen app: a row opens its chat`);
  await s.evaluate(() => window.__wosNativeBack()); await nap(900);
  assert.equal((await listFacts(s, '#singleApp .hosted-thread'))?.rows.length, 2, `${skin}: home-screen app: Back is the list`);
  await s.evaluate(() => window.__wosNativeBack()); await nap(900);
  assert.equal(await s.evaluate(() => !!document.querySelector('#singleApp .hosted-thread')), false, `${skin}: home-screen app: Back again is the app`);
  assert.deepEqual(errs, [], `${skin}: home-screen app, no page errors`);
  await ctx2.close();
  // The measure there: AI chats opened from its own home-screen icon draws its list the same way.
  const ctx3 = await context(b, { skin, entry: { ...entry, rows: ROWS() }, extra: [SWITCH, 'wizard/chats-home-icon'] }); // (Chats' own icon is a switch)
  const c = await ctx3.newPage();
  await c.goto(`${ORIGIN}${PREFIX}index.html?app-session=wizard`, { waitUntil: 'commit' });
  await c.waitForSelector('#singleApp [data-chopen]', { timeout: 30000 }); await nap(1500);
  r.singleAi = await listFacts(c, '#singleApp');
  await shot(c, `${skin}-7-home-screen-ai-chats`);
  for (const k of ['listClass', 'head', 'headButtons', 'newChat', 'pills']) assert.deepEqual(r.single[k], r.singleAi[k], `${skin}: home-screen app: the same ${k} as AI chats there`);
  await ctx3.close();
  return r;
}
// Switch off: the old panel, as before.
async function off(b, skin) {
  const entry = { writes: [], routes: [], created: [], runs: [], rows: ROWS(), routed: {} };
  const ctx = await context(b, { skin, entry });
  const { p, errors } = await shellPage(ctx);
  await seed(p); await p.evaluate(() => WizLive.markSeen?.('cal-1'));
  await openApp(p, CAL);
  await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(1000);
  const r = await p.evaluate(() => ({ panel: [...document.querySelectorAll('.wapp-chats-panel [data-appchats-sid]')].map(b => b.dataset.appchatsSid), hosted: !!document.querySelector('.hosted-thread') }));
  await shot(p, `${skin}-0-off-panel`);
  assert.ok(!r.hosted && r.panel.includes('cal-1') && !r.panel.includes('notes-1'), `${skin}: switch off, the panel as before ${JSON.stringify(r)}`);
  assert.deepEqual(errors, [], `${skin}: off, no page errors`);
  await ctx.close();
  return r;
}
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true });
  const report = {};
  try {
    for (const skin of (process.env.QA_SKINS || 'nebula,grove').split(',')) report[skin] = { off: await off(b, skin), on: await phone(b, skin) };
  } finally { await b.close(); }
  console.log(JSON.stringify(report, null, 1));
  console.log('ok: app chats are AI chats (issue 2584)');
})().catch(e => { console.error(e); process.exit(1); });
