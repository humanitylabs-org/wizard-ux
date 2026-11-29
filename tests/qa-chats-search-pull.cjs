'use strict';
// Search on pull (wizard-ux issue 2125, switch wizard/search-pull, off by default, in no bundle) in a real browser,
// disposable synthetic box only. Harness and fixture from tests/qa-chats-inbox-once.cjs, with extra rows so the list
// scrolls. Base: the Matched Chats bundle (Miguel's set: TG style header + top tabs). Phone 412x915 (touch) and the
// Classic desktop Chats window 1440x960 (wheel).
//   On: the search row (field + filter) is not drawn at the top of the list; the header has a search icon; the first
//   row moves up (phone >= QA_MIN_GAIN px, default 40, against QA_OFF_REPORT); a short pull at the top says "Release to
//   search" and opens it without a refresh; scrolling down past it puts it away with the rows staying put; a long pull
//   refreshes and opens it; the icon opens it focused and a search works; the icon closes it; desktop: a wheel up at the
//   top opens it; switching off at runtime brings today's always-there row back.
//   QA_SWITCH=off: today's look; writes list-<stem>.html for a byte compare with QA_WEB=<git archive origin/main>/web.
//   QA_TGH=off with the switch on (top tabs only, no TG header): the switch alone changes nothing (also writes list html).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-search-pull-2125.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-search-pull-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), ROWS = true; // Inbox rows are on for everyone (wizard-ux issue 1779)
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
  'qa-run': { title: 'Compare flights', at: now - 2 * M, status: 'running', msgs: [['user', 'Compare flights to Porto on Friday', 0]] },
  'qa-urgent': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
  ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`qa-fill-${i}`, { title: `Errand ${i + 1}`, at: now - (6 + i) * 3600e3, msgs: [['user', `Errand number ${i + 1}`, 0], ['assistant', 'Done.', 30]] }])),
});
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }], patches: [] });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + sid, wizard_last_run_status: 'running' } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.archived ? { archived: true } : {}) });
// Seen: every thread but qa-new was read at its last reply (qa-new is the one new reply).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Urgent: the kitchen tap is leaking', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-urgent', urgent: true, tags: [] },
  { id: 'sent_' + 'd'.repeat(24), at: now - 2 * M, source: 'orb', text: 'Compare flights to Porto on Friday', route: 'agent', decided_by: 'model', state: 'running', thread_id: 'qa-run', tags: [] }], next: null, check: null });
const SWITCH = process.env.QA_SWITCH !== 'off', TGH = process.env.QA_TGH !== 'off';
const BASE = TGH ? 'wizard/matched-chats' : 'wizard/top-tabs', MIN_GAIN = Number(process.env.QA_MIN_GAIN || 40), TWEAK = 'wizard/search-pull';
const report = { origin, web, switch: SWITCH, tgh: TGH, base: BASE, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', stem = `${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, [BASE]: true, ...(SWITCH ? { [TWEAK]: true } : {}) };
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
            entry.writes.push({ method, path: p });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'PUT' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
            const am = /^\/wizard\/v1\/agent-inbox\/(inbox_[a-f0-9]{24})$/.exec(p);
            if (method === 'PATCH' && am) { const b = q.postDataJSON() || {}; BOX.patches.push({ id: am[1], ...b }); const rec = BOX.records.find(x => x.id === am[1]); if (!rec) return r.fulfill({ status: 404, json: { error: 'not_found' } }); if (b.action === 'archive') rec.state = 'archived'; return r.fulfill({ json: { record: rec } }); }
            const pm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && pm && THREADS[decodeURIComponent(pm[1])]) { const s = THREADS[decodeURIComponent(pm[1])], b = q.postDataJSON() || {}; if ('archived' in b) s.archived = !!b.archived; return r.fulfill({ json: { session: raw(decodeURIComponent(pm[1]), s) } }); }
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
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/v1/channels/daily/days') return r.fulfill({ json: { today: 'qa-daily', days: [{ day: TODAY, sessionId: 'qa-daily', title: 'Daily · today', opener: 'signal sweep', count: 2, lastAt: iso(now - 4 * 3600e3) }], next: null } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') { entry.listReads = (entry.listReads || 0) + 1; } if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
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
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${SWITCH ? 'on' : 'off'}${TGH ? '' : '-notgh'}-${name}.png`) }); };
        const top = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
          const list = [...document.querySelectorAll('.ch-list')].find(l => seen(l) && l.querySelector('.ch-tbar'));
          const inp = list?.querySelector('[data-chsearch]'), sc = list?.querySelector(':scope > .ch-scroll');
          const row = list?.querySelector('[data-chopen="qa-read"]'), first = list?.querySelector('section.ch-sec[data-sec="ready"] .ch-sec-b > *');
          const sync = list?.querySelector('.ch-sync');
          return { pullfind: list?.dataset.pullfind || '', search: seen(inp), searchH: seen(inp) ? Math.round(inp.closest('.ch-top').getBoundingClientRect().height) : 0, focused: !!inp && document.activeElement === inp,
            icon: seen(list?.querySelector('.ch-tbar [data-chtbsearch]')), filter: seen(list?.querySelector('[data-chfbtn]')), tabs: seen(list?.querySelector('.ch-toptabs')),
            scrollTop: sc ? Math.round(sc.scrollTop) : 0, rowY: seen(row) ? Math.round(row.getBoundingClientRect().top) : null, firstRowY: seen(first) ? Math.round(first.getBoundingClientRect().top) : null,
            sync: seen(sync) ? sync.textContent.trim() : '', ptr: list?.querySelector('.ch-ptr span')?.textContent || '' };
        });
        await vis('.ch-list [data-chopen="qa-new"], .ch-list [data-chrunopen="qa-bg"]').waitFor({ timeout: 15000 });
        await nap(1500);
        entry.first = await top();
        await shot('1-list');
        const T = entry.first;
        if (!SWITCH || !TGH) {
          fs.writeFileSync(path.join(out, `list-${stem}.html`), await page.evaluate(() => [...document.querySelectorAll('.ch-list')].filter(l => l.getClientRects().length).map(l => l.outerHTML).join('\n')));
          assert.equal(T.pullfind, '', 'switch off or no TG header: the list is not marked ' + JSON.stringify(T));
          if (TGH) assert.ok(T.search && T.filter && !T.icon, 'today (switch off): the search row is always there, no header icon ' + JSON.stringify(T));
          else assert.ok(!T.search && T.icon, 'no TG header: search stays behind the title bar icon as today ' + JSON.stringify(T));
        } else {
          // 1. Hidden at the top of the list.
          assert.equal(T.pullfind, 'hid', 'the list is marked hid ' + JSON.stringify(T));
          assert.ok(!T.search && !T.filter, 'no search row at the top ' + JSON.stringify(T));
          assert.ok(T.tabs, 'the top tabs stay ' + JSON.stringify(T));
          assert.ok(T.icon, 'the header has a search icon ' + JSON.stringify(T));
          const offRep = process.env.QA_OFF_REPORT && JSON.parse(fs.readFileSync(process.env.QA_OFF_REPORT, 'utf8')).cases.find(c => c.stem === stem);
          if (offRep?.first?.firstRowY != null) { entry.gain = offRep.first.firstRowY - T.firstRowY; assert.ok(entry.gain >= (phone ? MIN_GAIN : 30), `the first Inbox row moved up ${entry.gain} px (want >= ${phone ? MIN_GAIN : 30})`); }
          const box = await page.evaluate(() => { const l = [...document.querySelectorAll('.ch-list')].find(x => x.getClientRects().length && x.dataset.pullfind); const r = l.querySelector(':scope > .ch-scroll').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 60 }; });
          const reads = () => entry.listReads || 0;
          if (phone) {
            const cdp = await context.newCDPSession(page);
            const pull = async (dy, mid) => {
              await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
              for (let s = 1; s <= 12; s++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x, y: box.y + dy * s / 12 }] }); await nap(16); }
              if (mid) await mid();
              await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            };
            // 2a. A short pull: "Release to search", opens the row, no refresh.
            const r0 = reads();
            await pull(80, async () => { entry.shortLabel = (await top()).ptr; await shot('2a-pulling'); });
            await nap(900); entry.short = await top(); await shot('2b-pulled');
            assert.equal(entry.shortLabel, 'Release to search', 'short pull label ' + entry.shortLabel);
            assert.ok(entry.short.search && entry.short.filter && entry.short.pullfind === 'peek', 'a short pull opens the search row ' + JSON.stringify(entry.short));
            assert.ok(!entry.short.focused, 'opened by a pull it does not grab the keyboard');
            assert.ok(!/Refreshing/.test(entry.short.sync) && reads() === r0, 'a short pull does not refresh ' + entry.short.sync + ' reads ' + (reads() - r0));
            // 2c. Scrolling down past it puts it away again, the rows staying where they are.
            await page.evaluate(() => { const sc = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(x => x.getClientRects().length); sc.scrollTop = 260; });
            await nap(60); const mid = await top(); await nap(1300); entry.scrolled = await top(); await shot('2c-scrolled');
            assert.equal(entry.scrolled.pullfind, 'hid', 'scrolling down hides it again ' + JSON.stringify(entry.scrolled));
            if (mid.rowY != null && entry.scrolled.rowY != null) assert.ok(Math.abs(mid.rowY - entry.scrolled.rowY) <= 2, `rows stay put when it goes (${mid.rowY} -> ${entry.scrolled.rowY})`);
            // A pull while scrolled down does nothing special (it is the list scrolling).
            await page.evaluate(() => { const sc = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(x => x.getClientRects().length); sc.scrollTop = 0; }); await nap(400);
            // 2d. A long pull still refreshes, and opens the row too.
            const r1 = reads();
            await pull(220, async () => { entry.longLabel = (await top()).ptr; });
            await nap(150); entry.longMid = await top(); await nap(1500); entry.long = await top(); await shot('2d-long-pull');
            assert.equal(entry.longLabel, 'Release to refresh', 'long pull label ' + entry.longLabel);
            assert.ok(entry.long.search && reads() > r1, 'a long pull refreshes and opens the row ' + JSON.stringify(entry.long) + ' reads ' + (reads() - r1));
            // Put it away with the icon (it toggles).
            await vis('.ch-list .ch-tbar [data-chtbsearch]').click(); await nap(600);
            entry.iconClosed = await top(); assert.equal(entry.iconClosed.pullfind, 'hid', 'the icon closes the pulled-out row ' + JSON.stringify(entry.iconClosed));
          } else {
            // 2. Desktop: a wheel up at the top opens it.
            await page.mouse.move(box.x, box.y); await page.mouse.wheel(0, -120); await nap(800);
            entry.wheel = await top(); await shot('2-wheel');
            assert.ok(entry.wheel.search && entry.wheel.pullfind === 'peek', 'a wheel up at the top opens the search row ' + JSON.stringify(entry.wheel));
            await page.mouse.wheel(0, 400); await nap(1300);
            entry.wheelDown = await top(); assert.equal(entry.wheelDown.pullfind, 'hid', 'scrolling down puts it away ' + JSON.stringify(entry.wheelDown));
            await page.evaluate(() => { const sc = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(x => x.getClientRects().length); sc.scrollTop = 0; }); await nap(400);
          }
          // 3. The header icon opens it, focused, and search works.
          await vis('.ch-list .ch-tbar [data-chtbsearch]').click(); await nap(600);
          entry.icon = await top(); await shot('3-icon');
          assert.ok(entry.icon.search && entry.icon.focused, 'the icon opens the search field focused ' + JSON.stringify(entry.icon));
          await page.keyboard.type('garden'); await nap(1200);
          entry.found = await page.evaluate(() => [...document.querySelectorAll('.ch-list [data-chopen]')].filter(r => r.getClientRects().length).map(r => r.dataset.chopen));
          assert.ok(entry.found.includes('qa-read'), 'search finds Garden plan ' + JSON.stringify(entry.found));
          await shot('3b-search');
          // Scrolling with words in it never hides it.
          await page.evaluate(() => { document.activeElement?.blur?.(); const sc = [...document.querySelectorAll('.ch-list > .ch-scroll')].find(x => x.getClientRects().length); sc.scrollTop = 200; sc.dispatchEvent(new Event('scroll')); }); await nap(800);
          assert.ok((await top()).search, 'a typed search stays open');
          await vis('.ch-list .ch-tbar [data-chtbsearch]').click(); await nap(700);
          entry.closed = await top(); assert.equal(entry.closed.pullfind, 'hid', 'the icon closes and clears it ' + JSON.stringify(entry.closed));
          // 4. Switching off at runtime brings today's row back.
          await page.evaluate(t => window.WosExperience.toggle?.(t), TWEAK); await nap(1500);
          entry.offAgain = await top(); await shot('4-off-again');
          assert.ok(entry.offAgain.search && !entry.offAgain.icon && entry.offAgain.pullfind === '', 'switch off at runtime: the row is back ' + JSON.stringify(entry.offAgain));
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SWITCH, tgh: TGH, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), gains: report.cases.map(c => [c.stem, c.gain]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
