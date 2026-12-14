'use strict';
// Sent's working mark follows the open chat (humanitylabs-org/wizard-ux#2904; Robert, 14 Dec 2026: "On desktop, a newly
// sent chat shows Working in the conversation but has no working mark beside its time in Sent. The mark should appear
// as soon as the conversation shows Working."). A real browser on the served shell, disposable synthetic transport only.
// Desktop 1440x960, Classic and AI apps, Smart inbox on (a running chat waits in Sent). Threads:
//   qa-new   just sent: the shell's row is running; the box files the send under a routed agent whose list isn't loaded
//            yet, and its turn isn't admitted (state unknown). The open chat shows Working.
//   qa-done  an earlier send, done.
// Sent lists qa-new with the working arc beside its time while its chat shows Working (qa-done, read, is in Inbox). Then the run
// ends: the arc goes.
// Screenshots: QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://sent-working-mark-2904.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'sent-working-mark-evidence');
const SHELLS = (process.env.QA_SHELLS || 'classic,aiapps').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
let THREADS, SENT;
const fresh = () => ({
  'qa-new': { title: 'Plan the garden beds', at: now - 5000, status: 'running', msgs: [['user', 'Plan the garden beds for spring', 0]] },
  'qa-done': { title: 'Mac app', at: now - 8 * M, msgs: [['user', 'is the mac app ready?', 0], ['assistant', 'The Mac app build is ready.', 30]] },
});
const sid = c => 'sent_' + c.repeat(24);
const freshSent = () => [
  { id: sid('a'), at: now - 5000, source: 'typed', text: 'Plan the garden beds for spring', route: 'agent', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: 'qa-new', record_id: null, state: 'unknown', wants_reply: true, agent_id: 'scout' },
  { id: sid('c'), at: now - 8 * M, source: 'typed', text: 'is the mac app ready?', route: 'agent', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: 'qa-done', record_id: null, state: 'done', wants_reply: true },
];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0] });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([id, s]) => [id, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: now }])) } });
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const entry = { shell, errors: [], refused: [] }; report.cases.push(entry);
      THREADS = fresh(); SENT = freshSent();
      const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(shell => {
          if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/smart-inbox': true } }) })) localStorage.setItem(k, v);
        }, shell);
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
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
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([id, s]) => raw(id, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = THREADS[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 60;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'desktop.html');
        await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        entry.smart = await page.evaluate(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/smart-inbox'));
        assert.ok(entry.smart, 'Smart inbox is on');
        if (shell === 'aiapps') await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        else await page.evaluate(() => __wux.openChatsList());
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(800);
        const click = sel => page.evaluate(sel => [...document.querySelectorAll(sel)].find(n => n.getClientRects().length).click(), sel);
        await click('[data-chswitch]'); await nap(400); await click('[data-csview="sent"]'); await nap(800);
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-list [data-chsentthread^="qa-new"]')].some(n => n.getClientRects().length), null, { timeout: 10000 });
        await page.evaluate(() => window.WizCore.deeplink.route(location.pathname + '?session=qa-new')); await nap(1500);
        const look = () => page.evaluate(() => {
          const thread = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length);
          const marks = {};
          for (const r of document.querySelectorAll('.ch-list [data-chsentthread]')) if (r.getClientRects().length) {
            const mk = r.querySelector('.ch-ib-mk'), t = r.querySelector('time'), b = mk?.getBoundingClientRect();
            const hit = b && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
            marks[r.dataset.chsentthread.split('@')[0]] = { mark: mk?.dataset.mark || '', time: t?.textContent || '', seen: !!hit && !!mk?.contains(hit) };
          }
          return { chatWorking: !!thread?.querySelector('details.steps.live, .ch-head-mk .ch-spin'), marks };
        });
        entry.working = await look(); await page.screenshot({ path: path.join(out, `${shell}-1-working.png`) });
        assert.ok(entry.working.chatWorking, 'the open chat shows Working ' + JSON.stringify(entry.working));
        assert.ok(/^working/.test(entry.working.marks['qa-new']?.mark || '') && entry.working.marks['qa-new'].seen, 'its Sent row has the working arc beside its time ' + JSON.stringify(entry.working.marks));
        assert.ok(!/^working/.test(entry.working.marks['qa-done']?.mark || ''), 'the done send has no arc');
        // The run ends: no arc in Sent, and the chat no longer says Working.
        Object.assign(THREADS['qa-new'], { status: 'completed', at: Date.now(), msgs: [...THREADS['qa-new'].msgs, ['assistant', 'Here is the plan for the beds.', 50]] });
        SENT = SENT.map(r => r.id === sid('a') ? { ...r, state: 'done' } : r);
        await page.evaluate(() => { window.WizLive?.refresh?.(); window.WizLive?.sentLog?.fresh?.(); });
        await page.waitForFunction(() => !document.querySelector('.ch-list [data-chsentthread^="qa-new"] .ch-ib-mk[data-mark^="working"]'), null, { timeout: 20000 }).catch(() => {});
        await nap(800);
        entry.done = await look(); await page.screenshot({ path: path.join(out, `${shell}-2-done.png`) });
        assert.ok(!/^working/.test(entry.done.marks['qa-new']?.mark || ''), 'run ended: no working arc ' + JSON.stringify(entry.done.marks));
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, shell + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.shell + ': ' + String(c.failure).split('\n')[0]), seen: report.cases.map(c => [c.shell, c.working, c.done]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
