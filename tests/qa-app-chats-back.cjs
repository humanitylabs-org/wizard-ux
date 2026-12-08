'use strict';
// Back from an app chat lands on that app's chats list (wizard-ux issue 2583). Real phone shell in headless Chromium,
// on qa-app-orb-chats.cjs's made-up box and apps (synthetic routes only, never a live API).
// In the phone shell (browser boundary off and on) and in an app opened from its own home-screen icon: open Calendar,
// its chats button, one chat from "Calendar chats", then Back: the list again; Back again: Calendar, nothing over it,
// still open. The thread's own back arrow and a New chat from the list come back to the list too. A chat opened
// some other way (the badge's reply) still goes straight back to the app.
// QA_OUT=<dir> saves screenshots; QA_WIDTH=412 for other phone widths; QA_WEB=<web dir> tries another build.
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, CAL, ORIGIN, PREFIX, BASE, nap } = require('./qa-app-orb-chats.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const out = process.env.QA_OUT || '';
const SID = BASE[0].id;
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
const state = p => p.evaluate(() => ({
  list: !!document.querySelector('.wapp-chats-panel.open'),
  rows: [...document.querySelectorAll('.wapp-chats-panel [data-appchats-sid]')].map(b => b.dataset.appchatsSid),
  thread: !!document.querySelector('.hosted-thread'),
  app: [...document.querySelectorAll('iframe')].some(f => f.src.includes('/qa-calendar/') && f.isConnected && f.style.visibility !== 'hidden'),
}));
const back = p => p.evaluate(() => window.__wosNativeBack());

async function run(b, { mode, boundary = false }) {
  const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
  const ctx = await context(b, { skin: 'nebula', entry, boundary });
  // Calendar's chat: the one made-up chat is tagged as Calendar's (what a tap on the orb in Calendar does).
  await ctx.addInitScript(([sid, app]) => { if (window !== top) return; if (!localStorage.getItem('wos.app-chats.v1')) localStorage.setItem('wos.app-chats.v1', JSON.stringify({ [sid]: { app, at: Date.now() } })); localStorage.setItem('wos.app-chats.tip.v1', '1'); }, [SID, CAL.id]);
  const p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => { if (!(boundary && /Failed to read the 'serviceWorker' property/.test(String(e)))) errors.push(String(e)); });
  let btn;
  if (mode === 'phone') {
    await p.goto(`${ORIGIN}${PREFIX}index.html?phone`);
    await p.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps') && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
    await p.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await nap(1500);
    await p.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), CAL.id);
    await p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), CAL.url, { timeout: 15000 });
    btn = '.win.app-frame [data-wact="appchats"]';
  } else {
    await p.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
    await p.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
    btn = '#singleApp [data-wact="appchats"]';
  }
  await p.waitForFunction(() => window.WizLive?.sessions?.length, null, { timeout: 15000 }).catch(() => {});
  await nap(2500);
  const tag = `${mode}${boundary ? '-boundary' : ''}`, r = { mode, boundary };
  // A reply not read yet: the button opens it straight away (issue 2273); read, Back, and the button opens the list.
  const openList = async () => { await p.locator(btn).first().tap(); await nap(900); if (!(await state(p)).list && (await state(p)).thread) { await back(p); await nap(900); await p.locator(btn).first().tap(); await nap(900); } };
  const openRow = async () => { await p.locator(`.wapp-chats-panel [data-appchats-sid="${SID}"]`).tap(); await nap(1200); };

  // 1. Chat → Back → the app's chats list → Back → the app.
  await openList();
  r.list = await state(p);
  assert.ok(r.list.list && r.list.rows.includes(SID), `${tag}: the chats button opens Calendar chats ${JSON.stringify(r.list)}`);
  await shot(p, `${tag}-1-list`);
  await openRow();
  r.chat = await state(p);
  assert.ok(r.chat.thread && !r.chat.list, `${tag}: a row opens the chat over the app ${JSON.stringify(r.chat)}`);
  await shot(p, `${tag}-2-chat`);
  r.back1 = await back(p); await nap(900);
  r.afterBack1 = await state(p);
  await shot(p, `${tag}-3-after-back`);
  assert.ok(r.afterBack1.list && !r.afterBack1.thread && r.afterBack1.rows.includes(SID), `${tag}: Back from the chat lands on Calendar chats ${JSON.stringify(r)}`);
  r.back2 = await back(p); await nap(900);
  r.afterBack2 = await state(p);
  assert.ok(!r.afterBack2.list && !r.afterBack2.thread && r.afterBack2.app, `${tag}: Back again lands on Calendar ${JSON.stringify(r)}`);
  await shot(p, `${tag}-4-app`);
  // Back never exits: at the app, one more Back leaves Wizard open.
  await back(p); await nap(700);
  assert.ok(!p.isClosed() && (await p.evaluate(() => location.href)).startsWith(ORIGIN), `${tag}: Back never exits`);

  // 2. The thread's own back arrow does the same.
  // (In the phone shell that last Back went Home: Calendar again.)
  if (mode === 'phone') { await p.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), CAL.id); await nap(1500); }
  await openList(); await openRow();
  await p.locator('.hosted-thread [data-chback]').first().tap(); await nap(900);
  r.arrow = await state(p);
  assert.ok(r.arrow.list && !r.arrow.thread, `${tag}: the chat's back arrow lands on Calendar chats ${JSON.stringify(r.arrow)}`);
  await back(p); await nap(700);

  // 3. New chat from the list: Back lands on the list.
  await openList();
  await p.locator('.wapp-chats-panel [data-appchats="new"]').tap(); await nap(1200);
  r.newChat = await state(p);
  assert.ok(r.newChat.thread, `${tag}: New chat opens over the app ${JSON.stringify(r.newChat)}`);
  await back(p); await nap(900);
  r.newBack = await state(p);
  assert.ok(r.newBack.list && !r.newBack.thread, `${tag}: Back from a New chat lands on Calendar chats ${JSON.stringify(r.newBack)}`);
  await back(p); await nap(700);

  // 4. A chat opened another way (not from the list): Back goes straight to the app, as before.
  await p.evaluate(sid => window.WosAppChats.open(window.WosAppChats.openWid() || document.querySelector('[data-app-chats-edge]')?.dataset.win, { sid }), SID); await nap(1200);
  r.direct = await state(p);
  assert.ok(r.direct.thread, `${tag}: the chat opens straight over the app ${JSON.stringify(r.direct)}`);
  await back(p); await nap(900);
  r.directBack = await state(p);
  assert.ok(!r.directBack.list && !r.directBack.thread && r.directBack.app, `${tag}: Back from a chat not opened from the list lands on the app ${JSON.stringify(r.directBack)}`);

  assert.deepEqual(errors, [], `${tag}: no page errors`);
  await ctx.close();
  return r;
}

if (require.main === module) (async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true });
  try {
    const modes = (process.env.QA_MODES || 'phone,phone-boundary,app-session').split(',');
    for (const m of modes) console.log(JSON.stringify(await run(b, { mode: m.startsWith('phone') ? 'phone' : 'app-session', boundary: m.endsWith('-boundary') })));
    console.log('ok: Back from an app chat lands on its chats list (issue 2583)');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
