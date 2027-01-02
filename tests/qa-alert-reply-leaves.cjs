'use strict';
// A chat started by replying to an alert leaves Inbox while its run goes, also after a short wait (an approval that
// clears by itself), in a real browser (humanitylabs-org/wizard-ux#3462). Disposable synthetic transport only. Phone
// 412x915 and the Classic desktop Chats (1440x960), `wizard/smart-inbox` on, three Notifications alerts in Inbox.
// The stand-in box answers as the Agent Service does: GET /wizard/v1/changes says that the chats moved, and the list
// it hands out is an older one: a new one is built only when one is asked for and the last is 3 s old, and the read that
// starts it still gets the old one. GET /v1/runs/<id> says what the run does now. He opens an alert, replies, steps back; the run waits for 1.5 s
// and then works on with nothing else moving. The chat is a working row in Sent and not in Inbox within 4 s, for the rest of
// the run; the alert he answered is gone; the finished answer is in Inbox.
// Other agents' lists (host profile, container, restricted) are read on the same call: a chat of each that waits and works
// on at the same moments is running there too, not still waiting.
// Negative control: QA_WEB=<origin/main's web> fails (the chat stays in Inbox until the run ends).
// Usage: QA_PLAYWRIGHT=<module> [QA_OUT=dir] [QA_SHELLS=phone,classic] node tests/qa-alert-reply-leaves.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://alert-reply-leaves.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'alert-reply-leaves-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const WAIT_AT = 4000, WAIT_MS = 1500, WORK_MS = 24000; // the run: works, waits, works on, answers
let THREADS, SENT, NOTES, REV, LISTED, WAITERS;
// The list as the box last built it: a read after a change gets the previous one while the new one is built.
const listing = () => JSON.parse(JSON.stringify(Object.entries(THREADS).map(([id, s]) => raw(id, s))));
let RSTATUS, RLISTED; // the routed chats' status, and the one each agent's list was last built with
const moved = () => { REV++; for (const go of WAITERS.splice(0)) go(); };
const changes = () => ({ rev: 'r' + REV, parts: { sessions: 's' + REV, inbox: 'i' + REV } });
const fresh = () => ({
  'qa-new': { title: 'Dinner plans', at: now - 2 * M, msgs: [['user', 'where should we eat?', 0], ['assistant', 'Try the Thai place on 5th.', 30]] },
  'qa-mine': { title: 'Meet Wizard', at: now - 10 * M, msgs: [['user', 'hi', 0], ['assistant', 'Hi! I am your Wizard.', 30]] },
  'qa-old': { title: 'Packing list', at: now - 30 * M, msgs: [['user', 'packing list for Tokyo', 0], ['assistant', 'Passport, adapter, rain jacket.', 30]] },
});
const sid = c => 'sent_' + c.repeat(24);
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0],
  // the run's receipt, as the Agent Service lists it: the outbox's hold releases to it once it settles
  ...(s.run ? { wizard_run_id: s.run.id, wizard_last_run_status: s.status || 'completed', wizard_last_run_idempotency_key: s.run.key } : {}) });
const alerts = () => [1, 2, 3].map(i => ({ id: 'qa-n-' + i, title: 'Mac release ' + i, message: 'The next release needs your approval.', time: Math.floor(now / 1000) - i * 600, source: 'cron', tags: ['cron'], priority: 4, read: false, archived: false }));
const ROUTED = ['host-profile', 'container', 'restricted'];
const AGENTS = ['hermes', ...ROUTED].map(id => ({ id, label: id === 'hermes' ? 'Wizard' : 'QA ' + id, harness: 'hermes', privacy: 'standard', is_default: id === 'hermes', status: 'running', appearance: { glyph: 'a', hue: 260 } }));
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([id, s]) => [id, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: now + 60e3 }])) } });
const report = { web, cases: [] };
(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = shell;
      const entry = { stem, errors: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); NOTES = alerts(); REV = 1; RSTATUS = 'completed'; RLISTED = Object.fromEntries(ROUTED.map(a => [a, { rev: 1, at: Date.now(), status: RSTATUS }])); WAITERS = []; LISTED = { rev: 1, at: Date.now(), rows: listing() }; SENT = Object.entries(THREADS).map(([id, s], i) => ({ id: sid(String.fromCharCode(97 + i)), at: s.at - 60e3, source: 'typed', text: s.msgs[0][1], route: 'thread', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: id, record_id: null, state: 'done', wants_reply: true, answer: s.msgs[1][1] }));
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true, 'wizard/smart-inbox': true } }) })) localStorage.setItem(k, v);
        }, { shell });
        let runN = 0;
        const startRun = (thread, text, key) => {
          const t = Date.now(), s = THREADS[thread] ||= { title: 'Are you sure this', msgs: [] }, row = { id: sid('9'), at: t, source: 'typed', text, route: 'thread', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: thread, record_id: null, state: 'running', wants_reply: true };
          const to = (ms, status, also) => setTimeout(() => { s.status = RSTATUS = status; also?.(); moved(); }, ms);
          Object.assign(s, { status: 'running', at: t, run: { id: 'run-qa-1', key }, msgs: [...s.msgs, ['user', text, 60]] });
          SENT = [row, ...SENT]; entry.chat = thread; RSTATUS = 'running'; moved();
          to(WAIT_AT, 'waiting_for_approval', () => { entry.waitAt = Date.now(); });
          to(WAIT_AT + WAIT_MS, 'running', () => { entry.goesOnAt = Date.now(); });
          to(WORK_MS, 'completed', () => { s.at = Date.now(); s.msgs.push(['assistant', 'Yes, it is ready to go out.', 90]); Object.assign(row, { state: 'done', answer: 'Yes' }); entry.doneAt = Date.now(); });
          return 'run-qa-1';
        };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          const body = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, p });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: body } });
            if (method === 'POST' && /\/runs$/.test(p)) { const thread = body?.session_id || body?.sessionId; const h = q.headers(), id = startRun(thread, String(body?.input || body?.text || ''), h['idempotency-key'] || body?.idempotency_key || body?.idempotencyKey || ''); return r.fulfill({ json: { run_id: id, id, status: 'running', session_id: thread } }); }
            if (p === '/notifications/api/mark') { const ids = [].concat(body?.ids || body?.id || []); NOTES = NOTES.map(n => ids.includes(n.id) ? { ...n, read: true, archived: true } : n); }
            return r.fulfill({ json: { ok: true } });
          }
          if (process.env.QA_TRACE && !p.startsWith(prefix)) entry.trace = [...(entry.trace || []), method + ' ' + p + u.search].slice(-60);
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES } });
          if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.filter(n => !n.read).length, needs: 0 } });
          if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }] } });
          if (p === '/wizard/v1/changes') {
            if (u.searchParams.get('since') === 'r' + REV && Number(u.searchParams.get('wait')) > 0) await new Promise(go => { WAITERS.push(go); setTimeout(go, Number(u.searchParams.get('wait')) * 1000); });
            return r.fulfill({ json: changes() }).catch(() => {}); // (the page may have left meanwhile)
          }
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          const of = u.searchParams.get('agent');
          if (p === '/wizard/hermes/api/sessions' && ROUTED.includes(of)) {
            const was = RLISTED[of]; if (was.rev !== REV && Date.now() - was.at >= 3000) RLISTED[of] = { rev: REV, at: Date.now(), status: RSTATUS };
            return r.fulfill({ json: { data: [{ id: 'qa-' + of, agent: of, title: of, status: was.status, ...(was.status === 'completed' ? {} : { wizard_run_id: 'run-' + of, wizard_last_run_status: was.status }), updated_at: iso(now - M), message_count: 1, preview: 'hi' }], has_more: false } });
          }
          if (p === '/wizard/hermes/api/sessions') { const rows = LISTED.rows; if (LISTED.rev !== REV && Date.now() - LISTED.at >= 3000) LISTED = { rev: REV, at: Date.now(), rows: listing() }; return r.fulfill({ json: { data: rows, has_more: false } }); }
          const ev = /^\/wizard\/hermes\/v1\/runs\/([^/]+)\/events$/.exec(p);
          if (ev) return r.fulfill({ status: 200, contentType: 'text/event-stream', body: THREADS[entry.chat]?.status !== 'completed' ? ': working\n\n' : 'event: run.completed\ndata: {"status":"completed"}\n\n' });
          const rr = /^\/wizard\/hermes\/v1\/runs\/run-(host-profile|container|restricted)$/.exec(p);
          if (rr) return r.fulfill({ json: { run_id: 'run-' + rr[1], session_id: 'qa-' + rr[1], status: RSTATUS } });
          const rm = /^\/wizard\/hermes\/v1\/runs\/([^/]+)$/.exec(p);
          if (rm) { return r.fulfill({ json: { run_id: rm[1], session_id: entry.chat, status: THREADS[entry.chat]?.status || 'completed' } }); }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = THREADS[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = (now - 40 * M) / 1000;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await nap(200); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        await vis('[data-chopen="qa-mine"]').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1000);
        await vis('.ch-notif-row[data-chnotif="qa-n-1"]').waitFor({ timeout: 15000 });
        await shot('1-inbox');
        // Where the new chat and the answered alert are now, as drawn.
        const look = () => page.evaluate(id => {
          const on = n => n.getClientRects().length > 0, list = [...document.querySelectorAll('.ch-list')].find(on);
          const row = list && [...list.querySelectorAll(`[data-chopen="${id}"]`)].find(on);
          let ids = []; try { ids = [...(window.WizCore.inboxIds?.() || [])]; } catch (_) {}
          return { sec: row?.closest('section')?.dataset.sec || '', mark: row?.closest('.ch-row-wrap')?.querySelector('[data-mark]')?.dataset.mark || '', counted: ids.includes(id), alert: !!list && [...list.querySelectorAll('[data-chnotif="qa-n-1"]')].some(on) };
        }, entry.chat || '');
        await vis('.ch-notif-row[data-chnotif="qa-n-1"]').click();
        const ta = page.locator('.ch-compose textarea').filter({ visible: true }).last();
        await ta.waitFor({ timeout: 10000 }); await nap(800);
        await ta.click(); await ta.fill('Are you sure this is ready to go out?'); await page.locator('.ch-compose .ch-send').filter({ visible: true }).last().click();
        for (let i = 0; i < 50 && !entry.chat; i++) await nap(100);
        assert.ok(entry.chat, 'the reply started a chat: ' + JSON.stringify(entry.writes.slice(-6)));
        await nap(900); if (phone) await vis('[data-chback]').click();
        // From 4 s after the wait ended until the run answers, nothing on the box moves: the chat is not an Inbox row.
        while (!entry.goesOnAt || Date.now() < entry.goesOnAt + 4000) await nap(100);
        entry.working = [];
        while (!entry.doneAt && Date.now() < entry.goesOnAt + 14000) { entry.working.push(await look()); await nap(500); }
        entry.routed = await page.evaluate(ids => ids.map(id => (window.WizLive.agentSessions[id] || []).map(s => s.status).join()), ROUTED);
        await shot('2-inbox-working');
        assert.ok(entry.working.length >= 8, 'looked while it worked: ' + entry.working.length);
        assert.deepEqual(entry.working.filter(s => s.sec === 'ready' || s.counted), [], 'the chat is not in Inbox, nor its count, while its run goes');
        assert.ok(entry.working.every(s => !s.alert), 'the alert he answered left Inbox');
        assert.deepEqual(entry.routed, ['running', 'running', 'running'], 'each other agent\'s chat is running again in its own list');
        if (phone) {
          await vis('[data-chpill="sent"], [data-chtab="sent"]').click(); await nap(700);
          entry.sent = await look(); await shot('3-sent-working');
          assert.ok(['working', 'sentAll'].includes(entry.sent.sec) && entry.sent.mark.startsWith('working'), 'Sent lists it with the spinner: ' + JSON.stringify(entry.sent));
          await vis('[data-chpill="inbox"], [data-chtab="inbox"]').click();
        }
        for (let i = 0; i < 90 && !(entry.last?.sec === 'ready'); i++) { await nap(500); entry.last = entry.doneAt ? await look() : null; }
        assert.equal(entry.last?.sec, 'ready', 'the answer to his question is in Inbox'); assert.equal(entry.last.mark.startsWith('working'), false);
        await shot('4-answered');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ web, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0].slice(0, 600)), ...(process.env.QA_TRACE ? { trace: report.cases.map(c => c.trace) } : {}) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
