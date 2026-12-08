'use strict';
// Double-tap the Chats tile to jump back to Inbox (wizard-ux issue 2373, on for everyone) in a real browser,
// disposable synthetic box only. Phone 390x844 (Android), Nebula and a light skin, tags, a second agent, an
// archived chat, a Sent log and a long Inbox. As a person does it:
//   pick Sent, double-tap Chats: Inbox, scrolled to the top, no menu left open (and none drawn in the frame of the tap);
//   pick a tag, Archived, or a search: double-tap: Inbox (the search gone); scroll Inbox down, double-tap: the top;
//   from Home with Sent left open: double-tap Chats opens Chats on Inbox; from an open chat: the chat closes onto Inbox
//   (wizard-ux issue 2564); with the Chats menu open: Inbox, no menu; a single tap still opens the Chats menu and the
//   next tap closes it; a hold still opens the menu and a sideways swipe still flips; Back from Inbox goes Home.
// Taps come at a phone's pace (wizard-ux issue 2564): 160 ms quick, 300 ms and 420 ms relaxed finger-down to finger-down
// (Android allows 300 ms from finger-up to finger-down), each finger down 40-100 ms. QA_CPU=6 slows the page like a phone.
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-double-tap-2373.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-double-tap-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'philosopher', agent: 'hermes', name: '🧠 Philosopher', order: 0, createdAt: iso(now - 9e8), archived: false, pinned: false },
  { id: 'launch', agent: 'hermes', name: '🚀 WizardOS Launch', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 2, createdAt: iso(now - 8e8), archived: false, pinned: false },
  // Enough tags for a third row: the grid scrolls inside the sheet.
  ...['💰 Money', '🏡 Home', '📚 Reading', '🎵 Music'].map((name, i) => ({ id: 'more' + i, agent: 'hermes', name, order: 3 + i, createdAt: iso(now - 7e8), archived: false, pinned: false })),
];
const AGENTS = [
  { id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 } },
];
const fresh = () => ({
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 60]] },
  'qa-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday or Thursday?' }, msgs: [['user', 'Find a dentist slot', 0], ['assistant', 'Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-phil': { title: 'Free will and agents', at: now - 2 * 36e5, channel: 'philosopher', msgs: [['user', 'Can an agent have free will?', 0], ['assistant', 'Compatibilism says yes, in a sense.', 60]] },
  'qa-launch': { title: 'Launch checklist', at: now - 30 * M, channel: 'launch', msgs: [['user', 'What is left before launch?', 0], ['assistant', 'Three things.', 60]] },
  'qa-old': { title: 'Old archived', at: now - 6 * D, archived: true, msgs: [['user', 'Old question', 0], ['assistant', 'Old answer', 60]] },
});
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.attention ? { wizard_attention: s.attention } : {}),
  ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const CLAUDE = { title: 'Claude essay', at: now - 40 * M, msgs: [['user', 'Draft an essay', 0], ['assistant', 'Here is a draft.', 60]] };
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Plan the garden beds', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-read', tags: [] }], next: null, check: null });
const report = { origin, web, cases: [] };
// A long Inbox, so it scrolls.
const FILL = () => Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['qa-fill' + i, { title: 'Filler chat ' + (i + 1), at: now - (3 + i) * 36e5 - 3 * D, msgs: [['user', 'Question ' + (i + 1), 0], ['assistant', 'Answer ' + (i + 1), 60]] }]));

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const stem = `on-${skin}`, entry = { stem, errors: [], refused: [], writes: [], steps: {} }; report.cases.push(entry);
      const threads = { ...fresh(), ...FILL() };
      const context = await browser.newContext({ viewport: { width: Number(process.env.QA_WIDTH || 390), height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ skin }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) localStorage.setItem(k, v);
          window.__vib = []; try { navigator.vibrate = ms => { window.__vib.push(ms); return true; }; } catch (_) {}
        }, { skin });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
            if (p === '/wizard/v1/ui-preferences' && ['PUT', 'PATCH'].includes(method)) return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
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
          if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(threads).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS.map(c => ({ ...c, count: Object.values(threads).filter(t => t.channel === c.id).length })), tags: true } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
          if (p === '/wizard/v1/channels/tags') { const t = threads[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t?.channel ? [t.channel] : [] } }); }
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') {
            const ag = u.searchParams.get('agent') || '';
            if (ag && ag !== 'hermes') return r.fulfill({ json: { data: [raw('qa-claude', CLAUDE)], has_more: false } });
            return r.fulfill({ json: { data: Object.entries(threads).map(([k, s]) => raw(k, s)), has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = sid === 'qa-claude' ? CLAUDE : threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'index.html?phone');
        await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => document.querySelector('.sec-tile'));
        await nap(900);
        const cdp = await context.newCDPSession(page);
        if (Number(process.env.QA_CPU) > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.QA_CPU) });
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const center = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
        const touch = async (pts, holdMs = 40, stepMs = 16) => {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
          if (pts.length === 1) await nap(holdMs);
          for (const p of pts.slice(1)) { await nap(stepMs); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] }); }
          if (pts.length > 1) await nap(holdMs);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        const tapAt = async sel => { await page.evaluate(s => document.querySelector(s)?.scrollIntoView?.({ block: 'nearest' }), sel); const p = await center(sel); await page.touchscreen.tap(p.x, p.y); await nap(700); };
        const sideways = async (sel, dx, stepMs = 16) => { const p = await center(sel); await touch([p, ...[1, 2, 3, 4, 5].map(k => ({ x: p.x + dx * k / 5, y: p.y }))], 10, stepMs); await nap(900); };
        // What a person sees: the list's title, the tabs, the sheet, the bar.
        const look = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
          const list = [...document.querySelectorAll('.ch-list')].find(seen), tb = list?.querySelector('.ch-tbar-t'), sheet = document.querySelector('#chatsSwitch');
          const tile = document.querySelector('.sec-tile[data-sec="chats"]'), dock = document.querySelector('#dock').getBoundingClientRect();
          const scroll = list?.querySelector(':scope > .ch-scroll')?.getBoundingClientRect();
          const S = window.WizCore.chatsSwitcher;
          return { title: tb ? tb.innerText.replace(/\s+/g, ' ').trim() : '', chev: !!tb?.querySelector('[data-chswitch] .ch-tbar-chev'), tabbar: seen(list?.querySelector('.ch-tabbar')),
            section: window.WizCore.phoneSections.current(), view: S ? S.view() : '', open: !!S && S.isOpen() && seen(sheet),
            // (the Apps menu's panel since wizard-ux issue 2232: Inbox · Sent · Archived rows first, then Tags and Agents)
            sheet: seen(sheet) ? { base: [...sheet.querySelectorAll('[data-csview]')].filter(b => ['inbox', 'sent', 'archived'].includes(b.dataset.csview)).map(b => b.dataset.csview + (b.closest('.ap-row')?.classList.contains('ap-cur') ? '*' : '') + (b.querySelector('.cs-apn') ? ':' + b.querySelector('.cs-apn').textContent : '')),
              grid: [...sheet.querySelectorAll('[data-csview]')].filter(b => !['inbox', 'sent', 'archived'].includes(b.dataset.csview)).map(b => b.dataset.csview + (b.closest('.ap-row')?.classList.contains('ap-cur') ? '*' : '')), bg: getComputedStyle(sheet).backgroundImage + ' ' + getComputedStyle(sheet).backgroundColor,
              box: (r => [r.left, r.top, r.width, r.height].map(Math.round))(sheet.getBoundingClientRect()),
              panel: sheet.classList.contains('ap-panel'), inScreen: sheet.getBoundingClientRect().top >= 0,
              baseSeen: [...sheet.querySelectorAll('[data-csview]')].filter(b => ['inbox', 'sent', 'archived'].includes(b.dataset.csview)).every(b => { const r = b.getBoundingClientRect(); return r.height >= 40 && r.top >= sheet.getBoundingClientRect().top - 1; }),
              minTarget: Math.min(...[...sheet.querySelectorAll('[data-csview]')].map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))), aboveBar: Math.round(dock.top - sheet.getBoundingClientRect().bottom) } : null,
            tile: { label: tile?.querySelector('.sec-nm')?.textContent || '', lines: tile ? [...tile.querySelectorAll('.sec-nm')].length : 0, badge: tile?.querySelector('.sec-bg')?.textContent || '', text: tile?.innerText.replace(/\s+/g, ' ').trim() },
            gap: scroll ? Math.round(dock.top - scroll.bottom) : null, rows: list ? [...list.querySelectorAll('[data-chopen]')].filter(seen).map(b => b.dataset.chopen) : [],
            feedText: list ? list.innerText.slice(0, 400) : '' };
        });
        const S = entry.steps;
        const tile = '.sec-tile[data-sec="chats"]';
        // Two taps 120 ms apart on the Chats tile; `during` what the screen shows right after the second tap's events ran.
        const PACES = [[160, 40], [300, 90], [420, 100]];
        const dbl = async (pace = PACES[(S.gaps || []).length % PACES.length]) => {
          // (a finger's two taps carry their own times, 40 ms down and 160 ms apart, even when the page is busy painting
          // after the first: the touch events say when they happened, as a phone's do)
          const p = await center(tile), t0 = Date.now() / 1000;
          await page.evaluate(() => { window.__downs = []; if (!window.__downsOn) { window.__downsOn = true; addEventListener('pointerdown', e => window.__downs.push(Math.round(e.timeStamp)), true); } });
          const at = (type, t) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }], timestamp: t0 + t });
          const G = Number(process.env.QA_GAP || pace[0]) / 1000, U = Number(process.env.QA_UP || pace[1]) / 1000;
          await at('touchStart', 0); await at('touchEnd', U); await at('touchStart', G); await at('touchEnd', G + U);
          S.gaps = [...(S.gaps || []), await page.evaluate(() => window.__downs.length === 2 ? window.__downs[1] - window.__downs[0] : -1)];
          const during = await page.evaluate(() => ({ open: WizCore.chatsSwitcher.isOpen(), view: WizCore.chatsSwitcher.view() }));
          await nap(900); return { during, after: await look() };
        };
        const top = () => page.evaluate(() => { const l = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return Math.round(l?.querySelector(':scope > .ch-scroll')?.scrollTop ?? -1); });
        const pick = async key => { if (key === 'archived') { await page.evaluate(() => WizCore.chatsSwitcher.pick('archived')); await nap(700); return; } await tapAt(tile); if (!(await look()).open) await tapAt(tile); await tapAt(`#chatsSwitch [data-csview="${key}"]`); await nap(500); };
        const scrollDown = async () => { await page.evaluate(() => { const l = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); const sc = l.querySelector(':scope > .ch-scroll'); sc.scrollTop = 900; sc.dispatchEvent(new Event('scroll')); }); await nap(400); return top(); };
        await tapAt(tile); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-new"]'), null, { timeout: 15000 });
        await nap(600);
        S.inbox = await look(); assert.equal(S.inbox.view, 'inbox'); assert.equal(S.inbox.section, 'chats');
        // 1. Sent (scrolled down), then a double tap.
        await pick('sent'); S.sent = await look(); assert.equal(S.sent.view, 'sent'); await shot('1-sent');
        S.sentDbl = await dbl(); await shot('2-sent-double-tapped');
        assert.equal(S.sentDbl.during.open, false, 'no menu left in the frame of the second tap ' + JSON.stringify(S.sentDbl.during));
        assert.equal(S.sentDbl.during.view, 'inbox', 'Inbox in the same frame');
        assert.ok(!S.sentDbl.after.open && S.sentDbl.after.view === 'inbox' && /^Inbox\b/.test(S.sentDbl.after.title), 'Sent -> double tap -> Inbox ' + JSON.stringify([S.sentDbl.after.view, S.sentDbl.after.title, S.sentDbl.after.open]));
        S.sentTop = await top(); assert.equal(S.sentTop, 0, 'Inbox at the top');
        // 1. A tag, with Inbox scrolled down before it.
        S.downBeforeTag = await scrollDown();
        await pick('#philosopher'); S.tag = await look(); assert.equal(S.tag.view, '#philosopher'); await shot('3-tag');
        S.tagDbl = await dbl();
        assert.equal(S.tagDbl.after.view, 'inbox', 'tag -> double tap -> Inbox ' + S.tagDbl.after.view); assert.ok(!S.tagDbl.after.open); S.tagTop = await top(); assert.equal(S.tagTop, 0, 'at the top after a tag');
        // 1. Archived.
        await pick('archived'); S.arch = await look(); assert.equal(S.arch.view, 'archived');
        S.archDbl = await dbl();
        assert.equal(S.archDbl.after.view, 'inbox', 'Archived -> double tap -> Inbox');
        // 2. Already on Inbox, scrolled down: a double tap goes to the top and changes nothing else.
        S.down = await scrollDown(); assert.ok(S.down > 100, 'Inbox scrolled down ' + S.down); await shot('4-inbox-scrolled');
        S.inboxDbl = await dbl(); S.inboxTop = await top(); await shot('5-inbox-double-tapped');
        assert.equal(S.inboxDbl.after.view, 'inbox'); assert.ok(!S.inboxDbl.after.open, 'no menu'); assert.equal(S.inboxTop, 0, 'a double tap on Inbox scrolls to the top ' + S.inboxTop);
        // 1. A search on Inbox: a double tap gives the plain Inbox back (the search gone, every chat listed).
        await tapAt('.ch-list [data-chtbsearch]');
        const field = '.ch-list input[data-chsearch], .ch-list .ch-tbar-field input, .ch-list input[type="search"]';
        await page.waitForSelector(field, { timeout: 5000 }); await page.fill(field, 'Garden'); await nap(800);
        S.searched = await look(); assert.ok(!S.searched.rows.includes('qa-new'), 'the search narrows the list ' + JSON.stringify(S.searched.rows.slice(0, 5)));
        await page.evaluate(() => document.activeElement?.blur?.()); await nap(300);
        S.searchDbl = await dbl(); await shot('5b-search-double-tapped');
        S.searchLeft = await page.evaluate(() => [...document.querySelectorAll('.ch-list input')].filter(n => n.getClientRects().length).map(n => n.value));
        assert.ok(S.searchDbl.after.view === 'inbox' && S.searchDbl.after.rows.includes('qa-new') && !S.searchLeft.some(v => v), 'search -> double tap -> plain Inbox ' + JSON.stringify([S.searchLeft, S.searchDbl.after.rows.slice(0, 4)]));
        // 3. From Home, with Sent left open: a double tap on Chats opens Chats on Inbox.
        await pick('sent'); await tapAt('.sec-tile[data-sec="home"]'); S.home = await look(); assert.equal(S.home.section, 'home');
        S.homeDbl = await dbl(); await shot('6-from-home');
        assert.ok(S.homeDbl.after.section === 'chats' && S.homeDbl.after.view === 'inbox' && !S.homeDbl.after.open, 'Home -> double tap Chats -> Inbox ' + JSON.stringify([S.homeDbl.after.section, S.homeDbl.after.view, S.homeDbl.after.open]));
        // 4. A single tap still opens the menu; the next tap (later) closes it.
        await tapAt(tile); S.single = await look(); assert.ok(S.single.open, 'a single tap on Chats opens its menu'); await shot('7-single-tap-menu');
        await tapAt(tile); S.single2 = await look(); assert.ok(!S.single2.open && S.single2.view === 'inbox', 'the next tap closes it');
        // 4. A hold still opens the menu (let go on the tile: no change); a sideways swipe still flips Inbox <-> Sent.
        { const p = await center(tile); await touch([p], 700); await nap(300); }
        S.held = await look(); await nap(600); S.heldAfter = await look();
        assert.ok(!S.heldAfter.open && S.heldAfter.view === 'inbox', 'a hold let go on the tile changes nothing ' + JSON.stringify([S.heldAfter.open, S.heldAfter.view]));
        await sideways(tile, -90); S.flip = await look(); assert.equal(S.flip.view, 'sent', 'the sideways swipe flips to Sent');
        await sideways(tile, 90); S.flipBack = await look(); assert.equal(S.flipBack.view, 'inbox', 'and back');
        // 1(d). The Chats menu open: a double tap closes it and shows Inbox.
        await pick('#philosopher'); await tapAt(tile); S.menuUp = await look(); assert.ok(S.menuUp.open, 'the Chats menu is up'); await shot('8a-menu-open');
        S.menuDbl = await dbl(); await shot('8b-menu-double-tapped');
        assert.ok(!S.menuDbl.after.open && S.menuDbl.after.view === 'inbox', 'menu open -> double tap -> Inbox ' + JSON.stringify([S.menuDbl.after.open, S.menuDbl.after.view]));
        // 1(c). An open chat (opened from a tag): a double tap closes it and lands on Inbox at the top (wizard-ux issue 2564).
        const inThread = () => page.evaluate(() => Object.values(window.__wos?.wins || {}).some(w => w.app === 'chats' && w.thread));
        await scrollDown(); await pick('#philosopher');
        await tapAt('.ch-list [data-chopen="qa-phil"]'); await nap(900);
        S.threadOpen = await inThread(); assert.equal(S.threadOpen, true, 'a chat is open'); await shot('8c-chat-open');
        S.threadDbl = await dbl(); S.threadAfter = await inThread(); S.threadTop = await top(); await shot('8d-chat-double-tapped');
        assert.equal(S.threadDbl.after.open, false, 'no menu left over the chat');
        assert.ok(!S.threadAfter && S.threadDbl.after.view === 'inbox' && S.threadDbl.after.section === 'chats' && /^Inbox\b/.test(S.threadDbl.after.title), 'open chat -> double tap -> Inbox ' + JSON.stringify([S.threadAfter, S.threadDbl.after.view, S.threadDbl.after.title]));
        assert.equal(S.threadTop, 0, 'Inbox at the top after an open chat');
        // 1(c) on Inbox itself: a chat opened from Inbox closes onto Inbox.
        await tapAt('.ch-list [data-chopen="qa-read"]'); await nap(900); assert.equal(await inThread(), true);
        S.threadDbl2 = await dbl(); assert.ok(!(await inThread()) && S.threadDbl2.after.view === 'inbox', 'a chat from Inbox -> double tap -> Inbox');
        // Back: from Inbox to Home, and Back at Home stays.
        S.backList = await look();
        await page.evaluate(() => __wos.onBack()); await nap(700); S.back1 = await look();
        await page.evaluate(() => __wos.onBack()); await nap(700); S.back2 = await look();
        assert.equal(S.back2.section, 'home', 'Back ends at Home and the app stays ' + JSON.stringify([S.backList.section, S.back1.section, S.back2.section]));
        assert.ok(await page.evaluate(() => !!document.querySelector('#dock')), 'still in the app');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
