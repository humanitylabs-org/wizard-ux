'use strict';
// AI chats (wizard-ux issue 2146, switch wizard/ai-chats, off by default), in a real browser on a disposable synthetic box
// only (every write is refused or answered by the fixture). Miguel's Chats: Matched Chats on (QA_BASE=plain: nothing else
// on), tags on, one chat Working. Phone 412x915, Classic desktop and the AI apps sidebar.
// QA_SWITCH=off: today's header (the agent's name, the Inbox title bar with its switcher, the tabs on their own row).
// QA_SWITCH=on: 1. the window says AI chats; 2. no Inbox title bar or dropdown; 3./4. ONE row holds Inbox · Sent · Tags,
// Catch me up, the search icon (no search field until it is tapped) and the filter button (its menu: status, sort,
// Archived chats); 5. the first chat starts right under that row (no Inbox section row); 6. the + is Messenger's button
// (56 px, 18 px corners, the accent fill, a plus). Then the switch is flipped off live and today's header comes back.
// Fixture copied from tests/qa-chats-filter-menu.cjs.
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_BASE=matched|plain] [QA_WIZARDS=2] [QA_SHELLS=phone,classic,aiapps] [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-ai-chats.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://ai-chats-2146.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'ai-chats-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off', BASE = process.env.QA_BASE || 'matched', WIZARDS = process.env.QA_WIZARDS === '2';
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
      const phone = shell === 'phone', stem = `${SWITCH ? 'on' : 'off'}-${BASE}${WIZARDS ? '-2wiz' : ''}-${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(BASE === 'plain' ? {} : { 'wizard/matched-chats': true }), ...(SWITCH ? { 'wizard/ai-chats': true } : {}), ...Object.fromEntries((process.env.QA_ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // QA_ALSO: other switches on beside it (e.g. wizard/top-tabs)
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
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true }, ...(WIZARDS ? { savedWizards: [{ id: 'remote-f', name: 'Forum', url: 'https://forum-old.test/' }] } : {}) } }); // QA_WIZARDS=2: a second Wizard, so the Wizard switcher joins the row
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
        // The top of the list as a person sees it: the window's title, every visible control above the first chat row and
        // where each sits, the search field, the first row, the + button.
        const top = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0;
          const box = n => { const r = n.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height) }; };
          const lists = [...document.querySelectorAll('.ch-list')].filter(seen), list = lists.find(l => l.querySelector('section[data-sec="archived-view"]')) || lists.find(l => l.querySelector(':scope > .ch-aic, :scope > .ch-tbar')) || lists[0];
          const win = list?.closest('.win, .dwin, [data-win]'), tbl = [...(win?.querySelectorAll('[data-agent-titlebar]') || []), ...document.querySelectorAll('[data-agent-titlebar]')].find(n => seen(n) || [...n.children].some(seen));
          const row = list?.querySelector(':scope > .ch-aic'), tbar = list?.querySelector(':scope > .ch-tbar');
          const ctl = n => ({ name: (n.getAttribute('aria-label') || n.textContent).trim(), ...box(n) });
          const rowCtl = seen(row) ? [...row.querySelectorAll('button')].filter(seen).map(ctl) : [];
          const field = [...list.querySelectorAll('[data-chsearch]')].find(seen);
          const firstRow = [...list.querySelectorAll('.ch-scroll [data-chopen], .ch-scroll .ch-sec-h, .ch-scroll [data-chrunopen]')].find(seen);
          const fab = [...list.querySelectorAll('.ch-fab')].find(seen), fs = fab && getComputedStyle(fab);
          return { title: tbl ? tbl.textContent.trim() : '', row: seen(row) ? box(row) : null, rowCtl, tbar: seen(tbar) ? (tbar.querySelector('.ch-tbar-t')?.textContent || '').trim() : null,
            dropdown: [...list.querySelectorAll('[data-chswitch]')].some(seen), field: field ? box(field) : null, topTabs: [...list.querySelectorAll(':scope > .ch-toptabs')].some(seen),
            inboxSec: [...list.querySelectorAll('[data-sectoggle="ready"]')].some(seen), first: firstRow ? { ...box(firstRow), what: firstRow.dataset.chopen || firstRow.textContent.trim().slice(0, 20) } : null,
            rows: [...list.querySelectorAll('[data-chopen]')].filter(seen).map(b => b.dataset.chopen), archView: seen(list.querySelector('section[data-sec="archived-view"]')),
            fab: fab ? { w: Math.round(fab.getBoundingClientRect().width), h: Math.round(fab.getBoundingClientRect().height), radius: fs.borderTopLeftRadius, bg: fs.backgroundColor, img: fs.backgroundImage, path: fab.querySelector('path')?.getAttribute('d') } : null,
            accent: (() => { const p = document.createElement('i'); p.style.color = 'var(--wz-accent, var(--violet-2))'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; })(),
            tabs: seen(row) ? [...row.querySelectorAll('[data-chtab]')].map(b => ({ k: b.dataset.chtab, on: b.getAttribute('aria-selected') === 'true' })) : [], tweaks: document.documentElement.dataset.tweaks || '' };
        });
        const menu = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && n.getBoundingClientRect().width > 0;
          const card = [...document.querySelectorAll('.ch-fsheet .ch-fcard')].find(seen);
          return card ? { heads: [...card.querySelectorAll('h5')].map(h => h.textContent.trim()), archived: [...card.querySelectorAll('[data-chtgarch]')].filter(seen).length } : null;
        });
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 });
        await nap(1200);
        const A = entry.first = await top();
        await shot('1-inbox');
        if (!SWITCH) {
          if (shell !== 'aiapps') assert.ok(A.title && !/AI chats/.test(A.title), 'switch off: the window keeps the agent\'s name ' + JSON.stringify(A)); // (the AI apps sidebar has no agent title)
          assert.ok(!A.row && A.tbar !== null, 'switch off: today\'s title bar, no one-row header ' + JSON.stringify(A));
          assert.ok(!A.tweaks.split(' ').includes('wizard/ai-chats'), 'switch off');
          entry.pass = true;
        } else {
          // 1. The name of the thing.
          if (shell !== 'aiapps') assert.match(A.title, /^AI chats$/, '1. the window says AI chats ' + JSON.stringify(A.title));
          // 2. No Inbox title bar, no dropdown.
          assert.ok(A.tbar === null && !A.dropdown && !A.topTabs, '2. no Inbox title bar or dropdown, no second tab row ' + JSON.stringify(A));
          // 3./4. One row: the three tabs, Catch me up, search, filter, all inside the row's box.
          const names = A.rowCtl.map(c => c.name).filter(n => !/Switch Wizard/.test(n)); // (two Wizards: the Wizard switcher leads the row, as it leads the title bar today)
          if (WIZARDS && phone) assert.ok(/Switch Wizard/.test(A.rowCtl[0]?.name || ''), 'two Wizards: the switcher sits in the row ' + JSON.stringify(A.rowCtl));
          assert.deepEqual(names.map(n => n.replace(/, \d+$/, '')), ['Inbox', 'Sent', 'Tags', 'Catch me up', 'Search chats', 'Filter and sort'], '3./4. one row of controls ' + JSON.stringify(names));
          assert.ok(A.row.h <= 56 && A.rowCtl.every(c => c.t >= A.row.t - 1 && c.b <= A.row.b + 1), '3./4. every control sits on the one row ' + JSON.stringify(A));
          for (let i = 1; i < A.rowCtl.length; i++) assert.ok(A.rowCtl[i].l >= A.rowCtl[i - 1].r - 1, 'controls do not overlap ' + JSON.stringify(A.rowCtl));
          assert.ok(A.rowCtl.at(-1).r <= A.row.r + 1, 'nothing spills off the row ' + JSON.stringify(A));
          assert.equal(A.field, null, '3. search is only an icon until tapped');
          // 5. The sessions start right after the row: no Inbox section row; the first thing under the row is a session
          // (or the Working section that holds one).
          assert.ok(!A.inboxSec && A.first && A.first.t - A.row.b <= 16, '5. the list starts right under the row ' + JSON.stringify({ row: A.row, first: A.first, inboxSec: A.inboxSec }));
          // 6. The + is Messenger's button.
          // (the AI apps sidebar pane draws no + of its own: its New chat is the sidebar's +)
          if (shell !== 'aiapps') assert.ok(A.fab && A.fab.path === 'M12 5v14M5 12h14' && A.fab.w === 56 && A.fab.h === 56 && A.fab.radius === '18px' && A.fab.bg === A.accent && A.fab.img === 'none', '6. the + is Messenger\'s 56 px accent button ' + JSON.stringify({ fab: A.fab, accent: A.accent }));
          // Search: the icon opens the field under the row, typing filters, the icon closes it.
          await vis('.ch-aic [data-chtbsearch]').click(); await nap(500);
          const S = entry.search = await top();
          assert.ok(S.field && S.field.t >= S.row.b - 1 && S.row && S.rowCtl.filter(c => !/Switch Wizard/.test(c.name)).length === 6, 'the search field opens under the row ' + JSON.stringify(S));
          await page.keyboard.type('weather'); await nap(1200);
          const S2 = entry.searched = await top(); await shot('2-search');
          assert.ok(S2.rows.includes('qa-new') && !S2.rows.includes('qa-read'), 'typing searches the chats ' + JSON.stringify(S2.rows));
          await vis('.ch-aic [data-chtbsearch]').click(); await nap(700);
          const S3 = await top();
          assert.ok(!S3.field && S3.rows.includes('qa-read'), 'the icon closes search and the list is whole again ' + JSON.stringify(S3));
          // The filter button's menu: status, sort and Archived chats.
          await vis('.ch-aic [data-chfbtn]').click(); await vis('.ch-fsheet .ch-fcard').waitFor({ timeout: 5000 }); await nap(400);
          const M = entry.menu = await menu(); await shot('3-menu');
          assert.ok(M && M.heads.includes('Status') && M.heads.includes('Sort') && M.archived === 1, 'the filter menu holds status, sort and Archived chats ' + JSON.stringify(M));
          await vis('.ch-fsheet [data-chtgarch]').click();
          await vis('.ch-list [data-chopen="qa-arch"]').waitFor({ timeout: 8000 }); await nap(700);
          entry.archived = await top(); await shot('4-archived');
          assert.ok(entry.archived.archView && entry.archived.rows.includes('qa-arch'), 'Archived chats opens the archived chats ' + JSON.stringify(entry.archived));
          if (shell !== 'aiapps') assert.equal(entry.archived.title, 'AI chats', 'the window still says AI chats in Archived');
          // (the AI apps sidebar shows Archived in the list itself since wizard-ux#2177: Esc there too)
          if (phone) await page.evaluate(() => __wos.onBack()); else await page.keyboard.press('Escape');
          await nap(900);
          if (!(await page.locator('.ch-aic').filter({ visible: true }).count()) && !phone && shell !== 'aiapps') { await page.evaluate(() => window.__wux?.openChatsList?.()); await nap(900); }
          const B = entry.back = await top();
          assert.ok(B.row && B.rows.includes('qa-new') && B.tabs.find(t => t.k === 'inbox')?.on, 'Back returns to Inbox with the one row ' + JSON.stringify(B));
          // Sent and Tags from the row; the row stays.
          await vis('.ch-aic [data-chtab="sent"]').click(); await nap(900);
          const T1 = entry.sent = await top(); await shot('5-sent');
          assert.ok(T1.row && T1.tabs.find(t => t.k === 'sent')?.on && T1.tbar === null, 'Sent opens under the same row ' + JSON.stringify(T1));
          assert.deepEqual(T1.rowCtl.filter(c => !/Switch Wizard/.test(c.name)).map(c => c.name.replace(/, \d+$/, '')), ['Inbox', 'Sent', 'Tags'], 'Sent: the tabs, in order, no search (Sent has none, as today) ' + JSON.stringify(T1.rowCtl));
          for (let i = 1; i < T1.rowCtl.length; i++) assert.ok(T1.rowCtl[i].l >= T1.rowCtl[i - 1].r - 1, 'Sent: left to right ' + JSON.stringify(T1.rowCtl));
          await vis('.ch-aic [data-chtab="tags"]').click(); await nap(900);
          const T2 = entry.tags = await top(); await shot('6-tags');
          assert.ok(T2.row && T2.tabs.find(t => t.k === 'tags')?.on, 'Tags opens under the same row ' + JSON.stringify(T2));
          assert.deepEqual(T2.rowCtl.filter(c => !/Switch Wizard/.test(c.name)).map(c => c.name.replace(/, \d+$/, '')), ['Inbox', 'Sent', 'Tags', 'Search chats', 'Filter and sort'], 'Tags: the tabs, search and filter in order ' + JSON.stringify(T2.rowCtl));
          for (let i = 1; i < T2.rowCtl.length; i++) assert.ok(T2.rowCtl[i].l >= T2.rowCtl[i - 1].r - 1, 'Tags: left to right ' + JSON.stringify(T2.rowCtl));
          await vis('.ch-aic [data-chtab="inbox"]').click(); await nap(900);
          const T3 = await top();
          assert.deepEqual(T3.rowCtl.filter(c => !/Switch Wizard/.test(c.name)).map(c => c.name.replace(/, \d+$/, '')), ['Inbox', 'Sent', 'Tags', 'Catch me up', 'Search chats', 'Filter and sort'], 'back on Inbox: the same row in order ' + JSON.stringify(T3.rowCtl));
          for (let i = 1; i < T3.rowCtl.length; i++) assert.ok(T3.rowCtl[i].l >= T3.rowCtl[i - 1].r - 1, 'Inbox again: left to right ' + JSON.stringify(T3.rowCtl));
          await vis('.ch-aic [data-chtab="inbox"]').click(); await nap(900);
          // Flip it off live: today's header comes back.
          await page.evaluate(() => window.WosExperience.toggle('wizard/ai-chats')); await nap(1500);
          const F = entry.flipped = await top(); await shot('7-off');
          assert.ok(!F.row && F.tbar !== null && (shell === 'aiapps' || !/AI chats/.test(F.title)), 'switch flipped off: today\'s header and title are back ' + JSON.stringify(F));
          entry.pass = true;
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
      } catch (e) { entry.pass = false; entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SWITCH, base: BASE, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
