'use strict';
// wizard-ux issue 2097: desktop Chats has the phone's title ▾ switcher and no bottom Inbox · Tags · Sent bar (James,
// 29 Nov 2026: "Why am I still seeing this ugly inbox tags sent on desktop, I asked to have the same UX as mobile").
// Real Chromium, disposable synthetic box (fixture from tests/qa-chats-top-tabs.cjs), every write refused but the
// fixture's own. Classic desktop 1440x960, a narrow desktop (420 px: the Chats window is the whole width), the AI apps
// sidebar pane and the phone (unchanged), Nebula and a light skin:
//   no .ch-tabbar; the title reads "Inbox N ▾"; a click on it opens the switcher (a popover under the title on the
//   desktop: Inbox, Sent, Archived, then the tags and agents); Sent, Archived and a tag switch the list and its title;
//   Back from the tag is Inbox; a click outside and Esc close it; ArrowDown + Enter pick a view; a second click on the
//   title closes it. QA_SWITCH=on: wizard/top-tabs (#2081) on, its top row shows and there is still no bottom bar.
//   QA_EXPECT=broken (QA_WEB=<git archive origin/main>/web): the desktop still draws the bottom bar and no ▾.
// wizard-ux#2177 (James, 30 Nov 2026: "Archived should be the same as inbox sent archived, just like an email"):
//   Archived turns the list itself into the archived chats, the AI apps sidebar's too (at 1440 and 1100 px), never a
//   feed in the main column; a tap on an archived row opens it in the main column, Inbox from the ▾ swaps the list
//   back with that chat still open, Esc returns to Inbox. A tag still opens in the main column (#1256).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-top-tabs-2081.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'desktop-chats-switcher-evidence');
const SHELLS = (process.env.QA_SHELLS || 'classic,classic-narrow,aiapps,aiapps-mid,phone').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), ROWS = true; // Inbox rows are on for everyone (wizard-ux issue 1779)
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
  'qa-old': { title: 'Old archived', at: now - 6 * D, archived: true, msgs: [['user', 'Old question', 0], ['assistant', 'Old answer', 60]] },
  'qa-urgent': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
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
const SWITCH = process.env.QA_SWITCH === 'on'; // wizard/top-tabs (#2081), off by default
const EXPECT = process.env.QA_EXPECT || 'fixed'; // 'broken': main before the fix (bottom tabs on desktop)
const report = { origin, web, switch: SWITCH, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      // aiapps-mid: the AI apps layout at a laptop's 1100 px (the sidebar beside the chat; wizard-ux#2177 asks two widths)
      const phone = shell === 'phone', narrow = shell === 'classic-narrow', mid = shell === 'aiapps-mid', ai = shell.startsWith('aiapps'), stem = `${shell}-${skin}`;
      const VW = narrow ? 420 : mid ? 1100 : 1440, VH = narrow ? 900 : 960;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: VW, height: VH }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(SWITCH ? { 'wizard/top-tabs': true } : {}) };
        const shellOf = shell === 'classic-narrow' ? 'classic' : ai ? 'aiapps' : shell;
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell: shellOf, skin, mix });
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
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else if (!ai) await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const state = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
          const lists = [...document.querySelectorAll('.ch-list')].filter(l => seen(l) && l.querySelector('.ch-tbar'));
          const list = lists[0], tb = list?.querySelector('.ch-tbar'), pick = tb?.querySelector('[data-chswitch]');
          const pop = document.getElementById('chatsSwitch'), pr = seen(pop) ? pop.getBoundingClientRect() : null, tr = pick ? pick.getBoundingClientRect() : null;
          return { title: (tb?.querySelector('.ch-tbar-t')?.innerText || '').replace(/\s+/g, ' ').trim(), pick: seen(pick), n: tb?.querySelector('.ch-tbar-n')?.textContent.trim() || '',
            bottom: [...document.querySelectorAll('.ch-tabbar')].some(seen), toptabs: [...document.querySelectorAll('.ch-toptabs')].some(seen),
            open: seen(pop), pop: pr ? { top: Math.round(pr.top), left: Math.round(pr.left), w: Math.round(pr.width), h: Math.round(pr.height), right: Math.round(pr.right), bottom: Math.round(pr.bottom) } : null,
            anchor: tr ? { top: Math.round(tr.top), bottom: Math.round(tr.bottom), left: Math.round(tr.left) } : null,
            views: seen(pop) ? [...pop.querySelectorAll('[data-csview]')].map(b => b.dataset.csview) : [], cur: pop?.querySelector('[aria-current="true"]')?.dataset.csview || '',
            focus: document.activeElement?.dataset?.csview || (document.activeElement?.matches?.('[data-chswitch]') ? 'title' : document.activeElement?.tagName || ''),
            rows: list ? [...list.querySelectorAll('[data-chopen]')].filter(seen).length : 0,
            arch: list ? list.querySelectorAll('.ch-ib-archived [data-chopen]').length : 0,
            archRows: list ? list.innerText.replace(/\s+/g, ' ') : '',
            thread: (() => { const t = [...document.querySelectorAll('.ch-thread, .ch-msgs, .aad-chat')].find(seen); return (t?.innerText || '').replace(/\s+/g, ' ').slice(0, 400); })(),
            feed: [...document.querySelectorAll('.aad-feed .ch-list, .ch-chan-feed')].some(n => seen(n) && n.getBoundingClientRect().width > 100),
            feedTitle: (() => { const t = [...document.querySelectorAll('.aad-ctop, .aad-feed .ch-chan-back, .aad-feed .ch-chan-t')].find(seen); return (t?.innerText || '').replace(/\s+/g, ' ').trim(); })() };
        });
        await vis('.ch-list [data-chopen="qa-new"], .ch-list [data-chrunopen="qa-bg"]').waitFor({ timeout: 15000 });
        await nap(1200);
        const s0 = entry.first = await state();
        await shot('1-inbox');
        if (EXPECT === 'broken' && !phone) {
          assert.ok(s0.bottom && !s0.pick, 'main: the desktop still has the bottom tabs and no ▾ ' + JSON.stringify(s0));
          entry.pass = true; continue;
        }
        assert.ok(!s0.bottom, 'no bottom Inbox · Tags · Sent bar ' + JSON.stringify(s0));
        assert.ok(s0.pick, 'the title is the switcher button');
        assert.match(s0.title, /^Inbox \d+$/, 'the title reads Inbox N');
        assert.equal(s0.toptabs, SWITCH, 'top tabs only with wizard/top-tabs on');
        const title = () => vis('.ch-list .ch-tbar [data-chswitch]');
        const open = async () => { await title().click(); await page.waitForFunction(() => { const p = document.getElementById('chatsSwitch'); return p && !p.hidden && p.getClientRects().length; }, null, { timeout: 5000 }); await nap(350); return state(); };
        const closed = async () => { await nap(400); const s = await state(); assert.ok(!s.open, 'closed ' + JSON.stringify(s)); return s; };
        // 1. it opens with the views in order: Inbox, Sent, Archived, then the tags and agents
        let s = await open(); entry.opened = s;
        assert.ok(!phone ? s.views.slice(0, 3).join() === 'inbox,sent,archived' : s.views.slice(-3).join() === 'inbox,sent,archived', 'Inbox, Sent, Archived ' + s.views);
        for (const k of ['#priority', '#trip']) assert.ok(s.views.includes(k), 'the tag ' + k + ' is listed ' + s.views);
        assert.equal(s.cur, 'inbox', 'Inbox is marked');
        if (!phone) {
          assert.ok(s.pop.top >= s.anchor.bottom - 1 && s.pop.top <= s.anchor.bottom + 12, 'a popover right under the title ' + JSON.stringify([s.pop, s.anchor]));
          assert.ok(s.pop.left >= 0 && s.pop.right <= VW && s.pop.bottom <= VH, 'inside the screen ' + JSON.stringify(s.pop));
          assert.equal(s.focus, 'inbox', 'the current view has the focus');
        }
        await shot('2-switcher');
        // 2. Sent
        await vis('#chatsSwitch [data-csview="sent"]').click(); s = await closed(); entry.sent = s;
        assert.match(s.title, /^Sent/, 'Sent: the title names it ' + s.title); assert.ok(!s.bottom, 'still no bottom bar');
        await shot('3-sent');
        if (!phone) {
          // 3. Esc closes it (focus back on the title), a click outside closes it, the title again closes it
          s = await open(); await page.keyboard.press('Escape'); s = await closed(); assert.match(s.title, /^Sent/, 'Esc changes nothing');
          assert.equal(s.focus, 'title', 'Esc: the focus back on the title');
          s = await open(); await page.mouse.click(narrow ? 400 : VW - 500, narrow ? 880 : 500); s = await closed(); assert.match(s.title, /^Sent/, 'a click outside changes nothing');
          s = await open(); await title().click(); s = await closed(); assert.match(s.title, /^Sent/, 'the title again closes it');
          // 4. the keyboard: from Sent, ArrowDown is Archived, Enter picks it
          s = await open(); assert.equal(s.focus, 'sent', 'Sent has the focus');
          await page.keyboard.press('ArrowDown'); s = await state(); assert.equal(s.focus, 'archived', 'ArrowDown: Archived');
          await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowDown');
          await page.keyboard.press('Enter'); s = await closed(); entry.archived = s;
          // Archived is a folder like Inbox and Sent (wizard-ux#2177, James 30 Nov 2026): the list itself, the AI apps
          // sidebar's too, turns into the archived chats; the main column opens nothing (a tag still opens there, #1256).
          assert.match(s.title, /^Archived/, 'Enter: the list itself is Archived ' + JSON.stringify(s));
          assert.ok(!s.feed, 'Archived opens nothing in the main column ' + JSON.stringify(s));
          assert.ok(s.arch >= 1 && s.archRows.includes('Old archived'), 'the archived chats are listed on the left ' + JSON.stringify(s));
          await shot('4-archived');
          if (ai) {
            // a tap on an archived row opens it in the main column; the list stays Archived
            await vis('.ch-list [data-chopen="qa-old"]').click(); await nap(1200); s = await state(); entry.archOpen = s;
            assert.match(s.title, /^Archived/, 'the sidebar stays Archived ' + JSON.stringify(s));
            assert.ok(s.thread.includes('Old answer'), 'the archived chat opens in the main column ' + JSON.stringify(s));
            await shot('4b-archived-open');
            // Inbox from the ▾ swaps it back, the open chat stays
            s = await open(); await vis('#chatsSwitch [data-csview="inbox"]').click(); s = await closed(); entry.archInbox = s;
            assert.match(s.title, /^Inbox/, 'Inbox swaps the list back ' + JSON.stringify(s));
            assert.ok(s.thread.includes('Old answer'), 'the main column keeps the chat ' + JSON.stringify(s));
            // Archived again, then Esc (focus in the list, nothing else open): Inbox
            s = await open(); await vis('#chatsSwitch [data-csview="archived"]').click(); s = await closed();
            assert.match(s.title, /^Archived/, 'Archived again ' + JSON.stringify(s));
            await vis('.ch-list .ch-tbar [data-chswitch]').focus(); await page.keyboard.press('Escape'); await nap(900); s = await state();
            if (!s.title.startsWith('Inbox')) { await page.keyboard.press('Escape'); await nap(900); s = await state(); }
            entry.archEsc = s; assert.match(s.title, /^Inbox/, 'Esc from Archived: Inbox ' + JSON.stringify(s));
          }
        } else {
          await page.evaluate(() => window.WizCore.chatsSwitcher.close());
          s = await open(); await vis('#chatsSwitch [data-csview="archived"]').click(); s = await closed(); assert.match(s.title, /^Archived/);
        }
        // 5. a tag, then Back: Inbox
        s = await open(); await vis('#chatsSwitch [data-csview="#trip"]').click(); await nap(900); s = await state(); entry.tag = s;
        await shot('5-tag');
        assert.ok(ai ? /Trip/.test(s.feedTitle) && s.feed : /Trip/.test(s.title), 'the tag opens its list ' + JSON.stringify(s));
        if (phone) await page.evaluate(() => history.back()); else await page.keyboard.press('Escape');
        await nap(900); s = await state(); entry.tagBack = s;
        if (!s.title.startsWith('Inbox') && !phone) { await page.keyboard.press('Escape'); await nap(900); s = await state(); entry.tagBack2 = s; }
        assert.match(s.title, /^Inbox/, 'Back from the tag: Inbox ' + JSON.stringify(s));
        assert.ok(!s.bottom, 'no bottom bar after Back');
        if (ai) assert.ok(!s.feed, 'Back closed the tag in the main column');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ expect: EXPECT, switch: SWITCH, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
