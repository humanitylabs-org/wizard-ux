'use strict';
// Chats header like TG style (wizard-ux issue 2082, switch wizard/tg-list-header) in a real browser, disposable synthetic
// box only. Built from tests/qa-chats-title-bar.cjs (issue 1836). With the switch on (QA_SWITCH=on, the default), on the
// phone 412x915, Classic desktop and the AI apps sidebar pane: the title bar is the title on the left, Catch me up and the
// Archived chats button on the right (no search or filter icon); under it a search field that is always there, full width,
// with the filter button right beside it; the rows start under that. A query narrows the list; the filter button opens
// the filter sheet; Archived opens the list of archived chats and Back returns to Inbox; Inbox has no Archived fold; Catch
// me up opens a new chat that sends "catch me up". With QA_SWITCH=off the bar keeps today's search and filter icons and
// none of the new parts show.
// (Original header follows.)
// Chats title bar (wizard-ux issue 1836, on for everyone) in a real browser, disposable synthetic box only.
// Phone 412x915, Classic desktop 1440x960 and the AI apps sidebar pane (its <agent>::side window, wizard-ux issues 1966
// and 1992), Nebula and a light skin, with James's switches (desktop-chats,
// Inbox until archived and Inbox rows are on for everyone):
//   The top of Chats is one title bar naming the tab, "Inbox" with its count pill (= the Inbox rows), then the
//   search and filter icons; no "All chats", no "Inbox ^ · Newest first" section row: the rows start right under the bar.
//   The filter (≡) sheet holds the sort (Newest first by default); Oldest first reverses the unpinned rows and is kept.
//   The search icon opens the field, a query finds a row, the icon closes it again. Tags and Sent: the title follows the
//   tab. Archiving a row: the Archived fold still shows at the bottom.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://tg-list-header-2082.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'tg-list-header-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off';
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), ROWS = true; // Inbox rows are on for everyone (wizard-ux issue 1779)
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
        const mix = { 'wizard/desktop-chats': true, ...(SWITCH ? { 'wizard/tg-list-header': true } : {}), ...Object.fromEntries((process.env.QA_ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // QA_ALSO: other switches on beside it (e.g. wizard/top-tabs)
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
        const A = entry.first = await look();
        await shot('1-inbox');
        assert.equal(A.title, 'Inbox', 'the title names the tab ' + JSON.stringify(A));
        if (!SWITCH) {
          assert.ok(A.barIcons.search && A.barIcons.filter && !A.field && !A.catchup && !A.archive && !A.tgh, 'switch off: today\'s bar (search and filter icons, folded field) ' + JSON.stringify(A));
          if (!phone) assert.ok(A.fold, 'switch off: the Archived fold stays at the bottom');
          entry.pass = true;
        } else {
          // 1. Title left; Catch me up and Archived right, in the same row; no search/filter icon in the bar.
          assert.ok(A.catchup && /Catch me up/.test(A.catchup.text), 'Catch me up in the bar ' + JSON.stringify(A));
          assert.ok(A.archive, 'the Archived chats button in the bar');
          assert.ok(!A.barIcons.search && !A.barIcons.filter, 'no search or filter icon in the bar');
          assert.ok(!A.titleClipped && !A.catchup.clipped, 'the title and Catch me up read in full (also in the narrow AI apps sidebar) ' + JSON.stringify(A.catchup));
          assert.ok(A.titleBox.l < A.catchup.l && A.catchup.r <= A.archive.l + 1, 'title left, then Catch me up, then Archived ' + JSON.stringify([A.titleBox, A.catchup, A.archive]));
          assert.ok(A.archive.r >= A.list.r - 24, 'Archived sits at the right edge ' + JSON.stringify([A.archive, A.list]));
          const mid = b => (b.t + b.b) / 2;
          assert.ok(Math.abs(mid(A.catchup) - mid(A.titleBox)) <= 8 && Math.abs(mid(A.archive) - mid(A.titleBox)) <= 8, 'one row');
          // 2. A search field that is always there, under the bar, full width.
          assert.ok(A.field, 'the search field shows without tapping anything');
          assert.ok(A.field.t >= A.bar.b - 1, 'the field is under the bar ' + JSON.stringify([A.bar, A.field]));
          // 3. The filter button beside it, same row, at the right.
          assert.ok(A.filter && !A.filterInField, 'the filter button sits beside the field ' + JSON.stringify(A));
          assert.ok(A.filter.l >= A.field.r - 1 && A.filter.l - A.field.r <= 12 && Math.abs(mid(A.filter) - mid(A.field)) <= 6, 'filter right next to the field ' + JSON.stringify([A.field, A.filter]));
          assert.ok(A.field.l - A.list.l <= 16 && A.list.r - A.filter.r <= 16, 'field + filter span the list ' + JSON.stringify([A.list, A.field, A.filter]));
          assert.ok(A.field.w >= A.list.w - 80, 'the field is (nearly) full width: ' + A.field.w + ' of ' + A.list.w);
          assert.ok(A.first && A.first.t >= A.field.b && A.first.t - A.field.b <= (/top-tabs/.test(process.env.QA_ALSO || '') ? 60 : 16), 'rows start under the field (with wizard/top-tabs on, its tab row sits between) ' + JSON.stringify([A.field, A.first]));
          assert.ok(!A.fold, 'no Archived fold at the bottom (Archived lives in the bar)');
          assert.ok(!A.rows.includes('qa-arch'), 'the archived chat is not in Inbox');
          // Search narrows the list (typed straight into the field).
          await vis('.ch-list [data-chsearch]').click();
          await page.keyboard.type('Dentist');
          await vis('.ch-list [data-chopen="qa-needs"]').waitFor({ timeout: 8000 }); await nap(500);
          assert.ok(!(await page.locator('.ch-list [data-chopen="qa-new"]').filter({ visible: true }).count()), 'search narrows the list');
          entry.search = await look(); assert.ok(!entry.search.catchup, 'Catch me up steps aside while searching (as in TG style)');
          await shot('2-search');
          await vis('.ch-list [data-chsclear]').click(); await nap(300);
          await page.evaluate(() => document.activeElement?.blur?.()); await nap(700);
          entry.cleared = await look(); assert.ok(entry.cleared.field && entry.cleared.rows.includes('qa-new') && entry.cleared.catchup, 'cleared: the field stays, Inbox and Catch me up are back ' + JSON.stringify(entry.cleared));
          // The filter button opens the filter sheet.
          await vis('.ch-list > .ch-tgh-find [data-chfbtn]').click();
          await vis('.ch-fsheet [data-chfsort="newest"]').waitFor({ timeout: 5000 });
          await shot('3-filter');
          await vis('.ch-fsheet [data-chfsort="newest"]').click(); await nap(600);
          // Archived opens the archived chats; Back returns to Inbox.
          await vis('.ch-tbar [data-chtgarch]').click();
          await vis('.ch-list [data-chopen="qa-arch"]').waitFor({ timeout: 8000 }); await nap(700);
          entry.archived = await look();
          assert.ok(entry.archived.arcView && entry.archived.rows.includes('qa-arch') && !entry.archived.rows.includes('qa-new'), 'Archived lists the archived chats only ' + JSON.stringify(entry.archived));
          assert.ok(await page.locator('.ch-list [data-chibrestore="qa-arch"]').filter({ visible: true }).count(), 'each with Restore');
          await shot('4-archived');
          // (the AI apps sidebar shows Archived in its main column, closed with its ✕, as a tag opened from Tags)
          if (phone) await page.evaluate(() => __wos.onBack()); else if (shell === 'aiapps') await vis('.aad-cx').click(); else await vis('.ch-list [data-chchanback]').click();
          await nap(900);
          entry.back = await look();
          assert.ok(entry.back.title === 'Inbox' && entry.back.rows.includes('qa-new') && entry.back.field && entry.back.catchup, 'Back returns to Inbox with the new header ' + JSON.stringify(entry.back));
          // Tags and Sent: Catch me up is Inbox's; Archived stays; Sent has no search (as today).
          const tab = async k => { if (phone) { await vis('.ch-tbar [data-chswitch]').click(); await vis(`#chatsSwitch [data-csview="${k}"]`).click(); } else await vis(`.ch-list [data-chtab="${k}"]`).click(); };
          if (!phone) { await tab('tags'); await nap(800); entry.tags = await look(); assert.ok(entry.tags.title === 'Tags' && !entry.tags.catchup && entry.tags.archive && entry.tags.field, 'Tags: Archived + search, no Catch me up ' + JSON.stringify(entry.tags)); await shot('5-tags'); }
          await tab('sent'); await nap(900); entry.sent = await look();
          assert.ok(entry.sent.title === 'Sent' && !entry.sent.catchup && entry.sent.archive && !entry.sent.field, 'Sent: Archived, no Catch me up, no search ' + JSON.stringify(entry.sent));
          await tab('inbox'); await nap(800);
          // Catch me up: a new chat that sends "catch me up".
          await vis('.ch-tbar [data-chtgcatchup]').click();
          await page.waitForFunction(() => [...document.querySelectorAll('.ch-thread, [data-part="thread"]')].some(n => n.getClientRects().length && /catch me up/i.test(n.textContent)), null, { timeout: 10000 });
          await nap(1500);
          entry.catchupSends = (entry.runs || []).filter(b => /catch me up/.test(b)).length;
          assert.equal(entry.catchupSends, 1, 'Catch me up sent "catch me up" once ' + JSON.stringify([entry.runs, entry.writes.map(x => x.method + ' ' + x.path)]));
          await shot('6-catchup');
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
