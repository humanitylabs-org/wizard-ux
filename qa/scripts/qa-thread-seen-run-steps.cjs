const QA_ROOT = require('node:path').resolve(__dirname, '../..'); // repo root (this script lives in qa/scripts/)
// QA (wizard-os issue 1806): a thread open while its agent works in quick steps must not write PUT /wizard/thread-seen
// past the shell's write guard (21 in one minute on Miguel's desktop, limit 20). A box with the change number feed
// (GET /wizard/v1/changes) has the list re-read about every 2 s while a run works; each step is a new reply the open
// thread marks read, and each mark used to PUT the whole read state at once. Checked in the desktop wide (1400x900),
// the desktop narrow (900x800) and the phone (390x844). Fully stubbed: shell from the tree under test, Wizard API
// faked, nothing leaves the box. Real time, ~70 s per layout.
// Usage: QA_WEB_DIR=<tree> [QA_SECONDS=60] [QA_SHOTS=<dir>] node qa/scripts/qa-thread-seen-run-steps.cjs
const { chromium } = require('../../tools/qa-playwright.cjs');
const fs = require('fs'), path = require('path');
const W = process.env.QA_WEB_DIR || QA_ROOT, ORIGIN = require('../../tools/qa-paths.cjs').origin(), EXEC = process.env.QA_CHROME || undefined;
const SECONDS = Number(process.env.QA_SECONDS || 60), STEP_MS = 2000;
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra === '' ? '' : JSON.stringify(extra).slice(0, 400)); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const iso = t => new Date(t * 1000).toISOString();
const ct = f => f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.webmanifest') ? 'application/manifest+json' : 'application/javascript';
// The box keeps the later seen time and the later unread mark (Agent Service thread-seen.mjs).
const later = (l, r) => { if (!l) return r; const pick = Date.parse(r.updatedAt) > Date.parse(l.updatedAt) ? r : l; const unreadAt = Math.max(l.unreadAt ?? -1, r.unreadAt ?? -1); return { ...pick, seenAt: Math.max(l.seenAt, r.seenAt), ...(unreadAt >= 0 ? { unreadAt } : {}) }; };

async function layout(b, label, page, width, height) {
  const now = Date.now() / 1000, C = 'qa_1806_working';
  const sess = { id: C, source: 'wizard-mobile', title: 'QA 1806 · agent working in steps', status: 'running', archived: false, hidden: false, message_count: 2,
    started_at: now - 600, last_active: now - 60, wizard_last_user_at: now - 120, wizard_last_assistant_at: now - 60, wizard_activity_at: now - 60,
    latest_message: { role: 'assistant', content: 'Step 0', timestamp: now - 60 }, last_user_message: { role: 'user', content: 'Do the thing', timestamp: now - 120 } };
  const msgs = [{ id: 1, session_id: C, role: 'user', content: 'Do the thing', timestamp: now - 120 }, { id: 2, session_id: C, role: 'assistant', content: 'Step 0', timestamp: now - 60 }];
  let seenState = { initializedAt: (now - 86400) * 1000, threads: {} }, rev = 1;
  const parts = { sessions: 1, seen: 1, inbox: 1, channels: 1, schedules: 1, preferences: 1, workspaces: 1, agents: 1, restart: 1 };
  const bump = k => { parts[k]++; rev++; }, puts = [];
  const ctx = await b.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), m = q.method();
    if (u.origin !== ORIGIN) return r.abort();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const wm = u.pathname.match(/^\/wizard-os-home\/(.*)$/);
    if (wm && m === 'GET') {
      const f = wm[1] || 'index.html', p = path.join(W, 'web', f);
      if (!fs.existsSync(p) || /^(data|summaries)\.js$/.test(f)) return r.fulfill({ status: 200, contentType: ct(f), body: '' });
      return r.fulfill({ status: 200, contentType: ct(f), body: fs.readFileSync(p) });
    }
    if (u.pathname === '/wizard/v1/changes') { // long-poll: answers once a part moved or the wait is over
      const since = u.searchParams.get('since'), wait = Math.min(Number(u.searchParams.get('wait')) || 0, 30), t0 = Date.now();
      while (since === String(rev) && Date.now() - t0 < wait * 1000) await sleep(200);
      return json(200, { rev: String(rev), parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, String(v)])) });
    }
    if (u.pathname === '/wizard/thread-seen') {
      if (m === 'PUT') {
        const st = JSON.parse(q.postData() || '{}'); puts.push({ at: Date.now(), rec: (st.threads || {})[`direct:${C}`] });
        const threads = { ...seenState.threads }; for (const [k, v] of Object.entries(st.threads || {})) threads[k] = later(threads[k], v);
        seenState = { initializedAt: Math.min(seenState.initializedAt, st.initializedAt || Infinity), threads }; bump('seen');
      }
      return json(200, { state: seenState });
    }
    if (m !== 'GET') return json(200, { ok: true });
    if (u.pathname === '/wizard/hermes/api/sessions') return json(200, { data: [sess], has_more: false });
    const mm = u.pathname.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/);
    if (mm && mm[1] === C) { if (mm[2]) return json(200, { object: 'list', data: msgs, pagination: { limit: 500, offset: 0, returned: msgs.length } }); return json(200, { session: sess }); }
    return json(200, {});
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(() => { try { localStorage.setItem('wos.coached', 'true'); localStorage.setItem('wos.voiceTipSeen', 'true'); localStorage.setItem('wos.tour.done', '1'); } catch (e) {} });
  await p.goto(ORIGIN + '/wizard-os-home/' + page, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => { const q = window.__wos || window.__wux; return q?.live?.ok; }, null, { timeout: 60000 });
  await p.evaluate(() => { window.__qa = window.__wos || window.__wux; });
  await p.evaluate(id => (__qa.openWizardThread || __qa.openThread)(id), C);
  await sleep(1500);
  ok(await p.evaluate(() => !!window.WosPoll?.changes?.live?.()), `${label}: the shell follows the change number feed`);
  const start = puts.length, t0 = Date.now(); let step = 0, lastStep = Date.now(), lastMove = 0;
  // The agent writes a step every 2 s; the owner at the screen moves the mouse / wheels every 10 s (real input).
  while (Date.now() - t0 < SECONDS * 1000) {
    if (Date.now() - lastStep >= STEP_MS) {
      lastStep = Date.now(); step++; const ts = Date.now() / 1000;
      msgs.push({ id: msgs.length + 1, session_id: C, role: 'assistant', content: 'Step ' + step, timestamp: ts });
      Object.assign(sess, { message_count: msgs.length, last_active: ts, wizard_last_assistant_at: ts, wizard_activity_at: ts, latest_message: { role: 'assistant', content: 'Step ' + step, timestamp: ts } });
      bump('sessions');
    }
    if (Date.now() - lastMove > 10000) { lastMove = Date.now(); await p.mouse.move(width / 2, height / 2); await p.mouse.wheel(0, 40); }
    await sleep(200);
  }
  await sleep(6000); // a save still waiting goes out
  const n = puts.length - start, guard = await p.evaluate(() => window.WosWriteGuard?.reports?.() || []);
  console.log(`${label}: ${step} steps, ${n} thread-seen writes in ${SECONDS} s`);
  ok(n <= Math.ceil(SECONDS / 5) + 2, `${label}: at most one thread-seen save per ~5 s (was one per step, ~30 a minute)`, { n });
  ok(!guard.some(r => r.at >= t0 && /thread-seen/.test(JSON.stringify(r))), `${label}: the write guard did not pause thread-seen`, guard);
  ok(!(await p.evaluate(id => __qa.live.isNew(__qa.live.session(id)), C)), `${label}: the open thread reads as read`);
  ok(puts.at(-1)?.rec?.assistantActivityAt === iso(sess.wizard_last_assistant_at), `${label}: the box was sent the read of the newest step`, puts.at(-1)?.rec);
  ok(!errs.length, `${label}: no page errors`, errs);
  if (process.env.QA_SHOTS) await p.screenshot({ path: path.join(process.env.QA_SHOTS, `1806-${label.replace(/\W+/g, '-')}.png`) });
  // Leaving the page with a save still waiting: it goes out as the page closes (keepalive), not only on the next visit.
  await p.evaluate(id => { const L = __qa.live, s = L.session(id); L.markSeen(id); L.markSeen({ ...s, messageCount: s.messageCount + 1, lastAssistantAt: new Date().toISOString() }); }, C);
  // Playwright routes never see a request sent while the page unloads, so the pagehide is dispatched here; a real
  // navigation away against a plain HTTP fake box delivered the same keepalive save (wizard-ux PR for wizard-os#1806).
  const before = puts.length;
  await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))); await sleep(1500);
  ok(puts.length > before && puts.at(-1)?.rec?.messageCount === sess.message_count + 1, `${label}: a save still waiting goes out when the page is left`, { before, after: puts.length, rec: puts.at(-1)?.rec });
  await ctx.close();
}

(async () => {
  const b = await chromium.launch({ executablePath: EXEC && fs.existsSync(EXEC) ? EXEC : undefined });
  await layout(b, 'desktop wide', 'desktop.html', 1440, 900);
  await layout(b, 'desktop narrow', 'desktop.html', 900, 800);
  await layout(b, 'phone', 'index.html?phone', 390, 844);
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
