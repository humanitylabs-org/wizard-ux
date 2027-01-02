'use strict';
// Inbox count = the unread rows Inbox draws (humanitylabs-org/wizard-ux#3046, follows #2895), in a real browser on a
// disposable synthetic box (no personal data), phone 412x915, desktop 1440x900 and a narrow desktop 900x800.
// Fixture: two unread chats, one read chat, five unread FYI alerts from the same place (Inbox folds them into ONE row
// with a count) and one alert that needs the owner (its own row). Inbox draws 4 unread rows, so:
//   1. the Inbox count in the title bar, the AI Chats badge and the Inbox entry of the Chats menu all say 4 (one per
//      unread row: a folded group of alerts is one row, never its 5 items);
//   2. every counted row is on screen in Inbox (each counted alert can be found);
//   3. opening an unread chat drops all three to 3 without clearing its Needs you mark;
//   4. archiving the folded group drops all three to 2;
//   5. (humanitylabs-org/wizard-ux#3366) an unread chat behind a waiting task (Inbox draws the task's row, never the
//      chat) and an unread chat still Working in Sent (a follow-up is owed) add to none of them;
//   6. opening the last unread chat and reading the last alert clears all three, on the Inbox tab too (Projects on);
//      the Needs you marks stay.
// Usage: QA_PLAYWRIGHT=<module> [QA_SHELLS=phone,desktop,narrow] [QA_WEB=<web dir>] [QA_OUT=dir]
//        node tests/qa-inbox-count-rows.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://inbox-count-rows-3046.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'inbox-count-rows-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const THREADS = {
  'qa-u1': { title: 'Weather tomorrow', at: now - 5 * M, msgs: [['user', 'Weather tomorrow?', 0], ['assistant', 'Sunny, 18 degrees, light wind.', 30]] },
  'qa-u2': { title: 'Approve the invoice', status: 'waiting_for_approval', at: now - 15 * M, msgs: [['user', 'Pay the invoice', 0], ['assistant', 'Shall I pay the 40 euro invoice?', 30]] },
  'qa-r1': { title: 'Garden plan', at: now - 30 * M, read: true, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 30]] },
};
// Step 5's two chats: known to the shell but not Inbox rows.
const BEHIND = { title: 'Renew the passport', at: now - 12 * M, msgs: [['user', 'Renew the passport', 0], ['assistant', 'Which photo should I upload?', 30]] };
const OWED = { title: 'Watch the parcel', at: now - 9 * M, followUp: true, msgs: [['user', 'Tell me when the parcel ships', 0], ['assistant', 'Watching it, I will tell you.', 30]] };
const TASK = { id: 'inbox_' + '3'.repeat(24), kind: 'needs_you', state: 'new', worker: true, agent: 'hermes', thread_id: 'qa-behind', title: 'Renew the passport', last_update: 'Which photo should I upload?', created_at: now - 60 * M, updated_at: now - 12 * M };
const notesFresh = () => [
  { id: 'qa-alert', title: 'Backup failed', message: 'The nightly backup did not finish.', time: sec - 8 * 60, source: 'agent', priority: 4, read: false, archived: false },
  ...[1, 2, 3, 4, 5].map(i => ({ id: 'qa-fyi-' + i, title: 'Sync note ' + i, message: 'Calendar synced, round ' + i + '.', time: sec - (20 + i) * 60, source: 'agent', priority: 3, read: false, archived: false })),
];
let NOTES, SEEN;
const lastAt = s => s.at + (s.msgs.at(-1)?.[2] || 0) * 1e3;
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(lastAt(s)), updatedAt: iso(lastAt(s)), last_active: lastAt(s) / 1000, message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', ...(s.followUp ? { wizard_follow_up: { active: true, count: 1 } } : {}) });
const seenFresh = () => ({ initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([, s]) => s.read).map(([id, s]) => ['direct:' + id, { messageCount: s.msgs.length, status: s.status || 'completed', updatedAt: iso(lastAt(s)), assistantActivityAt: iso(lastAt(s)), seenAt: lastAt(s) + 60e3 }])) });
const VIEW = { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = shell;
      const entry = { stem, errors: [], refused: [], steps: {} }; report.cases.push(entry);
      NOTES = notesFresh(); SEEN = seenFresh(); delete THREADS['qa-owed'];
      const context = await browser.newContext({ viewport: VIEW[shell], isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      let page;
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ phone }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/projects': true } }) })) localStorage.setItem(k, v);
        }, { phone });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') { const b = q.postDataJSON() || {}; if (b?.threads) SEEN = b; return r.fulfill({ json: { ok: true, state: SEEN } }); }
            if (method === 'POST' && p === '/notifications/api/mark') { const b = q.postDataJSON() || {}; for (const n of NOTES) if ((b.ids || []).includes(n.id)) { if ('read' in b) n.read = !!b.read; if ('archived' in b) { n.archived = !!b.archived; if (b.archived) n.read = true; } } return r.fulfill({ json: { ok: true } }); }
            return r.fulfill({ json: { ok: true } });
          }
          if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES.filter(n => !n.archived) } });
          if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.filter(n => !n.archived && !n.read).length, needs: 0 } });
          if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
          if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
          if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }] } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: u.searchParams.get('kind') === 'needs_you' ? [TASK] : [], check: null, stay: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: SEEN } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/thread-dispositions') return r.fulfill({ json: { state: {} } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'oldest', channel_total: 0 } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([sid, s]) => raw(sid, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = sid === 'qa-behind' ? BEHIND : THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: s.at / 1000 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => (window.WosBell?.items?.() || []).length >= 6, null, { timeout: 15000 }).catch(() => {});
        if (phone) await page.locator('#dock .sec-tile[data-sec="chats"]').click(); else await page.evaluate(() => __wux.openChatsList?.());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        await vis('.ch-list [data-chpill="inbox"]').waitFor({ timeout: 15000 }); await vis('.ch-list [data-chpill="inbox"]').click();
        await vis('.ch-list [data-chopen="qa-u1"]').waitFor({ timeout: 15000 });
        await vis('.ch-list [data-chnotif="qa-alert"]').waitFor({ timeout: 15000 });
        await nap(1200);
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        // What a person sees: the unread rows in Inbox, the Inbox count, the AI Chats badge, the Chats menu's Inbox count.
        const look = () => page.evaluate(() => {
          const vis = n => n && n.getClientRects().length;
          const list = [...document.querySelectorAll('.ch-list')].find(vis);
          const rows = list ? [...list.querySelectorAll('.ch-row-wrap')].filter(vis).filter(w => w.closest('section[data-sec]')?.dataset.sec !== 'snoozed').map(w => {
            const b = w.querySelector('[data-chopen], [data-chnotif]'), t = w.querySelector('.ch-ib-t') || b;
            return { id: b?.dataset.chopen || b?.dataset.chnotif || '', group: b?.dataset.chnotifGroup || '', n: w.querySelector('.ch-al-n, .ch-notif-n')?.textContent.trim() || '', bold: +getComputedStyle(t).fontWeight >= 600, mark: w.querySelector('[data-mark]')?.dataset.mark || '' };
          }) : [];
          const head = [...document.querySelectorAll('.ch-tbar, .ch-titlebar, [data-morph-key="tbar"], .ch-sec[data-sec="ready"] .ch-sec-h')].find(vis);
          const nEl = head && [...head.querySelectorAll('small, .ch-tb-n, i, b')].find(x => vis(x) && /^\d+\+?$/.test(x.textContent.trim()));
          const badgeEl = [...document.querySelectorAll('#dock .sec-tile[data-sec="chats"] .sec-bg, .dbg, [data-app-badge]')].find(vis);
          const menu = window.WizCore?.workspaceNav?.label?.('wizard') || '';
          const tab = [...document.querySelectorAll('[data-pbadge="inbox"]')].find(vis);
          return { rows, tab: tab ? tab.textContent.trim() : '', task: !!list?.querySelector('[data-chrunopen="qa-behind"]'), unreadRows: rows.filter(r => r.bold).length, head: nEl ? nEl.textContent.trim() : '', badge: badgeEl ? badgeEl.textContent.trim() : '', menu, model: window.WizCore?.workspaceNav?.counts?.wizard ?? null };
        });
        const same = (st, want, label) => {
          assert.equal(st.head, want, `${label}: Inbox count ${want} ` + JSON.stringify(st));
          assert.equal(String(st.model), want, `${label}: AI Chats badge ${want} ` + JSON.stringify(st));
          assert.equal(st.menu, want, `${label}: the Chats menu's Inbox ${want} ` + JSON.stringify(st));
          assert.equal(st.tab, want, `${label}: the Inbox tab ${want} ` + JSON.stringify(st));
          if (st.badge) assert.equal(st.badge, want, `${label}: drawn badge ${want}`);
          assert.equal(String(st.unreadRows), want, `${label}: ${want} unread rows on screen ` + JSON.stringify(st.rows));
        };
        entry.steps.start = await look(); await shot('1-inbox');
        {
          const s = entry.steps.start, grp = s.rows.find(r => r.group);
          assert.ok(grp && grp.bold, '2. the folded alert group is an unread row on screen ' + JSON.stringify(s.rows));
          assert.ok(s.rows.some(r => r.id === 'qa-alert' && r.bold), '2. the Needs you alert is an unread row on screen');
          same(s, '4', '1.');
        }
        await vis('.ch-list [data-chopen="qa-u2"]').click();
        await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Shall I pay the 40 euro invoice?').waitFor({ timeout: 10000 });
        await nap(800); await page.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep()); await nap(1500);
        entry.steps.opened = await look(); await shot('2-opened');
        same(entry.steps.opened, '3', '3.');
        assert.equal((entry.steps.opened.rows.find(r => r.id === 'qa-u2') || {}).mark, 'needs', '3. the opened chat keeps its Needs you mark');
        await page.evaluate(() => window.WosBell.mark((window.WosBell.items() || []).filter(i => /^qa-fyi-/.test(i.id)).map(i => i.id), { archived: true }));
        await nap(1500);
        entry.steps.archived = await look(); await shot('3-group-archived');
        same(entry.steps.archived, '2', '4.');
        assert.ok(entry.steps.archived.task, '5. the waiting task is a row in Inbox');
        // The chat behind the task, found by id (as search does): unread, but only the task's row stands for it.
        await page.evaluate(async () => { const L = window.WizLive; L.rememberSearch(await L.peekSession('qa-behind')); L.emit(); });
        await nap(1000);
        assert.ok(await page.evaluate(() => { const L = window.WizLive, s = L.session('qa-behind'); return !!s && !s.hidden && L.isNew(s); }), '5. the chat behind the task is unread');
        entry.steps.behind = await look(); await shot('4-behind-a-task');
        same(entry.steps.behind, '2', '5. behind a waiting task:');
        THREADS['qa-owed'] = OWED; await page.evaluate(() => window.WizLive.refresh()); await nap(1500);
        assert.ok(await page.evaluate(() => { const L = window.WizLive, s = L.session('qa-owed'); return !!s && L.isNew(s) && window.WizChatsListModel.isListWorking(s); }), '5. the chat that owes a follow-up is unread and Working');
        entry.steps.owed = await look(); await shot('5-follow-up');
        same(entry.steps.owed, '2', '5. a follow-up still owed:');
        await page.evaluate(() => window.WosBell.mark(['qa-alert'], { read: true }));
        await vis('.ch-list [data-chopen="qa-u1"]').click();
        await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Sunny, 18 degrees').waitFor({ timeout: 10000 });
        await nap(800); await page.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep()); await nap(1500);
        entry.steps.last = await look(); await shot('6-all-read');
        const l = entry.steps.last;
        assert.deepEqual([l.head, l.tab, l.badge, l.menu, l.unreadRows], ['', '', '', '', 0], '6. all read: no number anywhere ' + JSON.stringify(l));
        assert.ok(l.task && (l.rows.find(r => r.id === 'qa-u2') || {}).mark === 'needs', '6. what needs him stays in Inbox with its mark');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; if (page) await page.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
