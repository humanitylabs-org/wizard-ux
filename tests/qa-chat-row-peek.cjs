// Long-press (or right-click) a Chats row: a read-only peek of the thread's latest messages above the row's own actions
// (wizard-ux issue 3181, James, on for everyone). A real browser and a disposable synthetic box only (every write answered
// locally). Phone 390x844 (touch hold), desktop 1440x900 and 900x800 (right-click), Nebula and a light skin.
// Each case: the hold/right-click shows .ch-peek with the newest reply above .ch-sheet-b holding the row's actions;
// the card is at most ~50% of the viewport and the actions stay on screen; the lift is never a tap; closing it (Back on
// the phone, Esc on the desktop, a tap outside) leaves the row unread and writes no thread-seen for it; a tap on the card
// opens the thread; a 5 s slow history read still paints the card at once (the list's latest message) and fills it in;
// a channel row keeps its plain menu. Kick-back (James, 21 Dec 2026, "no preview"): an alert row (an app's note) and
// a waiting task's row peek too, peeking an alert sends no mark, on a short phone (390x640) with the whole menu the
// card still shows its newest message while the actions scroll, and Android's early long-press orders (contextmenu /
// pointercancel at 400 ms) still open the card once. QA_EXPECT=broken (a build before issue 3181) asserts
// no peek shows; QA_EXPECT=kickback (main before the kick-back fix) asserts the alert row shows no card.
// QA_SKINS / QA_SIZES pick cases; QA_OUT keeps screenshots.
// QA_PART=lift (issue 3356) runs only this, on a 412x892 phone with full lists: Inbox and Sent rows held at many heights
// and for several times, with real touches; the menu stays and nothing is picked, and a new tap then picks an action.
'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-row-peek-3181.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-row-peek-evidence');
const LIFT = process.env.QA_PART === 'lift';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), SIZES = (process.env.QA_SIZES || (LIFT ? 'phone-lift' : 'phone,phone-short,1440x900,900x800')).split(',');
const broken = process.env.QA_EXPECT === 'broken', kickback = process.env.QA_EXPECT === 'kickback';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const REC = 'inbox_' + 'b'.repeat(24), TODAY = new Date(now).toISOString().slice(0, 10);
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: 'Daily', order: -2, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 0, kind: 'daily' },
  { id: 'priority', agent: 'hermes', name: '🔥 Priority', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
let THREADS, BOX;
const fresh = () => ({
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind from the north.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
  'qa-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday 10:00 or Thursday 16:00?' }, msgs: [['user', 'Find a dentist slot this week', 0], ['assistant', 'Two slots are free. Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-failed': { title: 'Book the train', at: now - 70 * M, status: 'failed', msgs: [['user', 'Book the 9:10 train to Porto', 0]] },
  'qa-quiet': { title: 'Sent to Miguel', at: now - 10 * M, quiet: true, attention: { state: 'done', ask: 'Sent.' }, msgs: [['user', 'Sent to Miguel, done', 0], ['assistant', 'Noted.', 20]] },
  'qa-working': { title: 'Summarise the report', at: now - 2 * M, status: 'running', msgs: [['user', 'Summarise the quarterly report', 0]] },
  'qa-daily': { title: 'Daily · today', at: now - 4 * 3600e3, channel: 'daily', msgs: [['user', 'signal sweep', 0], ['assistant', 'Two things wait on you; the rest is done.', 30]] },
  'qa-prio': { title: 'Tax return', at: now - 2 * D, channel: 'priority', msgs: [['user', 'File the tax return', 0], ['assistant', 'Drafted; one number to confirm.', 60]] },
  ...(LIFT ? Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['qa-more' + i, { title: 'Errand ' + (i + 1), at: now - (90 + i) * M, msgs: [['user', 'Errand ' + (i + 1), 0], ['assistant', 'Noted.', 30]] }])) : {}),
  ...(LIFT ? Object.fromEntries(Array.from({ length: 11 }, (_, i) => ['qa-run' + i, { title: 'Working on ' + (i + 1), at: now - (3 + i) * M, status: 'running', msgs: [['user', 'Work on ' + (i + 1), 0]] }])) : {}),
  'qa-urgent': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
});
const sec = Math.floor(now / 1000);
const notesFresh = () => [{ id: 'qa-note', title: 'Anna', message: 'Are we still on for dinner at eight?', time: sec - 3 * 60, source: 'agent', priority: 4, read: false, archived: false }];
let NOTES;
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }], patches: [] });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + sid, wizard_last_run_status: 'running' } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.archived ? { archived: true } : {}) });
// Seen: every thread but qa-new was read at its last reply (qa-new is the one new reply).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Urgent: the kitchen tap is leaking', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-urgent', urgent: true, tags: [] },
  { id: 'sent_' + 'd'.repeat(24), at: now - 10 * M, source: 'orb', text: 'Tell Miguel it is sent', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-quiet', tags: [] }], next: null, check: null });
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) for (const size of SIZES) {
      const isPhone = size.startsWith('phone'), [vw, vh] = size === 'phone' ? [390, 844] : size === 'phone-short' ? [390, 640] : size === 'phone-lift' ? [412, 892] : size.split('x').map(Number), stem = `${size}-${skin}`;
      const entry = { stem, errors: [], refused: [], writes: [], reads: [], slow: 0 }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh(); NOTES = notesFresh();
      const context = await browser.newContext({ viewport: { width: vw, height: vh }, isMobile: isPhone, hasTouch: isPhone, serviceWorkers: 'block', ...(isPhone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ isPhone, skin }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': isPhone ? 'phone' : 'desktop', 'wux.shell': isPhone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
        }, { isPhone, skin });
          await context.route('**/*', async r => {
            const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
            if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
            if (!['GET', 'HEAD'].includes(method)) {
              entry.writes.push({ method, path: p, body: q.postData() || '' });
              if (method === 'POST' && p === '/notifications/api/mark') { entry.marks = [...(entry.marks || []), q.postDataJSON() || {}]; return r.fulfill({ json: { ok: true } }); }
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
            if (p === '/notifications/api/items') return r.fulfill({ json: { items: NOTES.filter(n => !n.archived) } });
            if (p === '/notifications/api/count') return r.fulfill({ json: { unread: NOTES.filter(n => !n.archived && !n.read).length, needs: 0 } });
            if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
            if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
            if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
            if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }] } });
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
            if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
            const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
            if (m) {
              const sid = decodeURIComponent(m[1]);
              if (m[2]) { entry.reads.push(sid); if (entry.slow) await nap(entry.slow); }
              if (sid === 'qa-bg') return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Renew the parking permit', timestamp: now / 1000 - 3 * 3600 }, { role: 'assistant', content: 'The council site asked for a login; I stopped there.', timestamp: now / 1000 - 1800 }] } : { session: { ...raw('qa-bg', { title: 'Renew the parking permit', at: now - 30 * M, msgs: [['user', 'x', 0], ['assistant', 'y', 1]] }), hidden: true } } });
              const s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
              const t0 = s.at / 1000 - 600;
              return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
            }
            return r.fulfill({ json: ownerRead(p) });
          });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (isPhone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (isPhone) await page.evaluate(() => __wos.openSheet('inbox'));
        const LIST = isPhone ? '.ch-list' : '.aad-chan > .ch-list';
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const row = id => vis(LIST + ` [data-chopen="${id}"]`);
        await row('qa-new').waitFor({ timeout: 15000 });
        await nap(1200);
        const unread = () => page.evaluate(() => window.WizLive?.isNew?.(window.WizLive.session('qa-new')) ?? null);
        entry.unreadBefore = await unread();
        // Hold (touch, CDP: the pointer events a finger makes) or right-click; returns ms from the press to the card.
        const press = async (id, end = size === 'phone-short' ? 'touchCancel' : 'touchEnd') => { // (short: the menu covers the row; this emulation's lift would tap it)
          await row(id).evaluate(n => n.scrollIntoView({ block: 'center' })); await nap(300);
          const b = await row(id).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
          if (!isPhone) { await row(id).click({ button: 'right' }); return; }
          const c = await context.newCDPSession(page);
          await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await nap(560);
          entry.atHold = await page.evaluate(() => { const p = [...document.querySelectorAll('.ch-peek')].find(n => n.getClientRects().length); return p ? p.textContent.replace(/\s+/g, ' ').trim() : null; });
          await nap(500); await c.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] }); await c.detach();
        };
        const peekText = () => page.evaluate(() => { const p = [...document.querySelectorAll('.ch-peek')].find(n => n.getClientRects().length); return p ? p.textContent.replace(/\s+/g, ' ').trim() : null; });
        const acts = () => page.evaluate(() => [...document.querySelectorAll('.ch-sheet .ch-sheet-b button')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()));
        if (LIFT) {
          const cdp = await context.newCDPSession(page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
          const ROW = '[data-chopen], .ch-notif-row[data-chnotif], [data-chsent], [data-chibrecrow]';
          const acted = () => entry.writes.filter(x => !/thread-seen|ui-preferences|channels\/read/.test(x.path)).length;
          const state = () => page.evaluate(() => { const v = [...document.querySelectorAll('.ch-sheet')].filter(n => n.getClientRects().length); return { menus: v.length, acts: v[0] ? [...v[0].querySelectorAll('.ch-sheet-b button')].map(n => n.textContent.trim()) : [], rename: !!document.querySelector('.ch-sheet form, .ch-sheet input'), thread: [...document.querySelectorAll('.ch-thread')].some(n => n.getClientRects().length) }; });
          const shut = async () => { for (let i = 0; i < 3 && (await state()).menus; i++) { await page.keyboard.press('Escape'); await nap(250); } };
          const start = async list => { await page.reload(); await page.waitForFunction(() => window.__wos && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await page.evaluate(() => __wos.openSheet('inbox')); await row('qa-more0').waitFor({ timeout: 15000 }); await nap(900); if (list === 'sent') { await vis('.ch-list [data-chpill="sent"], .ch-list [data-chtab="sent"]').tap(); await nap(900); } };
          entry.lifts = []; entry.picked = [];
          for (const list of ['inbox', 'sent']) {
            await start(list);
            await shot('lift-' + list);
            for (const ms of (process.env.QA_MS || '490,530,600,1200').split(',').map(Number)) for (let y = 160; y <= 800; y += 80) {
              const on = await page.evaluate(({ y, ROW }) => { const n = document.elementFromPoint(150, y)?.closest('.ch-list')?.contains(document.elementFromPoint(150, y)) && document.elementFromPoint(150, y).closest(ROW); return n ? n.dataset.chopen || n.dataset.chnotif || n.dataset.chsent || n.dataset.chibrecrow : ''; }, { y, ROW });
              if (!on) continue;
              const before = acted(); await touch('touchStart', 150, y); await nap(ms); const open = await state(); await touch('touchEnd'); await nap(350); const after = await state();
              entry.lifts.push([list, ms, y, on, open.menus]);
              if (after.menus !== 1 || after.rename || after.thread || acted() !== before || !after.acts.length || (open.menus && after.acts.join() !== open.acts.join())) { entry.picked.push({ list, ms, y, on, acts: after.acts, rename: after.rename, menus: after.menus, wrote: acted() - before }); if (entry.picked.length === 1) await shot('lift-picked'); }
              if (entry.picked.length && entry.picked.at(-1).y === y && entry.picked.at(-1).ms === ms) await start(list); else await shut();
            }
            assert.ok(entry.lifts.filter(l => l[0] === list).length >= 4, list + ': rows were held ' + JSON.stringify(entry.lifts));
          }
          assert.deepEqual(entry.picked, [], 'a lift picked an action');
          // A new tap picks: Rename opens its box, Archive archives; and a tap on a row still opens its chat.
          await vis('.ch-list [data-chpill="inbox"], .ch-list [data-chtab="inbox"]').tap(); await nap(900);
          const hold = async id => { await row(id).evaluate(n => n.scrollIntoView({ block: 'center' })); await nap(300); const b = await row(id).boundingBox(); await touch('touchStart', 150, b.y + b.height / 2); await nap(490); await touch('touchEnd'); await nap(60); };
          await hold('qa-more3'); await vis('.ch-sheet [data-rsrename]').tap(); await nap(300); assert.ok((await state()).rename, 'a tap on Rename opens it'); await shut();
          await hold('qa-more3'); const n = acted(); await vis('.ch-sheet [data-rsact="done"]').tap(); await nap(700); assert.ok(acted() > n && THREADS['qa-more3'].archived, 'a tap on Archive archives');
          await hold('qa-more4'); await touch('touchStart', 150, 200); await touch('touchEnd'); await nap(400); assert.equal((await state()).menus, 0, 'a tap outside closes it');
          await nap(700); await row('qa-more4').tap(); await nap(900); assert.ok((await state()).thread, 'a tap opens the chat');
          assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; ')); entry.pass = true; continue;
        }
        await press('qa-new'); await nap(500);
        entry.sheet = await page.locator('.ch-sheet').filter({ visible: true }).count();
        entry.acts = await acts(); entry.peek = await peekText();
        await shot('1-peek');
        if (broken) { assert.equal(entry.peek, null, 'before the fix no peek shows'); assert.ok(entry.sheet, 'the plain row menu shows'); entry.pass = true; continue; }
        assert.ok(entry.sheet, 'the row sheet opens');
        assert.ok(entry.peek && entry.peek.includes('Sunny, 18 °C'), 'the peek shows the newest reply: ' + entry.peek);
        assert.ok(entry.peek.includes('Weather tomorrow'), 'the peek names the thread');
        for (const want of ['Rename', 'Archive']) assert.ok(entry.acts.some(t => t.includes(want)), `the actions keep ${want}: ${JSON.stringify(entry.acts)}`);
        entry.geo = await page.evaluate(() => { const p = [...document.querySelectorAll('.ch-peek')].find(n => n.getClientRects().length), a = p.closest('.ch-sheet').querySelector('.ch-sheet-b'), pr = p.getBoundingClientRect(), ar = a.getBoundingClientRect(), cs = getComputedStyle(p);
          return { peekH: pr.height, peekTop: pr.top, peekBottom: pr.bottom, actTop: ar.top, actBottom: ar.bottom, vh: innerHeight, vw: innerWidth, left: pr.left, right: pr.right, select: cs.userSelect || cs.webkitUserSelect, bg: cs.backgroundColor, overflowY: cs.overflowY }; });
        assert.ok(entry.geo.peekH <= entry.geo.vh * 0.55, 'the card is capped near half the screen ' + JSON.stringify(entry.geo));
        assert.ok(entry.geo.peekH >= 110, 'the card keeps room for its newest message, also above a long menu on a short screen ' + JSON.stringify(entry.geo));
        assert.ok(entry.geo.peekBottom <= entry.geo.actTop + 1, 'the card sits above the actions');
        assert.ok(entry.geo.actBottom <= entry.geo.vh + 1 && entry.geo.peekTop >= 0, 'card and actions on screen');
        assert.equal(entry.geo.select, 'none', 'its text cannot be selected');
        assert.ok(!/rgba\(.*, 0\)|transparent/.test(entry.geo.bg), 'an opaque panel: ' + entry.geo.bg);
        // The lift of the hold was not a tap: the sheet is still there and no thread opened.
        assert.ok(await page.locator('.ch-peek').filter({ visible: true }).count(), 'the lift kept the peek open');
        // Close: Back (phone) / Esc (desktop), one layer: Chats stays.
        if (isPhone) await page.goBack().catch(() => {}); else await page.keyboard.press('Escape');
        await nap(600);
        assert.equal(await page.locator('.ch-sheet').filter({ visible: true }).count(), 0, 'closed');
        assert.ok(await row('qa-new').isVisible(), 'still on the Chats list');
        entry.unreadAfter = await unread();
        assert.equal(entry.unreadAfter, entry.unreadBefore, 'peeking left the unread state as it was');
        const seenWrites = () => entry.writes.filter(x => x.path === '/wizard/thread-seen' && /qa-new/.test(x.body || ''));
        assert.equal(seenWrites().length, 0, 'no thread-seen write for the peeked thread');
        // Tap outside closes too.
        await press('qa-new'); await nap(500);
        const sb = await page.evaluate(() => { const r = [...document.querySelectorAll('.ch-sheet')].find(n => n.getClientRects().length).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 6 }; });
        await page.mouse.click(sb.x, sb.y); await nap(500);
        assert.equal(await page.locator('.ch-sheet').filter({ visible: true }).count(), 0, 'a tap outside closes it');
        assert.equal(await unread(), entry.unreadBefore, 'still unread');
        // A tap on the card opens the thread.
        await press('qa-new'); await nap(900);
        await vis('.ch-peek').click(); await nap(1200);
        entry.opened = await page.evaluate(() => [...document.querySelectorAll('.ch-thread .msg')].filter(n => n.getClientRects().length).map(n => n.textContent).join(' ').includes('Sunny, 18'));
        assert.ok(entry.opened, 'tapping the card opens the thread');
        await shot('2-opened');
        // A channel row keeps its plain menu (desktop: the Tags tab's rows; phone: skip, its tags live in the switcher).
        // A slow box: the card paints at once from the list and fills in when the history lands.
        if (isPhone) await page.goBack().catch(() => {}); else await page.keyboard.press('Escape');
        await nap(800);
        if (!isPhone) { await vis(LIST + ' > .ch-tabbar [data-chtab="inbox"]').click().catch(() => {}); await nap(600); }
        entry.slow = 5000;
        await page.evaluate(() => { try { indexedDB.deleteDatabase('wos-thread-cache'); } catch (e) {} });
        // (its row sits under the actions: in this emulation the lift taps whatever is under it, on main too, so the touch is cancelled)
        const t0 = Date.now(); await press('qa-read', 'touchCancel');
        await page.locator('.ch-peek').filter({ visible: true }).first().waitFor({ timeout: 1500 });
        entry.slowFirst = { ms: Date.now() - t0, text: await peekText() };
        await shot('3-slow-first');
        assert.ok(/Tomatoes/.test(entry.slowFirst.text || ''), 'the first paint shows the list\'s latest message: ' + entry.slowFirst.text);
        await page.waitForFunction(() => !document.querySelector('.ch-peek[aria-busy="true"]'), null, { timeout: 9000 });
        entry.slowFilled = await peekText();
        assert.ok(/Plan the garden beds/.test(entry.slowFilled), 'filled in with the thread once the read lands: ' + entry.slowFilled);
        await shot('4-slow-filled');
        if (isPhone) await page.goBack().catch(() => {}); else await page.keyboard.press('Escape');
        entry.slow = 0;
        await nap(600);
        // An alert row (an app's note): its message in the card above its own actions; peeking marks nothing.
        const noteRow = vis(LIST + ' .ch-notif-row[data-chnotif="qa-note"]');
        await noteRow.waitFor({ timeout: 8000 });
        const holdEl = async (loc) => {
          if (!isPhone) { await loc.click({ button: 'right' }); return; }
          await loc.evaluate(n => n.scrollIntoView({ block: 'center' })); await nap(300);
          const b = await loc.boundingBox(), c = await context.newCDPSession(page);
          await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 60, y: b.y + b.height / 2 }] }); await nap(1000);
          await c.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); await c.detach();
        };
        const marksBefore = (entry.marks || []).length;
        await holdEl(noteRow); await nap(500);
        entry.notePeek = await peekText(); entry.noteActs = await acts();
        await shot('5-alert-peek');
        if (kickback) { assert.equal(entry.notePeek, null, 'before the kick-back fix an alert row shows no card'); entry.pass = true; continue; }
        assert.ok(/dinner at eight/.test(entry.notePeek || ''), 'the alert row peeks at its message: ' + entry.notePeek);
        assert.ok(entry.noteActs.some(t => /Snooze|Archive|Done/.test(t)), 'the alert keeps its own actions: ' + JSON.stringify(entry.noteActs));
        if (isPhone) await page.goBack().catch(() => {}); else await page.keyboard.press('Escape');
        await nap(600);
        assert.equal(await page.locator('.ch-sheet').filter({ visible: true }).count(), 0, 'Back/Esc closed the alert peek');
        assert.equal((entry.marks || []).length, marksBefore, 'peeking an alert marks nothing read: ' + JSON.stringify(entry.marks));
        assert.ok(await noteRow.isVisible(), 'the alert row is still in the list');
        // A waiting task's row: its task's thread.
        const recRow = vis(LIST + ` [data-chibrecrow="${REC}"]`);
        if (await recRow.count()) {
          await holdEl(recRow); await nap(400);
          await page.waitForFunction(() => /asked for a login/.test([...document.querySelectorAll('.ch-peek')].find(n => n.getClientRects().length)?.textContent || ''), null, { timeout: 5000 });
          entry.recPeek = await peekText(); entry.recActs = await acts();
          assert.ok(entry.recActs.some(t => /Archive/.test(t)), 'the task keeps its Archive: ' + JSON.stringify(entry.recActs));
          await shot('6-task-peek');
          if (isPhone) await page.goBack().catch(() => {}); else await page.keyboard.press('Escape');
          await nap(500);
        } else entry.recPeek = 'no task row in this layout';
        // Android's own long-press (~400 ms, before the 480 ms timer) ends the touch with contextmenu and/or
        // pointercancel (the Android WebView order the filer replayed): each order still opens the card, once.
        if (isPhone) for (const order of [['contextmenu', 'pointercancel'], ['pointercancel'], ['pointercancel', 'contextmenu']]) {
          const loc = row('qa-read'); await loc.evaluate(n => n.scrollIntoView({ block: 'center' })); await nap(300);
          const b = await loc.boundingBox(), c = await context.newCDPSession(page);
          await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 60, y: b.y + b.height / 2 }] }); await nap(400);
          await loc.evaluate((n, order) => { for (const t of order) n.dispatchEvent(t === 'contextmenu' ? new MouseEvent('contextmenu', { bubbles: true, cancelable: true }) : new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' })); }, order);
          await nap(300); await c.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); await c.detach(); await nap(300);
          const got = await peekText(), sheets = await page.locator('.ch-sheet').filter({ visible: true }).count(), cards = await page.locator('.ch-peek').filter({ visible: true }).count();
          (entry.androidOrders ||= []).push({ order: order.join('+'), sheets, cards });
          assert.ok(/Tomatoes|garden/i.test(got || '') && sheets === 1 && cards === 1, `Android order ${order.join(' + ')} opens the card once: ${got} (${sheets} sheets, ${cards} cards)`);
          await page.goBack().catch(() => {}); await nap(500);
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) {
        entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {});
      } finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 6).join('\n')) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
