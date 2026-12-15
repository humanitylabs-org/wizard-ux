'use strict';
// Triple-tap the AI chats tile for a New chat ready to type (wizard-ux issue 2994, switch wizard/chats-triple-tap-new)
// in a real browser, disposable synthetic box only. Phone 390x844 (Android, QA_WIDTH for others), Nebula. Switch on:
//   three quick taps from Home, the Sent list, the Chats menu, an open chat and a routed agent's chat (typed reply kept)
//   each open one blank New chat with its field focused, no menu, nothing sent or created; a New chat holding words is
//   kept as a saved draft (as the list's + does); a single tap still opens the menu, a double tap still lands on Inbox,
//   three spaced taps never open a draft, the + still opens New chat. Switch off (QA_SWITCH=off runs only that): three
//   quick taps do what they do today (no New chat). Taps carry a phone's own times (CDP timestamps); QA_CPU=6 slows it.
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-triple-tap-2994.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-triple-tap-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula').split(',');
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
    for (const [skin, sw] of SKINS.flatMap(s => (process.env.QA_SWITCH ? [process.env.QA_SWITCH] : ['on', 'off']).map(w => [s, w]))) {
      const stem = `${sw}-${skin}`, entry = { stem, errors: [], refused: [], writes: [], sends: [], steps: {} }; report.cases.push(entry);
      const threads = { ...fresh(), ...FILL() };
      const context = await browser.newContext({ viewport: { width: Number(process.env.QA_WIDTH || 390), height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ skin, sw }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: sw === 'on' ? { 'wizard/chats-triple-tap-new': true } : {} }) })) localStorage.setItem(k, v);
          window.__vib = []; try { navigator.vibrate = ms => { window.__vib.push(ms); return true; }; } catch (_) {}
          // (which event the composer's focus came in: inside the tap's click, a phone raises its keyboard; iOS only then)
          const fo = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function (...x) { if (this.matches?.('.ch-compose textarea')) (window.__focusIn = window.__focusIn || []).push(window.event?.type || ''); return fo.apply(this, x); };
        }, { skin, sw });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) { entry.sends.push({ method, path: p }); return r.abort(); }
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
        const S = entry.steps;
        const tile = '.sec-tile[data-sec="chats"]';
        // What a person sees: the section, the open chat, the field in focus and its words, the menu.
        const look = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
          const w = Object.values(window.__wos?.wins || {}).find(x => x.app === 'chats' && !x.agent) || Object.values(window.__wos?.wins || {}).find(x => x.app === 'chats');
          const ta = [...document.querySelectorAll('.ch-compose textarea')].find(seen), a = document.activeElement;
          const list = [...document.querySelectorAll('.ch-list')].find(seen), tb = list?.querySelector('.ch-tbar-t');
          return { section: window.WizCore.phoneSections.current(), thread: w?.thread || null, menu: !!WizCore.chatsSwitcher?.isOpen(),
            focused: !!ta && a === ta, field: ta ? ta.value : null, fieldSeen: !!ta, title: tb ? tb.innerText.replace(/\s+/g, ' ').trim() : '',
            view: WizCore.chatsSwitcher?.view() || '', drafts: (() => { try { return Object.entries(JSON.parse(localStorage.getItem('wos.chat.drafts.v1') || '{}')).filter(([, d]) => d && d.text).map(([k, d]) => k.split(':')[0] + '=' + d.text); } catch (_) { return []; } })() };
        });
        // n taps on the AI chats tile, `gap` ms finger-down to finger-down, each finger down `up` ms, by the touches' own times.
        const taps = async (n = 3, gap = 200, up = 60) => {
          const p = await center(tile), t0 = Date.now() / 1000;
          const at = (type, t) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }], timestamp: t0 + t });
          for (let i = 0; i < n; i++) { await at('touchStart', i * gap / 1000); await at('touchEnd', (i * gap + up) / 1000); if (gap > 450) await nap(gap); }
          const during = await look(); await nap(900); return { during, after: await look() };
        };
        const isNew = (r, what) => {
          assert.ok(r.after.section === 'chats' && r.after.thread === '__new__', what + ': a New chat is open ' + JSON.stringify(r.after));
          assert.ok(r.after.fieldSeen && r.after.focused, what + ': its field is focused ' + JSON.stringify(r.after));
          assert.equal(r.after.field, '', what + ': the New chat is blank');
          assert.equal(r.after.menu, false, what + ': no menu left');
        };
        const back = async () => { await page.evaluate(() => __wos.onBack()); await nap(700); };
        const toList = async () => { for (let i = 0; i < 3 && (await look()).thread; i++) await back(); };
        const pick = async key => { await page.evaluate(k => WizCore.chatsSwitcher.pick(k), key); await nap(700); };
        await tapAt(tile); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-new"]'), null, { timeout: 15000 });
        await nap(600);
        S.inbox = await look(); assert.equal(S.inbox.view, 'inbox'); assert.equal(S.inbox.section, 'chats'); await shot('0-inbox');
        if (sw === 'off') {
          // Off: three quick taps are a double tap and a single tap, as today: no New chat.
          S.offTriple = await taps(3, 200); await shot('1-off-three-taps');
          assert.ok(S.offTriple.after.thread !== '__new__', 'switch off: no New chat ' + JSON.stringify(S.offTriple.after));
          await tapAt('.sec-tile[data-sec="home"]'); S.offHome = await taps(3, 200);
          assert.ok(S.offHome.after.thread !== '__new__', 'switch off, from Home: no New chat ' + JSON.stringify(S.offHome.after));
          S.offDbl = await taps(2, 200); if (S.offDbl.after.menu) await tapAt(tile);
          assert.ok(S.offDbl.after.view === 'inbox' && S.offDbl.after.thread === null, 'switch off: a double tap still lands on Inbox');
        } else {
          // 1. From Home: the third tap opens New chat, focused, in the frame of the tap.
          await tapAt('.sec-tile[data-sec="home"]'); S.home = await look(); assert.equal(S.home.section, 'home'); await shot('1-home');
          await page.evaluate(() => { window.__focusIn = []; });
          S.fromHome = await taps(3, 200); await shot('2-from-home-new-chat');
          S.focusIn = await page.evaluate(() => window.__focusIn); assert.equal(S.focusIn[0], 'click', 'the field is focused inside the tap (keyboard up) ' + JSON.stringify(S.focusIn));
          assert.equal(S.fromHome.during.thread, '__new__', 'New chat in the frame of the third tap'); isNew(S.fromHome, 'from Home');
          // 2. Relaxed taps (420 ms down to down, as Android allows) from the Sent list.
          await toList(); await pick('sent'); S.sent = await look(); assert.equal(S.sent.view, 'sent');
          S.fromSent = await taps(3, 420, 100); isNew(S.fromSent, 'from Sent');
          // 3. Words left in a New chat stay as a saved draft (as the list's + does), and the new one is blank.
          await page.fill('.ch-compose textarea', 'Book the dentist for Tuesday'); await nap(400);
          await toList(); S.kept = await look(); await tapAt('.sec-tile[data-sec="home"]');
          S.again = await taps(3, 160, 40); isNew(S.again, 'with words in the last New chat');
          assert.ok(S.again.after.drafts.some(d => /Book the dentist for Tuesday/.test(d)), 'the words are kept as a draft ' + JSON.stringify(S.again.after.drafts));
          // 4. From an open chat with a half-typed reply: it closes as Back does (reply kept), then New chat.
          await toList(); await tapAt('.ch-list [data-chopen="qa-read"]'); await nap(900);
          S.thread = await look(); assert.equal(S.thread.thread, 'qa-read');
          await page.fill('.ch-compose textarea', 'Also some herbs'); await nap(400); await shot('3-open-chat-typed');
          S.fromThread = await taps(3, 200); await shot('4-from-open-chat-new-chat'); isNew(S.fromThread, 'from an open chat');
          await toList(); await tapAt('.ch-list [data-chopen="qa-read"]'); await nap(900);
          S.threadBack = await look(); assert.equal(S.threadBack.field, 'Also some herbs', 'the reply typed in that chat is still there');
          await page.fill('.ch-compose textarea', ''); await nap(300); await toList();
          // 4b. A routed agent's chat (Claude, its own list): the same, its typed reply kept, the New chat the main agent's.
          S.claudeKey = await page.evaluate(() => WizCore.chatsSwitcher.order().find(k => /claude/.test(k)) || '');
          assert.ok(S.claudeKey, 'Claude is in the Chats menu ' + S.claudeKey); await pick(S.claudeKey);
          await page.waitForSelector('[data-chopen="qa-claude"]', { timeout: 10000 }); await tapAt('[data-chopen="qa-claude"]'); await nap(900);
          S.routed = await look(); assert.equal(S.routed.thread, 'qa-claude', 'the routed chat is open');
          await page.fill('.ch-compose textarea', 'Make it shorter'); await nap(400); await shot('4b-routed-chat-typed');
          S.fromRouted = await taps(3, 200); isNew(S.fromRouted, 'from a routed chat');
          S.routedNewAgent = await page.evaluate(() => { const w = Object.values(window.__wos?.wins || {}).find(x => x.app === 'chats' && x.thread === '__new__'); return w ? (window.__wos.chats.winAgent?.(w) || '') : null; });
          assert.equal(S.routedNewAgent, '', 'the New chat is the main agent\'s');
          await toList(); await pick(S.claudeKey); await page.waitForSelector('[data-chopen="qa-claude"]'); await tapAt('[data-chopen="qa-claude"]'); await nap(900);
          S.routedBack = await look(); assert.equal(S.routedBack.field, 'Make it shorter', 'the reply typed in the routed chat is still there');
          await page.fill('.ch-compose textarea', ''); await nap(300); await toList(); await pick('inbox');
          // 5. With the Chats menu open: three taps.
          await tapAt(tile); S.menuUp = await look(); assert.ok(S.menuUp.menu, 'the menu is up');
          S.fromMenu = await taps(3, 200); isNew(S.fromMenu, 'with the menu open'); await toList();
          // 6. A single tap still opens the menu (then closes); a double tap still lands on Inbox, no New chat.
          await pick('sent'); await tapAt(tile); S.single = await look(); assert.ok(S.single.menu && S.single.thread === null, 'one tap: the menu, as before');
          await tapAt(tile); S.single2 = await look(); assert.ok(!S.single2.menu, 'the next tap closes it');
          S.dbl = await taps(2, 200); assert.ok(S.dbl.after.view === 'inbox' && S.dbl.after.thread === null && !S.dbl.after.menu, 'double tap: Inbox, as before ' + JSON.stringify(S.dbl.after));
          // 7. Three spaced taps (700 ms apart): never a draft.
          S.spaced = await taps(3, 700); if (S.spaced.after.menu) await tapAt(tile);
          assert.ok(S.spaced.after.thread !== '__new__', 'spaced taps open no draft ' + JSON.stringify(S.spaced.after));
          // 8. A hold, then a sideways swipe: no draft.
          { const p = await center(tile); await touch([p], 700); await nap(600); } S.held = await look(); if (S.held.menu) await tapAt(tile);
          await sideways(tile, -90); await sideways(tile, 90); S.swiped = await look();
          assert.ok(S.held.thread !== '__new__' && S.swiped.thread !== '__new__', 'a hold or a swipe opens no draft');
          // 9. The + in the list still opens New chat.
          await toList(); await pick('inbox'); await tapAt('.ch-list [data-chnew]'); S.plus = await look();
          assert.equal(S.plus.thread, '__new__', 'the + still opens New chat');
          // 10. An Incognito New chat whose leave the owner refused (its confirm said Cancel; stood in for here, as the
          // synthetic box has no Incognito): the third tap leaves it as it is, words and all.
          await page.fill('.ch-compose textarea', 'Only between us'); await nap(400);
          S.incStub = await page.evaluate(() => { const C = window.__wos.chats; window.__incWas = [C.incognitoActive, C.chatsBack]; C.incognitoActive = () => true; C.chatsBack = () => {}; return C.incognitoActive() === true; });
          assert.ok(S.incStub, 'Incognito stood in');
          S.incognito = await taps(3, 200);
          await page.evaluate(() => { const C = window.__wos.chats; [C.incognitoActive, C.chatsBack] = window.__incWas; });
          assert.ok(S.incognito.after.thread === '__new__' && S.incognito.after.field === 'Only between us' && !S.incognito.after.drafts.some(d => /Only between us/.test(d) && !/^new=/.test(d)), 'a refused Incognito leave is not bypassed ' + JSON.stringify(S.incognito.after));
          await page.fill('.ch-compose textarea', ''); await nap(300); await toList();
        }
        // Nothing sent, no conversation made.
        assert.equal(entry.sends.length, 0, 'nothing sent ' + JSON.stringify(entry.sends));
        assert.equal(entry.writes.filter(x => /sessions|runs|chat/.test(x.path) && x.method === 'POST').length, 0, 'no chat created ' + JSON.stringify(entry.writes));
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
