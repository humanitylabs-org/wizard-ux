'use strict';
// Slim chat rows (wizard-ux issue 2225, switch wizard/slim-chat-rows) in a real browser, disposable synthetic box only.
// Phone (QA_W x QA_H, default 390x844, Android), Nebula and a light skin, plus a live skin change. As a person does it:
//   Inbox, Sent and Archived rows are two lines in a 60 px row: a 38 px circle (48 px before, about 20% smaller), no
//   Archive / Restore button, no preview line, the time and the dot on one line at the top right, the title running to the
//   row's right padding with a clean ellipsis; the dot still names Unread / Needs you, the ask is the row's description.
//   Swipe a row to archive it (the row sheet's Archive) and hold an Archived row to Restore it: both reach the box.
// QA_SWITCH=off: today's rows (Archive button and preview line) stay, and the list HTML is written for a byte compare
// against QA_WEB=<main>/web. Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://slim-chat-rows-2225.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'slim-chat-rows-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), SW = process.env.QA_SWITCH !== 'off', ID = 'wizard/slim-chat-rows';
const VW = Number(process.env.QA_W || 390), VH = Number(process.env.QA_H || 844);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'research', agent: 'hermes', name: '🔎 Research', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
const AGENTS = [
  { id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 } },
];
const LONG = 'Compare three standing desks under 600 euros with a motor, memory presets and a wide top for two screens';
const fresh = () => ({
  'qa-new': { title: 'Weather tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C.', 30]] },
  'qa-long': { title: LONG, at: now - 25 * M, channel: 'research', msgs: [['user', 'Find me a standing desk', 0], ['assistant', 'Here are three.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 60]] },
  'qa-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday or Thursday?' }, msgs: [['user', 'Find a dentist slot', 0], ['assistant', 'Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-old': { title: 'Old archived', at: now - 6 * D, archived: true, msgs: [['user', 'Old question', 0], ['assistant', 'Old answer', 60]] },
  'qa-old2': { title: 'Older archived trip notes', at: now - 8 * D, archived: true, channel: 'trip', msgs: [['user', 'Old trip', 0], ['assistant', 'Trip answer', 60]] },
});
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.attention ? { wizard_attention: s.attention } : {}),
  ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const CLAUDE = { title: 'Claude essay', at: now - 40 * M, msgs: [['user', 'Draft an essay', 0], ['assistant', 'Here is a draft.', 60]] };
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 3 * D, source: 'orb', text: 'Plan the garden beds', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-read', tags: [] },
  { id: 'sent_' + 'd'.repeat(24), at: now - 25 * M, source: 'orb', text: 'Find me a standing desk', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-long', tags: ['research'] }], next: null, check: null });
// A waiting background task (its thread hidden): with slim rows its Archive is in the row's hold / swipe sheet.
const REC = 'inbox_' + 'b'.repeat(24);
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }], patches: [] });
const report = { origin, web, switch: SW ? 'on' : 'off', viewport: [VW, VH], cases: [] };

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const stem = `${SW ? 'on' : 'off'}-${skin}`, entry = { stem, errors: [], refused: [], writes: [], steps: {} }; report.cases.push(entry);
      const threads = fresh(), box = boxFresh();
      const context = await browser.newContext({ viewport: { width: VW, height: VH }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = SW ? { [ID]: true } : {};
        await context.addInitScript(({ skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p, body: q.postData() || '' });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
            if (p === '/wizard/v1/ui-preferences' && ['PUT', 'PATCH'].includes(method)) return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
            // Restore: the box un-archives the thread (live.js restore).
            const rm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && rm && threads[decodeURIComponent(rm[1])]) { const s = threads[decodeURIComponent(rm[1])], b = q.postDataJSON() || {}; if ('archived' in b) { s.archived = !!b.archived; if (!s.archived) s.at = Date.now(); } return r.fulfill({ json: { session: raw(decodeURIComponent(rm[1]), s) } }); }
            const am = /^\/wizard\/v1\/agent-inbox\/(inbox_[a-f0-9]{24})$/.exec(p);
            if (method === 'PATCH' && am) { const b = q.postDataJSON() || {}; box.patches.push({ id: am[1], ...b }); const rec = box.records.find(x => x.id === am[1]); if (!rec) return r.fulfill({ status: 404, json: { error: 'not_found' } }); if (b.action === 'archive') rec.state = 'archived'; return r.fulfill({ json: { record: rec } }); }
            if (p.startsWith('/wizard/v1/agent-inbox')) return r.fulfill({ json: { ok: true, records: [] } });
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
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: u.searchParams.get('kind') === 'needs_you' ? box.records.filter(x => x.state === 'new') : [], check: null, stay: [] } });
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
            const all = Object.entries(threads);
            return r.fulfill({ json: { data: all.map(([k, s]) => raw(k, s)), has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]);
            if (sid === 'qa-bg') return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Renew the parking permit', timestamp: now / 1000 - 3 * 3600 }, { role: 'assistant', content: 'The council site asked for a login; I stopped there.', timestamp: now / 1000 - 1800 }] } : { session: { ...raw('qa-bg', { title: 'Renew the parking permit', at: now - 30 * M, msgs: [['user', 'x', 0], ['assistant', 'y', 1]] }), hidden: true } } });
            const s = sid === 'qa-claude' ? CLAUDE : threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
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
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const center = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
        const touch = async (pts, holdMs = 40, stepMs = 16) => {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
          for (const p of pts.slice(1)) { await nap(stepMs); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] }); }
          await nap(holdMs);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        const tapAt = async sel => { await page.evaluate(s => document.querySelector(s)?.scrollIntoView?.({ block: 'nearest' }), sel); const p = await center(sel); await page.touchscreen.tap(p.x, p.y); await nap(700); };
        const curView = () => page.evaluate(() => window.WizCore.chatsSwitcher?.view?.() || '');
        // The Chats tile opens the switcher sheet; pick the view there (a second try if a sheet or toast ate the first tap).
        const view = async v => {
          for (let i = 0; i < 3 && await curView() !== v; i++) {
            await tapAt('.sec-tile[data-sec="chats"]');
            if (await page.locator(`#chatsSwitch [data-csview="${v}"]`).filter({ visible: true }).count()) await tapAt(`#chatsSwitch [data-csview="${v}"]`);
            await nap(700);
          }
          assert.equal(await curView(), v, 'the switcher shows ' + v);
        };
        // Every visible row of the list as a person sees it: its box, its parts and where they sit.
        const rows = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
          const list = [...document.querySelectorAll('.ch-list')].find(seen), box = n => { if (!seen(n)) return null; const r = n.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), cy: +(r.top + r.height / 2).toFixed(1) }; };
          return [...(list?.querySelectorAll('.ch-ib-wrap') || [])].filter(seen).map(w => {
            const b = w.querySelector('.ch-row'), t = w.querySelector('.ch-ib-t'), pad = parseFloat(getComputedStyle(b).paddingRight), dot = w.querySelector('.ch-ib-mk .ch-chan-dot');
            const sep = getComputedStyle(w, '::before'), tm = w.querySelector('.ch-ib-meta time') || w.querySelector('time');
            return { id: b.dataset.chopen || b.dataset.chrunopen || '', rec: b.dataset.chibrecrow || '', row: box(b), wrap: box(w), padR: pad, av: box(w.querySelector('.ch-ib-av')), avRadius: getComputedStyle(w.querySelector('.ch-ib-av')).borderRadius,
              from: box(w.querySelector('.ch-ib-from')), time: box(tm), timeText: tm?.textContent || '', dot: box(dot), dotLabel: dot?.getAttribute('aria-label') || '', title: box(t), titleText: t?.textContent || '',
              titleFont: t ? getComputedStyle(t).font : '', ellipsis: t ? getComputedStyle(t).textOverflow : '', clipped: t ? t.scrollWidth > t.clientWidth + 1 : false,
              arch: !!w.querySelector('.ch-ib-arch'), pv: seen(w.querySelector('.ch-ib-pv')), desc: b.getAttribute('aria-description') || '', tip: b.title,
              sep: sep.content !== 'none' && sep.content !== 'normal' ? { left: sep.left, h: sep.height, bg: sep.backgroundColor } : null };
          });
        });
        const S = entry.steps;
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-new"]'), null, { timeout: 15000 });
        await nap(700);
        const check = (L, where, ids) => {
          for (const id of ids) assert.ok(L.some(r => r.id === id), `${where}: ${id} is drawn ${JSON.stringify(L.map(r => r.id))}`);
          for (const r of L) {
            const tag = `${where} ${r.id}: ${JSON.stringify(r)}`;
            assert.ok(!r.arch, 'no Archive / Restore button on the row ' + tag); assert.ok(!r.pv, 'no preview line ' + tag);
            assert.ok(Math.abs(r.row.h - 60) <= 1, 'a 60 px row ' + tag);
            assert.ok(Math.abs(r.av.w - 38) <= 0.5 && Math.abs(r.av.h - 38) <= 0.5 && r.avRadius === '50%', 'a round 38 px circle ' + tag);
            assert.ok(r.time && r.from, 'a sender line with the time ' + tag);
            assert.ok(r.time.b <= r.title.t + 1, 'the time sits on the line above the title ' + tag);
            const right = r.row.r - r.padR;
            const end = r.dot || r.time;
            assert.ok(Math.abs(end.r - right) <= 1.5, 'the time and dot end at the row\'s right padding ' + tag);
            if (r.dot) { assert.ok(r.dot.l >= r.time.r, 'the dot is right of the time ' + tag); assert.ok(Math.abs(r.dot.cy - r.time.cy) <= 2, 'the dot shares the time\'s line ' + tag); assert.ok(Math.abs(r.dot.w - 8) <= 0.5, '8 px dot ' + tag); }
            assert.ok(r.title.r <= right + 0.5 && r.title.r >= right - 1.5, 'the title runs to the right padding ' + tag);
            assert.ok(r.title.t >= r.row.t && r.title.b <= r.row.b && r.title.l >= r.av.r, 'nothing clipped by the row ' + tag);
          }
        };
        if (SW) {
          // 1. Inbox.
          S.inbox = await rows(); await shot('1-inbox');
          check(S.inbox, 'Inbox', ['qa-new', 'qa-long', 'qa-needs', 'qa-read']);
          const by = Object.fromEntries(S.inbox.map(r => [r.id, r]));
          assert.equal(by['qa-new'].dotLabel, 'Unread', 'the unread dot names itself'); assert.ok(['Needs you', 'Unread'].includes(by['qa-needs'].dotLabel), 'the needs-you row keeps its named dot ' + by['qa-needs'].dotLabel);
          assert.equal(by['qa-needs'].desc, 'Tuesday or Thursday?', 'the ask is the screen-reader description'); assert.match(by['qa-needs'].tip, /^Tuesday or Thursday\? · /, 'and the tooltip');
          assert.equal(by['qa-long'].titleText, LONG); assert.ok(by['qa-long'].clipped && by['qa-long'].ellipsis === 'ellipsis', 'the long title ends in an ellipsis ' + JSON.stringify(by['qa-long']));
          assert.match(by['qa-long'].titleFont, /^500 15px/, 'a 15 px title'); assert.match(by['qa-new'].titleFont, /^650 15px/, 'an unread title is 650');
          const seps = S.inbox.slice(1).map(r => r.sep);
          assert.ok(seps.every(s => s && s.left === '62px' && s.h === '1px'), 'the separators start at the text column ' + JSON.stringify(seps));
          // A live skin change keeps the rows right.
          const other = skin === 'nebula' ? 'obsidian-light' : 'nebula';
          await page.evaluate(id => WosSkin.set(id), other).catch(() => {}); await nap(900);
          S.liveSkin = { to: other, applied: await page.evaluate(() => WosSkin.current || document.documentElement.dataset.skin || ''), rows: await rows() };
          assert.equal(S.liveSkin.applied, other, 'the skin changed live'); check(S.liveSkin.rows, 'Inbox after a skin change', ['qa-new']);
          assert.notEqual(S.liveSkin.rows[1].sep.bg, S.inbox[1].sep.bg, 'the separator follows the skin');
          await shot('1b-live-skin-' + other);
          await page.evaluate(id => WosSkin.set(id), skin).catch(() => {}); await nap(700);
          await page.waitForFunction(() => !!document.querySelector('.ch-list [data-chrunopen="qa-bg"]'), null, { timeout: 10000 });
          S.task = (await rows()).find(r => r.id === 'qa-bg');
          assert.ok(S.task && S.task.rec === REC && !S.task.arch && /Failed: Stalled/.test(S.task.desc), 'the waiting task is a slim row with its record and its failure as the description ' + JSON.stringify(S.task));
          // 2a. Hold the waiting task's row: its sheet's Archive archives the record on the box.
          const tk = await center('.ch-list [data-chrunopen="qa-bg"]');
          await touch([tk, { x: tk.x + 1, y: tk.y }], 750); await nap(900);
          S.taskSheet = await page.evaluate(() => [...document.querySelectorAll('[data-rsrec]')].filter(n => n.getClientRects().length).map(n => n.textContent.trim()));
          await shot('2a-hold-task');
          assert.deepEqual(S.taskSheet, ['Archive'], 'holding the waiting task offers Archive ' + JSON.stringify(S.taskSheet));
          await tapAt('[data-rsrec]'); await nap(1000);
          assert.ok(box.patches.some(x => x.id === REC && x.action === 'archive'), 'the record archive reached the box ' + JSON.stringify(box.patches));
          await page.waitForFunction(() => !document.querySelector('.ch-list [data-chrunopen="qa-bg"]'), null, { timeout: 5000 });
          assert.equal(await page.evaluate(() => document.querySelectorAll('.ch-sheet').length), 0, 'the sheet closed');
          // 2. Swipe a row: the row sheet opens; its Archive archives on the box.
          const sw = await center('.ch-list .ch-ib-wrap [data-chopen="qa-read"]');
          await touch([sw, ...[1, 2, 3, 4, 5, 6].map(k => ({ x: sw.x - 30 * k, y: sw.y }))], 30); await nap(900);
          S.swipeSheet = await page.evaluate(() => [...document.querySelectorAll('[data-rsact]')].filter(n => n.getClientRects().length).map(n => n.dataset.rsact));
          await shot('2-swipe-sheet');
          assert.ok(S.swipeSheet.includes('done'), 'the swipe opens the row sheet with Archive ' + JSON.stringify(S.swipeSheet));
          await tapAt('[data-rsact="done"]'); await nap(1000);
          assert.ok(entry.writes.some(x => x.method === 'PATCH' && x.path.endsWith('/qa-read') && /"archived":true/.test(x.body)), 'the swipe\'s Archive reached the box ' + JSON.stringify(entry.writes.slice(-3)));
          S.afterArchive = await rows(); assert.ok(!S.afterArchive.some(r => r.id === 'qa-read'), 'archived: gone from Inbox');
          // 3. Sent.
          await view('sent'); await nap(500);
          S.sent = await rows(); await shot('3-sent');
          check(S.sent, 'Sent', ['qa-long', 'qa-read']);
          // 4. Archived: no Restore button; holding a row offers Restore, which reaches the box.
          await view('archived'); await nap(500);
          S.archived = await rows(); await shot('4-archived');
          check(S.archived, 'Archived', ['qa-old', 'qa-old2']);
          const ho = await center('.ch-list .ch-ib-wrap [data-chopen="qa-old"]');
          await touch([ho, { x: ho.x + 1, y: ho.y }], 750); await nap(900);
          S.holdSheet = await page.evaluate(() => [...document.querySelectorAll('[data-rsact]')].filter(n => n.getClientRects().length).map(n => n.dataset.rsact));
          await shot('5-hold-archived');
          assert.ok(S.holdSheet.includes('restore'), 'holding an Archived row offers Restore ' + JSON.stringify(S.holdSheet));
          await tapAt('[data-rsact="restore"]'); await nap(1000);
          assert.ok(entry.writes.some(x => x.method === 'PATCH' && x.path.endsWith('/qa-old') && /"archived":false/.test(x.body)), 'Restore reached the box ' + JSON.stringify(entry.writes.slice(-3)));
          S.afterRestore = await rows(); assert.ok(!S.afterRestore.some(r => r.id === 'qa-old'), 'restored: gone from Archived');
        } else {
          S.inbox = await rows(); await shot('1-inbox');
          assert.ok(S.inbox.length && S.inbox.every(r => r.arch && r.pv && Math.round(r.av.w) === 48), 'switch off: today\'s rows (Archive button, preview line, 48 px circle) ' + JSON.stringify(S.inbox.map(r => [r.id, r.arch, r.pv, r.av.w])));
          // QA_WEB=<main>/web gives the same list, byte for byte (cmp the list-*.html files).
          fs.writeFileSync(path.join(out, `list-${stem}.html`), await page.evaluate(() => [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length).innerHTML));
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SW ? 'on' : 'off', cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
