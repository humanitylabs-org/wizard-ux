'use strict';
// Sent leaves out archived and hidden threads the list never loaded (wizard-ux issue 2187; James, 30 Nov 2026: "when
// I go to the sent box, there's still 39 threads in processed"). Disposable synthetic transport only. Phone 412x915
// and the Classic desktop (1440x960). The shell lists only the newest 50 archived threads, so an older archived thread
// has no list row; the box's Sent log says what each row's thread is now (thread_archived / thread_hidden, Agent Service
// GET /wizard/v1/sent).
//   qa-open      a finished chat he sent into, listed                               → Sent › Processed
//   qa-run       he sent again and it is working now                                 → Sent › Working
//   qa-old-arch  archived long ago, not listed, the box says thread_archived         → not in Sent
//   qa-helper    a background task's hidden worker, done, the box says thread_hidden  → not in Sent
//   qa-bg-run    a background task's hidden worker, still running (thread_hidden)     → Sent › Working ("Call mom")
// QA_BOX=old: the box sends no thread state (an older Agent Service): Sent stays as it was (every group shown).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-sent-archived-2187.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-sent-archived-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), OLD_BOX = process.env.QA_BOX === 'old';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, DAY = 864e5;
const THREADS = {
  'qa-open': { title: 'Lyon trip', at: now - 4 * M, quiet: true, attention: { state: 'fyi', ask: 'Booked.' }, msgs: [['user', 'Book the 9:04 to Lyon', 0], ['assistant', 'Booked: the 9:04 train, seat 42.', 20]] },
  'qa-run': { title: 'Photo folder', at: now - 2 * M, status: 'running', msgs: [['user', 'Clean the photo folder', 0], ['assistant', 'Looking at it.', 20]] },
};
const sid = c => 'sent_' + c.repeat(24), rid = c => 'inbox_' + c.repeat(24);
const S = (c, at, thread, text, extra) => ({ id: sid(c), at, source: 'orb', text, route: 'agent', decided_by: 'owner_words', rules_matched: ['task_verb'], tags: [], urgent: false, thread_id: thread, record_id: null, state: 'done', wants_reply: false, quiet: true, ...extra });
const box = (flags) => OLD_BOX ? {} : flags;
const SENT = [
  S('a', now - 2 * M, 'qa-run', 'Keep the RAW files', { route: 'thread', state: 'running' }),
  S('e', now - 3 * M, 'qa-bg-run', 'Note to self: call mom about Sunday lunch', { route: 'dump', record_id: rid('e'), state: 'running', ...box({ thread_hidden: true }) }),
  S('1', now - 4 * M, 'qa-open', 'Book the 9:04 to Lyon', { route: 'thread' }),
  S('2', now - 40 * DAY, 'qa-old-arch', 'Matrix fit: compare the three boards', { ...box({ thread_archived: true }) }),
  S('3', now - 41 * DAY, 'qa-old-arch', 'Start the Matrix fit research', { ...box({ thread_archived: true }) }),
  S('4', now - 9 * DAY, 'qa-helper', 'Note to self: renew the passport', { route: 'dump', record_id: rid('4'), ...box({ thread_hidden: true }) }),
];
const RECORDS = () => [{ id: rid('e'), agent: 'hermes', thread_id: 'qa-bg-run', state: 'running', kind: 'note', title: 'Call mom', last_update: 'Adding the reminder', created_at: now - 3 * M, updated_at: now - 2 * M }];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0],
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([id, s]) => [id, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: now }])) } });
// QA_SEED=<file>: write the Sent rows and thread states for a real Agent Service to serve (QA_SENT_URL), then stop.
if (process.env.QA_SEED) { fs.writeFileSync(process.env.QA_SEED, JSON.stringify({ rows: SENT.map(({ thread_archived, thread_hidden, state, ...r }) => ({ ...r, ...(state === 'running' ? { route: r.route } : {}) })), states: Object.fromEntries(SENT.filter(r => r.thread_archived || r.thread_hidden).map(r => [r.thread_id, { archived: !!r.thread_archived, hidden: !!r.thread_hidden }])) })); process.exit(0); }
const report = { origin, web, oldBox: OLD_BOX, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}-${OLD_BOX ? 'oldbox' : 'box'}`;
      const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true } }) })) localStorage.setItem(k, v);
        }, { shell });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (['PUT', 'PATCH'].includes(method) && ['/wizard/v1/channels/read', '/wizard/v1/ui-preferences'].includes(p)) return r.fulfill({ json: {} });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          // QA_SENT_URL: the Sent log (and its thread_archived / thread_hidden marks) from a real Agent Service seeded with
          // these rows and a state.db (QA_SEED); only each row's live state stays the fixture's (that box has no queue).
          if (p === '/wizard/v1/sent' && process.env.QA_SENT_URL) {
            const real = await (await fetch(process.env.QA_SENT_URL)).json(), st = new Map(SENT.map(x => [x.id, x.state]));
            return r.fulfill({ json: { ...real, rows: real.rows.map(x => ({ ...x, state: st.get(x.id) || x.state })) } });
          }
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: RECORDS(), check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          // The list: only the open threads (the archived one is past the newest 50, the hidden ones are never listed).
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([id, s]) => raw(id, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = THREADS[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const L = '.ch-list', vis = sel => page.locator(sel).filter({ visible: true }).first();
        await vis('[data-chopen="qa-run"]').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1500);
        // Inbox ▾ → Sent (the list's view switcher).
        await vis('[data-chswitch]').click(); await vis('[data-csview="sent"]').click(); await nap(800);
        await page.waitForFunction(() => { const b = [...document.querySelectorAll('[data-chswitch]')].find(n => n.getClientRects().length); return b && b.textContent.trim().startsWith('Sent'); }, null, { timeout: 8000 });
        await vis(`${L} .ch-st [data-part="thread-row"]`).waitFor({ timeout: 8000 });
        entry.sent = await page.evaluate(L => [...document.querySelectorAll(`${L} [data-part="thread-row"]`)].filter(n => n.getClientRects().length && n.closest('.ch-st')).map(n => ({
          key: n.dataset.chsentthread || '', title: n.querySelector('.ch-ib-t')?.innerText.trim() || '', sec: n.closest('section')?.dataset.sec || '' })), L);
        entry.processedCount = await page.evaluate(L => [...document.querySelectorAll(`${L} section[data-sec="sentProcessed"] .ch-sec-h small`)].find(n => n.getClientRects().length)?.innerText || '', L);
        await page.evaluate(() => document.fonts.ready); await nap(300);
        await page.screenshot({ path: path.join(out, `${stem}-sent.png`) });
        const keys = entry.sent.map(r => r.key);
        if (OLD_BOX) assert.deepEqual(keys, ['qa-run', 'qa-bg-run', 'qa-open', 'qa-helper', 'qa-old-arch'], 'an older box (no thread state): Sent as before ' + JSON.stringify(entry.sent));
        else {
          assert.deepEqual(keys, ['qa-run', 'qa-bg-run', 'qa-open'], 'archived and finished hidden threads are not in Sent ' + JSON.stringify(entry.sent));
          assert.deepEqual(entry.sent.map(r => r.sec), ['sentWorking', 'sentWorking', 'sentProcessed']);
          assert.equal(entry.sent.find(r => r.key === 'qa-bg-run').title, 'Call mom', 'a running background task stays under Working with its task title');
          assert.equal(entry.processedCount, '1', 'Processed counts only the open thread');
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.deepEqual(entry.refused.filter(x => x.reason === 'unexpected-write'), [], 'no unexpected writes');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, `report-${OLD_BOX ? 'oldbox' : 'box'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ oldBox: OLD_BOX, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), sent: report.cases.map(c => [c.stem, (c.sent || []).map(r => `${r.sec}:${r.key}`)]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
