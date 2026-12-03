'use strict';
// A needs-you reply whose background helper still runs is in Inbox (wizard-ux issue 2320), in a real browser.
// Disposable synthetic transport only. Phone 412x915, Classic desktop and the AI apps desktop (1440x960), Smart inbox on
// (wizard/smart-inbox). Threads, each with what the box says about it:
//   qa-ask    he asked for a catch-up; the reply ended needs_you with buttons and started a background helper → Inbox
//   qa-check  the reply ended with a check ask and started a background helper                               → Inbox
//   qa-own    its own turn is running again (a needs_you from an earlier reply)                                → Sent › Working
//   qa-fyi    the reply ended fyi and a background helper still runs                                           → Sent › Working
// Then he answers qa-ask (its own run starts, the ask is cleared): it moves to Sent › Working, live.
// QA_SMART=off checks the off path: every thread is in Inbox, as before.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://inbox-helper-ask-2320.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'inbox-helper-ask-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,aiapps').split(','), SW = process.env.QA_SMART !== 'off';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
let THREADS, SENT;
const ASK = 'Five catch-up items need a yes or no. Tap one button each.';
const fresh = () => ({
  'qa-ask': { title: 'Catch-up 2 Dec', at: now - 3 * M, background: 'helper', attention: { state: 'needs_you', ask: ASK }, msgs: [['user', 'Catch me up', 0], ['assistant', ASK, 30]] },
  'qa-check': { title: 'Calendar colours', at: now - 6 * M, background: 'helper', attention: { state: 'check', ask: 'Say if the new colours feel right.' }, msgs: [['user', 'Make the calendar colours softer', 0], ['assistant', 'Done. Say if the new colours feel right.', 30]] },
  'qa-own': { title: 'Flight booking', at: now - 2 * M, status: 'running', attention: { state: 'needs_you', ask: 'Window or aisle?' }, msgs: [['user', 'Book the Friday flight', 0], ['assistant', 'Window or aisle?', 30], ['user', 'Also check the hotel', 100]] },
  'qa-fyi': { title: 'Photo export', at: now - 9 * M, background: 'helper', attention: { state: 'fyi', ask: 'Export started; a helper is finishing it.' }, msgs: [['user', 'Export the album', 0], ['assistant', 'Export started; a helper is finishing it.', 30]] },
});
const sid = c => 'sent_' + c.repeat(24);
const freshSent = () => [
  { id: sid('a'), at: now - 4 * M, source: 'typed', text: 'Catch me up', route: 'thread', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: 'qa-ask', record_id: null, state: 'needs_you', wants_reply: true },
  { id: sid('b'), at: now - 7 * M, source: 'typed', text: 'Make the calendar colours softer', route: 'agent', decided_by: 'owner_words', rules_matched: ['task_verb'], tags: [], urgent: false, thread_id: 'qa-check', record_id: null, state: 'done', wants_reply: true },
  { id: sid('c'), at: now - 2 * M, source: 'reply', text: 'Also check the hotel', route: 'thread', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: 'qa-own', record_id: null, state: 'running', wants_reply: true },
  { id: sid('d'), at: now - 10 * M, source: 'typed', text: 'Export the album', route: 'agent', decided_by: 'owner_words', rules_matched: ['task_verb'], tags: [], urgent: false, thread_id: 'qa-fyi', record_id: null, state: 'done', wants_reply: true },
];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0],
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.background ? { wizard_background: s.background } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([id, s]) => [id, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: now }])) } });
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', aad = shell === 'aiapps', stem = `${shell}-${SW ? 'on' : 'off'}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); SENT = freshSent();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(SW ? { 'wizard/smart-inbox': true } : {}) };
        await context.addInitScript(({ shell, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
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
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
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
        if (aad) await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        else if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const openSecs = aad ? async () => { for (const k of ['working', 'ready', 'recent']) { const h = page.locator(`.aad-side .aad-sec[data-sec="${k}"]`).filter({ visible: true }).first(); if (await h.count() && await h.getAttribute('aria-expanded') === 'false') { await h.click(); await nap(250); } } } : async () => { for (const k of ['working', 'ready', 'recent']) { const h = page.locator(`.ch-list section[data-sec="${k}"] > .ch-sec-h, .ch-list section[data-sec="${k}"] .ch-sec-hl > .ch-sec-h`).filter({ visible: true }).first(); if (await h.count() && await h.getAttribute('aria-expanded') === 'false') { await h.click(); await nap(250); } } };
        const inbox = () => page.evaluate(aad => {
          const out = {};
          // A row's words: what it shows plus its line (the slim Inbox row carries the line as its description).
          const words = r => [r.innerText, r.getAttribute('aria-description') || '', r.getAttribute('aria-label') || ''].join(' · ');
          if (aad) for (const b of document.querySelectorAll('.aad-side .aad-sec-b[id^="aad-sec-"]')) for (const r of b.querySelectorAll('.aad-rw[data-sid]')) if (r.getClientRects().length) out[r.dataset.sid] = { sec: b.id.slice(8), text: words(r) };
          if (Object.keys(out).length) return out;
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length);
          for (const s of list?.querySelectorAll('section.ch-sec[data-sec]') || []) for (const r of s.querySelectorAll('[data-chopen]')) if (r.getClientRects().length) out[r.dataset.chopen] = { sec: s.dataset.sec, text: words(r), needs: r.classList.contains('needs') };
          return out;
        }, aad);
        const rowSel = id => aad ? `.aad-side .aad-rw[data-sid="${id}"] .aad-row` : `.ch-list [data-chopen="${id}"]`;
        const sentThreads = () => page.evaluate(() => [...new Set([...document.querySelectorAll('[data-chsentthread]')].filter(n => n.getClientRects().length).map(n => n.dataset.chsentthread))].sort());
        const tab = async k => { await vis(`.ch-tabbar [data-chtab="${k}"], .ch-pbar [data-chpill="${k}"]`).click(); await nap(700); };
        const counts = () => page.evaluate(() => ({ badge: window.WizCore?.activityReady?.(window.WizLive), sentWorking: (() => { try { const M = window.WizChatsListModel, L = window.WizLive, st = L.sentLog.state(); const ids = window.WizCore.inboxIds(); return M.sentThreads(st.rows, ids, { session: id => L.session(id), working: s => M.isListWorking(s) }).filter(g => g.working).map(g => g.thread).sort(); } catch (e) { return String(e); } })(),
          sentAll: (() => { const M = window.WizChatsListModel, L = window.WizLive, st = L.sentLog.state(); return M.sentThreads(st.rows, window.WizCore.inboxIds(), { session: id => L.session(id) }).map(g => g.thread).sort(); })() }));
        // The phone has the pill bar (Inbox / Sent / Archived); the desktops are read from the same lists' model there.
        if (phone) await vis('.ch-pbar').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1200);
        await openSecs();
        const place = async (tag = '1') => {
          if (phone) await tab('inbox'); await openSecs(); const i = await inbox(); await shot(tag + '-inbox');
          const c = await counts(); let s = c.sentAll;
          if (phone && SW) { await tab('sent'); await vis('[data-chsentthread]').waitFor({ timeout: 8000 }).catch(() => {}); s = await sentThreads(); await shot(tag + '-sent'); await tab('inbox'); assert.deepEqual(s, c.sentAll, 'Sent drawn = Sent model'); }
          const inInbox = Object.entries(i).filter(([, v]) => ['ready', 'working', 'recent', 'saved'].includes(v.sec)).map(([id]) => id).sort();
          return { inbox: i, inInbox, sent: s, both: inInbox.filter(id => s.includes(id)), counts: c };
        };
        entry.before = await place();
        if (SW) {
          assert.deepEqual(entry.before.both, [], 'never in both Inbox and Sent: ' + JSON.stringify(entry.before));
          assert.deepEqual(entry.before.inInbox, ['qa-ask', 'qa-check'], 'Inbox: the open asks, helper or not ' + JSON.stringify(entry.before));
          assert.deepEqual(entry.before.sent, ['qa-fyi', 'qa-own'], 'Sent: its own run going, and an fyi with a helper ' + JSON.stringify(entry.before));
          assert.equal(entry.before.inbox['qa-ask'].sec, 'ready', 'the ask is in Inbox itself, not a Working fold');
          assert.match(entry.before.inbox['qa-ask'].text, /Five catch-up items need a yes or no/, 'the row keeps its ask text');
          assert.match(entry.before.inbox['qa-check'].text, /Say if the new colours feel right/, 'the check row keeps its ask text');
          if (entry.before.inbox['qa-ask'].needs !== undefined) assert.equal(entry.before.inbox['qa-ask'].needs, true, 'the needs-you row is marked as needing him (amber)');
          assert.equal(entry.before.counts.badge, 2, 'the badge counts both asks ' + JSON.stringify(entry.before.counts));
          assert.ok(!entry.before.counts.sentWorking.includes('qa-ask'), 'Sent › Working does not list the ask ' + JSON.stringify(entry.before.counts));
          // He answers the ask: his reply starts its own run and the box clears the ask.
          Object.assign(THREADS['qa-ask'], { status: 'running', attention: null, at: Date.now() }); THREADS['qa-ask'].msgs.push(['user', 'Yes to all five', 60]);
          SENT = [{ id: sid('e'), at: Date.now(), source: 'reply', text: 'Yes to all five', route: 'thread', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: 'qa-ask', record_id: null, state: 'running', wants_reply: true }, ...SENT];
          await page.evaluate(() => { window.WizLive?.refresh?.(); window.WizLive?.sentLog?.fresh?.(); });
          await page.waitForFunction(() => !window.WizCore.inboxIds().has('qa-ask'), null, { timeout: 20000 });
          // and the Inbox drawn on screen drops it, live, no reload
          await page.waitForFunction(sel => ![...document.querySelectorAll(sel)].some(n => n.getClientRects().length), rowSel('qa-ask'), { timeout: 20000 });
          entry.answered = await place('2');
          assert.deepEqual(entry.answered.both, [], 'never in both after he answers ' + JSON.stringify(entry.answered));
          assert.deepEqual(entry.answered.inInbox, ['qa-check'], 'answered: out of Inbox ' + JSON.stringify(entry.answered));
          assert.ok(entry.answered.sent.includes('qa-ask'), 'answered: in Sent › Working ' + JSON.stringify(entry.answered));
          assert.equal(entry.answered.counts.badge, 1, 'answered: the badge drops it ' + JSON.stringify(entry.answered.counts));
        } else {
          // Off: nothing is routed out of Inbox (issue 1962); this run only records where each thread is, so the same run
          // on main and on the fix can be compared (they must match).
          assert.ok(!entry.before.inInbox.length || entry.before.inInbox.includes('qa-ask'), 'off: the ask is not routed away ' + JSON.stringify(entry.before));
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, `report-${SW ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SW ? 'on' : 'off', cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), before: report.cases.map(c => [c.stem, c.before && { inInbox: c.before.inInbox, sent: c.before.sent, counts: c.before.counts }]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
