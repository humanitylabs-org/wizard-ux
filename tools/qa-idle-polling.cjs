/* Idle polling census (wizard-ux issue 2332). Synthetic box only: an unroutable origin and in-memory answers;
 * nothing leaves the process and every write is answered locally.
 *   node tools/qa-idle-polling.cjs [outdir]
 * Env: QA_WEB=<web dir> (default: this checkout's web/, so an `git archive origin/main web` copy gives the baseline),
 *      QA_IDLE_S (visible idle seconds, default 120), QA_HIDDEN_S (hidden seconds, default 120), QA_EXPECT=broken.
 * Phone viewport 412x892 with a thread open. Measures:
 *   1. visible idle: requests, network bursts (requests >= 3 s apart start a new burst) and bursts per minute;
 *   2. a new reply and a new chat on the box while visible: how long until each shows;
 *   3. hidden (document.hidden + visibilitychange): shell requests and setInterval callbacks;
 *   4. visible again: the catch-up requests and whether a chat added while hidden is listed.
 * Prints PASS/FAIL lines and writes <outdir>/idle-polling.json. Exit 1 on a FAIL. */
'use strict';
const { chromium } = require('./qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path');
const fx = require('./qa-proof-fixture.cjs');
const OUT = path.resolve(process.argv[2] || path.join(process.env.TMPDIR || '/tmp', 'qa-idle-polling')); fs.mkdirSync(OUT, { recursive: true });
const WEB = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web'));
const IDLE = Number(process.env.QA_IDLE_S || 120) * 1000, HIDDEN = Number(process.env.QA_HIDDEN_S || 120) * 1000;
const BROKEN = process.env.QA_EXPECT === 'broken';
const ORIGIN = fx.ORIGIN;
let pass = 0, fail = 0;
const check = (name, ok, detail) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const NOW = Math.floor(Date.now() / 1000);

// The box: a mutable session list and one open thread.
const box = { rows: [{ ...fx.row, last_active: NOW, wizard_last_assistant_at: NOW, latest_message: { ...fx.row.latest_message, timestamp: NOW } }],
  msgs: [{ id: 1, role: 'user', content: 'Synthetic question', timestamp: NOW - 30 }, { id: 2, role: 'assistant', content: 'Synthetic reply', timestamp: NOW }] };
const ws = { rev: 1, state: { desks: [] } };
const crypto = require('node:crypto'), h16 = x => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
function changes() {
  const parts = { sessions: h16([box.rows, box.msgs]), seen: h16('-'), inbox: h16('-'), schedules: h16('-'), preferences: h16('-'), workspaces: h16(ws.rev), agents: h16('-'), channels: h16('-'), restart: h16('-') };
  return { rev: h16(parts), parts };
}
const reqs = []; let t0 = Date.now();
const SHELL_ASSET = p => p.startsWith('/wizard-os-home/') && !p.startsWith('/wizard-os-home/store-') && p !== '/wizard-os-home/ux-version.txt';

function bursts(list, gap = 3000) {
  const out = []; let last = -Infinity;
  for (const r of list) { if (r.t - last >= gap) out.push({ at: r.t, n: 0, paths: {} }); const b = out[out.length - 1]; b.n++; b.paths[r.p] = (b.paths[r.p] || 0) + 1; last = r.t; }
  return out;
}
const census = list => list.reduce((m, r) => (m[r.p] = (m[r.p] || 0) + 1, m), {});

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME || undefined, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await ctx.routeWebSocket('**/*', ws => ws.close());
  await ctx.addInitScript(() => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.coached': 'true', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.tour.v1': 'true', 'wos.skin': 'nebula', 'wos.shell': 'phone' })) localStorage.setItem(k, v);
    if (!sessionStorage.getItem('qa.seeded')) {
      sessionStorage.setItem('qa.seeded', '1');
      localStorage.setItem('wos.wins4', JSON.stringify({ wmain: { id: 'wmain', app: 'chats', thread: 'tap-thread' } }));
      localStorage.setItem('wos.strip', JSON.stringify([{ id: 'home', home: true, wins: [], focus: null }, { id: 'dmain', wins: ['wmain'], focus: 'wmain' }]));
      localStorage.setItem('wos.idx4', '1'); localStorage.setItem('wos.idxDesk', JSON.stringify('dmain'));
    }
    // A page the tester can hide: document.hidden / visibilityState follow window.__qaHidden.
    window.__qaHidden = false;
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get() { return window.__qaHidden; } });
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get() { return window.__qaHidden ? 'hidden' : 'visible'; } });
    window.__qaSetHidden = h => { window.__qaHidden = h; document.dispatchEvent(new Event('visibilitychange')); };
    // Count every setInterval callback that runs, by where it was made.
    const iv = window.__qaIv = { n: 0, by: {} }; const real = window.setInterval;
    window.setInterval = function (fn, ms, ...a) {
      const site = (new Error().stack.split('\n')[2] || '').trim().replace(/^at\s+/, '').replace(/https?:\/\/[^/]+/, '');
      if (typeof fn !== 'function') return real.call(this, fn, ms, ...a);
      return real.call(this, function () { iv.n++; iv.by[site] = (iv.by[site] || 0) + 1; return fn.apply(this, arguments); }, ms, ...a);
    };
  });
  await ctx.route('**/*', async route => {
    const q = route.request(), u = new URL(q.url()), m = q.method(), p = u.pathname;
    if (u.origin !== ORIGIN) return route.abort();
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (!SHELL_ASSET(p)) reqs.push({ t: Date.now() - t0, p: m + ' ' + p + (u.search.length < 60 ? u.search : u.search.slice(0, 60)) });
    if (SHELL_ASSET(p)) {
      const rel = p.slice('/wizard-os-home/'.length) || 'index.html', file = path.resolve(WEB, decodeURIComponent(rel));
      if (rel === 'data.js') return route.fulfill({ contentType: 'text/javascript', body: 'window.WIZ_DATA={threads:[],projects:{}};' });
      if (rel === 'summaries.js') return route.fulfill({ contentType: 'text/javascript', body: 'window.WIZ_SUMMARIES={};' });
      if (file.startsWith(WEB + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
      return route.fulfill({ status: 404, body: '' });
    }
    // A current box: the change number (Agent Service GET /wizard/v1/changes) and the workspace long-poll both hold the
    // request up to `wait` seconds and answer early when their part changes. QA_NO_CHANGES=1 is an older box (404).
    if (p === '/wizard/v1/changes' && m === 'GET') {
      if (process.env.QA_NO_CHANGES) return json({ error: 'not_found' }, 404);
      const since = u.searchParams.get('since') || '', wait = Math.max(0, Math.min(30, Number(u.searchParams.get('wait') || 0)));
      const end = Date.now() + wait * 1000;
      while (changes().rev === since && Date.now() < end) await sleep(250);
      return json(changes()).catch(() => {});
    }
    if (p === '/wizard/v1/workspaces' && m === 'GET') {
      const since = Number(u.searchParams.get('since') ?? -1), wait = Math.max(0, Math.min(25, Number(u.searchParams.get('wait') || 0)));
      const end = Date.now() + wait * 1000;
      while (ws.rev <= since && Date.now() < end) await sleep(250);
      return json({ rev: ws.rev, state: ws.state, closed: [], device: '', at: '' }).catch(() => {});
    }
    if (p === '/wizard/v1/workspaces' && m === 'PUT') { let b = {}; try { b = q.postDataJSON() || {}; } catch {} ws.rev++; ws.state = b.state || ws.state; return json({ rev: ws.rev, state: ws.state, closed: [], device: '', at: '' }); }
    if (p === '/wizard/hermes/api/sessions' && m === 'GET') return json({ data: box.rows, has_more: false });
    const sm = p.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/);
    if (sm && m === 'GET') { const row = box.rows.find(r => r.id === decodeURIComponent(sm[1])); if (!row) return json({ error: 'not_found' }, 404);
      return sm[2] ? json({ data: row.id === 'tap-thread' ? box.msgs : [{ id: 1, role: 'user', content: 'Hi', timestamp: NOW }], has_more: false }) : json({ session: row }); }
    if (m !== 'GET' && m !== 'HEAD') { let body = {}; try { body = q.postDataJSON() || {}; } catch {} return json(p === '/wizard/thread-seen' ? { state: { initializedAt: 1, threads: {} } } : { ok: true, ...body }); }
    const r = fx.response(p + (p === '/wizard/v1/my-skin' ? u.search : u.search && /agent-inbox|sent|notifications/.test(p) ? u.search : ''), m);
    return route.fulfill(r.status === 451 ? { status: 404, contentType: 'application/json', body: '{"error":"not_found"}' } : r);
  });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  t0 = Date.now();
  await page.goto(ORIGIN + '/wizard-os-home/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window.__wux || window.__wos)?.live?.ok, null, { timeout: 30000 });
  await page.waitForFunction(() => /Synthetic reply/.test(document.body.innerText), null, { timeout: 30000 });
  await sleep(10000); // start-up reads settle
  await page.screenshot({ path: path.join(OUT, 'open-thread.png') });
  const result = { web: WEB, idleSeconds: IDLE / 1000, hiddenSeconds: HIDDEN / 1000 };

  // 1. Visible idle.
  let from = Date.now() - t0; await sleep(IDLE); let to = Date.now() - t0;
  const idle = reqs.filter(r => r.t >= from && r.t < to), b = bursts(idle);
  result.visible = { requests: idle.length, perMinute: +(idle.length / (IDLE / 60000)).toFixed(1), bursts: b.length, burstsPerMinute: +(b.length / (IDLE / 60000)).toFixed(2), burstAt: b.map(x => Math.round((x.at - from) / 1000)), census: census(idle) };
  console.log('visible', JSON.stringify(result.visible));
  if (process.env.QA_DEBUG) console.log('debug', JSON.stringify(await page.evaluate(new Function('return (' + process.env.QA_DEBUG + ')')).catch(e => String(e))).slice(0, 3000));
  check('open thread idle: at most 2 network bursts a minute', b.length / (IDLE / 60000) <= 2, { bursts: b.length, seconds: IDLE / 1000 });

  // 2. Freshness while visible: a new reply in the open thread, then a new chat in the list.
  const lat = {};
  const now = () => Math.floor(Date.now() / 1000);
  box.msgs.push({ id: 3, role: 'user', content: 'Second question', timestamp: now() }, { id: 4, role: 'assistant', content: 'Fresh synthetic answer', timestamp: now() });
  Object.assign(box.rows[0], { message_count: 4, last_active: now(), wizard_last_assistant_at: now(), latest_message: { role: 'assistant', content: 'Fresh synthetic answer', timestamp: now() } });
  let s = Date.now(); try { await page.waitForFunction(() => /Fresh synthetic answer/.test(document.body.innerText), null, { timeout: 90000, polling: 250 }); lat.reply = Date.now() - s; } catch { lat.reply = null; }
  await page.evaluate(() => (window.__wux || window.__wos).goHome?.());
  const add = id => box.rows.unshift({ ...fx.row, id, title: 'Synthetic ' + id, started_at: now(), last_active: now(), wizard_last_user_at: now(), wizard_last_assistant_at: now(), latest_message: { role: 'assistant', content: 'New ' + id, timestamp: now() } });
  add('qa_new_visible'); s = Date.now();
  try { await page.waitForFunction(() => (window.__wux || window.__wos).live.sessions?.some?.(x => x.id === 'qa_new_visible') || (window.__wux || window.__wos).live.session?.('qa_new_visible'), null, { timeout: 90000, polling: 250 }); lat.list = Date.now() - s; } catch { lat.list = null; }
  result.latencyMs = lat; console.log('latency', JSON.stringify(lat));
  check('a new reply in the open thread shows within 20 s', lat.reply !== null && lat.reply <= 20000, lat);
  check('a new chat reaches the list within 20 s', lat.list !== null && lat.list <= 20000, lat);
  await sleep(5000);

  // 3. Hidden.
  await page.evaluate(() => window.__qaSetHidden(true)); await sleep(1500); // the hide-time snapshot write may finish
  const ivStart = await page.evaluate(() => ({ n: __qaIv.n, by: { ...__qaIv.by } }));
  from = Date.now() - t0; await sleep(HIDDEN);
  add('qa_new_hidden');
  await sleep(1000); to = Date.now() - t0;
  const ivEnd = await page.evaluate(() => ({ n: __qaIv.n, by: { ...__qaIv.by } }));
  const hidden = reqs.filter(r => r.t >= from && r.t < to);
  const ivBy = Object.fromEntries(Object.entries(ivEnd.by).map(([k, v]) => [k, v - (ivStart.by[k] || 0)]).filter(([, v]) => v > 0));
  result.hidden = { requests: hidden.length, bursts: bursts(hidden).length, census: census(hidden), intervalCallbacks: ivEnd.n - ivStart.n, intervalsBy: ivBy };
  console.log('hidden', JSON.stringify(result.hidden));
  check('hidden: 0 shell requests', hidden.length === 0, result.hidden.census);
  check('hidden: 0 interval callbacks', ivEnd.n - ivStart.n === 0, ivBy);

  // 4. Visible again: one catch-up, list current.
  from = Date.now() - t0; await page.evaluate(() => window.__qaSetHidden(false));
  s = Date.now(); let listed = null;
  try { await page.waitForFunction(() => (window.__wux || window.__wos).live.session?.('qa_new_hidden'), null, { timeout: 30000, polling: 100 }); listed = Date.now() - s; } catch {}
  await sleep(8000); to = Date.now() - t0;
  const back = reqs.filter(r => r.t >= from && r.t < to), bb = bursts(back);
  result.visibleAgain = { listedMs: listed, requests: back.length, bursts: bb.length, census: census(back) };
  console.log('visible again', JSON.stringify(result.visibleAgain));
  check('visible again: one catch-up burst', bb.length === 1, bb.map(x => ({ at: x.at - from, n: x.n })));
  check('visible again: the chat added while hidden is listed within 5 s', listed !== null && listed <= 5000, listed);
  await page.screenshot({ path: path.join(OUT, 'after-catch-up.png') });
  result.errors = errors; check('no page errors', errors.length === 0, errors.slice(0, 3));
  fs.writeFileSync(path.join(OUT, 'idle-polling.json'), JSON.stringify({ ...result, requests: reqs }, null, 2));
  await browser.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exitCode = BROKEN ? (fail ? 0 : 1) : (fail ? 1 : 0);
})().catch(e => { console.error(e); process.exitCode = 2; });
