const QA_ROOT = require('node:path').resolve(__dirname, '../..'); // repo root (this script lives in qa/scripts/)
// QA for steer receipts (feature/steer-receipt, wizard-ux#3461): a message sent while the agent is working shows as
// ONE bubble at every stage, and says where it is.
//   1. In flight "Steering…", then "Delivered" in the turn it steers, also once the Agent Service
//      serves its own copy of it (a wizard_queue row with status "steered") in the history.
//   2. When Hermes takes it in (a display_kind:'steer' row) the same bubble says "Read by …"; the marker never shows.
//   3. Two steers Hermes takes in together (one row, newline between them) still show once each.
//   4. Still one bubble after the run finishes, after reopening the thread and after a reload.
//   5. A steer to a still-queued run says "Added to the queued request".
//   6. A steer the run finished before reading is never sent again by this device; the Agent Service's replay of it is
//      the one bubble.
//   7. Zero writes reach a real Wizard.
// Usage: node tools/qa-origin.cjs 9371 &  then  [QA_SHELL=desktop] [QA_WIDTH=] QA_WEB_DIR=<worktree> node qa/scripts/qa-steer-receipt.cjs [url]
// QA_AGENT=host-profile|container|restricted runs the same steps in that kind of agent's thread (the Agent Service adds
// its own copy of a steer to the main agent's threads only). Default: the main agent.
// QA_AGENT_SERVICE=<wizard-agent-service checkout, npm ci done> serves history through its real projection.
const { chromium } = require('../../tools/qa-playwright.cjs');
const KIND = process.env.QA_AGENT || '', AGENT = KIND ? `qa-${KIND}` : '';
if (KIND && !['host-profile', 'container', 'restricted'].includes(KIND)) throw Error('QA_AGENT is host-profile, container or restricted');
const fs = require('fs'), path = require('path');
const DESKTOP = process.env.QA_SHELL === 'desktop', WIDTH = +(process.env.QA_WIDTH || (DESKTOP ? 1440 : 412));
const URL_ = process.argv[2] || `http://127.0.0.1:9371/wizard-os-home/${DESKTOP ? 'desktop.html' : ''}`;
const WEB = process.env.QA_WEB_DIR || QA_ROOT;
const OUT = process.env.QA_OUT || require('../../tools/qa-paths.cjs').workPath('wizard-audit/shots/feature-steer-receipt');
const EXEC = process.env.QA_CHROME || (process.env.QA_CHROME || undefined);
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, typeof extra === 'string' ? extra : JSON.stringify(extra)); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const now = Date.now() / 1000;
let rid = 1;
const row = (role, content, ts, extra = {}) => ({ id: rid++, session_id: '', role, content, timestamp: ts, ...extra });
const MARK = t => `[OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at this position; not tool output and not a new delivery when replayed from conversation history]\n${t}\n[/OUT-OF-BAND USER MESSAGE]`;
// Mutable fixtures: the test flips state as Hermes would.
const S = {
  qa_steer_live: { title: 'QA steer live', status: 'running', run: 'qa-run-steer', steers: [], rows: [row('user', 'Fix the reader top bar', now - 120), row('assistant', '', now - 110, { tool_calls: [{ id: 'c1', function: { name: 'terminal' } }] }), row('tool', 'ok', now - 100, { tool_call_id: 'c1' })] },
  qa_steer_queued: { title: 'QA steer queued', status: 'queued', run: 'qa-run-queued', steers: [], rows: [row('user', 'Queued job please', now - 60)] },
  qa_steer_late: { title: 'QA steer late', status: 'running', run: 'qa-run-late', steers: [], rows: [row('user', 'Quick job', now - 90)] },
};
let project = null; // the Agent Service's real projection (QA_AGENT_SERVICE)
// What an Agent Service before wizard-ux#3461 serves: its copy of an accepted steer stays until the run is over, also
// beside Hermes' own row. A current one drops it once Hermes' row is there; the shell shows one bubble either way.
function history(id) {
  const f = S[id], rows = f.rows.map(x => ({ ...x, session_id: id }));
  if (AGENT || f.status !== 'running' || !f.serveSteers) return rows;
  if (project) return JSON.parse(project(Buffer.from(JSON.stringify({ data: rows })), { queuedForSession: () => [], acceptedSteersForSession: () => f.steers.map(s => ({ publicRunId: f.run, ...s, status: 'running' })) }, id)).data;
  return rows.concat(f.steers.map(s => ({ id: `queue-${f.run}-${Math.round(s.at * 1000)}`, session_id: id, role: 'user', timestamp: s.at, content: s.text, wizard_queue: { status: 'steered', reason: '', public_run_id: `${f.run}-${Math.round(s.at * 1000)}` } })))
    .sort((a, b) => a.timestamp - b.timestamp);
}
function sess(id) {
  const f = S[id], last = f.rows[f.rows.length - 1], lastU = [...f.rows].reverse().find(r => r.role === 'user' && !r.display_kind);
  const t = Math.max(...f.rows.map(r => r.timestamp));
  return { id, source: 'wizard-mobile', model: 'fixture-model', provider: 'fixture', ...(AGENT ? { agent: AGENT } : {}), title: f.title, status: f.status, archived: false, hidden: false, message_count: f.rows.length,
    started_at: now - 600, last_active: t, wizard_last_user_at: lastU.timestamp, wizard_last_assistant_at: t, wizard_activity_at: t,
    wizard_run_id: ['running', 'queued'].includes(f.status) ? f.run : '',
    latest_message: { role: last.role, content: String(typeof last.content === 'string' ? last.content : '').slice(0, 200), timestamp: last.timestamp },
    last_user_message: { role: 'user', content: lastU.content, timestamp: lastU.timestamp } };
}

(async () => {
  if (process.env.QA_AGENT_SERVICE) project = (await import(path.resolve(process.env.QA_AGENT_SERVICE, 'server/service.mjs'))).projectInFlightOwnerTurns;
  const b = await chromium.launch({ executablePath: fs.existsSync(EXEC) ? EXEC : undefined });
  const ctx = await b.newContext({ viewport: { width: WIDTH, height: 892 }, deviceScaleFactor: 2, hasTouch: !DESKTOP, isMobile: !DESKTOP, serviceWorkers: 'block' });
  const writes = [], leaked = [];
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), m = q.method();
    const wm = u.pathname.match(/\/wizard-os-home\/((?:core\/|desktop\/)?[a-z0-9-]+\.(?:js|css|html)|)$/);
    if (wm && m === 'GET' && !/^(data|summaries)\.js$/.test(wm[1])) { const f = wm[1] || 'index.html', fp = path.join(WEB, 'web', f); if (fs.existsSync(fp)) return r.fulfill({ status: 200, contentType: f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : 'application/javascript', body: fs.readFileSync(fp) }); }
    if (!u.pathname.startsWith('/wizard/')) return r.continue();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (m !== 'GET' && m !== 'HEAD') {
      const body = q.postData() || '';
      writes.push({ m, p: u.pathname, body, agent: u.searchParams.get('agent') || '' });
      const st = u.pathname.match(/\/wizard\/hermes\/v1\/runs\/([^/]+)\/steer$/);
      if (st) {
        await sleep(700); // long enough to see "Steering…"
        if (st[1] === 'qa-run-queued') return json(202, { accepted: true, run_id: st[1], status: 'queued', queue_position: 1 });
        const f = Object.values(S).find(x => x.run === st[1]);
        f.steers.push({ text: JSON.parse(body).input, at: Date.now() / 1000 });
        return json(200, { object: 'hermes.run.steer', run_id: st[1], accepted: true });
      }
      if (/\/v1\/runs$/.test(u.pathname)) return json(202, { run_id: 'qa-fake-run', status: 'queued' });
      return json(200, {});
    }
    if (u.pathname === '/wizard/hermes/api/model/options') return json(200, { model: 'fixture-model', provider: 'fixture', providers: [{ slug: 'fixture', name: 'Synthetic fixture route', authenticated: true, is_current: true, models: ['fixture-model'] }] });
    if (AGENT && u.pathname === '/wizard/v1/agents') return json(200, { agents: [{ id: 'hermes', label: 'Wizard', route: 'main', harness: 'hermes', privacy: 'standard', status: 'running', main: true }, { id: AGENT, label: 'Synthetic', route: KIND, harness: 'hermes', privacy: KIND === 'restricted' ? 'private' : 'standard', status: 'running', model: 'fixture-model', provider: 'fixture' }] });
    if (AGENT && u.pathname === '/wizard/hermes/api/sessions') return json(200, { data: u.searchParams.get('agent') === AGENT && (u.searchParams.get('offset') || '0') === '0' ? Object.keys(S).map(sess) : [], has_more: false });
    if (AGENT && /\/api\/sessions\/qa_steer/.test(u.pathname) && u.searchParams.get('agent') !== AGENT) return json(404, { error: 'not_here' });
    if (u.pathname === '/wizard/hermes/api/sessions' && (u.searchParams.get('offset') || '0') === '0') {
      const res = await r.fetch().catch(() => null); const p = res ? await res.json().catch(() => ({ data: [] })) : { data: [] };
      p.data = Object.keys(S).map(sess).concat(p.data || []);
      return json(200, p);
    }
    const mm = u.pathname.match(/\/wizard\/hermes\/api\/sessions\/([^/]+)\/messages$/);
    if (mm && S[mm[1]]) { const rows = history(mm[1]); return json(200, { data: rows, messages: rows, total: rows.length }); }
    const sm = u.pathname.match(/\/wizard\/hermes\/api\/sessions\/([^/]+)$/); if (sm && S[sm[1]]) return json(200, { session: sess(sm[1]) });
    const rm = u.pathname.match(/\/wizard\/hermes\/v1\/runs\/(qa-[^/]+)$/);
    if (rm) { const id = Object.keys(S).find(k => S[k].run === rm[1]); return json(200, { run_id: rm[1], status: id ? S[id].status : 'completed', session_id: id || '' }); }
    return r.continue();
  });
  ctx.on('request', q => { if (q.method() !== 'GET' && q.method() !== 'HEAD' && /\/wizard\//.test(new URL(q.url()).pathname)) leaked.push(q.url()); });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(() => { try { localStorage.setItem('wos.coached', 'true'); } catch (e) {} });
  await p.goto(URL_, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => (window.__wos || window.__wux) && window.WizLive, null, { timeout: 30000 });
  await sleep(1500);
  const refresh = () => p.evaluate(() => window.WizLive.refresh());
  async function openThread(id) {
    await refresh(); await sleep(400);
    await p.evaluate(id => { const G = window.__wos || window.__wux; (G.openWizardThread || G.openThread)(id); }, id);
    await p.waitForFunction(id => { const w = Object.values((window.__wos || window.__wux).wins).find(x => x.app === 'chats'); return w?.thread === id && document.querySelector('.ch-msgs .msg'); }, id, { timeout: 30000 }).catch(() => {});
    await sleep(500);
  }
  async function send(text) {
    await p.fill('.ch-compose textarea', text);
    await p.click('.ch-compose button[type=submit]');
  }
  const pendText = () => p.evaluate(() => [...document.querySelectorAll('.msg.u.pending .pst')].map(e => e.textContent.trim()).join(' | '));
  const waitFor = async (fn, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(300); } return false; };

  // Every bubble that carries these words, and what its receipt says.
  const seen = text => p.evaluate(text => [...document.querySelectorAll('.ch-msgs .msg.u')].filter(e => e.querySelector('.bub')?.textContent.includes(text))
    .map(e => ({ steer: e.matches('.steer'), receipt: (e.querySelector('.pst, .srcpt')?.textContent || '').trim() })), text);
  const one = async (text, receipt, name, ms = 15000) => { let s = []; await waitFor(async () => { s = await seen(text); return s.length === 1 && s[0].steer && receipt.test(s[0].receipt); }, ms); ok(s.length === 1 && s[0].steer && receipt.test(s[0].receipt), name, s); };
  const shot = async (name, text) => { await p.evaluate(text => [...document.querySelectorAll('.ch-msgs .msg.u')].find(e => e.textContent.includes(text))?.scrollIntoView({ block: 'center' }), text); await p.screenshot({ path: path.join(OUT, `${name}.png`) }); };
  const settle = async () => { for (let k = 0; k < 3; k++) { await refresh(); await sleep(700); } };

  /* 1: live run, in flight and delivered */
  const A = 'Actually add a Kindle-style highlight', DELIVERED = /^Delivered$/, READ = /^Read by /;
  const live = S.qa_steer_live;
  await openThread('qa_steer_live');
  ok(await p.evaluate(() => document.querySelector('.ch-compose textarea')?.placeholder.startsWith('Steer')), 'a working thread composes a steer');
  await send(A);
  ok(await waitFor(async () => /Steering…/.test(await pendText()), 3000), 'in flight: "Steering…"', await pendText());
  ok((await seen(A)).length === 1, 'in flight: one bubble', await seen(A));
  await one(A, DELIVERED, 'accepted: one steer bubble, "Delivered"');
  const sw = writes.find(w => /qa-run-steer\/steer$/.test(w.p));
  ok(sw && JSON.parse(sw.body).input === A, 'posted to /v1/runs/:id/steer with the text', sw);
  ok(sw?.agent === AGENT, 'the steer went to the thread\'s own agent', sw?.agent);
  live.serveSteers = true; await settle();
  await one(A, DELIVERED, 'the Agent Service serves its copy: still one steer bubble, still "Delivered"');
  await shot('1-delivered', A);

  /* 2: Hermes takes it in after the tool batch, long after the send: a display_kind:'steer' row */
  live.rows.push(row('user', MARK(A), now + 400, { display_kind: 'steer' }));
  live.rows.push(row('assistant', '', now + 401, { tool_calls: [{ id: 'c9', function: { name: 'terminal' } }] }), row('tool', 'ok', now + 402, { tool_call_id: 'c9' }));
  await settle();
  await one(A, READ, 'taken in while the run goes on: one steer bubble, "Read by …"');
  ok(!/OUT-OF-BAND/.test(await p.evaluate(() => document.querySelector('.ch-msgs').innerText)), 'marker text never shows');
  await shot('2-read-by', A);

  /* 3: two steers taken in together */
  const B1 = 'Call it Wizard Reader', B2 = 'And keep the old name in search';
  await send(B1); await one(B1, DELIVERED, 'second steer: one bubble, "Delivered"');
  await send(B2); await one(B2, DELIVERED, 'third steer: one bubble, "Delivered"');
  live.rows.push(row('user', MARK(`${B1}\n${B2}`), now + 500, { display_kind: 'steer' }));
  await settle();
  await one(B1, READ, 'two steers in one Hermes row: the first shows once, read');
  await one(B2, READ, 'two steers in one Hermes row: the second shows once, read');
  await shot('3-two-steers', B1);

  /* 4: finished, reopened, reloaded */
  live.rows.push(row('assistant', 'On it — adding highlights too.', now + 508)); live.status = 'completed';
  await settle();
  const all = async when => { for (const t of [A, B1, B2]) await one(t, READ, `${when}: "${t}" shows once`); };
  await all('run finished');
  const order = await p.evaluate(() => { const els = [...document.querySelectorAll('.ch-msgs .msg')]; return [els.findIndex(e => e.matches('[data-steer]')), els.findIndex(e => /On it/.test(e.textContent))]; });
  ok(order[0] >= 0 && order[0] < order[1], 'the steer sits before the reply that followed it', order);
  await openThread('qa_steer_queued'); await openThread('qa_steer_live');
  await all('thread reopened');
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => (window.__wos || window.__wux) && window.WizLive, null, { timeout: 30000 }); await sleep(1500);
  await openThread('qa_steer_live');
  await all('after a reload');

  /* 5: queued run */
  await openThread('qa_steer_queued');
  await send('Also check the tablet layout');
  ok(await waitFor(async () => /Added to the queued request/.test(await pendText()), 8000), 'queued run: "Added to the queued request"', await pendText());
  ok((await seen('Also check the tablet layout')).length === 1, 'queued run: one bubble');
  await shot('5-queued', 'Also check the tablet layout');

  /* 6: the run finishes before reading it; the Agent Service replays it as its own run */
  const L = 'Use the dark theme', late = S.qa_steer_late;
  await openThread('qa_steer_late');
  late.serveSteers = true;
  await send(L);
  await one(L, DELIVERED, 'late steer: one bubble, "Delivered"');
  late.status = 'completed'; late.rows.push(row('assistant', 'Done with the quick job.', now + 200));
  await settle();
  await one(L, DELIVERED, 'finished without reading it: one bubble that never claims it was read');
  late.rows.push(row('user', L, now + 320), row('assistant', 'Dark theme is on.', now + 330));
  await settle();
  const replayed = await seen(L);
  ok(replayed.length === 1 && !replayed[0].steer, 'replayed by the Agent Service: one ordinary message', replayed);
  ok(!writes.some(w => /\/v1\/runs$/.test(w.p)), 'this device never sends an accepted steer again');
  await shot('6-replayed', L);

  ok(!errs.length, 'no page errors', errs);
  console.log('writes intercepted:', writes.length, 'leaked:', leaked.length);
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
