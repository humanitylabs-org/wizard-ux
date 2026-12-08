'use strict';
// App chats: the app's own quick actions (wizard-ux issue 2629, switch wizard/app-chat-actions, off by default). Real
// phone shell in headless Chromium on the made-up box and apps of tests/qa-app-orb-chats.cjs (never a live API), in two
// skins at phone size. Made-up Calendar declares two actions itself (WizardApp.chat.setActions); made-up Notes declares
// none. With the switch on: Calendar's New chat shows exactly its two, in order; Notes' shows no row; going back to
// Calendar carries nothing across; a tap sends the prompt in Calendar's chat (tagged Calendar's) and the row goes;
// an existing chat has none; a new AI chat keeps Catch me up, What's waiting on me, Plan my day. The same over the
// browser boundary and on Calendar opened from its own home-screen icon (phone and desktop width). Switch off: every
// new chat, also Calendar's, shows the generic links as before.
// QA_OUT=<dir> saves screenshots; QA_SKINS=nebula,grove picks skins; QA_WEB another build.
const path = require('path'), fs = require('fs'), assert = require('assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, shellPage, openApp, CAL, NOTES, ORIGIN, PREFIX, BASE, row, now, nap, waitFor, tags } = require('./qa-app-orb-chats.cjs');
const out = process.env.QA_OUT || '', ID = 'wizard/app-chat-actions';
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
const ACTS = [{ label: 'What’s next today', prompt: 'What is next on my calendar today?' }, { label: 'Find a free hour', prompt: 'Find me a free hour this week' }];
const GENERIC = ['Catch me up', 'What’s waiting on me', 'Plan my day'];
// Calendar as a real app: it hands Wizard its actions once Wizard answers ready.
const calPage = () => `<!doctype html><html><head><meta charset="utf-8"><meta name=viewport content="width=device-width,initial-scale=1"><title>Calendar</title>
<link rel=stylesheet href="/wizard-os-home/kit/wizard-tokens.css"><link rel=stylesheet href="/wizard-os-home/kit/wizard-ui.css">
<script src="/wizard-os-home/core/app-client.js"></script></head><body><main class="wz-app"><div class="wz-scroll"><ul class="wz-list">
<li><button class="wz-row"><span class="wz-main"><b>Dentist, Tuesday 9:00</b><small>Made-up data</small></span></button></li></ul></div></main>
<script>WizardApp.ready().then(() => WizardApp.chat.setActions(${JSON.stringify(ACTS)})).then(v => { document.body.dataset.acts = String(v); });</script></body></html>`;
async function ctxFor(b, skin, on, opts = {}) {
  const entry = { writes: [], routes: [], created: [], runs: [], rows: [...BASE, row('cal-old', 'Dentist on Tuesday', now - 5 * 6e4, 'Booked for 9:00.')], routed: {} };
  const ctx = await context(b, { skin, entry, extra: on ? [ID] : [], boundary: !!opts.boundary });
  // (registered last, so it wins over the shared made-up Calendar page)
  await ctx.route(u => new URL(u).pathname.startsWith(CAL.url) && !new URL(u).pathname.slice(CAL.url.length).startsWith('api/'), r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: calPage() }));
  return { ctx, entry };
}
const HOST = '.win.app-frame:not(.leaving) .hosted-thread';
const quick = (p, sel) => p.evaluate(sel => { const r = document.querySelector(sel + ' .ch-thread .ch-quick'); return r ? [...r.querySelectorAll('button')].map(b => b.textContent) : null; }, sel);
// A sandboxed made-up page can't read navigator.serviceWorker (the browser boundary's own, not this feature's).
const real = errs => errs.filter(e => !/serviceWorker.*sandboxed/.test(e));
const back = p => p.evaluate(() => window.__wosNativeBack ? window.__wosNativeBack() : history.back());
// The app's chats button in its own window's header (its window may sit on a desk scrolled aside: a click, not a tap).
const chatsButton = async (p, app) => { await p.evaluate(name => [...document.querySelectorAll('.win.app-frame:not(.leaving) [data-wact="appchats"]')].find(b => b.title === name + ' chats').click(), app.name); await nap(1200); };
async function newChatIn(p, app) {
  await openApp(p, app);
  await chatsButton(p, app);
  await p.locator(`${HOST} [data-chnew]`).first().tap(); await nap(1200);
}
async function closeApp(p) { for (let i = 0; i < 4 && await p.evaluate(s => !!document.querySelector(s), HOST); i++) { await back(p); await nap(700); } }

async function phone(b, skin, { boundary = false } = {}) {
  const r = {};
  // Switch off first: nothing changes, Calendar's new chat has the generic links (the Before picture).
  {
    const { ctx } = await ctxFor(b, skin, false, { boundary });
    const { p, errors } = await shellPage(ctx);
    await p.evaluate(() => localStorage.setItem('wos.app-chats.tip.v1', '1'));
    await newChatIn(p, CAL);
    r.off = await quick(p, HOST);
    await shot(p, `${skin}${boundary ? '-boundary' : ''}-before-off`);
    assert.deepEqual(r.off, GENERIC, `${skin}: switch off, Calendar's new chat keeps the generic links ${JSON.stringify(r.off)}`);
    assert.deepEqual(real(errors), [], `${skin}: switch off, no page errors`);
    await ctx.close();
  }
  const { ctx, entry } = await ctxFor(b, skin, true, { boundary });
  const { p, errors } = await shellPage(ctx);
  await p.evaluate(() => localStorage.setItem('wos.app-chats.tip.v1', '1'));
  // 1. Calendar: exactly its two, in order.
  await newChatIn(p, CAL);
  r.calDeclared = await p.evaluate(() => [...document.querySelectorAll('iframe')].map(f => { try { return f.contentDocument?.body?.dataset.acts; } catch (_) { return 'opaque'; } }).filter(Boolean));
  r.cal = await quick(p, HOST);
  await shot(p, `${skin}${boundary ? '-boundary' : ''}-after-on`);
  assert.deepEqual(r.cal, ACTS.map(a => a.label), `${skin}: Calendar's new chat shows exactly its two actions ${JSON.stringify(r.cal)}`);
  // 1b. The open new chat follows what Calendar declares now: taken away, the row goes; declared again, it is back.
  if (!boundary) {
    const say = list => p.evaluate(async list => { const f = [...document.querySelectorAll('iframe')].find(x => x.src.includes('/qa-calendar/')); return f.contentWindow.WizardApp.chat.setActions(list); }, list);
    await say(null); await nap(600); r.cleared = await quick(p, HOST);
    assert.equal(r.cleared, null, `${skin}: Calendar took its actions away, the open new chat drops the row ${JSON.stringify(r.cleared)}`);
    await say(ACTS.slice(0, 1)); await nap(600); r.redeclared = await quick(p, HOST);
    assert.deepEqual(r.redeclared, [ACTS[0].label], `${skin}: declared again, the open new chat shows it at once ${JSON.stringify(r.redeclared)}`);
    await say(ACTS); await nap(600);
  }
  await closeApp(p);
  // 2. Notes declares none: no row, no placeholder.
  await newChatIn(p, NOTES);
  r.notes = await quick(p, HOST);
  r.notesEmpty = await p.evaluate(s => !!document.querySelector(s + ' .ch-thread') && !document.querySelector(s + ' .ch-quick'), HOST);
  await shot(p, `${skin}${boundary ? '-boundary' : ''}-notes-none`);
  assert.equal(r.notes, null, `${skin}: Notes' new chat has no quick-action row ${JSON.stringify(r.notes)}`);
  assert.ok(r.notesEmpty, `${skin}: Notes' new chat is open, with no row at all`);
  await closeApp(p);
  // 3. Back to Calendar: still only its own (nothing carried from Notes or AI chats).
  await newChatIn(p, CAL);
  assert.deepEqual(await quick(p, HOST), ACTS.map(a => a.label), `${skin}: Calendar again, still its own two`);
  // 4. A tap sends its prompt in Calendar's chat; the row goes after the first message.
  await p.locator(`${HOST} .ch-quick button`).nth(1).tap();
  await waitFor(() => entry.runs.length >= 1, 15000);
  r.sent = entry.runs.map(x => JSON.stringify(x)).find(x => x.includes(ACTS[1].prompt)) ? ACTS[1].prompt : '';
  assert.equal(r.sent, ACTS[1].prompt, `${skin}: the tap sent "${ACTS[1].prompt}" ${JSON.stringify(entry.runs[0]).slice(0, 300)}`);
  const sid = entry.created.at(-1)?.id || entry.runs[0]?.session_id || entry.runs[0]?.sessionId; r.sid = sid;
  await nap(1500);
  assert.equal((await tags(p))[sid]?.app, CAL.id, `${skin}: the chat it started is Calendar's`);
  r.afterSend = await quick(p, HOST);
  assert.equal(r.afterSend, null, `${skin}: the actions are gone after the first message`);
  await closeApp(p);
  // 5. An existing Calendar chat: none.
  await p.evaluate(app => WosAppChats.tag('cal-old', app), CAL.id); await nap(300);
  await openApp(p, CAL);
  await chatsButton(p, CAL);
  if (!(await p.evaluate(s => !!document.querySelector(s + ' .ch-thread'), HOST))) { await p.locator(`${HOST} [data-chopen="cal-old"]`).tap(); await nap(1200); }
  r.existing = await quick(p, HOST);
  assert.equal(r.existing, null, `${skin}: an existing Calendar chat has no actions`);
  await closeApp(p);
  // 6. A new AI chat keeps the generic links.
  await p.evaluate(() => __wos.openApp(WizCore.apps('mobile').APP.wizard)); await nap(1500);
  await p.locator('.win [data-chats] [data-chnew]').first().tap(); await nap(1200);
  r.ai = await p.evaluate(() => [...document.querySelectorAll('.win [data-chats]:not(.hosted-thread) .ch-quick button')].map(b => b.textContent));
  await shot(p, `${skin}${boundary ? '-boundary' : ''}-ai-chat`);
  assert.deepEqual(r.ai, GENERIC, `${skin}: a new AI chat keeps its links ${JSON.stringify(r.ai)}`);
  assert.deepEqual(real(errors), [], `${skin}: no page errors`);
  await ctx.close();
  return r;
}
// Calendar opened from its own home-screen icon (the app's own page), at phone and desktop width.
async function homeScreen(b, skin, width) {
  const { ctx } = await ctxFor(b, skin, true);
  const s = await ctx.newPage(), errs = []; s.on('pageerror', e => errs.push(String(e)));
  await s.setViewportSize({ width, height: width > 600 ? 800 : 860 });
  await s.addInitScript(() => { if (window === top) localStorage.setItem('wos.app-chats.tip.v1', '1'); });
  await s.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
  await s.waitForSelector('#singleApp [data-wact="appchats"]', { timeout: 30000 }); await nap(2000);
  await s.locator('#singleApp [data-wact="appchats"]').tap(); await nap(1500);
  await s.locator('#singleApp .hosted-thread [data-chnew]').first().tap(); await nap(1200);
  const got = await quick(s, '#singleApp .hosted-thread');
  await shot(s, `${skin}-home-screen-${width}`);
  assert.deepEqual(got, ACTS.map(a => a.label), `${skin}: home-screen Calendar at ${width} px shows its two ${JSON.stringify(got)}`);
  assert.deepEqual(errs, [], `${skin}: home-screen page, no page errors`);
  await ctx.close();
  return got;
}
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true });
  const report = {};
  try {
    for (const skin of (process.env.QA_SKINS || 'nebula,grove').split(',')) {
      report[skin] = { phone: await phone(b, skin) };
      if (!process.env.QA_QUICK) {
        report[skin].boundary = await phone(b, skin, { boundary: true });
        report[skin].home412 = await homeScreen(b, skin, 412);
        report[skin].home1280 = await homeScreen(b, skin, 1280);
      }
    }
  } finally { await b.close(); }
  console.log(JSON.stringify(report, null, 1));
  console.log('ok: app chats show only their app\'s own quick actions (issue 2629)');
})().catch(e => { console.error(e); process.exit(1); });
