'use strict';
// Orb in every app (wizard-ux issue 2273, on for everyone). Real phone shell in headless
// Chromium (fake microphone) on synthetic routes only (never a live API); two made-up apps, "Calendar" and "Notes".
// QA_STAGE=baseline only records, with no assertions, what a tap on the orb in an app does on the build under test, so
// it also runs against a parent build (QA_WEB=<that build's web dir>; there the old switch is off: an untagged chat
// offered as a background task, no chats button). The full run (default) checks, in two skins at 390 px: a tap on the orb in an app sends a new chat tagged with that app (no background-task offer),
// the reply lists in that app's chat list, opened by the header button and by a swipe in from the right edge, a long
// press routes a take to AI chats, AI chats' Inbox still lists the app's chat, the badge, the one-time tip, and the same
// app opened from its own home-screen icon showing the shell's own orb floating bottom right over the full-height app,
// lifted clear of the app's own button (issue 2372), also while Android's floating orb reports itself visible, with its
// chats button and right-edge swipe opening its chats (issue 2371).
// QA_OUT=<dir> saves screenshots; QA_SKINS=nebula,grove picks skins (both under the one app header, wizard-os#1205, on for everyone); QA_WIDTH=412
// for other phone widths; QA_WEB=<web dir> tries another build.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
const STAGE = process.env.QA_STAGE || 'full';
const ORIGIN = 'https://app-orb-2273.test', PREFIX = '/wizard-os-home/';
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const CAL = { id: 'qa-calendar', name: 'Calendar', url: '/qa-calendar/' }, NOTES = { id: 'qa-notes', name: 'Notes', url: '/qa-notes/' };
// Issue 2372: a made-up Search with its own search bar along the bottom of the screen (as James's Search).
const SEARCH = { id: 'qa-search', name: 'Search', url: '/qa-search/' };
// A long settings-like page that scrolls, with a small switch at the right end of every row (the tester's case).
const LIST = { id: 'qa-list', name: 'Settings list', url: '/qa-list/' };
const APPS = [CAL, NOTES, SEARCH, LIST].map(a => ({ ...a, kind: 'app', source: 'apps.json' }));
// A made-up app with its own primary button at the bottom right (like Recorder's record button).
const page = name => `<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>${name}</title>
<link rel=stylesheet href="/wizard-os-home/kit/wizard-tokens.css"><link rel=stylesheet href="/wizard-os-home/kit/wizard-ui.css">
<script src="/wizard-os-home/core/app-client.js"></script></head><body><main class="wz-app"><div class="wz-scroll"><ul class="wz-list">
<li><button class="wz-row"><span class="wz-main"><b>Dentist, Tuesday 9:00</b><small>Made-up data</small></span></button></li>
<li><button class="wz-row"><span class="wz-main"><b>Lunch with Ana, Friday</b><small>Made-up data</small></span></button></li></ul></div>
<button id="primary" class="wz-fab" style="position:fixed;right:16px;bottom:16px;width:56px;height:56px;border-radius:28px">+</button></main></body></html>`;
const searchPage = () => `<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>Search</title>
<link rel=stylesheet href="/wizard-os-home/kit/wizard-tokens.css"><link rel=stylesheet href="/wizard-os-home/kit/wizard-ui.css">
<script src="/wizard-os-home/core/app-client.js"></script><style>html,body{height:100%;margin:0}body{display:flex;flex-direction:column}#results{flex:1;overflow:auto;padding:16px}
form{display:flex;gap:8px;padding:8px 12px 12px}form input{flex:1;min-width:0;height:44px}form button{width:56px;height:44px}</style></head><body>
<div id="results">${Array.from({ length: 30 }, (_, i) => `<p><a href="#r${i}">Made-up result ${i + 1}</a></p>`).join('')}</div>
<form id="bar" onsubmit="return false"><input id="q" placeholder="Search privately"><button id="go">Go</button></form></body></html>`;
const listPage = () => `<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>Settings list</title>
<script src="/wizard-os-home/core/app-client.js"></script><style>body{margin:0;font:16px sans-serif;color:#ddd;background:#111}.row{display:flex;align-items:center;height:56px;padding:0 16px;border-bottom:1px solid #333}
.row span{flex:1}.row button{width:44px;height:28px;border-radius:14px}</style></head><body>
${Array.from({ length: 30 }, (_, i) => `<div class="row"><span>Made-up setting ${i + 1}</span><button id="sw${i}" role="switch" aria-checked="false" onclick="this.setAttribute('aria-checked', this.getAttribute('aria-checked') === 'true' ? 'false' : 'true')">·</button></div>`).join('')}</body></html>`;
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (ok, ms) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await nap(150); };
const SAID = 'Add a dentist appointment next Tuesday at nine';
const row = (id, title, at, preview, extra = {}) => ({ id, title, runtime: 'direct', status: 'completed', updated_at: iso(at), updatedAt: iso(at), last_active: at / 1000, message_count: 2, messageCount: 2, preview, ...extra });
const BASE = [row('qa-chat-1', 'Weekend plans', now - 20 * 6e4, 'A walk by the river.')];
// A main agent plus a host-profile, container and restricted agent (the long press offers each; their chats are theirs).
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 }, model: { provider: 'openai-codex', model: 'synthetic-hotkeys' } }];
for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) AGENTS.push({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 }, model: { provider: 'openai-codex', model: 'synthetic-hotkeys' } });

async function context(b, { skin, entry, phone = true, extra = [], boundary = false }) {
  const ctx = await b.newContext({ viewport: { width: +(process.env.QA_WIDTH || 390), height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', permissions: ['microphone'],
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(([skin, extra]) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const mix = Object.fromEntries(extra.map(id => [id, true]));
    for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.shell': 'phone', 'wos.skin': skin, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }), 'wos.tweaks.expect': JSON.stringify(Object.keys(mix)) })) localStorage.setItem(k, v);
  }, [skin, extra]);
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== ORIGIN) return r.abort();
    const json = body => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    for (const a of [CAL, NOTES, SEARCH, LIST]) if (p.startsWith(a.url)) {
      if (p.slice(a.url.length).startsWith('api/')) return json({});
      return r.fulfill({ status: 200, contentType: 'text/html', body: a === SEARCH ? searchPage() : a === LIST ? listPage() : page(a.name) });
    }
    if (!['GET', 'HEAD'].includes(method)) {
      const body = (() => { try { return q.postDataJSON() || {}; } catch (_) { return {}; } })();
      entry.writes.push({ method, path: p });
      if (method === 'PUT' && p === '/wizard/thread-seen') return json({ ok: true, state: body });
      if (/ui-preferences/.test(p)) return json({});
      if (method === 'POST' && p === '/wizard/files/upload') return json({ file: { id: 'qa-up-' + entry.writes.length, filename: 'voice.webm', mime: 'audio/webm', bytes: 10 } });
      if (method === 'POST' && /\/(transcribe|transcriptions|stt)\b/.test(p)) return json({ text: entry.said || SAID, transcript: entry.said || SAID, ms: 120 });
      if (method === 'POST' && (p === '/wizard/v1/route' || p === PREFIX + 'api/route')) { entry.routes.push(body); return json({ cmd: { route: 'agent', summary: body.text }, ms: 50 }); }
      if (method === 'POST' && p === '/wizard/hermes/api/sessions') { entry.created.push({ ...body, agent: u.searchParams.get('agent') || '' }); return json({ session: { id: body.id } }); }
      if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
        entry.runs.push(body);
        const sid = body.session_id || body.sessionId || entry.created.at(-1)?.id;
        // The box's answer, already finished: the reply waits unread (its run key releases the shell's own hold).
        const said = String(entry.said || SAID), at = Date.now() + 1000;
        const list = u.searchParams.get('agent') ? (entry.routed[u.searchParams.get('agent')] ||= []) : entry.rows;
        if (sid && !list.some(s => s.id === sid)) list.unshift(row(sid, said.slice(0, 50), at, 'Done: ' + said.toLowerCase() + '.',
          { wizard_last_run_idempotency_key: q.headers()['idempotency-key'] || '', wizard_last_run_status: 'completed', wizard_last_user_at: iso(at - 1000), wizard_last_assistant_at: iso(at),
            latest_message: { role: 'assistant', content: 'Done: ' + said.toLowerCase() + '.', timestamp: iso(at) } }));
        return json({ run_id: 'run-qa-' + entry.runs.length });
      }
      return json({});
    }
    if (p === PREFIX + 'installed-apps.json') return json({ apps: [] });
    if (/\/v1\/setup$/.test(p)) return json({ first_run: false });
    if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps', transcribe: '/wizard/v1/transcribe', route: '/wizard/v1/route' } });
    if (p === '/wizard/v1/apps') return json({ apps: APPS });
    if (p.includes('/store-data/')) return json({ results: [], installed: [], wam: [], shell: [], complete: true });
    if (p === '/wizard/v1/agent-inbox') return json({ records: [], check: null });
    if (p === '/wizard/v1/ui-preferences') return json({ migrations: { 'launcher-seed-v1': '2026-11-01T00:00:00Z' } });
    if (p === '/wizard/v1/agents') return json({ agents: AGENTS });
    if (p === '/wizard/hermes/api/sessions') return json({ object: 'list', data: u.searchParams.get('agent') ? (entry.routed[u.searchParams.get('agent')] || []) : entry.rows, has_more: false });
    if (p.startsWith(PREFIX)) {
      const rel = decodeURIComponent(p.slice(PREFIX.length)) || 'index.html', f = path.resolve(web, rel);
      if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) {
        let body = fs.readFileSync(f);
        // The browser owner boundary on (a box that ran `wam browser-boundary on`): the shell page carries a token, so
        // app frames are sandboxed and the shell can't read them.
        if (boundary && rel === 'index.html') body = String(body).replace('<meta name="wizard-shell-token" content="off">', '<meta name="wizard-shell-token" content="' + 'a'.repeat(64) + '">');
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body });
      }
      return r.fulfill({ status: 404, body: '' });
    }
    return json(ownerRead(p));
  });
  return ctx;
}
// A floating panel with text must be fully opaque: its own background colour has no alpha below 1, or it has an
// opaque colour under a gradient (the raised tint over the base).
const opaque = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const cs = getComputedStyle(e), c = cs.backgroundColor;
  const alpha = v => { const m = /\/\s*([\d.]+)\s*\)|rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(v); return m ? +(m[1] ?? m[2]) : v === 'transparent' ? 0 : 1; };
  return { bg: c, image: cs.backgroundImage.slice(0, 80), ok: alpha(c) >= 0.999 }; }, sel);
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
async function shellPage(ctx) {
  const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${ORIGIN}${PREFIX}index.html?phone`);
  await p.waitForFunction(() => window.__wos && window.WizConfig?.endpoint('apps') && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await nap(1500);
  return { p, errors };
}
async function openApp(p, app) {
  await p.evaluate(id => __wos.openApp(WizCore.apps('mobile').APP[id]), app.id);
  await p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), app.url, { timeout: 15000 });
  await nap(1500);
}
// Tap the orb, about 1.6 s of the fake microphone, tap again to send.
async function orbTake(p, entry) {
  const n = entry ? entry.created.length + entry.routes.length : 0;
  await p.locator('#orbWrap').tap();
  await nap(2200);
  await p.locator('#orbWrap').tap();
  if (entry) await waitFor(() => entry.created.length + entry.routes.length > n, 12000);
  await nap(1500);
}
async function baseline(b) {
  for (const skin of (process.env.QA_SKINS || 'nebula').split(',')) {
    const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
    const ctx = await context(b, { skin, entry });
    const { p, errors } = await shellPage(ctx);
    await openApp(p, CAL); await shot(p, `baseline-${skin}-app`);
    const head = await p.evaluate(() => [...document.querySelectorAll('.win.app-frame > .wbar [data-wact], .win.app-frame > .wbar [data-tool]')].map(b => b.dataset.wact || b.dataset.tool));
    await orbTake(p, entry); await shot(p, `baseline-${skin}-after-tap`);
    console.log(JSON.stringify({ skin, headerButtons: head, routes: entry.routes.map(r => ({ accept_dump: r.accept_dump, text: r.text })), created: entry.created.map(c => c.id), tags: Object.keys(await tags(p)).length, runs: entry.runs.length, errors }, null, 1));
    await ctx.close();
  }
}
const tags = p => p.evaluate(() => JSON.parse(localStorage.getItem('wos.app-chats.v1') || '{}'));
const rect = (p, sel) => p.evaluate(sel => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; }, sel);
// A finger: down at (x, y), moves by (dx, dy) in steps, up (CDP touch, as a phone).
async function drag(p, x, y, dx, dy, { hold = 0, steps = 8 } = {}) {
  const c = await p.context().newCDPSession(p);
  const pt = (X, Y) => [{ x: X, y: Y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x, y) });
  if (hold) await nap(hold);
  for (let i = 1; i <= steps; i++) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x + dx * i / steps, y + dy * i / steps) }); await nap(16); }
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await c.detach();
}
// Issue 2372, also as QA_STAGE=search (no assertions, for a parent build's picture): Search with its own bar along the
// bottom, opened from its home-screen icon.
async function searchBar(b, skin, extra, r, strict, boundary = false) {
  // 7. Search with its own bar along the bottom (issue 2372): the app keeps the whole screen, the orb floats above the
  // bar, and every part of the bar (the field and its Go button) still takes a tap.
  const ctx3 = await context(b, { skin, entry: { writes: [], routes: [], created: [], runs: [], rows: [], routed: {} }, extra, boundary });
  const s3 = await ctx3.newPage(), errs3 = []; s3.on('pageerror', e => {
    // Playwright's own serviceWorkers: 'block' script reads navigator.serviceWorker in every frame, which a sandboxed
    // frame refuses (the same on origin/main): not the page's error.
    if (boundary && /Failed to read the 'serviceWorker' property/.test(String(e))) return;
    errs3.push(String(e));
  });
  await s3.goto(`${ORIGIN}${PREFIX}index.html?app-session=${SEARCH.id}`, { waitUntil: 'commit' });
  await s3.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
  await s3.waitForSelector('#singleApp > .wapp-orb', { timeout: 15000 });
  await nap(2500);
  // The app's own bar, read from inside its frame (also a sandboxed one, which the shell page itself can't read).
  const inApp = await s3.frames().find(fr => fr.url().includes(SEARCH.url)).evaluate(() => ['bar', 'q', 'go'].map(id => { const c = document.getElementById(id).getBoundingClientRect(); return { id, left: c.left, top: c.top, right: c.right, bottom: c.bottom }; }));
  const hitsIn = await s3.frames().find(fr => fr.url().includes(SEARCH.url)).evaluate(pts => pts.map(([id, x, y]) => ({ id, own: document.elementFromPoint(x, y)?.id })),
    inApp.filter(c => c.id !== 'bar').flatMap(c => [[c.id, (c.left + c.right) / 2, (c.top + c.bottom) / 2], [c.id, c.right - 4, (c.top + c.bottom) / 2]]));
  r.search = await s3.evaluate(([inApp, hitsIn]) => {
    const f = document.querySelector('#singleApp > iframe'), fr = f.getBoundingClientRect(), o = document.querySelector('#singleApp > .wapp-orb').getBoundingClientRect();
    const bar = inApp.find(c => c.id === 'bar');
    // Every control in the bar: what a finger on its centre and on its right end lands on in the page.
    const hits = inApp.filter(c => c.id !== 'bar').flatMap(c => [[c.id, (c.left + c.right) / 2, (c.top + c.bottom) / 2], [c.id, c.right - 4, (c.top + c.bottom) / 2]])
      .map(([id, x, y], i) => ({ id, top: document.elementFromPoint(fr.left + x, fr.top + y) === f, own: hitsIn[i].own }));
    return { sandboxed: f.hasAttribute('sandbox'), frameBottom: Math.round(fr.bottom), h: innerHeight, orbBottom: Math.round(o.bottom), barTop: Math.round(fr.top + bar.top), hits };
  }, [inApp, hitsIn]);
  await shot(s3, `${skin}-10-search${boundary ? '-boundary' : ''}`);
  if (strict) assert.equal(r.search.sandboxed, boundary, `${skin}: the app frame is sandboxed only with the boundary on`);
  if (strict) assert.ok(r.search.frameBottom >= r.search.h - 1, `${skin}: Search runs the full height ${JSON.stringify(r.search)}`);
  if (strict) assert.ok(r.search.orbBottom <= r.search.barTop, `${skin}: the orb floats above Search's own bar ${JSON.stringify(r.search)}`);
  if (strict) assert.ok(r.search.hits.every(h => h.top && h.own === h.id), `${skin}: every control in Search's bar takes a tap ${JSON.stringify(r.search.hits)}`);
  if (strict) assert.deepEqual(errs3, [], `${skin}: Search, no page errors`);
  r.search.errors = errs3;
  await ctx3.close();
  return r.search;
}
// Issue 2372: a page that scrolls, with a small switch at the right of every row. Scrolled to its end, the last switch
// would sit under the orb: the orb steps aside and the switch takes a real tap; scrolled back up, the orb is there again.
async function listEnd(b, skin, extra, r, strict, boundary = false) {
  const ctx = await context(b, { skin, entry: { writes: [], routes: [], created: [], runs: [], rows: [], routed: {} }, extra, boundary });
  const q = await ctx.newPage(), errs = [];
  q.on('pageerror', e => { if (!(boundary && /Failed to read the 'serviceWorker' property/.test(String(e)))) errs.push(String(e)); });
  await q.goto(`${ORIGIN}${PREFIX}index.html?app-session=${LIST.id}`, { waitUntil: 'commit' });
  await q.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
  await q.waitForSelector('#singleApp > .wapp-orb', { timeout: 15000 });
  await nap(2000);
  const app = () => q.frames().find(fr => fr.url().includes(LIST.url));
  const orb = () => q.evaluate(() => { const o = document.querySelector('#singleApp > .wapp-orb'), b = o.getBoundingClientRect(), cs = getComputedStyle(o);
    return { aside: o.classList.contains('aside'), shown: +cs.opacity > .5 && cs.pointerEvents !== 'none', x: Math.round(b.left), y: Math.round(b.top), bottom: Math.round(b.bottom) }; });
  await app().evaluate(() => scrollTo(0, document.scrollingElement.scrollHeight)); await nap(900);
  const last = await app().evaluate(() => { const e = document.getElementById('sw29').getBoundingClientRect(); return { x: (e.left + e.right) / 2, y: (e.top + e.bottom) / 2 }; });
  const fr = await q.evaluate(() => { const b = document.querySelector('#singleApp > iframe').getBoundingClientRect(); return { x: b.left, y: b.top }; });
  r.listEnd = { orb: await orb(), last: { x: Math.round(fr.x + last.x), y: Math.round(fr.y + last.y) } };
  await q.touchscreen.tap(fr.x + last.x, fr.y + last.y); await nap(700);
  r.listEnd.lastToggled = await app().evaluate(() => document.getElementById('sw29').getAttribute('aria-checked'));
  r.listEnd.recording = await q.evaluate(() => document.querySelector('#singleApp > .wapp-orb')?.dataset.state || '');
  await shot(q, `${skin}-11-list-end${boundary ? '-boundary' : ''}`);
  await app().evaluate(() => scrollBy(0, -300)); await nap(900);
  r.listEnd.scrolledBack = await orb();
  if (strict) {
    assert.ok(r.listEnd.orb.aside && !r.listEnd.orb.shown, `${skin}: at the end of the list the orb steps aside ${JSON.stringify(r.listEnd)}`);
    assert.equal(r.listEnd.lastToggled, 'true', `${skin}: the last row's switch takes the tap ${JSON.stringify(r.listEnd)}`);
    assert.equal(r.listEnd.recording, 'idle', `${skin}: the tap never reached the orb`);
    assert.ok(!r.listEnd.scrolledBack.aside && r.listEnd.scrolledBack.shown, `${skin}: scrolled back up, the orb is there again ${JSON.stringify(r.listEnd)}`);
    assert.deepEqual(errs, [], `${skin}: settings list, no page errors`);
  }
  r.listEnd.errors = errs;
  await ctx.close();
  return r.listEnd;
}
async function full(b) {
  const report = {};
  for (const skin of (process.env.QA_SKINS || 'nebula,grove').split(',')) {
    const r = report[skin] = {};
    const entry = { writes: [], routes: [], created: [], runs: [], rows: BASE.slice(), routed: {} };
    // Every app wears the one app header (wizard-os#1205, on for everyone), whose rightmost slot this button takes.
    const extra = [];
    const ctx = await context(b, { skin, entry, extra });
    const { p, errors } = await shellPage(ctx);
    // 7. First open of an app: the one-line tip for the swipe, once.
    await openApp(p, CAL);
    r.tip = await p.evaluate(() => document.querySelector('.wapp-chats-tip')?.textContent || '');
    assert.match(r.tip, /Swipe in from the right edge for Calendar/, `${skin}: first open shows the swipe tip`);
    r.tipLook = await opaque(p, '.wapp-chats-tip');
    assert.ok(r.tipLook?.ok, `${skin}: the tip is opaque ${JSON.stringify(r.tipLook)}`);
    await shot(p, `${skin}-1-calendar-tip`);
    // 4. The chats button in the header's rightmost slot, a 44 px target; the right edge strip.
    const bar = await rect(p, '.win.app-frame > .wbar'), btn = await rect(p, '.win.app-frame > .wbar > [data-wact="appchats"]');
    assert.ok(btn && btn.w >= 44 && btn.h >= 44, `${skin}: chats button is a 44 px target ${JSON.stringify(btn)}`);
    r.buttonRightGap = bar.right - btn.right;
    const lastVisible = await p.evaluate(() => [...document.querySelector('.win.app-frame > .wbar').children].filter(e => e.getClientRects().length && getComputedStyle(e).display !== 'none').at(-1)?.dataset.wact);
    r.lastVisible = lastVisible;
    assert.equal(lastVisible, 'appchats', `${skin}: under the one app header the chats button is the rightmost one`);
    // 1. A tap on the orb in Calendar: a new chat for Calendar, never offered as a background task.
    await p.locator('#orbWrap').tap(); await nap(900);
    r.listening = await p.evaluate(() => document.getElementById('voiceDestination')?.textContent || '');
    assert.match(r.listening, /To Calendar/, `${skin}: while recording the orb says it goes to Calendar (${r.listening})`);
    await nap(1400); await p.locator('#orbWrap').tap();
    await waitFor(() => entry.created.length >= 1, 12000);
    assert.equal(entry.routes.filter(x => x.accept_dump).length, 0, `${skin}: an app's take is never offered as a background task`);
    assert.equal(entry.created.length, 1, `${skin}: one new chat`);
    const calSid = entry.created[0].id; r.calSid = calSid;
    assert.equal((await tags(p))[calSid]?.app, CAL.id, `${skin}: the new chat is Calendar's`);
    r.runInstructions = String(entry.runs[0]?.instructions || '').slice(0, 160);
    await p.evaluate(() => window.WizLive.refresh()); await nap(1500);
    // 5. A reply waiting: the badge on the chats button.
    r.badge = await p.evaluate(() => { const b = document.querySelector('.win.app-frame [data-wact="appchats"] .wapp-chats-badge'); return b && !b.hidden ? b.textContent : ''; });
    r.unread = await p.evaluate(id => window.WosAppChats.unread(id).map(s => s.id), CAL.id);
    await shot(p, `${skin}-2-calendar-badge`);
    // 4. The right-edge swipe opens the AI chats list itself over Calendar; it holds Calendar's chat only.
    await drag(p, +(process.env.QA_WIDTH || 390) - 2, 420, -160, 4);
    await nap(700);
    r.list = await p.evaluate(() => { const el = document.querySelector('.win.app-frame .hosted-thread.app-chats-list'); if (!el) return null; const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return { rows: [...el.querySelectorAll('[data-chopen]')].map(b => b.dataset.chopen), bg: cs.backgroundColor, x: Math.round(r.left), w: Math.round(r.width) }; });
    assert.ok(r.list, `${skin}: the right-edge swipe opens the AI chats list over the app`);
    assert.deepEqual(r.list.rows, [calSid], `${skin}: Calendar's chats list only Calendar's chat`);
    assert.ok(!/rgba\([^)]*, 0(\.\d+)?\)/.test(r.list.bg) && r.list.bg !== 'transparent', `${skin}: the list is opaque (${r.list.bg})`);
    assert.equal(r.list.x, 0, `${skin}: the list covers the app`);
    await shot(p, `${skin}-3-calendar-panel`);
    // Swipe back closes it.
    await drag(p, 60, 500, 220, 6); await nap(600);
    assert.equal(await p.evaluate(() => !!document.querySelector('.hosted-thread')), false, `${skin}: a swipe back closes the list`);
    // The header button opens it too (straight to the reply when one is waiting, with the list under it); X closes; Back steps to the list, then closes.
    if (r.unread.length) {
      await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(1200);
      r.badgeTap = await p.evaluate(sid => ({ hosted: !!document.querySelector('.hosted-thread'), thread: Object.values(window.__wos?.windows?.() || {}).length, text: document.querySelector('.hosted-thread')?.innerText.slice(0, 200) || '' }), calSid);
      assert.ok(r.badgeTap.hosted, `${skin}: a tap on the badged button opens the reply over the app`);
      await shot(p, `${skin}-4-calendar-reply`);
      await p.evaluate(() => window.__wosNativeBack?.() ?? history.back()); await nap(800);
      assert.ok(await p.evaluate(() => !!document.querySelector('.hosted-thread.app-chats-list')), `${skin}: Back from the reply lands on Calendar's list, not the app yet`);
      await p.evaluate(() => window.__wosNativeBack?.() ?? history.back()); await nap(800);
      assert.equal(await p.evaluate(() => !!document.querySelector('.hosted-thread')), false, `${skin}: Back again leaves the list, back in Calendar`);
    }
    await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(700);
    assert.ok(await p.evaluate(() => !!document.querySelector('.hosted-thread.app-chats-list')), `${skin}: the header button opens the list`);
    await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(500);
    assert.equal(await p.evaluate(() => !!document.querySelector('.hosted-thread')), false, `${skin}: the button again closes it`);
    await p.locator('.win.app-frame [data-wact="appchats"]').first().tap(); await nap(600);
    await p.evaluate(() => window.__wosNativeBack?.()); await nap(600);
    assert.equal(await p.evaluate(() => !!document.querySelector('.hosted-thread')), false, `${skin}: Back closes the list`);
    // 2. A long press routes elsewhere: slide onto AI chats, let go, talk, tap to send. Not Calendar's.
    const routeTake = async (target, said, shotName) => {
      const orb = await rect(p, '#orbWrap'), ox = orb.x + orb.w / 2, oy = orb.y + orb.h / 2;
      const c = await p.context().newCDPSession(p), pt = (X, Y) => [{ x: X, y: Y, id: 2, radiusX: 4, radiusY: 4, force: 1 }];
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(ox, oy) }); await nap(650);
      const offered = await p.evaluate(() => [...document.querySelectorAll('.wapp-route [data-route]')].map(b => b.textContent));
      const t = await p.evaluate(id => { const b = document.querySelector(`.wapp-route [data-route="${id}"]`)?.getBoundingClientRect(); return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null; }, target);
      assert.ok(t, `${skin}: the long press offers ${target} (${offered})`);
      for (let i = 1; i <= 8; i++) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(ox + (t.x - ox) * i / 8, oy + (t.y - oy) * i / 8) }); await nap(20); }
      if (shotName) await shot(p, shotName);
      const look = await opaque(p, '.wapp-route');
      assert.ok(look?.ok, `${skin}: the long-press sheet is opaque ${JSON.stringify(look)}`);
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await c.detach();
      await nap(900);
      const listening = await p.evaluate(() => document.getElementById('voiceDestination')?.textContent || '');
      entry.said = said; const n = entry.created.length;
      await nap(1400); await p.locator('#orbWrap').tap(); await waitFor(() => entry.created.length > n, 12000); await nap(2500); // the orb is idle again
      assert.equal(entry.created.length, n + 1, `${skin}: the ${target} take made a new chat (${listening})`);
      return { offered, listening, made: entry.created[n] };
    };
    const ai = await routeTake('ai-chats', 'Remind me to buy milk tomorrow', `${skin}-5-long-press-targets`);
    r.targets = ai.offered; r.routedListening = ai.listening;
    assert.deepEqual(r.targets, ['AI chats', 'Host ops', 'Box', 'Locked'], `${skin}: AI chats first, then the other agents`);
    assert.match(r.routedListening, /Talking to/, `${skin}: after the pick it records for AI chats (${r.routedListening})`);
    const aiSid = ai.made.id; r.aiSid = aiSid;
    assert.equal(ai.made.agent, '', `${skin}: AI chats is the main agent`);
    assert.equal((await tags(p))[aiSid], undefined, `${skin}: the routed chat is not Calendar's`);
    // The same pick for a host-profile, container and restricted agent: each take is that agent's own new chat.
    r.routedAgents = {};
    for (const [id, label] of [['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']]) {
      const got = await routeTake('agent:' + id, `Ask ${label} about the dentist`);
      r.routedAgents[id] = { listening: got.listening, agent: got.made.agent, tagged: !!(await tags(p))[got.made.id] };
      assert.match(got.listening, new RegExp(`Talking to ${label}`), `${skin}: ${id}: records for ${label}`);
      assert.equal(got.made.agent, id, `${skin}: ${id}: the new chat is that agent's`);
      assert.equal(r.routedAgents[id].tagged, false, `${skin}: ${id}: not Calendar's chat`);
    }
    // After sending, the orb is back on the open app.
    await p.locator('#orbWrap').tap(); await nap(700);
    r.backToApp = await p.evaluate(() => document.getElementById('voiceDestination')?.textContent || '');
    assert.match(r.backToApp, /To Calendar/, `${skin}: the next tap goes to Calendar again`);
    await p.locator('#arcCancel').tap(); await nap(800);
    assert.equal(entry.created.length, 5, `${skin}: Cancel sent nothing`);
    await p.evaluate(() => window.WizLive.refresh()); await nap(1200);
    // 3. A second app, Notes: its own chat, not in Calendar's list.
    entry.said = 'Make a shopping list note';
    await openApp(p, NOTES);
    const before = entry.created.length;
    await orbTake(p, entry);
    const notesSid = entry.created[before]?.id; r.notesSid = notesSid;
    assert.ok(notesSid && (await tags(p))[notesSid]?.app === NOTES.id, `${skin}: Notes' take is Notes' chat`);
    await p.evaluate(() => window.WizLive.refresh()); await nap(1200);
    r.notesList = await p.evaluate(id => window.WosAppChats.sessions(id).map(s => s.id), NOTES.id);
    r.calList = await p.evaluate(id => window.WosAppChats.sessions(id).map(s => s.id), CAL.id);
    assert.ok(r.notesList.includes(notesSid) && !r.calList.includes(notesSid), `${skin}: each app lists its own chats`);
    await p.locator('.win.app-frame:not(.leaving) [data-wact="appchats"]').last().tap(); await nap(700);
    await shot(p, `${skin}-6-notes-panel`);
    await p.locator('.win.app-frame:not(.leaving) [data-wact="appchats"]').last().tap(); await nap(400);
    // 3. AI chats' Inbox still lists every chat, Calendar's included.
    await p.evaluate(() => __wos.openApp(WizCore.apps('mobile').APP.wizard)); await nap(2000);
    r.aiChats = await p.evaluate(ids => ids.map(id => !!document.querySelector(`[data-chopen="${id}"]`)), [calSid, notesSid, aiSid]);
    await shot(p, `${skin}-7-ai-chats`);
    assert.deepEqual(r.aiChats, [true, true, true], `${skin}: AI chats lists Calendar's, Notes' and the routed chat`);
    assert.deepEqual(errors, [], `${skin}: no page errors`);
    await ctx.close();
    // 6. Calendar opened from its own home-screen icon: the orb bottom right, clear of the app's own button.
    const e2 = { writes: [], routes: [], created: [], runs: [], rows: entry.rows.slice(), routed: {} };
    const ctx2 = await context(b, { skin, entry: e2, extra });
    await ctx2.addInitScript(ids => { if (window === top) localStorage.setItem('wos.tweaks.expect', JSON.stringify(ids)); }, extra);
    // Android's floating orb is on and reports itself visible (issue 2371): inside a WizardOS window the app's own orb
    // still shows; the floating one is the one that hides (the activity reports itself in front).
    await ctx2.addInitScript(() => { if (window === top) window.WosDeviceOrb = { ready: true, get state() { return { on: true, permitted: true, visible: true }; }, refresh() {}, toggle() {} }; });
    const q = await ctx2.newPage(), errs = []; q.on('pageerror', e => errs.push(String(e)));
    await q.goto(`${ORIGIN}${PREFIX}index.html?app-session=${CAL.id}`, { waitUntil: 'commit' });
    await q.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
    await q.waitForSelector('#singleApp > .wapp-orb', { timeout: 15000 });
    await nap(2500);
    // Issue 2372: no strip (the app keeps the whole screen), the shell's own orb, lifted clear of the app's own button.
    const standalone = () => q.evaluate(() => {
      const ob = document.querySelector('#singleApp > .wapp-orb'), o = ob.getBoundingClientRect(), f = document.querySelector('#singleApp > iframe'), fr = f.getBoundingClientRect();
      const pb = f.contentDocument?.getElementById('primary')?.getBoundingClientRect(), edge = document.querySelector('#singleApp > .wapp-chats-edge')?.getBoundingClientRect();
      const gl = ob.querySelector('canvas.wapp-orb-gl'), pic = ob.querySelector('img.wapp-orb-pic'), shown = e => !!e && !e.hidden && getComputedStyle(e).display !== 'none';
      return { orb: { x: Math.round(o.left), y: Math.round(o.top), w: Math.round(o.width), right: Math.round(innerWidth - o.right), bottom: Math.round(innerHeight - o.bottom) },
        frameBottom: Math.round(fr.bottom), frameH: Math.round(fr.height), edgeBottom: edge ? Math.round(edge.bottom) : null,
        primary: pb ? { x: Math.round(fr.left + pb.left), y: Math.round(fr.top + pb.top), right: Math.round(fr.left + pb.right), bottom: Math.round(fr.top + pb.bottom) } : null, w: innerWidth, h: innerHeight,
        look: { webgl: shown(gl) && window.Orb?.webgl === true, picture: shown(pic) && pic.complete && pic.naturalWidth > 0, sphere: !ob.querySelector(':scope > i') },
        inset: f.contentDocument?.documentElement.style.getPropertyValue('--wos-orb-inset') || '' };
    });
    r.standalone = await standalone();
    const s2 = r.standalone, P = s2.primary;
    assert.ok(s2.frameBottom >= s2.h - 1, `${skin}: the app runs the full height of the screen, no strip under it ${JSON.stringify(s2)}`);
    assert.ok(s2.orb.right <= 24 && s2.orb.w <= 56, `${skin}: standalone orb sits at the right, compact ${JSON.stringify(s2.orb)}`);
    const orbBottom = s2.h - s2.orb.bottom;
    assert.ok(P && (P.bottom <= s2.orb.y || P.right <= s2.orb.x || orbBottom <= P.y), `${skin}: the orb doesn't cover the app's own button ${JSON.stringify(s2)}`);
    assert.ok(s2.look.sphere && (s2.look.webgl || s2.look.picture), `${skin}: the orb is the shell's own orb ${JSON.stringify(s2.look)}`);
    assert.ok(s2.edgeBottom !== null && s2.edgeBottom >= s2.h - 1, `${skin}: the right-edge swipe runs to the bottom ${JSON.stringify(s2)}`);
    assert.ok(parseInt(s2.inset, 10) >= s2.h - s2.orb.y - 1, `${skin}: the app reads the orb's inset ${JSON.stringify(s2.inset)}`);
    await shot(q, `${skin}-8-standalone`);
    // Without a button of its own there, the orb rests at the bottom right.
    await q.evaluate(() => document.querySelector('#singleApp > iframe').contentDocument.getElementById('primary').remove());
    await nap(1200);
    r.standaloneNoButton = (await standalone()).orb;
    assert.ok(r.standaloneNoButton.bottom <= 24 && r.standaloneNoButton.right <= 24, `${skin}: with nothing under it the orb rests bottom right ${JSON.stringify(r.standaloneNoButton)}`);
    // A swipe in from the right edge near the bottom of the screen opens the app's chats, as the AI chats list itself.
    await drag(q, s2.w - 5, s2.h - 30, -140, 0);
    await nap(600);
    r.standaloneEdgeSwipe = await q.evaluate(() => !!document.querySelector('#singleApp > .hosted-thread.app-chats-list'));
    assert.ok(r.standaloneEdgeSwipe, `${skin}: a swipe in from the right edge at the bottom opens the app's chats`);
    await q.locator('#singleApp [data-wact="appchats"]').first().tap(); await nap(600);
    await q.locator('#singleApp > .wapp-orb').tap(); await nap(1800);
    r.standaloneState = await q.evaluate(() => document.querySelector('#singleApp > .wapp-orb')?.dataset.state);
    await q.locator('#singleApp > .wapp-orb').tap(); await waitFor(() => e2.created.length > 0, 12000); await nap(1500);
    r.standaloneCreated = e2.created.map(x => x.id);
    assert.equal(e2.created.length, 1, `${skin}: the standalone orb's take made a new chat (${r.standaloneState})`);
    assert.equal((await tags(q))[e2.created[0].id]?.app, CAL.id, `${skin}: it is Calendar's chat`);
    r.standaloneThread = await q.evaluate(() => !!document.querySelector('#singleApp .hosted-thread'));
    await shot(q, `${skin}-9-standalone-sent`);
    // Issue 2371: in the home-screen window the header's chats button and the right-edge swipe open Calendar's chats.
    await q.touchscreen.tap(22, 27); await nap(800); // the thread's back arrow, top left: back to the app
    assert.equal(await q.evaluate(() => !!document.querySelector('#singleApp .hosted-thread')), false, `${skin}: back closes the new chat`);
    await q.evaluate(() => window.WizLive?.refresh?.()); await nap(1500);
    r.standaloneBadge = await q.evaluate(() => { const b = document.querySelector('#singleApp [data-wact="appchats"] .wapp-chats-badge'); return b && !b.hidden ? b.textContent : ''; });
    await q.locator('#singleApp [data-wact="appchats"]').first().tap(); await nap(1200);
    // A reply not read yet: the button opens it straight away (as in a window), with the list under it; the thread's
    // own back arrow leaves the thread but keeps the list over the app (wizard-ux issue 2584), so it shows at once.
    r.standaloneUnreadOpened = await q.evaluate(() => { const t = document.querySelector('#singleApp .hosted-thread'); return t ? (t.dataset.draftFor || 'thread') : ''; });
    assert.equal(r.standaloneBadge, '1', `${skin}: standalone, the chats button shows the reply waiting`);
    assert.match(r.standaloneUnreadOpened, new RegExp(e2.created[0].id), `${skin}: standalone, the button opens that reply straight away`);
    if (r.standaloneUnreadOpened) { await q.touchscreen.tap(22, 27); await nap(900); }
    r.standaloneButton = await q.evaluate(() => { const el = document.querySelector('#singleApp .hosted-thread.app-chats-list'); return el ? { rows: [...el.querySelectorAll('[data-chopen]')].map(b => b.dataset.chopen) } : null; });
    assert.ok(r.standaloneButton, `${skin}: standalone, Back from the reply leaves Calendar's list over the app ${JSON.stringify(r.standaloneButton)}`);
    assert.ok(r.standaloneButton.rows.includes(e2.created[0].id), `${skin}: standalone, the list has the chat just made ${JSON.stringify(r)}`);
    await shot(q, `${skin}-10-standalone-chats`);
    await q.locator('#singleApp [data-wact="appchats"]').first().tap(); await nap(500);
    await drag(q, +(process.env.QA_WIDTH || 390) - 2, 420, -160, 4); await nap(800);
    r.standaloneSwipe = await q.evaluate(() => !!document.querySelector('#singleApp .hosted-thread.app-chats-list'));
    assert.ok(r.standaloneSwipe, `${skin}: standalone, the right-edge swipe opens Calendar's chats`);
    await q.locator('#singleApp [data-wact="appchats"]').first().tap(); await nap(300);
    assert.deepEqual(errs, [], `${skin}: standalone, no page errors`);
    await ctx2.close();
    await searchBar(b, skin, extra, r, true);
    r.searchPlain = r.search;
    // The same with the browser owner boundary on: the app itself tells the shell where its bar is.
    await searchBar(b, skin, extra, r, true, true);
    r.searchBoundary = r.search;
    await listEnd(b, skin, extra, r, true);
    r.listPlain = r.listEnd;
    await listEnd(b, skin, extra, r, true, true);
  }
  console.log(JSON.stringify(report, null, 1));
  console.log('ok: orb in every app (issue 2273)');
}
// tests/qa-app-orb-recording-bar.cjs reuses the made-up box and apps.
module.exports = { context, CAL, NOTES, SEARCH, ORIGIN, PREFIX, BASE, nap, waitFor, tags, shellPage, openApp, row, iso, now };
if (require.main === module) (async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    if (STAGE === 'baseline') return await baseline(b);
    if (STAGE === 'search') { for (const skin of (process.env.QA_SKINS || 'nebula').split(',')) for (const boundary of [false, true]) { console.log(JSON.stringify(await searchBar(b, skin, [], {}, false, boundary))); console.log(JSON.stringify(await listEnd(b, skin, [], {}, false, boundary))); } return; }
    await full(b);
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
