'use strict';
// Sort and Archived in the filter menu (wizard-ux issue 2124, switch wizard/filter-menu, off by default), in a real
// browser on a disposable synthetic box only. Miguel's Chats: Matched Chats on (the TG style header, tabs across the top),
// one chat Working (so Inbox's own row with its "Newest first" sort shows), tags on (so the Archived chats button shows).
// QA_SWITCH=off (today): the header carries Catch me up and Archived, and Inbox's row carries the Newest first sort.
// QA_SWITCH=on: Catch me up is the only header button; no sort anywhere on the list; the filter button beside the search
// bar opens the menu with Sort (Newest first ✓ / Oldest first / Needs you first) and Archived chats; Oldest first
// reorders the list; Archived chats opens the archived chats and Back returns to Inbox. Phone 412x915, Classic desktop and
// the AI apps sidebar. Fixture copied from tests/qa-tg-list-header.cjs.
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-chats-filter-menu.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://filter-menu-2124.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'filter-menu-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off';
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula').split(','), ROWS = true; // Inbox rows are on for everyone (wizard-ux issue 1779)
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const REC = 'inbox_' + 'b'.repeat(24), TODAY = new Date(now).toISOString().slice(0, 10);
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: 'Daily', order: -2, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 0, kind: 'daily' },
  { id: 'priority', agent: 'hermes', name: '🔥 Priority', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
let THREADS, BOX;
// (nothing Working: a Working section on top brings Inbox's own fold back, wizard-ux issue 1810; tests/qa-chats-shell-parity.cjs has one)
const fresh = () => ({
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
  'qa-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday 10:00 or Thursday 16:00?' }, msgs: [['user', 'Find a dentist slot this week', 0], ['assistant', 'Two slots are free. Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-failed': { title: 'Book the train', at: now - 70 * M, status: 'failed', msgs: [['user', 'Book the 9:10 train to Porto', 0]] },
  'qa-quiet': { title: 'Sent to Miguel', at: now - 10 * M, quiet: true, attention: { state: 'done', ask: 'Sent.' }, msgs: [['user', 'Sent to Miguel, done', 0], ['assistant', 'Noted.', 20]] },
  'qa-daily': { title: 'Daily · today', at: now - 4 * 3600e3, channel: 'daily', msgs: [['user', 'signal sweep', 0], ['assistant', 'Two things wait on you; the rest is done.', 30]] },
  'qa-prio': { title: 'Tax return', at: now - 2 * D, channel: 'priority', msgs: [['user', 'File the tax return', 0], ['assistant', 'Drafted; one number to confirm.', 60]] },
  'qa-arch': { title: 'Old invoice', at: now - 6 * D, archived: true, msgs: [['user', 'Find the old invoice', 0], ['assistant', 'Found it in Mail.', 60]] },
  'qa-working': { title: 'Summarise the report', at: now - 2 * M, status: 'running', msgs: [['user', 'Summarise the quarterly report', 0]] },
  'qa-urgent': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
});
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }], patches: [] });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + sid, wizard_last_run_status: 'running' } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.archived ? { archived: true } : {}) });
// Seen: every thread but qa-new was read at its last reply (qa-new is the one new reply).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Urgent: the kitchen tap is leaking', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-urgent', urgent: true, tags: [] }], next: null, check: null });
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', stem = `${SWITCH ? 'on' : 'off'}-${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, 'wizard/matched-chats': true, ...(SWITCH ? { 'wizard/filter-menu': true } : {}), ...Object.fromEntries((process.env.QA_ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // QA_ALSO: other switches on beside it (e.g. wizard/top-tabs)
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p, body: (q.postData() || '').slice(0, 2000) });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'PUT' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
            const am = /^\/wizard\/v1\/agent-inbox\/(inbox_[a-f0-9]{24})$/.exec(p);
            if (method === 'PATCH' && am) { const b = q.postDataJSON() || {}; BOX.patches.push({ id: am[1], ...b }); const rec = BOX.records.find(x => x.id === am[1]); if (!rec) return r.fulfill({ status: 404, json: { error: 'not_found' } }); if (b.action === 'archive') rec.state = 'archived'; return r.fulfill({ json: { record: rec } }); }
            const pm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && pm && THREADS[decodeURIComponent(pm[1])]) { const s = THREADS[decodeURIComponent(pm[1])], b = q.postDataJSON() || {}; if ('archived' in b) s.archived = !!b.archived; return r.fulfill({ json: { session: raw(decodeURIComponent(pm[1]), s) } }); }
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { const b = q.postDataJSON() || {}; entry.created = b; return r.fulfill({ json: { session: { id: b.id } } }); }
            if (method === 'POST' && p === '/wizard/hermes/v1/runs') { entry.runs = (entry.runs || []).concat(q.postData() || ''); return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length } }); }
            // A new chat's send (Catch me up) is refused like every other write the fixture doesn't model: it is checked by its body.
            if (method === 'POST' && /catch me up/.test(q.postData() || '')) { entry.refused.push({ method, path: p, reason: 'catchup-send' }); return r.fulfill({ status: 503, json: { error: 'Synthetic fixture refuses this write' } }); }
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
          if (p === '/wizard/v1/agent-inbox') {
            if (u.searchParams.get('kind') === 'needs_you') { entry.needsReads = (entry.needsReads || 0) + 1; return r.fulfill({ json: { records: BOX.records.filter(x => x.state === 'new'), check: null, stay: ['qa-daily'] } }); }
            return r.fulfill({ json: { records: [], check: null, stay: ['qa-daily'] } });
          }
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS, tags: true } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/v1/channels/daily/days') return r.fulfill({ json: { today: 'qa-daily', days: [{ day: TODAY, sessionId: 'qa-daily', title: 'Daily · today', opener: 'signal sweep', count: 2, lastAt: iso(now - 4 * 3600e3) }], next: null } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]);
            if (sid === 'qa-bg') return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Renew the parking permit', timestamp: now / 1000 - 3 * 3600 }, { role: 'assistant', content: 'The council site asked for a login; I stopped there.', timestamp: now / 1000 - 1800 }] } : { session: { ...raw('qa-bg', { title: 'Renew the parking permit', at: now - 30 * M, msgs: [['user', 'x', 0], ['assistant', 'y', 1]] }), hidden: true } } });
            const s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else if (shell !== 'aiapps') await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        // The top of the list as a person sees it.
        const look = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
          const box = n => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width) }; };
          const list = [...document.querySelectorAll('.ch-list')].filter(seen).find(l => l.querySelector('section[data-sec="archived-view"]')) || [...document.querySelectorAll('.ch-list')].find(seen), tb = list.querySelector(':scope > .ch-tbar'), lb = box(list);
          const field = list.querySelector('[data-chsearch]'), lab = field?.closest('.ch-search'), fb = [...list.querySelectorAll('[data-chfbtn]')].find(seen);
          const cu = tb?.querySelector('[data-chtgcatchup]'), ab = tb?.querySelector('[data-chtgarch]');
          const sec = list.querySelector('section.ch-sec[data-sec="ready"]'), first = sec && [...sec.querySelectorAll('.ch-row')].find(seen);
          const rows = [...list.querySelectorAll('[data-chopen],[data-chrunopen]')].filter(seen).map(b => b.dataset.chopen || b.dataset.chrunopen);
          return { title: seen(tb) ? tb.querySelector('.ch-tbar-t span')?.textContent.trim() : '', list: lb,
            bar: seen(tb) ? box(tb) : null, barIcons: { search: seen(tb?.querySelector('[data-chtbsearch]')), filter: seen(tb?.querySelector('[data-chfbtn]')) },
            catchup: seen(cu) ? { ...box(cu), text: cu.textContent.trim(), clipped: (() => { const sp = cu.querySelector('span'); return !!sp && sp.scrollWidth > sp.clientWidth + 1; })() } : null, archive: seen(ab) ? box(ab) : null,
            titleBox: seen(tb) ? box(tb.querySelector('.ch-tbar-t')) : null, titleClipped: (() => { const sp = tb?.querySelector('.ch-tbar-t span'); return !!sp && sp.scrollWidth > sp.clientWidth + 1; })(),
            field: seen(lab) ? box(lab) : null, filter: seen(fb) && !tb?.contains(fb) ? box(fb) : null, filterInField: !!(fb && lab?.contains(fb)),
            first: first ? box(first) : null, rows, fold: seen(list.querySelector('section.ch-sec[data-sec="archived"]')),
            arcView: seen(list.querySelector('section[data-sec="archived-view"]')), tgh: !!document.querySelector('.ch-tgh, .ch-tgh-find') };
        });
        await vis('.ch-tbar').waitFor({ timeout: 15000 });
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 });
        await nap(900);
        // The top of the list as a person sees it: every visible control above the first chat row.
        const top = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0;
          const lists = [...document.querySelectorAll('.ch-list')].filter(seen), list = lists.find(l => l.querySelector('section[data-sec="archived-view"]')) || lists.find(l => l.querySelector('.ch-tbar')) || lists[0];
          const tb = list?.querySelector(':scope > .ch-tbar');
          const head = tb ? [...tb.querySelectorAll('button')].filter(seen).filter(b => !b.matches('[data-chswitch]')).map(b => (b.getAttribute('aria-label') || b.textContent).trim()) : [];
          const sorts = [...list.querySelectorAll('[data-chactorder]')].filter(seen).map(s => s.selectedOptions?.[0]?.textContent || s.value);
          const rows = [...list.querySelectorAll('[data-chopen]')].filter(seen).map(b => b.dataset.chopen);
          return { title: tb?.querySelector('.ch-tbar-t span')?.textContent.trim() || '', head, sorts, rows, fbtn: seen(list.querySelector('.ch-tgh-find [data-chfbtn]')),
            archView: seen(list.querySelector('section[data-sec="archived-view"]')), tweaks: document.documentElement.dataset.tweaks || '' };
        });
        const menu = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && n.getBoundingClientRect().width > 0;
          const card = [...document.querySelectorAll('.ch-fsheet .ch-fcard')].find(seen);
          if (!card) return null;
          return { heads: [...card.querySelectorAll('h5')].map(h => h.textContent.trim()), sorts: [...card.querySelectorAll('[data-chfsort]')].map(b => ({ v: b.dataset.chfsort, on: b.getAttribute('aria-pressed') === 'true', t: b.textContent.replace('✓', '').trim() })),
            archived: [...card.querySelectorAll('[data-chtgarch]')].filter(seen).map(b => b.textContent.trim()) };
        });
        const A = entry.first = await top();
        await shot('1-inbox');
        assert.ok(A.title === 'Inbox' || (A.title === 'Chats' && /inbox-once/.test(process.env.QA_ALSO || '')), 'the title names the tab (Chats with wizard/inbox-once beside it) ' + JSON.stringify(A));
        assert.ok(A.rows.includes('qa-working'), 'the Working chat is listed ' + JSON.stringify(A.rows));
        if (!SWITCH) {
          // Today: Catch me up and Archived in the header, the Newest first sort on Inbox's own row.
          assert.ok(A.head.some(x => /Catch me up/.test(x)) && A.head.includes('Archived chats'), 'switch off: Catch me up and Archived in the header ' + JSON.stringify(A));
          assert.deepEqual(A.sorts, ['Newest first'], 'switch off: the Newest first sort shows on the list ' + JSON.stringify(A));
          assert.ok(!A.tweaks.split(' ').includes('wizard/filter-menu'), 'switch off');
          await vis('.ch-list > .ch-tgh-find [data-chfbtn]').click(); await nap(500);
          entry.menu = await menu(); await shot('2-menu');
          assert.ok(entry.menu && !entry.menu.archived.length, 'switch off: the filter menu has no Archived entry ' + JSON.stringify(entry.menu));
          entry.pass = true;
        } else {
          // 1. Catch me up is the only header button.
          assert.ok(A.head.length === 1 && /Catch me up/.test(A.head[0]), 'Catch me up is the only header button ' + JSON.stringify(A.head));
          // 2. No sort control on the list (not on Inbox's own row either).
          assert.deepEqual(A.sorts, [], 'no sort control on the list ' + JSON.stringify(A));
          assert.ok(A.fbtn, 'the filter button sits beside the search bar');
          // 3. The filter menu holds the sort and Archived.
          await vis('.ch-list > .ch-tgh-find [data-chfbtn]').click();
          await vis('.ch-fsheet [data-chfsort="newest"]').waitFor({ timeout: 5000 }); await nap(400);
          const M1 = entry.menu = await menu(); await shot('2-menu');
          assert.deepEqual(M1.sorts.map(s => s.t), ['Newest first', 'Oldest first', 'Needs you first'], 'the sort choices are in the menu ' + JSON.stringify(M1));
          assert.ok(M1.sorts.find(s => s.v === 'newest').on, 'Newest first is ticked');
          assert.deepEqual(M1.archived, ['Archived chats'], 'Archived chats is in the menu ' + JSON.stringify(M1));
          // Oldest first reorders the list and is kept.
          const before = (await top()).rows.filter(r => r !== 'qa-working');
          await vis('.ch-fsheet [data-chfsort="oldest"]').click(); await nap(800);
          const after = (await top()).rows.filter(r => r !== 'qa-working');
          entry.order = { before, after };
          assert.ok(before.indexOf('qa-quiet') < before.indexOf('qa-read') && after.indexOf('qa-read') < after.indexOf('qa-quiet'), 'Oldest first reorders the list (pinned rows stay on top) ' + JSON.stringify(entry.order));
          await vis('.ch-list > .ch-tgh-find [data-chfbtn]').click(); await nap(500);
          const M2 = await menu();
          assert.ok(M2.sorts.find(s => s.v === 'oldest').on, 'Oldest first is ticked now ' + JSON.stringify(M2));
          await vis('.ch-fsheet [data-chfsort="newest"]').click(); await nap(600);
          // Archived chats from the menu opens the archived chats; Back returns to Inbox.
          await vis('.ch-list > .ch-tgh-find [data-chfbtn]').click(); await nap(400);
          await vis('.ch-fsheet [data-chtgarch]').click();
          await vis('.ch-list [data-chopen="qa-arch"]').waitFor({ timeout: 8000 }); await nap(700);
          entry.archived = await top(); await shot('3-archived');
          assert.ok(entry.archived.archView && entry.archived.rows.includes('qa-arch') && !entry.archived.rows.includes('qa-new'), 'Archived lists the archived chats ' + JSON.stringify(entry.archived));
          assert.ok(!(await page.locator('.ch-fsheet').filter({ visible: true }).count()), 'the menu closed');
          // Back to Inbox: the phone's Back; on the desktop (Classic and the AI apps sidebar, where Archived is the list itself
          // since wizard-ux#2177) the title switcher's Inbox, as from the old button.
          if (phone) await page.evaluate(() => __wos.onBack()); else { await vis('.ch-list [data-chswitch]').click(); await vis('#chatsSwitch [data-csview="inbox"]').click(); }
          await nap(900);
          entry.back = await top();
          assert.ok(entry.back.title === A.title && entry.back.rows.includes('qa-new') && entry.back.head.length === 1, 'Back returns to Inbox ' + JSON.stringify(entry.back));
          // Flip it off live: today's header comes back.
          await page.evaluate(() => window.WosExperience.toggle('wizard/filter-menu')); await nap(1200);
          entry.flipped = await top();
          assert.ok(entry.flipped.head.includes('Archived chats') && entry.flipped.sorts.length === (/inbox-once/.test(process.env.QA_ALSO || '') ? 0 : 1), // (wizard/inbox-once drops Inbox's row and its sort on its own)
             'switch flipped off: Archived and the sort are back ' + JSON.stringify(entry.flipped));
          entry.pass = true;
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
      } catch (e) { entry.pass = false; entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SWITCH, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
