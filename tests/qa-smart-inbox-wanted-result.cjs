'use strict';
// Smart inbox brings the results he wants to Inbox (wizard-ux issue 2377; James, 4 Dec 2026: "If I ask Philosopher a
// question, 100% of the time I want to see his response."). Disposable synthetic transport only, Smart inbox on. Phone
// 412x915 and the Classic desktop (1440x960). Agents: the main agent, Philosopher (host profile) and Private (restricted).
//   qa-phil-cold   Philosopher fyi, no Sent row names it (his ask went through main)            → Inbox
//   qa-phil-squid  Philosopher, his Should've notified me on an older turn, then a new reply   → Inbox
//   qa-phil-quiet  Philosopher, his Didn't need me on an older turn, then a new reply          → Sent (his vote holds)
//   qa-priv        Private agent done, no Sent row                                             → Inbox
//   qa-call        main, 📞 call summary (status line subject Meetings), no Sent row, fyi      → Inbox
//   qa-sec         main, agent-started fyi notice, no Sent row                                 → Sent
//   qa-ask         main, "send this to the philosopher", answered done                         → Inbox
//   qa-home        main, "fix the Home widget freeze, tell me when it's done", answered done   → Inbox
//   qa-tag         main, his send, fyi "hasn't been started yet…", his Didn't need me lapsed   → Sent
//   qa-attach      main, his send, fyi "now part of the bigger photo-attach job"               → Sent
//   qa-jump        main, check ask, his Didn't need me on an older turn                       → Sent
//   qa-block       main, needs you, his Didn't need me on an older turn                       → Inbox
//   qa-notice      main, agent-started fyi, his Should've notified me on an older turn        → Inbox
// A main-agent Didn't need me on a thread titled like the Philosopher's (learning) never moves his threads out.
// QA_WEB=<main checkout>/web: the same box on the old shell (the bug: the Philosopher, Private and call threads in Sent).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://smart-inbox-wanted-2377.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'smart-inbox-wanted-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), EXPECT = process.env.QA_EXPECT || 'fixed';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const MAIN = { id: 'hermes', label: 'Wizard', is_default: true, status: 'running', harness: 'hermes' };
const AGENTS = [MAIN,
  { id: 'philosopher', label: 'Philosopher', route: 'host-profile', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'p', hue: 40 } },
  { id: 'private', label: 'Private', route: 'restricted', harness: 'hermes', privacy: 'private', status: 'running', appearance: { glyph: 'l', hue: 280 } }];
const att = (state, ask, extra) => ({ state, ask, ...extra });
const T = {
  hermes: {
    'qa-call': { title: '📞 Steve Witty', at: now - 7 * M, answer: 'Call summary: three follow-ups.', attention: att('fyi', 'Call summary is ready.', { subject: 'Meetings' }) },
    'qa-sec': { title: 'Security patch window', at: now - 8 * M, answer: 'Patch window tonight at 2am.', attention: att('fyi', 'Patch window tonight.') },
    'qa-ask': { title: 'Philosopher request', at: now - 30 * M, answer: 'Sent it to the Philosopher.', attention: att('done', 'Sent it to the Philosopher.') },
    'qa-old-cold': { title: 'AI Cold War perspective', at: now - 300 * M, answer: 'Queued.', attention: att('fyi', 'Queued.') },
    'qa-home': { title: 'Home widget freeze', at: now - 9 * M, answer: 'Fixed and running on your box.', attention: att('done', 'Fixed and running on your box.') },
    'qa-tag': { title: 'Tag list double header', at: now - 10 * M, answer: "Hasn't been started yet, waiting in the builder's normal queue.", attention: att('fyi', "Hasn't been started yet, waiting in the builder's normal queue.") },
    'qa-attach': { title: 'Attach menu order', at: now - 11 * M, answer: 'This is now part of the bigger photo-attach job.', attention: att('fyi', 'Now part of the bigger photo-attach job.') },
    'qa-jump': { title: 'Jump pill over message box', at: now - 12 * M, answer: 'Moved the pill up. Say if it reads well.', attention: att('check', 'Say if it reads well.') },
    'qa-block': { title: 'Calendar access', at: now - 13 * M, answer: 'Which calendar should I use?', attention: att('needs_you', 'Which calendar should I use?') },
    'qa-notice': { title: 'Backup report', at: now - 14 * M, answer: 'Backup finished, 4.2 GB.', attention: att('fyi', 'Backup finished, 4.2 GB.') },
  },
  philosopher: {
    'qa-phil-cold': { title: 'AI Cold War perspective', at: now - 3 * M, answer: 'Here are my thoughts on the AI Cold War.', attention: att('fyi', 'Some thoughts.') },
    'qa-phil-squid': { title: 'Squid fishing tips', at: now - 4 * M, answer: 'One more thought on squid.', attention: att('fyi', 'One more thought.') },
    'qa-phil-quiet': { title: 'Morning musings', at: now - 5 * M, answer: 'Another musing.', attention: att('fyi', 'Another musing.') },
  },
  private: { 'qa-priv': { title: 'Mizel riff', at: now - 6 * M, answer: 'Riff processed: five ideas.', attention: att('done', 'Riff processed.') } },
};
const ownerOf = id => Object.keys(T).find(a => T[a][id]);
// His votes: each on an older turn than the agent's newest reply (the per-turn vote has lapsed).
const VOTES = [
  { thread_id: 'qa-phil-squid', turn: 'm-old', vote: 'needed', at: now - 20 * M, agent: 'philosopher' },
  { thread_id: 'qa-phil-quiet', turn: 'm-old', vote: 'not_needed', at: now - 20 * M, agent: 'philosopher' },
  { thread_id: 'qa-old-cold', turn: 'm-old', vote: 'not_needed', at: now - 200 * M, title: 'AI Cold War perspective', said: 'AI Cold War perspective' },
  { thread_id: 'qa-tag', turn: 'm-old', vote: 'not_needed', at: now - 20 * M },
  { thread_id: 'qa-jump', turn: 'm-old', vote: 'not_needed', at: now - 20 * M },
  { thread_id: 'qa-block', turn: 'm-old', vote: 'not_needed', at: now - 20 * M },
  { thread_id: 'qa-notice', turn: 'm-old', vote: 'needed', at: now - 20 * M },
];
const mine = (c, at, thread, text, state = 'done') => ({ id: 'sent_' + c.repeat(24), at, source: 'orb', text, route: 'agent', decided_by: 'owner_words', rules_matched: ['task_verb'], tags: [], urgent: false, thread_id: thread, record_id: null, state, wants_reply: true });
const SENT = [
  mine('a', now - 31 * M, 'qa-ask', 'Send this to the philosopher and have him message me in a thread with his thoughts'),
  mine('b', now - 40 * M, 'qa-home', "Fix the Home widget freeze, tell me when it's done"),
  mine('c', now - 41 * M, 'qa-tag', 'Fix the double header on the tag list'),
  mine('d', now - 42 * M, 'qa-attach', 'Put Photo first in the attach menu'),
  mine('e', now - 43 * M, 'qa-jump', 'Move the jump pill above the message box', 'needs_you'),
  mine('f', now - 44 * M, 'qa-block', 'Set up calendar access', 'needs_you'),
];
const WANT = { inbox: ['qa-ask', 'qa-block', 'qa-call', 'qa-home', 'qa-notice', 'qa-phil-cold', 'qa-phil-squid', 'qa-priv'], sent: ['qa-attach', 'qa-jump', 'qa-old-cold', 'qa-phil-quiet', 'qa-sec', 'qa-tag'] };
const raw = (id, t, agent) => ({ id, title: t.title, runtime: 'direct', status: 'completed', updated_at: iso(t.at), updatedAt: iso(t.at), last_active: t.at / 1000, message_count: 2, messageCount: 2,
  preview: t.answer, preview_role: 'assistant', last_assistant_at: iso(t.at), wizard_attention: t.attention, ...(agent !== 'hermes' ? { agent } : {}) });
(async () => {
  const report = { origin, web, cases: [] };
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}-${EXPECT}`;
      const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/desktop-chats': true, 'wizard/smart-inbox': true } }) })) localStorage.setItem(k, v);
        }, { shell });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          const one = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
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
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
          if (p === '/wizard/v1/attention-votes') return r.fulfill({ json: { votes: VOTES } });
          const av = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(p);
          if (av) { const id = decodeURIComponent(av[1]); return r.fulfill({ json: { votes: VOTES.filter(v => v.thread_id === id).map(v => ({ turn: v.turn, vote: v.vote, at: v.at })) } }); }
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/hermes/api/sessions') {
            const agent = u.searchParams.get('agent') || 'hermes';
            return r.fulfill({ json: { data: Object.entries(T[agent] || {}).map(([id, t]) => raw(id, t, agent)), has_more: false } });
          }
          if (one) {
            const id = decodeURIComponent(one[1]), agent = u.searchParams.get('agent') || ownerOf(id), t = T[agent]?.[id];
            if (!t) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: one[2] ? { messages: [{ role: 'user', content: 'Synthetic ask', timestamp: t.at / 1000 - 60 }, { role: 'assistant', content: t.answer, timestamp: t.at / 1000 }] } : { session: raw(id, t, agent) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/smart-inbox'), null, { timeout: 15000 });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok && (window.WizLive.agentSessions?.philosopher || []).length && (window.WizLive.agentSessions?.private || []).length, null, { timeout: 15000 });
        // The vote list is read on the lists' first ask; read it now and repaint.
        await page.evaluate(async () => { await window.WizCore?.attentionVotes?.readList?.(true); window.WizLive?.emit?.(); });
        await nap(1500);
        const L = '.ch-list', vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const ids = () => page.evaluate(() => [...(window.WizCore.inboxIds(window.WizLive) || [])].sort());
        entry.inbox = await ids();
        entry.inboxDrawn = await page.evaluate(L => [...new Set([...document.querySelectorAll(`${L} [data-chopen]`)].filter(n => n.getClientRects().length && !n.closest('.ch-st')).map(n => n.dataset.chopen))].sort(), L);
        await shot('1-inbox');
        // Classic: the list switch; the phone: the Inbox / Sent / Archived tabs under the list.
        if (await page.locator('[data-chswitch]').filter({ visible: true }).count()) { await vis('[data-chswitch]').click(); await vis('[data-csview="sent"]').click(); }
        else await vis('[data-chpill="sent"]').click();
        await nap(1000);
        entry.sent = await page.evaluate(L => [...new Set([...document.querySelectorAll(`${L} .ch-st [data-chsentthread]`)].filter(n => n.getClientRects().length).map(n => (n.dataset.chsentthread || '').split('@')[0]))].sort(), L);
        await shot('2-sent');
        const want = EXPECT === 'fixed' ? WANT : null;
        if (want) {
          assert.deepEqual(entry.inbox.filter(id => /^qa-/.test(id)), want.inbox, 'Inbox ' + JSON.stringify(entry.inbox));
          for (const id of want.inbox) assert.ok(entry.inboxDrawn.includes(id), `${id} drawn in Inbox ` + JSON.stringify(entry.inboxDrawn));
          for (const id of want.sent) assert.ok(entry.sent.includes(id), `${id} in Sent ` + JSON.stringify(entry.sent));
          assert.deepEqual(entry.sent.filter(id => entry.inbox.includes(id)), [], 'never in both');
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.deepEqual(entry.refused.filter(x => x.reason === 'unexpected-write'), [], 'no unexpected writes');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, `report-${EXPECT}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ expect: EXPECT, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 3).join(' | ')),
    lists: report.cases.map(c => [c.stem, { inbox: c.inbox, sent: c.sent }]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
