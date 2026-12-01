'use strict';
// Sent leaves out another agent's archived or hidden threads, and keeps them out (wizard-ux issue 2254; James, 1 Dec
// 2026: "there are these threads in Sent that I can't get rid of"). Disposable synthetic transport only. Phone 412x915
// and the Classic desktop (1440x960). Agents: the main agent, Philosopher (host profile) and Private (restricted, its
// home sealed). The box's Sent log says what each row's thread is now (thread_archived / thread_hidden, Agent Service
// GET /wizard/v1/sent), for a routed row read from that agent's own runtime (wizard-agent-service PR for #2254).
//   qa-open        main, open                                                        → Sent › Processed
//   qa-dot         main, titled ".", archived (not listed)                           → not in Sent
//   qa-phil-open   Philosopher, open, in its list                                    → Sent › Processed
//   qa-phil-talk   Philosopher, open, in its list; archived from its Sent row here   → leaves at once and stays out
//   qa-phil-old    Philosopher, archived long ago (not in its list)                  → not in Sent
//   qa-rec         Private "Recording · Mon", hidden in its runtime (never listed)    → not in Sent
// QA_BOX=old: the box marks only main-agent threads (Agent Service before the fix): the routed ones stay in Processed,
// and the archived Philosopher thread comes back once its list stops holding it. That is the bug.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-sent-routed-2254.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-sent-routed-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), OLD_BOX = process.env.QA_BOX === 'old';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, DAY = 864e5;
const MAIN = { id: 'hermes', label: 'Wizard', is_default: true, status: 'running', harness: 'hermes' };
const AGENTS = [MAIN,
  { id: 'philosopher', label: 'Philosopher', route: 'host-profile', harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: 'p', hue: 40 } },
  { id: 'private', label: 'Private', route: 'restricted', harness: 'hermes', privacy: 'private', status: 'running', appearance: { glyph: 'l', hue: 280 } }];
const sid = c => 'sent_' + c.repeat(24);
const S = (c, at, thread, text, extra) => ({ id: sid(c), at, source: 'orb', text, route: 'agent', decided_by: 'owner_words', rules_matched: ['task_verb'], tags: [], urgent: false, thread_id: thread, record_id: null, state: 'done', wants_reply: false, quiet: true, ...extra });
(async () => {
  const report = { origin, web, oldBox: OLD_BOX, cases: [] };
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}-${OLD_BOX ? 'oldbox' : 'box'}`;
      const entry = { stem, errors: [], refused: [], archived: [] }; report.cases.push(entry);
      // Each runtime's threads: what its list shows and what it is now. The list of an agent never shows a hidden thread
      // or (Private's sealed home, or past the newest 50) an archived one.
      const T = {
        hermes: { 'qa-open': { title: 'Lyon trip', at: now - 4 * M }, 'qa-dot': { title: '.', at: now - 2 * DAY, archived: true } },
        philosopher: { 'qa-phil-open': { title: 'Free will', at: now - 6 * M }, 'qa-phil-talk': { title: 'Philosophy talk', at: now - 5 * M }, 'qa-phil-old': { title: 'Stoics', at: now - 30 * DAY, archived: true } },
        private: { 'qa-rec': { title: 'Recording · Mon', at: now - 3 * DAY, hidden: true } },
      };
      const ownerOf = id => Object.keys(T).find(a => T[a][id]);
      const SENT = [
        S('1', now - 4 * M, 'qa-open', 'Book the 9:04 to Lyon'),
        S('2', now - 5 * M, 'qa-phil-talk', 'Talk to me about the Stoics again', { agent_id: 'philosopher', chosen_by: 'owner_words' }),
        S('3', now - 6 * M, 'qa-phil-open', 'Do we have free will?', { agent_id: 'philosopher', chosen_by: 'owner_words' }),
        S('4', now - 2 * DAY, 'qa-dot', '.'),
        S('5', now - 3 * DAY, 'qa-rec', 'Keep this recording', { agent_id: 'private', chosen_by: 'owner_words' }),
        S('6', now - 30 * DAY, 'qa-phil-old', 'What did the Stoics say about anger?', { agent_id: 'philosopher', chosen_by: 'owner_words' }),
      ];
      // The box's marks: every thread from its own runtime; QA_BOX=old marks main-agent threads only.
      const sentPage = () => ({ rows: SENT.map(r => {
        const a = r.agent_id || 'hermes', t = T[a]?.[r.thread_id];
        if (!t || (OLD_BOX && a !== 'hermes')) return r;
        return { ...r, ...(t.archived ? { thread_archived: true } : {}), ...(t.hidden ? { thread_hidden: true } : {}) };
      }), next: null, check: null });
      const raw = (id, t, agent) => ({ id, title: t.title, runtime: 'direct', status: 'completed', updated_at: iso(t.at), updatedAt: iso(t.at), last_active: t.at / 1000, message_count: 2, messageCount: 2,
        preview: 'Done.', preview_role: 'assistant', archived: !!t.archived, wizard_quiet_reply: true, ...(agent !== 'hermes' ? { agent } : {}) });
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
          const one = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (['PUT', 'PATCH'].includes(method) && ['/wizard/v1/channels/read', '/wizard/v1/ui-preferences'].includes(p)) return r.fulfill({ json: {} });
            // Archive: the owning agent's runtime (agent=<id>), as the Service routes it.
            if (method === 'PATCH' && one && !one[2]) {
              const id = decodeURIComponent(one[1]), agent = u.searchParams.get('agent') || 'hermes', t = T[agent]?.[id], body = q.postDataJSON() || {};
              entry.archived.push({ id, agent, body });
              if (!t) return r.fulfill({ status: 404, json: { error: 'not_found' } });
              Object.assign(t, typeof body.archived === 'boolean' ? { archived: body.archived } : {}, typeof body.hidden === 'boolean' ? { hidden: body.hidden } : {});
              return r.fulfill({ json: { session: raw(id, t, agent) } });
            }
            if (method === 'POST' && p.startsWith('/wizard/v1/agent-inbox')) return r.fulfill({ json: { ok: true } });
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
          if (p === '/wizard/v1/sent') return r.fulfill({ json: sentPage() });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          // Each agent's list: its open threads only (a hidden one never; an archived one is past what the list loads).
          if (p === '/wizard/hermes/api/sessions') {
            const agent = u.searchParams.get('agent') || 'hermes';
            return r.fulfill({ json: { data: Object.entries(T[agent] || {}).filter(([, t]) => !t.archived && !t.hidden).map(([id, t]) => raw(id, t, agent)), has_more: false } });
          }
          if (one) {
            const id = decodeURIComponent(one[1]), agent = u.searchParams.get('agent') || ownerOf(id), t = T[agent]?.[id];
            if (!t) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: one[2] ? { messages: [{ role: 'user', content: 'Synthetic ask', timestamp: t.at / 1000 - 60 }, { role: 'assistant', content: 'Done.', timestamp: t.at / 1000 }] } : { session: raw(id, t, agent) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const L = '.ch-list', vis = sel => page.locator(sel).filter({ visible: true }).first();
        await vis('[data-chopen="qa-open"]').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok && (window.WizLive.agentSessions?.philosopher || []).length, null, { timeout: 15000 }); await nap(1500);
        await vis('[data-chswitch]').click(); await vis('[data-csview="sent"]').click(); await nap(800);
        await page.waitForFunction(() => { const b = [...document.querySelectorAll('[data-chswitch]')].find(n => n.getClientRects().length); return b && b.textContent.trim().startsWith('Sent'); }, null, { timeout: 8000 });
        await vis(`${L} .ch-st [data-chsentthread]`).waitFor({ timeout: 8000 });
        const rows = () => page.evaluate(L => [...document.querySelectorAll(`${L} .ch-st [data-chsentthread]`)].filter(n => n.getClientRects().length).map(n => ({
          key: (n.dataset.chsentthread || '').split('@')[0], title: n.querySelector('.ch-ib-t')?.innerText.trim() || '', sec: n.closest('section')?.dataset.sec || '' })), L);
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        entry.before = await rows(); await shot('1-sent');
        // Archive the Philosopher thread from its Sent row (hold → Done).
        await vis(`${L} .ch-st [data-chsentthread="qa-phil-talk@philosopher"]`).dispatchEvent('contextmenu');
        await nap(400);
        entry.menu = await page.evaluate(() => [...document.querySelectorAll('[data-rsact],[role="menuitem"]')].filter(n => n.getClientRects().length).map(n => (n.dataset.rsact || n.dataset.act || '') + ':' + n.textContent.trim().slice(0, 30)));
        await vis('[data-rsact="done"]').click();
        await nap(700);
        entry.atOnce = await rows(); await shot('2-archived');
        // Every list and the Sent log read again (the agent's list no longer holds the archived thread).
        await page.evaluate(async () => { const L = window.WizLive; await L.refresh?.(); await L.refreshAgents?.(undefined, 'philosopher'); await L.sentLog?.read?.(); L.emit?.(); });
        await nap(1500);
        entry.after = await rows(); await shot('3-refreshed');
        const keys = list => list.map(r => r.key);
        assert.ok(entry.archived.some(a => a.id === 'qa-phil-talk' && a.agent === 'philosopher' && a.body.archived === true), 'Done archives in the Philosopher\'s own runtime ' + JSON.stringify(entry.archived));
        if (!OLD_BOX) assert.ok(!keys(entry.atOnce).includes('qa-phil-talk'), 'archived: out of Sent at once ' + JSON.stringify(entry.atOnce));
        if (OLD_BOX) assert.ok(keys(entry.after).includes('qa-phil-talk') && keys(entry.after).includes('qa-rec'), 'the bug: routed threads come back / stay ' + JSON.stringify(entry.after));
        else {
          assert.deepEqual(keys(entry.before), ['qa-open', 'qa-phil-talk', 'qa-phil-open'], 'Sent holds only the open threads, whichever agent ' + JSON.stringify(entry.before));
          assert.deepEqual(keys(entry.after), ['qa-open', 'qa-phil-open'], 'the archived Philosopher thread stays out ' + JSON.stringify(entry.after));
          assert.ok(entry.after.every(r => r.sec === 'sentProcessed'));
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.deepEqual(entry.refused.filter(x => x.reason === 'unexpected-write'), [], 'no unexpected writes');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, `report-${OLD_BOX ? 'oldbox' : 'box'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ oldBox: OLD_BOX, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]),
    sent: report.cases.map(c => [c.stem, { before: (c.before || []).map(r => `${r.sec}:${r.key}`), atOnce: (c.atOnce || []).map(r => r.key), after: (c.after || []).map(r => `${r.sec}:${r.key}`) }]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
