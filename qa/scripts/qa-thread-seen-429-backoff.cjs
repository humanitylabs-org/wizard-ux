const QA_ROOT = require('node:path').resolve(__dirname, '../..'); // repo root (this script lives in qa/scripts/)
// QA (wizard-ux issue 2278): a failed or rate-limited thread-seen save must back off, not retry on every Chats repaint.
// Robert's Mac sent 17,590 PUT /wizard/thread-seen 429s in ten minutes and chat switching stopped. Here the box answers
// 429 to every thread-seen PUT while this device holds a read the box lacks; 500 list repaints must send at most one
// re-send, switching between threads must keep working, and once the box accepts again one save lands and the backoff
// is gone (500 more repaints send nothing).
// Fully stubbed: shell from the tree under test, Wizard API faked, nothing leaves the box. About 90 s.
// Usage: QA_WEB_DIR=<tree> [QA_BROWSER=chromium|webkit] node qa/scripts/qa-thread-seen-429-backoff.cjs
const pw = require('../../tools/qa-playwright.cjs');
const fs = require('fs'), path = require('path');
const W = process.env.QA_WEB_DIR || QA_ROOT;
const EXEC = process.env.QA_CHROME || undefined;
const BROWSER = process.env.QA_BROWSER === 'webkit' ? 'webkit' : 'chromium';
const ORIGIN = require('../../tools/qa-paths.cjs').origin();
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra === '' ? '' : JSON.stringify(extra).slice(0, 400)); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now() / 1000;
const A = 'qa_2278_first', B = 'qa_2278_second', C = 'qa_2278_read_elsewhere';
const mk = (id, title, ago) => ({ id, source: 'wizard-mobile', title, status: 'completed', archived: false, hidden: false, message_count: 2,
  started_at: now - 7200, last_active: now - ago, wizard_last_user_at: now - ago - 60, wizard_last_assistant_at: now - ago, wizard_activity_at: now - ago,
  latest_message: { role: 'assistant', content: 'A reply in ' + title, timestamp: now - ago }, last_user_message: { role: 'user', content: 'Ask', timestamp: now - ago - 60 } });
const sessions = { [A]: mk(A, 'QA 2278 · first', 600), [B]: mk(B, 'QA 2278 · second', 900), [C]: mk(C, 'QA 2278 · third', 1200) };
const iso = s => new Date(s * 1000).toISOString();
let seenState = { initializedAt: (now - 86400) * 1000, threads: {} };
// This device read C, and the write that would have told the box failed: the re-send rule wants to send it.
const local = { initializedAt: (now - 86400) * 1000, threads: { [`direct:${C}`]: { messageCount: 2, status: 'completed', updatedAt: iso(now - 1200), previewFingerprint: 'x', assistantActivityAt: iso(now - 1200), seenAt: (now - 100) * 1000 } } };
let rateLimited = true;
const puts = [];
const rows = id => [{ id: 1, session_id: id, role: 'user', content: 'Ask', timestamp: now - 2000 }, { id: 2, session_id: id, role: 'assistant', content: 'A reply in ' + sessions[id].title, timestamp: now - 1900 }];
const ct = f => f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.webmanifest') ? 'application/manifest+json' : f.endsWith('.txt') ? 'text/plain' : 'application/javascript';

(async () => {
  const b = await pw[BROWSER].launch(BROWSER === 'chromium' ? { executablePath: EXEC && fs.existsSync(EXEC) ? EXEC : undefined } : {});
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, ignoreHTTPSErrors: true });
  await ctx.route('**/*', r => {
    const q = r.request(), u = new URL(q.url()), m = q.method();
    if (u.origin !== ORIGIN) return r.abort();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const wm = u.pathname.match(/^\/wizard-os-home\/(.*)$/);
    if (wm && m === 'GET') {
      const f = wm[1] || 'index.html', p = path.join(W, 'web', f);
      if (!fs.existsSync(p) || /^(data|summaries)\.js$/.test(f)) return r.fulfill({ status: 200, contentType: ct(f), body: '' });
      return r.fulfill({ status: 200, contentType: ct(f), body: fs.readFileSync(p) });
    }
    if (u.pathname === '/wizard/thread-seen') {
      if (m === 'PUT') {
        const st = JSON.parse(q.postData() || '{}'); puts.push({ at: Date.now(), ok: !rateLimited, keys: Object.keys(st.threads || {}) });
        if (rateLimited) return json(429, { error: { code: 'rate_limited', message: 'Too many requests' } });
        const threads = { ...seenState.threads }; for (const [k, v] of Object.entries(st.threads || {})) if (!threads[k] || v.seenAt > threads[k].seenAt) threads[k] = v;
        seenState = { initializedAt: Math.min(seenState.initializedAt, st.initializedAt || Infinity), threads };
      }
      return json(200, { state: seenState });
    }
    if (m !== 'GET') return json(200, { ok: true });
    if (u.pathname === '/wizard/hermes/api/sessions') return json(200, { data: Object.values(sessions), has_more: false });
    const mm = u.pathname.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/);
    if (mm && sessions[mm[1]]) { if (mm[2]) { const d = rows(mm[1]); return json(200, { object: 'list', data: d, pagination: { limit: 500, offset: 0, returned: d.length } }); } return json(200, { session: sessions[mm[1]] }); }
    return json(200, {});
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(l => { try { localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.voiceTipSeen', 'true'); localStorage.setItem('wos.tour.done', '1'); localStorage.setItem('wizard.thread-seen.v1:wizard-account-local', l); } catch (e) {} }, JSON.stringify(local));
  await p.goto(ORIGIN + '/wizard-os-home/desktop.html', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => { const q = window.__wos || window.__wux; return q?.live?.ok; }, null, { timeout: 60000 });
  await p.evaluate(() => { window.__qa = window.__wos || window.__wux; });
  await sleep(1500);
  const t0 = Date.now(), before = puts.length;
  const ms = await p.evaluate(async () => { const s = performance.now(); for (let i = 0; i < 500; i++) { await __qa.live.refresh(true); __qa.live.emit(); await new Promise(r => setTimeout(r, 0)); } return performance.now() - s; });
  const resends = puts.slice(before).filter(x => x.keys.includes(`direct:${C}`)).length, all = puts.filter(x => x.at >= t0).length;
  console.log(`${BROWSER}: ${all} thread-seen PUTs (all 429) during 500 Chats list repaints in ${Math.round(ms)} ms; ${puts.length} since load`);
  ok(puts.length <= 2 && all <= 1, '500 repaints with every thread-seen save answering 429 send at most one write (was one per repaint)', { all, total: puts.length, resends });
  // Chat switching keeps working while saves fail.
  let opened = 0;
  for (const id of [A, B, A, B, C]) {
    await p.evaluate(id => (__qa.openWizardThread || __qa.openThread)(id), id);
    await sleep(800);
    if (await p.evaluate(id => Object.values(__qa.wins).some(w => w.app === 'chats' && w.thread === id), id)) opened++;
  }
  ok(opened === 5, 'switching between threads 5 times while saves fail opens each one', { opened });
  // The box accepts saves again: one later re-send lands (within the cooldown), then nothing more is sent.
  rateLimited = false;
  const t1 = Date.now();
  while (!puts.some(x => x.ok) && Date.now() - t1 < 6 * 60e3) { await p.evaluate(() => __qa.live.refresh(true)); await sleep(2000); }
  const okAt = puts.find(x => x.ok)?.at;
  console.log(`first accepted save ${okAt ? Math.round((okAt - t1) / 1000) + ' s' : 'never'} after the box stopped answering 429`);
  ok(!!okAt && seenState.threads[`direct:${C}`], 'once the box accepts, the pending read reaches it', { okAt });
  await sleep(500);
  const after = puts.length;
  await p.evaluate(async () => { for (let i = 0; i < 500; i++) { await __qa.live.refresh(true); __qa.live.emit(); await new Promise(r => setTimeout(r, 0)); } });
  ok(puts.length === after, 'after a successful save, 500 repaints send nothing more', { more: puts.length - after });
  await p.evaluate(id => (__qa.openWizardThread || __qa.openThread)(id), A); await sleep(800);
  ok(!errs.length, 'no page errors', errs);
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
