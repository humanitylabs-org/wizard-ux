'use strict';
// wizard-ux issue 3404: on an iPhone the swipe from the left edge is Wizard's own Back, so Safari never covers the page
// with its stored (blank) picture. Real phone shell, real touches (CDP), an iPhone user agent, the made-up box of
// tests/qa-app-orb-chats.cjs (never a live API) and a made-up Messages (list, conversation) on the shared app client.
// Headless Chromium has no iOS back swipe of its own; what decides it on a phone is measured instead: whether the page
// keeps the edge finger from the browser (touchstart defaultPrevented). Then, frame by frame, that the chat or the list
// is on screen all the time. Also: a tap, a scroll and a short drag from the edge, a popstate arriving after the swipe
// (never a second step), the app from its home-screen icon, the desktop shell, and Android (nothing changes there).
// QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the old state. QA_OUT=<dir> saves screenshots.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { context, shellPage, openApp, CAL, ORIGIN, PREFIX, BASE, row, now, nap } = require('./qa-app-orb-chats.cjs');
const out = process.env.QA_OUT || '', broken = process.env.QA_EXPECT === 'broken';
if (out) fs.mkdirSync(out, { recursive: true });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const as = (b, opts) => ({ newContext: o => b.newContext({ ...o, ...opts }) });
const messages = `<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Messages</title>
<script src="/wizard-os-home/core/app-client.js"></script><style>html,body{margin:0;height:100%;background:#123;color:#eee;font:16px sans-serif}#list,#conv{height:100%;overflow:auto}[hidden]{display:none}button{display:block;width:100%;height:56px;text-align:left}</style></head><body>
<div id=list>${Array.from({ length: 30 }, (_, i) => `<button data-c="${i}">Conversation ${i + 1}</button>`).join('')}</div><div id=conv hidden>${'<p>Made-up message</p>'.repeat(60)}</div>
<script>const list=document.getElementById('list'),conv=document.getElementById('conv');list.onclick=e=>{if(e.target.dataset.c){list.hidden=true;conv.hidden=false;}};
WizardApp.back.register({canGoBack:()=>!conv.hidden,back:()=>{conv.hidden=true;list.hidden=false;return true;}});</script></body></html>`;
const thread = { object: 'list', data: Array.from({ length: 40 }, (_, i) => ({ id: i + 1, session_id: 'qa-chat-1', role: i % 2 ? 'assistant' : 'user', content: `Message ${i + 1}. ` + 'Some words to fill the line. '.repeat(4), timestamp: now / 1000 - 4000 + i * 60 })) };

async function open(b, { ua = IPHONE, boundary = false, url = '', width = 390, height = 844, touchShell = true } = {}) {
  const entry = { writes: [], routes: [], created: [], runs: [], routed: Object.fromEntries(['host', 'container', 'restricted'].map(a => [a, [row('qa-routed-' + a, 'Routed ' + a, now - 3e5, 'Done.')]])), rows: [...BASE, ...Array.from({ length: 20 }, (_, i) => row('qa-f' + i, 'Filler chat ' + i, now - 72e5 - i * 6e5, 'Done.'))] };
  const ctx = await context(as(b, { userAgent: ua, viewport: { width, height }, isMobile: touchShell }), { skin: 'nebula', entry, boundary });
  await ctx.route(u => new URL(u).pathname.startsWith(CAL.url), r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: messages }));
  await ctx.route(u => /\/api\/sessions\/(qa-chat-1|qa-routed-\w+)\/messages$/.test(new URL(u).pathname), r => r.fulfill({ json: thread }));
  // Every document: what became of each finger that landed (asked last, after every page listener), and popstates.
  await ctx.addInitScript(() => {
    window.__kept = []; window.__pops = 0;
    addEventListener('touchstart', e => { setTimeout(() => window.__kept.push(e.defaultPrevented), 0); }, { capture: true, passive: true });
    addEventListener('popstate', () => { window.__pops++; });
  });
  let p, errors;
  if (url) { p = await ctx.newPage(); errors = []; p.on('pageerror', e => errors.push(String(e))); if (!touchShell) await p.addInitScript(() => { if (window === top) { localStorage.setItem('wos.shell', 'desktop'); localStorage.setItem('wux.shell', 'desktop'); } }); await p.goto(ORIGIN + PREFIX + url); await nap(4000); }
  else ({ p, errors } = await shellPage(ctx));
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const drag = async (x, y, dx, dy, ms = 240) => { await touch('touchStart', x, y); for (let i = 1; i <= 12; i++) { await nap(ms / 12); await touch('touchMove', x + dx * i / 12, y + dy * i / 12); } await touch('touchEnd'); };
  const tap = async (x, y) => { await touch('touchStart', x, y); await nap(50); await touch('touchEnd'); await nap(250); };
  const shot = async name => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
  return { ctx, p, errors, drag, tap, shot };
}
const view = p => p.evaluate(() => { const on = n => n && n.getClientRects().length > 0; return [...document.querySelectorAll('.win [data-part="thread"]')].some(on) ? 'thread' : [...document.querySelectorAll('.win .ch-list')].some(on) ? 'list' : 'other'; });
// Every frame: the strongest opacity of a chat or list that fills the middle of the screen (0 = a blank screen).
const watch = p => p.evaluate(() => { window.__min = 1; window.__n = 0; window.__run = true; const tick = () => { if (!window.__run) return; let best = 0;
  for (const el of document.querySelectorAll('.win [data-part="thread"], .win .ch-list')) { const r = el.getBoundingClientRect(); if (r.width < innerWidth * .7 || r.right < innerWidth * .6 || r.left > innerWidth * .6 || !el.textContent.trim()) continue; let o = 1; for (let n = el; n && n !== document.body; n = n.parentElement) o *= +getComputedStyle(n).opacity; best = Math.max(best, o); }
  window.__min = Math.min(window.__min, best); window.__n++; requestAnimationFrame(tick); }; tick(); });
const watched = p => p.evaluate(() => { window.__run = false; return { min: +window.__min.toFixed(2), frames: window.__n }; });
const appFrame = p => p.frames().find(f => f.url().includes(CAL.url));
const conv = p => appFrame(p).evaluate(() => !document.getElementById('conv').hidden);

(async () => {
  const b = await chromium.launch(), report = {};
  const say = (k, v) => { report[k] = v; console.log(k, JSON.stringify(v)); };
  const only = (process.env.QA_ONLY || '').split(',').filter(Boolean), runs = k => !only.length || only.includes(k);
  try {
    if (runs('chats')) { // 1. An open AI chat -> Inbox.
      const { ctx, p, errors, drag, tap, shot } = await open(b);
      await p.evaluate(() => __wos.openWizardThread('qa-chat-1')); await nap(2000);
      assert.equal(await view(p), 'thread');
      await shot('1-chat');
      await p.evaluate(() => { __kept = []; }); await watch(p);
      await drag(5, 420, 250, 4); await nap(100); await shot('2-just-after-swipe'); await nap(1200);
      const r = { kept: await p.evaluate(() => __kept), view: await view(p), ...(await watched(p)), pops: await p.evaluate(() => __pops) };
      say('chat', r);
      if (broken) { assert.deepEqual(r.kept, [false], 'the browser keeps the edge finger: its own swipe and its blank picture'); await ctx.close(); return; }
      assert.deepEqual(r.kept, [true], 'the page keeps the edge finger from Safari'); assert.equal(r.view, 'list'); assert.ok(r.min >= .35 && r.frames > 20, 'something readable in every frame ' + JSON.stringify(r)); assert.equal(r.pops, 0);
      await shot('3-inbox');
      // A popstate under the same swipe (an iOS that still ran its own) is not a second step.
      await p.evaluate(() => __wos.openWizardThread('qa-chat-1')); await nap(1500);
      await p.evaluate(() => { window.__backLog = []; }); await drag(5, 420, 250, 4); await p.evaluate(() => history.back()); await nap(900);
      const late = { view: await view(p), log: await p.evaluate(() => __backLog), guard: await p.evaluate(() => history.state?.wos) };
      say('late popstate', late); assert.equal(late.view, 'list'); assert.equal(late.guard, 'guard', 'the guard is back');
      // Starting on the message box's strip, a code block or the top bar is Back too.
      await p.evaluate(() => __wos.openWizardThread('qa-chat-1')); await nap(1500);
      await drag(4, 30, 250, 3); await nap(900); assert.equal(await view(p), 'list', 'from the top bar');
      // Routed agents' threads (host profile, container, restricted) are the same.
      for (const a of ['host', 'container', 'restricted']) {
        await p.waitForFunction(id => window.__wos?.live?.session?.(id), 'qa-routed-' + a, { timeout: 30000 });
        await p.evaluate(id => __wos.openWizardThread(id), 'qa-routed-' + a); await nap(1800);
        const routed = await p.evaluate(() => [...document.querySelectorAll('.win [data-part="thread"]')].find(n => n.getClientRects().length)?.classList.contains('agent')); assert.equal(routed, true, a + ': a routed thread is open');
        await watch(p); await drag(5, 420, 250, 4); await nap(1000); const w = { view: await view(p), ...(await watched(p)) }; say('routed ' + a, w); assert.equal(w.view, 'list'); assert.ok(w.min >= .35);
      }
      // A short drag stays; an up drag scrolls; a tap is a tap.
      await p.evaluate(() => __wos.openWizardThread('qa-chat-1')); await nap(1500);
      await drag(5, 420, 60, 2, 400); await nap(500); assert.equal(await view(p), 'thread', 'a short drag stays');
      const top = () => p.evaluate(() => Math.max(...[...document.querySelectorAll('.win [data-part="thread"], .win [data-part="thread"] *')].map(n => n.scrollTop)));
      const t0 = await top(); await drag(5, 400, 2, 200, 300); const t1 = await top(); await nap(700); const t2 = await top();
      say('scroll', { t0, t1, t2 }); assert.ok(t0 - t1 > 120 && t2 <= t1, 'an edge drag scrolls the chat'); assert.equal(await view(p), 'thread');
      const back = await p.evaluate(() => { const r = [...document.querySelectorAll('.win [data-part="thread"] [data-chback]')].find(n => n.getClientRects().length).getBoundingClientRect(); return { l: r.left, y: r.top + r.height / 2 }; });
      say('back button', back); await tap(Math.max(back.l + 4, 4), back.y); await nap(800); assert.equal(await view(p), 'list', 'a tap on the left rim of Back is a tap');
      const where = await p.evaluate(() => { const r = [...document.querySelectorAll('.win .ch-list [data-chopen="qa-chat-1"]')].find(n => n.getClientRects().length).getBoundingClientRect(); return r.top + r.height / 2; });
      await tap(22, where); await nap(1200); assert.equal(await view(p), 'thread', 'a tap on a row\'s left rim opens it once');
      assert.deepEqual(errors, []); await ctx.close();
    }
    for (const boundary of [false, true]) if (runs('messages')) { // 2. An open conversation -> Messages' list -> out.
      const { ctx, p, errors, drag, tap, shot } = await open(b, { boundary }), K = boundary ? 'messages (sandboxed)' : 'messages';
      await openApp(p, CAL); await nap(1500);
      const f = appFrame(p); if (!f) throw new Error('no app frame');
      assert.equal(await f.evaluate(() => origin === 'null'), boundary);
      await tap(200, 300); await nap(300); assert.equal(await conv(p), true, K + ': a conversation is open'); await shot(K.replace(/\W+/g, '-') + '1-conversation');
      await f.evaluate(() => { __kept = []; });
      await drag(5, 420, 250, 4); await nap(700);
      const r = { kept: await f.evaluate(() => __kept), conv: await conv(p), app: await p.evaluate(() => !!document.querySelector('.win.app-frame:not(.leaving)')) };
      say(K, r); assert.deepEqual(r.kept, [true]); assert.equal(r.conv, false, K + ': back on the list'); assert.equal(r.app, true, K + ': the app stays open, one step');
      await shot(K.replace(/\W+/g, '-') + '2-list');
      const st = () => f.evaluate(() => document.getElementById('list').scrollTop); await drag(5, 600, 1, -200); await nap(500); assert.ok(await st() > 120, K + ': an edge drag scrolls the list'); await f.evaluate(() => { document.getElementById('list').scrollTop = 0; });
      await tap(6, 300); assert.equal(await conv(p), true, K + ': a tap at the edge opens a conversation');
      await drag(5, 420, 250, 4); await nap(900); const d0 = await p.evaluate(() => JSON.stringify(window.__backLog || [])); await drag(5, 420, 250, 4); await nap(900);
      const d1 = await p.evaluate(() => JSON.stringify(window.__backLog || [])); say(K + ' at its first view', { d0, d1 }); assert.notEqual(d1, d0, K + ': at its first view the shell takes the next step');
      assert.deepEqual(errors.filter(e => !/sandboxed/.test(e)), []); await ctx.close();
    }
    if (runs('pinned')) { // 3. The app from its own home-screen icon.
      const { ctx, p, drag, tap } = await open(b, { url: 'index.html?app-session=' + CAL.id });
      await tap(200, 400); await nap(300); assert.equal(await conv(p), true); await drag(5, 420, 250, 4); await nap(700);
      const r = { conv: await conv(p), kept: await appFrame(p).evaluate(() => __kept.at(-1)) }; say('home-screen app', r); assert.deepEqual(r, { conv: false, kept: true }); await p.evaluate(() => { __kept = []; }); await tap(200, 20); await drag(5, 20, 250, 3); await nap(400); assert.deepEqual(await p.evaluate(() => __kept), [false, true], 'its title bar too'); await ctx.close();
    }
    for (const boundary of [false, true]) if (runs('sizes')) { // Text size zooms an app's frame: the edge is Back at every size.
      const { ctx, p, drag, shot } = await open(b, { boundary }), K = boundary ? 'sizes (sandboxed)' : 'sizes', r = {};
      await openApp(p, CAL); await nap(1500); const f = appFrame(p);
      for (const size of ['small', 'default', 'large', 'larger']) {
        await p.evaluate(s => window.WosSkin.setTextSize(s), size); await nap(1300);
        const go = async x => { await f.evaluate(() => { conv.hidden = false; list.hidden = true; __kept = []; }); await drag(x, 420, 250, 4); await nap(600); return [(await f.evaluate(() => __kept))[0], await conv(p)]; };
        r[size] = { inner: await f.evaluate(() => innerWidth), edge: await go(5), rim: await go(26), middle: await go(60) };
        if (size === 'larger') await shot(K.replace(/\W+/g, '-'));
      }
      say(K, r); assert.ok(r.larger.inner < r.default.inner, 'Larger zooms the frame');
      for (const [size, v] of Object.entries(r)) { assert.deepEqual(v.edge, [true, false], size); assert.deepEqual(v.rim, [true, false], size); assert.deepEqual(v.middle, [false, true], size + ': the app keeps its own drags'); }
      await ctx.close();
    }
    for (const boundary of [false, true]) if (runs('pane')) { // An iPad: an app's window beside the rail keeps its own drags; one flush with the screen's edge is Back.
      const { ctx, p, drag, shot } = await open(b, { boundary, ua: IPHONE.replace(/iPhone; CPU iPhone/, 'iPad; CPU'), url: 'desktop.html', width: 1180, height: 820, touchShell: false });
      await p.evaluate(id => __wux.openApp(WizCore.apps('desktop').APP[id]), CAL.id); await nap(3000); const f = appFrame(p), r = {};
      for (const size of ['default', 'larger']) for (const flush of [false, true]) {
        const at = await p.evaluate(async ([u, size, flush]) => { window.WosSkin.setTextSize(size); const i = [...document.querySelectorAll('iframe')].find(x => x.src.includes(u)), st = i.closest('.stage').style; st.cssText = flush ? 'position:fixed;inset:0' : ''; document.getElementById('aad-vt').style.display = flush ? 'none' : ''; if (flush) st.left = -i.getBoundingClientRect().left + 'px'; await new Promise(d => setTimeout(d, 1300)); return i.getBoundingClientRect().left; }, [CAL.url, size, flush]);
        await f.evaluate(() => { conv.hidden = false; list.hidden = true; __kept = []; }); await drag(at + 5, 420, 250, 4); await nap(600);
        r[size + (flush ? ' flush' : ' beside the rail')] = [Math.round(at), (await f.evaluate(() => __kept))[0], await conv(p)]; if (!flush) await shot('ipad-' + size + (boundary ? '-sandboxed' : ''));
      }
      say(boundary ? 'pane (sandboxed)' : 'pane', r); for (const [k, [at, ...v]] of Object.entries(r)) { assert.equal(at < 2, k.endsWith('flush'), k); assert.deepEqual(v, k.endsWith('flush') ? [true, false] : [false, true], k); } await ctx.close();
    }
    for (const width of [1440, 900]) if (runs('desktop')) { // 4. An iPad on the desktop shell.
      const { ctx, p, errors, drag, shot } = await open(b, { ua: IPHONE.replace(/iPhone; CPU iPhone/, 'iPad; CPU'), url: 'desktop.html', width, height: width > 1000 ? 900 : 800, touchShell: false });
      await p.evaluate(() => { __kept = []; }); await drag(5, 420, 250, 4); await nap(700); await shot('desktop-' + width);
      const r = { kept: await p.evaluate(() => __kept), on: await p.evaluate(() => WizEdgeBack.on), here: p.url().includes('desktop.html') }; say('desktop ' + width, r);
      assert.deepEqual(r, { kept: [true], on: true, here: true }); assert.deepEqual(errors, []); await ctx.close();
    }
    if (runs('android')) { // 5. Android and its app: the edge stays the system's.
      const { ctx, p, drag } = await open(b, { ua: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36' });
      await p.evaluate(() => __wos.openWizardThread('qa-chat-1')); await nap(1500); await p.evaluate(() => { __kept = []; });
      await drag(5, 420, 250, 4); await nap(700); const r = { kept: await p.evaluate(() => __kept), view: await view(p), on: await p.evaluate(() => WizEdgeBack.on) };
      say('android', r); assert.deepEqual(r, { kept: [false], view: 'thread', on: false }); await ctx.close();
    }
  } finally { await b.close(); }
  console.log(broken ? 'ok: the old state, as expected' : 'ok: the iPhone edge swipe is Wizard\'s own Back');
})().catch(e => { console.error(e); process.exit(1); });
