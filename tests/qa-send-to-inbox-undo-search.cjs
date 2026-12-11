'use strict';
// Send to inbox can be taken back (humanitylabs-org/wizard-ux#2816): an Undo right after the tap, and Chats search finds a
// chat sent to the inbox, marked In the background with Open. Built on tests/qa-agent-inbox-open-send.cjs (issue 1570).
// Disposable synthetic transport only: a fake box lists ordinary chats; POST /wizard/v1/agent-inbox/open|send flips a
// thread's hidden flag (stock Hermes lists no hidden session) and keeps the box's record for it (source chats:send,
// worker, kind result, state new: what a finished chat sent here becomes, waiting for a sweep), answered after 1.2 s.
// The fake list lags each move by QA_LIST_LAG_MS (12 s), like the box's cached list. Phone 390x844 and Classic desktop 1440x960:
//   1. Send to inbox shows "Sent to the inbox · Undo", and a stale list read never brings the row back; Undo posts
//      agent-inbox/open and the row is back in Chats;
//   2. sent again and left: searching its title lists it, "In the background" with Open; Open brings it back;
//   3. reloaded while the box's list still lags: it is still in Chats.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://agent-inbox-running.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'send-to-inbox-undo-search-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), SKINS = (process.env.QA_SKINS || 'nebula').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, H = 36e5;
const THREADS = {
  'qa-chat-2': { title: 'Plan with Jan', at: now - 40 * M, hidden: false, msgs: [['user', 'Let us plan the offsite together', 0], ['assistant', 'Happy to. Dates first?', 60]] },
  'qa-daily-1': { title: 'Daily · Wed 18 Nov', at: now - 90 * M, hidden: false, msgs: [['user', 'Good morning, what is on today?', 0], ['assistant', 'Three things today.', 60]] },
  'qa-alert-1': { title: 'Disk almost full', at: now - 60 * M, hidden: false, msgs: [['user', 'Tell me when the disk is nearly full', 0], ['assistant', 'The disk is 92% full.', 60]] },
  'qa-chat-1': { title: 'Weekend plans', at: now - 20 * M, hidden: false, msgs: [['user', 'What should we do on Saturday?', 0], ['assistant', 'A walk by the river, then the market.', 60]] },
  'qa-worker-1': { title: 'Lisbon flights', at: now - 3 * M, hidden: true, msgs: [['user', 'Research flights to Lisbon by Friday', 0], ['assistant', 'Comparing three fares for Friday morning.', 120]] },
  'qa-worker-2': { title: 'Dentist slot', at: now - 7 * H, hidden: true, msgs: [['user', 'Find a dentist slot this week', 0], ['assistant', 'Asked two practices, waiting to hear back.', 300]] },
};
const RECORDS = [
  { id: 'inbox_' + 'a'.repeat(24), agent: 'hermes', thread_id: 'qa-worker-1', state: 'running', kind: 'note', title: 'Lisbon flights', last_update: 'Comparing three fares for Friday morning', created_at: now - 25 * M, updated_at: now - 3 * M },
  { id: 'inbox_' + 'b'.repeat(24), agent: 'hermes', thread_id: 'qa-worker-2', state: 'stale', kind: 'note', title: 'Dentist slot', last_update: 'Asked two practices, waiting to hear back', created_at: now - 8 * H, updated_at: now - 7 * H },
];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', ...(s.hidden ? { hidden: true } : {}) });
const report = { origin, web, cases: [] };
let SENT = {};
const LAG = Number(process.env.QA_LIST_LAG_MS ?? 12000); // the box's list snapshot lags each move by this much
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell0 of SHELLS) for (const skin of SKINS) {
      const shell = shell0 === 'phone-channels' ? 'phone' : shell0, channels = shell0 === 'phone-channels', phone = shell === 'phone', stem = `${shell0}-${skin}`;
      const entry = { stem, errors: [], refused: [], writes: [], moves: [], inboxReads: 0 }; report.cases.push(entry);
      const threads = JSON.parse(JSON.stringify(THREADS)); SENT = {};
      const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(channels ? { 'wizard/chat-channels': true } : {}) };
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            const mv = /^\/wizard\/v1\/agent-inbox\/(open|send)$/.exec(p);
            if (method === 'POST' && mv) {
              const body = q.postDataJSON(), t = threads[body.thread_id]; entry.moves.push({ kind: mv[1], ...body, at: Date.now() });
              await nap(1200);
              if (!t) return r.fulfill({ status: 404, json: { error: 'not_found' } });
              t.hidden = mv[1] === 'send';
              // The box's chat list is a cached snapshot: it shows the move only LAG ms later (a real box: up to ~2 min).
              setTimeout(() => { t.listedHidden = t.hidden; }, LAG);
              // The box's record for the thread (wizard-agent-service agent-inbox.mjs sendToInbox / open): a finished
              // thread sent here is a worker result waiting for the sweep; Open stamps owner_turn_at.
              const rid = 'inbox_' + (body.thread_id === 'qa-chat-1' ? 'c' : 'd').repeat(24);
              if (t.hidden) SENT[body.thread_id] = { id: rid, agent: 'hermes', thread_id: body.thread_id, state: 'new', kind: 'result', source: 'chats:send', worker: true, title: body.title || t.title, last_update: 'Sent here from Chats. Open it to read.', created_at: Date.now(), updated_at: Date.now() };
              else if (SENT[body.thread_id]) SENT[body.thread_id] = { ...SENT[body.thread_id], owner_turn_at: Date.now() };
              return r.fulfill({ json: { record: null, hidden: t.hidden, example: true } });
            }
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          // (one fixed web version: the shell never reloads itself for an update in the middle of a run)
          if (p === prefix + 'ux-version.txt') return r.fulfill({ body: 'qa-2816\n', contentType: 'text/plain' });
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/agent-inbox') {
            entry.inboxReads++;
            const st = (u.searchParams.get('state') || '').split(',').filter(Boolean), kind = u.searchParams.get('kind') || '';
            const all = RECORDS.concat(Object.values(SENT));
            // The box names the main agent's Daily and Alerts threads: Send to inbox is never offered for them.
            return r.fulfill({ json: { records: all.filter(x => (!st.length || st.includes(x.state)) && (!kind || x.kind === kind)), check: null, stay: ['qa-daily-1', 'qa-alert-1'] } });
          }
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'oldest', channel_total: 0, view: 'list', list_version: 1 } });
          // Stock Hermes lists no hidden session.
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(threads).filter(([, s]) => !(s.listedHidden ?? s.hidden)).map(([id, s]) => raw(id, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = threads[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            entry.reads = (entry.reads || []).concat(id + (m[2] ? ':messages' : ''));
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message)); page.on('framenavigated', f => { if (f === page.mainFrame()) (entry.navs = entry.navs || []).push([Date.now(), f.url()]); }); page.on('console', m => { if (/reload|update/i.test(m.text())) (entry.console = entry.console || []).push(m.text().slice(0, 300)); });
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        const openList = () => phone ? page.evaluate(() => __wos.openSheet('inbox')) : page.evaluate(() => __wux.openChatsList());
        await openList();
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const back = () => page.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep());
        await vis('.ch-list [data-chopen="qa-chat-1"]').waitFor({ timeout: 15000 });
        const listed = () => page.locator('.ch-list [data-chopen]').filter({ visible: true }).evaluateAll(b => [...new Set(b.map(x => x.dataset.chopen))].sort());
        // The row menu (long press on the phone, right click on the desktop) of one row; returns its buttons.
        const rowMenu = async id => {
          const row = vis(`.ch-list [data-chopen="${id}"]`);
          if (phone) await row.dispatchEvent('contextmenu'); else await row.click({ button: 'right' });
          await vis('.ch-sheet').waitFor({ timeout: 5000 });
          return page.locator('.ch-sheet button').filter({ visible: true }).evaluateAll(b => b.map(x => x.textContent.trim()));
        };
        const closeMenu = async () => { await page.keyboard.press('Escape'); await nap(300); if (await page.locator('.ch-sheet').filter({ visible: true }).count()) { await back(); await nap(300); } };
        // The Running view's way in: the list's Running row is gone (the bottom tabs Inbox · Tags · Sent replace it since
        // wizard-ux issue 1778) and the sweep card's Running link opens it, so the run taps a data-chrunning button in the
        // list (the same click handler) once the inbox has both tasks.
        await page.waitForFunction(() => window.WizLive?.agentInbox?.records?.('hermes')?.length === 2, null, { timeout: 10000 });
        await page.evaluate(() => document.fonts.ready); await nap(300);
        // 1. Send to inbox shows an Undo; Undo asks the box to open it and the row is back in Chats.
        // (QA_FROM=search skips to step 2, to see it on a build without the Undo.)
        const fromSearch = process.env.QA_FROM === 'search';
        if (!fromSearch) {
        entry.menu = await rowMenu('qa-chat-1');
        assert.ok(entry.menu.some(t => /Send to inbox/.test(t)), 'Send to inbox in the menu: ' + entry.menu.join(' | '));
        await page.evaluate(() => [...document.querySelectorAll('.ch-sheet [data-rsinbox]')].find(x => x.getClientRects().length).click());
        await nap(300);
        entry.undoText = await page.locator('.ch-undo').filter({ visible: true }).first().innerText({ timeout: 3000 }).catch(() => '');
        await page.screenshot({ path: path.join(out, stem + '-1-sent-undo.png') });
        assert.match(entry.undoText, /Sent to the inbox[\s\S]*Undo/, 'Send to inbox offers Undo: ' + JSON.stringify(entry.undoText));
        await nap(2500); // the shell re-reads the list after the move; the box's snapshot still lists the chat
        assert.ok(!(await listed()).includes('qa-chat-1'), 'a stale list read never brings the sent chat back');
        assert.ok(await page.locator('.ch-undo [data-chundo]').filter({ visible: true }).count(), 'the Undo is still there');
        await vis('.ch-undo [data-chundo]').click({ timeout: 3000 });
        // (the box answers each move after 1.2 s; the list settles once the open's answer is read back)
        for (let t = 0; t < 40 && !(entry.moves.length === 2 && Date.now() - entry.moves[1].at > 2500 && (await listed()).includes('qa-chat-1')); t++) await nap(250);
        assert.deepEqual(entry.moves.map(m => [m.kind, m.thread_id]), [['send', 'qa-chat-1'], ['open', 'qa-chat-1']], 'Undo opens it again');
        entry.listedAfterUndo = await listed();
        assert.ok(entry.listedAfterUndo.includes('qa-chat-1'), 'Undo puts the row back: ' + entry.listedAfterUndo.join(','));
        await page.screenshot({ path: path.join(out, stem + '-2-undone.png') });
        }
        // 2. Sent again and left there: a search for its title finds it, marked In the background, with Open.
        entry.menu2 = await rowMenu('qa-chat-1');
        assert.ok(entry.menu2.some(t => /Send to inbox/.test(t)), 'Send to inbox in the menu again: ' + entry.menu2.join(' | '));
        await page.evaluate(() => [...document.querySelectorAll('.ch-sheet [data-rsinbox]')].find(x => x.getClientRects().length).click());
        await nap(6500); // the Undo has gone
        assert.ok(!(await listed()).includes('qa-chat-1'), 'sent out of Chats');
        await page.evaluate(() => { for (const b of document.querySelectorAll('[data-chtbsearch]')) if (b.getClientRects().length) { b.click(); break; } });
        await nap(300);
        const box = vis('[data-chsearch]'); await box.waitFor({ timeout: 5000 });
        await box.fill('Weekend'); await nap(1500);
        entry.searchRows = await page.locator('.ch-list .ch-search-results').filter({ visible: true }).first().innerText().catch(() => '');
        await page.screenshot({ path: path.join(out, stem + '-3-search-finds-it.png') });
        const open = vis('.ch-list [data-chinboxopen="qa-chat-1"]');
        assert.ok(await open.count(), 'search lists the sent chat with Open: ' + JSON.stringify(entry.searchRows));
        assert.match(entry.searchRows, /Weekend plans/);
        assert.match(entry.searchRows, /In the background/);
        await open.click(); await nap(2500);
        assert.deepEqual(entry.moves.map(m => m.kind), fromSearch ? ['send', 'open'] : ['send', 'open', 'send', 'open'], 'Open from search');
        await box.fill(''); await nap(800);
        entry.listedAfterOpen = await listed();
        assert.ok(entry.listedAfterOpen.includes('qa-chat-1'), 'Open from search puts it back: ' + entry.listedAfterOpen.join(','));
        await page.screenshot({ path: path.join(out, stem + '-4-back-in-chats.png') });
        // 3. A reload while the box's list still leaves it out: it stays in Chats.
        await page.reload(); await page.waitForFunction(() => (window.__wux || window.__wos) && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await openList(); await vis('.ch-list [data-chopen="qa-chat-2"]').waitFor({ timeout: 15000 }); await nap(800);
        entry.listedAfterReload = await listed();
        assert.ok(entry.listedAfterReload.includes('qa-chat-1'), 'still in Chats after a reload: ' + entry.listedAfterReload.join(','));
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
