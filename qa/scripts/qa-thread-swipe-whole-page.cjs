// QA (wizard-ux issue 2522): on the phone app, a back swipe in an open chat moves the whole chat as one page: its top
// bar, its messages and its message box follow the finger together, and none of them leaves the screen mid-gesture.
// James, 7 Dec 2026: "swiping back from an open chat makes the chat's top bar and bottom bar disappear".
// Runs the real phone shell as the Android app does (WizardOS-DocScroll: the page itself scrolls and the bars are
// pinned), with the shell served from QA_WEB_DIR/web and every /wizard/* read answered here (no box, no writes out).
// Usage: [QA_WEB_DIR=<tree>] node qa/scripts/qa-thread-swipe-whole-page.cjs   (a tree of main before the fix fails the bar checks)
// QA_KINDS=main,claude,host,container,restricted (the default) picks the threads. QA_DOC=0 runs a plain browser tab (no document scroll) for the same checks; QA_SHOTS=<dir> saves mid-swipe shots.
const { chromium } = require('../../tools/qa-playwright.cjs');
const fs = require('fs'), path = require('path');
const WEB = path.resolve(process.env.QA_WEB_DIR || path.join(__dirname, '..', '..'), 'web');
const SHOTS = process.env.QA_SHOTS || '', DOC = process.env.QA_DOC !== '0';
const { ownerRead } = require('../../tools/qa-desktop-frame-fixture.cjs');
const ORIGIN = 'http://wizard-2522.test';
const fails = [], ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 300))); if (!c) fails.push(m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now() / 1000;
const rows = (sid = 'qa_2522') => Array.from({ length: 40 }, (_, i) => ({ id: i + 1, session_id: sid, role: i % 2 ? 'assistant' : 'user', content: `Message ${i + 1}. ` + 'Some words to fill the line. '.repeat(i % 2 ? 6 : 1), timestamp: now - 4000 + i * 60 }));
const sess = { id: 'qa_2522', agent: 'hermes', runtime: 'hermes', source: 'wizard-mobile', title: 'QA whole page swipe', status: 'completed', archived: false, hidden: false, message_count: 40,
  started_at: now - 5000, last_active: now - 60, wizard_last_user_at: now - 120, wizard_last_assistant_at: now - 60, wizard_activity_at: now - 60, wizard_run_id: '',
  latest_message: { role: 'assistant', content: 'Message 40.', timestamp: now - 60 }, last_user_message: { role: 'user', content: 'Message 39.', timestamp: now - 120 } };
// Routed agents' threads too (agent parity: a Claude agent, a host profile, a container and a restricted agent): the
// gesture reads no agent field, and every one must move as one page.
const ROUTED = [['claude', 'Claude', 'claude'], ['host', 'Host ops', 'hermes'], ['container', 'Box', 'hermes'], ['restricted', 'Locked', 'hermes']];
const AGENTS = [{ id: 'hermes', label: 'Archimedes', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }]
  .concat(ROUTED.map(([id, label, harness]) => ({ id, label, harness, privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 20 } })));
const routedSess = Object.fromEntries(ROUTED.map(([id, label]) => ['qa_2522_' + id, { ...sess, id: 'qa_2522_' + id, agent: id, runtime: 'direct', title: 'QA ' + label + ' whole page swipe' }]));
const KINDS = (process.env.QA_KINDS || 'main,' + ROUTED.map(r => r[0]).join(',')).split(',');
const TYPES = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.md': 'text/markdown' };
async function route(r) {
  const q = r.request(), u = new URL(q.url()), m = q.method();
  const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (m === 'GET' && u.pathname.startsWith('/wizard-os-home/')) {
    const rel = decodeURIComponent(u.pathname.slice('/wizard-os-home/'.length)) || 'index.html', f = path.resolve(WEB, rel);
    if (f.startsWith(WEB + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    return r.fulfill({ status: 404, body: '' });
  }
  if (m !== 'GET' && m !== 'HEAD') {
    if (u.pathname === '/wizard/thread-seen') return json(200, { state: { initializedAt: Date.now(), threads: {} } });
    return json(200, { ok: true });
  }
  if (!u.pathname.startsWith('/wizard/')) return r.fulfill({ status: 404, body: '' });
  if (u.pathname === '/wizard/v1/agents') return json(200, { agents: AGENTS });
  if (u.pathname === '/wizard/hermes/api/sessions') {
    const agent = u.searchParams.get('agent') || '', first = (u.searchParams.get('offset') || '0') === '0';
    if (agent) return json(200, { data: first && routedSess['qa_2522_' + agent] ? [routedSess['qa_2522_' + agent]] : [], has_more: false });
    const p = ownerRead(u.pathname); p.data = first ? [sess].concat(p.data || []) : (p.data || []); return json(200, p);
  }
  const mm = u.pathname.match(/^\/wizard\/hermes\/api\/sessions\/(qa_2522(?:_[a-z]+)?)(\/messages)?$/);
  if (mm && (mm[1] === 'qa_2522' || routedSess[mm[1]])) { const d = rows(mm[1]); return json(200, mm[2] ? { object: 'list', data: d, pagination: { limit: 500, offset: 0, returned: d.length } } : { session: mm[1] === 'qa_2522' ? sess : routedSess[mm[1]] }); }
  if (u.pathname === '/wizard/v1/bootstrap') return json(200, { bootstrap: 1, settings: {}, capabilities: {}, endpoints: {} });
  return json(200, ownerRead(u.pathname));
}
// Where the chat's pieces are on screen (viewport px), for the open chat.
const look = p => p.evaluate(() => {
  const th = [...document.querySelectorAll('[data-part="thread"]')].find(n => n.getClientRects().length);
  if (!th) return null;
  const agent = th.classList.contains('agent');
  const box = sel => { const n = th.querySelector(sel); if (!n) return null; const r = n.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height) }; };
  const vis = [...th.querySelectorAll('.ch-msgs .msg')].map(n => n.getBoundingClientRect()).find(r => r.top > 80 && r.bottom < innerHeight - 120);
  return { doc: document.documentElement.classList.contains('wos-doc-scroll'), H: innerHeight, head: box('.ch-head'), compose: box('.ch-compose'), msg: vis ? { l: Math.round(vis.left), t: Math.round(vis.top) } : null, op: +getComputedStyle(th).opacity, agent };
});
(async () => {
  const b = await chromium.launch();
  const ua = 'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36' + (DOC ? ' WizardOS-DocScroll' : '');
  const ctx = await b.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block', userAgent: ua });
  await ctx.route('**/*', route);
  await ctx.addInitScript(() => { if (window !== top) return; try { localStorage.setItem('wos.tour.done', '1'); localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.rvCoached', 'true'); localStorage.setItem('wos.voiceTipSeen', 'true'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await p.goto(ORIGIN + '/wizard-os-home/?myskin=off', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__wos?.live?.session?.('qa_2522'), null, { timeout: 90000 }).catch(() => {});
  await sleep(1500);
  for (const kind of KINDS) {
    const sid = kind === 'main' ? 'qa_2522' : 'qa_2522_' + kind, K = kind + ': ';
    await p.waitForFunction(id => window.__wos?.live?.session?.(id), sid, { timeout: 30000 }).catch(() => {});
    await p.evaluate(id => window.__wos.openWizardThread(id), sid);
    await p.waitForFunction(() => [...document.querySelectorAll('[data-part="thread"]')].some(n => n.getClientRects().length && n.querySelectorAll('.ch-msgs .msg').length > 20), null, { timeout: 20000 }).catch(() => {});
    await sleep(1500);
    // Read a little way up the chat, as a person does: the chat's bottom edge is then below the screen.
    await p.evaluate(() => { (document.scrollingElement || document.documentElement).scrollBy(0, -700); [...document.querySelectorAll('[data-part="thread"] .ch-msgs')].find(n => n.getClientRects().length)?.scrollBy?.(0, -700); });
    await sleep(600);
    const rest = await look(p);
    console.log(K + 'at rest', JSON.stringify(rest));
    if (!rest || !rest.head || !rest.compose) { ok(false, K + 'the chat opened'); continue; }
    ok(kind === 'main' || rest.agent, K + 'it is the routed agent\'s thread', rest.agent);
    if (DOC && !rest.doc) { ok(false, K + 'the Android document-scrolled thread engaged'); continue; }
    // Hold a slow drag right from the middle of the screen, without letting go.
    const y = Math.round(rest.H / 2), x0 = 120;
    await touch('touchStart', x0, y);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', x0 + i * 10, y + 1); await sleep(16); }
    await sleep(250);
    const mid = await look(p);
    console.log(K + 'mid-swipe', JSON.stringify(mid));
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `mid-swipe-${kind}${DOC ? '' : '-tab'}.png`) }); }
    const dx = mid.msg && rest.msg ? mid.msg.l - rest.msg.l : null;
    ok(dx > 20, K + 'the messages follow the finger', { dx });
    ok(mid.head && mid.head.b > 0 && mid.head.t >= -2 && Math.abs(mid.head.t - rest.head.t) <= 2, K + 'the top bar stays at the top of the screen mid-swipe', { rest: rest.head, mid: mid.head });
    ok(mid.compose && mid.compose.t < mid.H && Math.abs(mid.compose.b - rest.compose.b) <= 2, K + 'the message box stays at the bottom of the screen mid-swipe', { rest: rest.compose, mid: mid.compose });
    ok(mid.head && dx !== null && Math.abs((mid.head.l - rest.head.l) - dx) <= 2, K + 'the top bar moves with the messages', { head: mid.head.l - rest.head.l, dx });
    ok(mid.compose && dx !== null && Math.abs((mid.compose.l - rest.compose.l) - dx) <= 2, K + 'the message box moves with the messages', { compose: mid.compose.l - rest.compose.l, dx });
    // A live update while the finger rests (a streamed reply, a reach change) waits for the release, so nothing moves.
    const painted = await p.evaluate(() => { let n = 0; const th = [...document.querySelectorAll('[data-part="thread"]')].find(x => x.getClientRects().length); const mo = new MutationObserver(() => { n++; }); mo.observe(th, { subtree: true, childList: true, attributes: true }); dispatchEvent(new Event('wizreachchange')); return new Promise(r => setTimeout(() => { mo.disconnect(); r(n); }, 400)); });
    const rep = await look(p);
    ok(rep && rep.head.l === mid.head.l && rep.compose.l === mid.compose.l && rep.msg && rep.msg.l === mid.msg.l && rep.head.t === mid.head.t && rep.compose.b === mid.compose.b, K + 'a live update mid-swipe leaves every piece where the finger put it', { painted, rep });
    // Let go short of Back: everything is back in place.
    await touch('touchMove', x0 + 30, y + 1); await sleep(30); await touch('touchEnd'); await sleep(700);
    const back = await look(p);
    ok(back && back.head.l === rest.head.l && back.compose.l === rest.compose.l && back.head.t === rest.head.t && back.compose.b === rest.compose.b && back.op === 1, K + 'a short drag puts the whole chat back', back);
    // A full swipe goes back to the list.
    await touch('touchStart', x0, y);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', x0 + i * 22, y + 1); await sleep(16); }
    const late = await look(p);
    ok(late && late.head && late.head.t >= -2 && late.compose && late.compose.t < late.H, K + 'a committing swipe keeps both bars on screen', late);
    await touch('touchEnd'); await sleep(900);
    const after = await p.evaluate(() => ({ thread: [...document.querySelectorAll('[data-part="thread"]')].some(n => n.getClientRects().length), list: !!document.querySelector('[data-chopen]'), url: location.pathname }));
    ok(!after.thread && after.list && after.url.includes('/wizard-os-home/'), K + 'a full swipe goes back to the Chats list, in Wizard', after);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `after-back-${kind}${DOC ? '' : '-tab'}.png`) });
  }
  ok(!errs.length, 'no page errors', errs.slice(0, 3));
  await b.close();
  console.log(fails.length ? `${fails.length} failed` : 'all passed'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
