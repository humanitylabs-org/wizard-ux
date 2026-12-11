'use strict';
// Smart inbox: a thread he replies to leaves Inbox at once (humanitylabs-org/wizard-ux#2818, regression from
// humanitylabs-org/wizard-ux#2803; James's rule from issues 1990 / 2123), in a real browser. Disposable synthetic
// transport only. Phone 412x915 and the Classic desktop Chats (1440x960), `wizard/smart-inbox` on. Three answered
// chats in Inbox (answers to his words: qa-new, qa-mine, qa-old). He opens qa-mine from Inbox and replies; on the phone
// he steps back to the list. Sampled every 100 ms while the agent works: qa-mine is not an Inbox row (nor in the Inbox
// ids / count) and the Sent tab lists it (working chats first) with the spinner. When the run ends Smart inbox places it as
// usual (an answer to his words: Inbox again). The open-chat hold of humanitylabs-org/wizard-ux#2803 stays for Smart
// inbox off (tests/qa-open-chat-stays.cjs).
// Negative control: QA_WEB=<origin/main's web> fails (qa-mine stays in Inbox with a spinner for the whole run).
// Usage: QA_PLAYWRIGHT=<module> QA_CHROMIUM=/usr/bin/chromium [QA_OUT=dir] [QA_SHELLS=phone,classic] node tests/qa-smart-inbox-reply-leaves.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://smart-inbox-reply-leaves.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'smart-inbox-reply-leaves-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const WORK_MS = 8000;   // how long the fake run works before it answers
let THREADS, SENT;
const fresh = () => ({
  'qa-new': { title: 'Dinner plans', at: now - 2 * M, msgs: [['user', 'where should we eat?', 0], ['assistant', 'Try the Thai place on 5th.', 30]] },
  'qa-mine': { title: 'Meet Wizard', at: now - 10 * M, msgs: [['user', 'hi', 0], ['assistant', 'Hi! I am your Wizard.', 30]] },
  'qa-old': { title: 'Packing list', at: now - 30 * M, msgs: [['user', 'packing list for Tokyo', 0], ['assistant', 'Passport, adapter, rain jacket.', 30]] },
});
const sid = c => 'sent_' + c.repeat(24);
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0],
  // the run's receipt, as the Agent Service lists it: the outbox's hold releases to it once it settles
  ...(s.run ? { wizard_run_id: s.run.id, wizard_last_run_status: s.status === 'running' ? 'running' : 'completed', wizard_last_run_idempotency_key: s.run.key } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([id, s]) => [id, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: now + 60e3 }])) } });
const report = { web, cases: [] };
(async () => {
  const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = shell;
      const entry = { stem, errors: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); SENT = Object.entries(THREADS).map(([id, s], i) => ({ id: sid(String.fromCharCode(97 + i)), at: s.at - 60e3, source: 'typed', text: s.msgs[0][1], route: 'thread', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: id, record_id: null, state: 'done', wants_reply: true, answer: s.msgs[1][1] }));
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
          const t = Date.now(), s = THREADS[thread]; runN++;
          Object.assign(s, { status: 'running', at: t, run: { id: 'run-qa-' + runN, key }, msgs: [...s.msgs, ['user', text, 60]] });
          SENT = [{ id: sid(String(runN)), at: t, source: 'typed', text, route: 'thread', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: thread, record_id: null, state: 'running', wants_reply: true }, ...SENT];
          entry.runAt = t;
          setTimeout(() => {
            Object.assign(s, { status: 'completed', at: Date.now(), msgs: [...s.msgs, ['assistant', 'Here you go: three ideas for the weekend.', 90]] });
            SENT = SENT.map(r => r.thread_id === thread ? { ...r, state: 'done', answer: 'Here you go' } : r);
            entry.doneAt = Date.now();
          }, WORK_MS);
          return 'run-qa-' + runN;
        };
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) return r.abort();
          const body = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, p });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: body } });
            if (method === 'POST' && /\/runs$/.test(p)) { const thread = body?.session_id || body?.sessionId; const h = q.headers(), id = startRun(thread, String(body?.input || body?.text || ''), h['idempotency-key'] || body?.idempotency_key || body?.idempotencyKey || ''); return r.fulfill({ json: { run_id: id, id, status: 'running', session_id: thread } }); }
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
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([id, s]) => raw(id, s)), has_more: false } });
          const ev = /^\/wizard\/hermes\/v1\/runs\/([^/]+)\/events$/.exec(p);
          if (ev) return r.fulfill({ status: 200, contentType: 'text/event-stream', body: THREADS['qa-mine'].status === 'running' ? ': working\n\n' : 'event: run.completed\ndata: {"status":"completed"}\n\n' });
          const rm = /^\/wizard\/hermes\/v1\/runs\/([^/]+)$/.exec(p);
          if (rm) { const s = THREADS['qa-mine']; return r.fulfill({ json: { run_id: rm[1], status: s.status === 'running' ? 'running' : 'completed' } }); }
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
        // The Inbox list as drawn: each visible row of the Inbox section, in order, with its marker.
        await page.evaluate(() => {
          window.__stay = { samples: [], on: false };
          const look = () => {
            const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length);
            const sw = [...document.querySelectorAll('[data-chswitch]')].find(n => n.getClientRects().length);
            const rows = list ? [...list.querySelectorAll('section.ch-sec[data-sec="ready"] [data-chopen]')].filter(n => n.getClientRects().length).map(n => ({ id: n.dataset.chopen, mark: n.closest('.ch-row-wrap')?.querySelector('[data-mark]')?.dataset.mark || '' })) : null;
            const elsewhere = list ? [...list.querySelectorAll('section.ch-sec[data-sec]:not([data-sec="ready"]) [data-chopen="qa-mine"]')].filter(n => n.getClientRects().length).map(n => n.closest('section').dataset.sec) : [];
            let ids = []; try { ids = [...(window.WizCore.inboxIds?.() || [])]; } catch (_) {}
            return { t: Date.now(), list: !!list, tab: sw ? sw.textContent.trim().split(/\s/)[0] : '', rows, elsewhere, ids };
          };
          const tick = () => { if (window.__stay.on) window.__stay.samples.push(look()); setTimeout(tick, 100); };
          window.__stayLook = look; tick();
        });
        entry.before = await page.evaluate(() => window.__stayLook());
        assert.deepEqual(entry.before.rows.map(r => r.id), ['qa-new', 'qa-mine', 'qa-old'], 'three chats in Inbox, newest first ' + JSON.stringify(entry.before));
        await shot('1-inbox');
        // He opens qa-mine from Inbox (a tap on its row) and sends in it.
        await page.evaluate(() => [...document.querySelectorAll('[data-chopen="qa-mine"]')].find(n => n.getClientRects().length).click());
        const ta = page.locator('.ch-compose textarea').filter({ visible: true }).last();
        await ta.waitFor({ timeout: 10000 }); await nap(800);
        await page.evaluate(() => { window.__stay.on = true; });
        await ta.click(); await ta.fill('what should I do this weekend?'); await page.locator('.ch-compose .ch-send').filter({ visible: true }).last().click();
        entry.sentAt = Date.now();
        await page.waitForFunction(() => window.__stay.samples.length > 3, null, { timeout: 5000 });
        // On the phone he steps back to the list (the thread's Back) while it works; on desktop the list sits beside it.
        if (phone) { await nap(600); await page.locator('[data-chback]').filter({ visible: true }).first().click(); }
        await nap(1500); await shot('2-inbox-working');
        // Sent tab mid-run (the phone's Inbox · Sent pills; the Classic Desks list switches lists from its title's menu):
        // where is qa-mine, with which mark.
        if (phone) {
        await page.evaluate(() => { window.__stay.on = false; });
        await page.locator('[data-chpill="sent"], [data-chtab="sent"]').filter({ visible: true }).first().click(); await nap(700);
        entry.sentLook = await page.evaluate(() => { const n = [...document.querySelectorAll('[data-chopen="qa-mine"]')].find(x => x.getClientRects().length); return n ? { sec: n.closest('section')?.dataset.sec || '', mark: n.closest('.ch-row-wrap')?.querySelector('[data-mark]')?.dataset.mark || '' } : null; });
        await shot('3-sent-working');
        await page.locator('[data-chpill="inbox"], [data-chtab="inbox"]').filter({ visible: true }).first().click(); await nap(500);
        await page.evaluate(() => { window.__stay.on = true; });
        }
        const endBy = Date.now() + WORK_MS + 15000;
        while (Date.now() < endBy && !entry.doneAt) await nap(200);
        assert.ok(entry.doneAt, 'the run started and answered: ' + JSON.stringify(entry.writes.slice(-8)));
        await page.evaluate(() => window.WizLive?.refresh?.());
        await nap(2500); await shot('4-answered');
        await page.evaluate(() => { window.__stay.on = false; });
        const samples = await page.evaluate(() => window.__stay.samples);
        entry.samples = samples.length;
        // Every sample while the agent works and he looks at the list: qa-mine is not in Inbox (nor its ids / count).
        const listed = samples.filter(s => s.list && s.rows);
        entry.listedSamples = listed.length;
        assert.ok(listed.length >= 20, 'the list was on screen while the agent worked (' + listed.length + ' samples)');
        const working = listed.filter(s => s.t >= entry.sentAt + 1500 && s.t <= entry.doneAt - 300);
        const stuck = working.filter(s => s.rows.some(r => r.id === 'qa-mine') || s.elsewhere.length || s.ids.includes('qa-mine'));
        entry.workingSamples = working.length; entry.stuck = stuck.slice(0, 3);
        assert.ok(working.length >= 10, 'samples while working: ' + working.length);
        assert.equal(stuck.length, 0, `qa-mine stayed in Inbox in ${stuck.length}/${working.length} working samples: ` + JSON.stringify(stuck.slice(0, 3)));
        const others = working.filter(s => JSON.stringify(s.rows.map(r => r.id)) !== JSON.stringify(['qa-new', 'qa-old']));
        assert.equal(others.length, 0, 'the other two stay in Inbox: ' + JSON.stringify(others.slice(0, 2)));
        // Sent › Working lists it, with the spinner, while it runs.
        if (phone) {
          assert.ok(entry.sentLook, 'qa-mine is a row of Sent while it runs');
          // (Sent is one flat list, working chats first: wizard-ux issue 2483)
          assert.ok(['working', 'sentAll'].includes(entry.sentLook.sec), 'qa-mine is a Sent row: ' + JSON.stringify(entry.sentLook));
          assert.ok(String(entry.sentLook.mark).startsWith('working'), 'with the spinner: ' + JSON.stringify(entry.sentLook));
        }
        // When the run ends Smart inbox places it as usual: an answer to his words is Inbox, no spinner.
        // (the Sent log, which says how the run ended, is re-read every 15 s)
        await page.waitForFunction(() => window.__stayLook().rows?.some(r => r.id === 'qa-mine'), null, { timeout: 25000 });
        const last = entry.last = await page.evaluate(() => window.__stayLook());
        assert.ok(!String(last.rows.find(r => r.id === 'qa-mine')?.mark || '').startsWith('working'), 'no spinner once it answered');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ web, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0].slice(0, 600)), ...(process.env.QA_TRACE ? { trace: report.cases.map(c => c.trace) } : {}),
    seen: report.cases.map(c => ({ shell: c.stem, samples: c.samples, listed: c.listedSamples, working: c.workingSamples, before: c.before?.rows?.map(r => r.id), last: c.last?.rows, after: c.after?.rows?.map(r => r.id) })) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
