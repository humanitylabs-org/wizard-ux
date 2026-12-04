'use strict';
// Tags open as chat lists (wizard-ux issue 2236, on for everyone; switch wizard/tag-lists removed) in a real browser,
// disposable synthetic box only. Phone (QA_W x QA_H, default 390x844, Android), Nebula and a light skin. As a person
// does it, with no switch to set: 1. the menu's ✈️ Trip opens the ordinary list: every Trip chat (Inbox, Sent, Archived),
//   newest first, as the same slim rows as Inbox (big icon), no feed, the title the tag's name; 2. each row's top line is
//   "Trip" then Inbox / Sent / Archived in grey at the time's size, and the word matches the list the chat is really in
//   (checked against the Inbox, Sent and Archived views); 3. search "trip" keeps compact rows, the tag line above the
//   title and the word at its right; 4. the slim rows' tag-to-title gap is 1 px (3 before), nothing clipped;
//   5. Back from the tag goes to Inbox and Wizard stays open; an agent's list from the menu is still that agent's feed.
//   6. (wizard-ux issue 2349) the tag is named once above the rows: one row holds the back chevron, the tag's title and
//   its ▾; that back goes to Inbox, the ▾ switches tag (🔎 Research, again named once), and Inbox's header has no back.
//   A live skin change keeps it right. Shots and report.json go to QA_OUT. QA_ALSO=a,b turns other switches on from the
//   start.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://tag-lists-2236.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'tag-lists-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), ID = 'wizard/tag-lists';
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
  'qa-new': { title: 'Weather for the trip tomorrow', at: now - 20 * M, channel: 'trip', msgs: [['user', 'Tell me the weather in Lisbon tomorrow', 0], ['assistant', 'Sunny, 18 °C.', 30]] },
  'qa-long': { title: LONG, at: now - 25 * M, channel: 'research', msgs: [['user', 'Find me a standing desk', 0], ['assistant', 'Here are three.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 60]] },
  'qa-needs': { title: 'Dentist slot', at: now - 50 * M, attention: { state: 'needs_you', ask: 'Tuesday or Thursday?' }, msgs: [['user', 'Find a dentist slot', 0], ['assistant', 'Tuesday 10:00 or Thursday 16:00?', 60]] },
  'qa-old': { title: 'Old archived', at: now - 6 * D, archived: true, msgs: [['user', 'Old question', 0], ['assistant', 'Old answer', 60]] },
  'qa-old2': { title: 'Older archived trip notes', at: now - 8 * D, archived: true, channel: 'trip', msgs: [['user', 'Old trip', 0], ['assistant', 'Trip answer', 60]] },
  'qa-sent': { title: 'Book the trip hotel', at: now - 2 * 3600e3, channel: 'trip', msgs: [['user', 'Book a hotel for the trip', 0]] },
  // Older than this device's list window: only the tag's own list from the box has it (Codex P2 on PR 2249).
  'qa-far': { title: 'Ferry times from the trip', at: now - 12 * D, archived: true, channel: 'trip', feedOnly: true, msgs: [['user', 'Ferry times?', 0], ['assistant', 'Every hour.', 60]] },
});
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.attention ? { wizard_attention: s.attention } : {}),
  ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const CLAUDE = { title: 'Claude essay', at: now - 40 * M, msgs: [['user', 'Draft an essay', 0], ['assistant', 'Here is a draft.', 60]] };
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 3 * D, source: 'orb', text: 'Plan the garden beds', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-read', tags: [] },
  { id: 'sent_' + 'e'.repeat(24), at: now - 2 * 3600e3, source: 'orb', text: 'Book a hotel for the trip', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-sent', tags: ['trip'] },
  { id: 'sent_' + 'd'.repeat(24), at: now - 25 * M, source: 'orb', text: 'Find me a standing desk', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-long', tags: ['research'] }], next: null, check: null });
// A waiting background task (its thread hidden): with slim rows its Archive is in the row's hold / swipe sheet.
const REC = 'inbox_' + 'b'.repeat(24);
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }], patches: [] });
const report = { origin, web, viewport: [VW, VH], cases: [] };

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const stem = `tags-${skin}`, entry = { stem, errors: [], refused: [], writes: [], steps: {} }; report.cases.push(entry);
      const threads = fresh(), box = boxFresh();
      // The second skin's box has two Wizards, as James's does: the Wizard switcher (layers icon) sits in the list's title row.
      const twoWizards = skin !== SKINS[0];
      const context = await browser.newContext({ viewport: { width: VW, height: VH }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = Object.fromEntries((process.env.QA_ALSO || '').split(',').filter(Boolean).map(id => [id, true])); // other switches on too (QA_ALSO=<id>,<id>)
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
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(threads).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, k === 'qa-sent' ? { updatedAt: iso(s.at), messageCount: s.msgs.length, status: 'completed', seenAt: s.at + 60e3 } : { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [], ...(twoWizards ? { savedWizards: [{ id: 'remote-a', name: 'Archimedes', url: 'https://archimedes.test/' }] } : {}) } });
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
            const all = Object.entries(threads).filter(([, s]) => !s.feedOnly);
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
        // What a list shows right now, as a person sees it.
        const list = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
          const L = [...document.querySelectorAll('.ch-list')].find(seen), box = n => { if (!seen(n)) return null; const r = n.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
          const title = L?.querySelector('.ch-tbar-pick, .ch-tbar-t, .ch-chan-name, h2')?.textContent?.trim() || '';
          const probe = document.createElement('span'); probe.style.color = 'var(--wz-text-muted)'; L?.append(probe); const muted = L ? getComputedStyle(probe).color : ''; probe.remove();
          return { title, muted, feed: seen(L?.querySelector('.ch-chan-feed')), composer: seen(L?.querySelector('.ch-chan-compose')), tagSec: !!L?.querySelector('[data-sec="tag-view"]'), empty: L?.querySelector('.ch-empty')?.textContent?.trim() || '',
            rows: [...(L?.querySelectorAll('.ch-ib-wrap') || [])].filter(seen).map(w => {
              const b = w.querySelector('.ch-row'), f = w.querySelector('.ch-ib-from'), st = w.querySelector('.ch-ib-st'), tm = w.querySelector('.ch-ib-meta time'), t = w.querySelector('.ch-ib-t'), av = w.querySelector('.ch-ib-av');
              const fn = n => n ? (({ fontSize, fontWeight, color, lineHeight }) => ({ fontSize, fontWeight, color, lineHeight }))(getComputedStyle(n)) : null;
              return { id: b.dataset.chopen || b.dataset.chrunopen || '', row: box(b), from: box(f), fromText: f ? [...f.childNodes].filter(n => n !== st).map(n => n.textContent).join('').trim() : '', word: st?.textContent || '', st: box(st), stFont: fn(st), time: box(tm), timeFont: fn(tm), title: box(t), titleText: t?.textContent || '', av: box(av), clipped: t ? t.scrollHeight > t.clientHeight + 1 : false };
            }),
            search: [...(L?.querySelectorAll('[data-search-results] .ch-row') || [])].filter(seen).map(b => {
              const line = b.querySelector('.ch-chan-line'), tp = b.querySelector('.tp'), st = b.querySelector('.ch-tl-st'), tm = b.querySelector('.tp time');
              return { id: b.dataset.chopen || '', row: box(b), line: box(line), lineText: line?.textContent || '', tp: box(tp), word: st?.textContent || '', st: box(st), stSize: st ? getComputedStyle(st).fontSize : '', timeSize: tm ? getComputedStyle(tm).fontSize : '', padR: parseFloat(getComputedStyle(b).paddingRight) };
            }) };
        });
        const listHtml = () => page.evaluate(() => [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length)?.outerHTML || '');
        // 6. The header over the rows (wizard-ux issue 2349): how many visible rows name the view, and where back sits.
        const header = name => page.evaluate(name => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
          const L = [...document.querySelectorAll('.ch-list')].find(seen), first = L?.querySelector('.ch-scroll');
          const top = first ? first.getBoundingClientRect().top : Infinity;
          const named = [...(L?.querySelectorAll('h2, b, span, button') || [])].filter(n => seen(n) && n.getBoundingClientRect().bottom <= top + 1 && n.children.length === 0 && n.textContent.trim() === name);
          const r = n => { const b = n.getBoundingClientRect(); return { t: +b.top.toFixed(1), b: +b.bottom.toFixed(1), l: +b.left.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; };
          const t = L?.querySelector('[data-chfeedtitle], .ch-tbar'), back = [...(L?.querySelectorAll('[data-chchanback]') || [])].filter(seen);
          return { names: named.length, oldRow: seen(L?.querySelector('.ch-chan-h')), title: t && seen(t) ? r(t) : null, backs: back.map(r), backInTitle: back.length === 1 && !!t?.contains(back[0]), pick: seen(t?.querySelector('[data-chswitch]')), ws: seen(L?.querySelector('.wz-workspaces-control')) ? r(L.querySelector('.wz-workspaces-control')) : null, html: (t?.outerHTML || '').slice(0, 700) };
        }, name);
        const gapOf = L => L.rows.filter(r => r.from && r.title).map(r => +(r.title.t - r.from.b).toFixed(2));
        const search = async q => {
          if (!await page.locator('.ch-list [data-chsearch]').filter({ visible: true }).count()) await page.evaluate(() => [...document.querySelectorAll('[data-chtbsearch]')].find(n => n.getClientRects().length)?.click());
          await nap(500);
          const inp = page.locator('.ch-list [data-chsearch]').filter({ visible: true }).first();
          await inp.fill(q); await nap(1800);
        };
        const clearSearch = async () => { const inp = page.locator('.ch-list [data-chsearch]').filter({ visible: true }).first(); if (await inp.count()) { await inp.fill(''); await nap(300); } await page.evaluate(() => document.activeElement?.blur?.()); await nap(600); };
        const S = entry.steps, TRIP = ['qa-new', 'qa-sent', 'qa-old2', 'qa-far'];
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-new"]'), null, { timeout: 15000 });
        await nap(700);
        // No switch (wizard-ux issue 2236, on for everyone): nothing to turn on.
        assert.ok(!(await page.evaluate(() => document.documentElement.dataset.tweaks || '')).split(' ').includes(ID), 'no wizard/tag-lists switch');
        {
          await view('inbox'); await nap(700);
          S.onInbox = await list(); S.onGap = gapOf(S.onInbox);
          await shot('after-inbox');
          // 4. The slim rows' tag line and title a couple of pixels closer, nothing clipped.
          const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
          assert.ok(S.onGap.length && med(S.onGap) <= 1.1, 'the tag-to-title gap is 1 px (3 px before, at least 2 px tighter) ' + JSON.stringify({ on: S.onGap }));
          for (const r of S.onInbox.rows) assert.ok(!r.clipped && r.title.b <= r.row.b && r.from.t >= r.row.t && r.title.t >= r.from.b - 0.5, 'nothing clipped or overlapping ' + JSON.stringify(r));
          // The real lists, to check each word against.
          const inboxIds = S.onInbox.rows.map(r => r.id);
          await view('sent'); await nap(600); S.onSent = await list();
          await view('archived'); await nap(600); S.onArchived = await list();
          const sentIds = S.onSent.rows.map(r => r.id), archIds = S.onArchived.rows.map(r => r.id);
          // 1. + 5. The menu's tag: the ordinary list of the tag's chats, no feed.
          await view('#trip'); await nap(900);
          S.onTag = await list(); await shot('after-tag');
          fs.writeFileSync(path.join(out, `on-${skin}-tag.html`), await listHtml());
          assert.ok(!S.onTag.feed && S.onTag.tagSec, 'on: the tag is a list of chats, not the feed ' + JSON.stringify(S.onTag));
          assert.match(S.onTag.title, /Trip/, 'the title is the tag name');
          // 6. The tag is named once; back, the title and its ▾ are one row (wizard-ux issue 2349).
          S.tagHead = await header('Trip');
          assert.equal(S.tagHead.names, 1, 'the tag is named once above the rows ' + JSON.stringify(S.tagHead));
          assert.ok(!S.tagHead.oldRow, 'no second "‹ Trip" row under the title ' + JSON.stringify(S.tagHead));
          assert.ok(S.tagHead.backInTitle && S.tagHead.pick, 'back and the ▾ sit in the title row ' + JSON.stringify(S.tagHead));
          assert.ok(S.tagHead.backs[0].w >= 44 && S.tagHead.backs[0].h >= 44, 'back is a 44 px target ' + JSON.stringify(S.tagHead));
          if (S.tagHead.ws) assert.ok(S.tagHead.backs[0].l < 20 && S.tagHead.ws.l > VW / 2 && Math.abs(S.tagHead.ws.t - S.tagHead.backs[0].t) < 20, 'back leads the row, the Wizard switcher at its end ' + JSON.stringify(S.tagHead));
          await tapAt('.ch-list [data-chfeedtitle] [data-chchanback]'); await nap(700);
          S.tagBack = { view: await curView(), url: page.url() };
          assert.equal(S.tagBack.view, 'inbox', 'the title row\'s back goes to Inbox ' + JSON.stringify(S.tagBack));
          assert.ok(page.url().startsWith(origin + prefix), 'Wizard is still open');
          S.inboxHead = await header('Inbox'); await shot('after-inbox-head');
          assert.equal(S.inboxHead.backs.length, 0, 'the plain Inbox header has no back ' + JSON.stringify(S.inboxHead));
          entry.twoWizards = twoWizards; if (twoWizards) assert.ok(S.tagHead.ws && S.inboxHead.ws, 'the Wizard switcher shows with two Wizards ' + JSON.stringify({ tag: S.tagHead, inbox: S.inboxHead }));
          await view('#trip'); await nap(700);
          await tapAt('.ch-list [data-chfeedtitle] [data-chswitch]'); await nap(500);
          if (await page.locator('#chatsSwitch [data-csview="#research"]').filter({ visible: true }).count()) await tapAt('#chatsSwitch [data-csview="#research"]');
          await nap(800);
          S.tagSwitch = { view: await curView(), head: await header('Research') }; await shot('after-tag-switch');
          assert.equal(S.tagSwitch.view, '#research', 'the ▾ switches to another tag ' + JSON.stringify(S.tagSwitch));
          assert.ok(S.tagSwitch.head.names === 1 && !S.tagSwitch.head.oldRow && S.tagSwitch.head.backInTitle, 'that tag is named once too ' + JSON.stringify(S.tagSwitch));
          await view('#trip'); await nap(700);
          assert.deepEqual(S.onTag.rows.map(r => r.id), TRIP, 'every Trip chat, Inbox, Sent and Archived, newest first ' + JSON.stringify(S.onTag.rows.map(r => r.id)));
          const inb = S.onInbox.rows[0];
          for (const r of S.onTag.rows) {
            const tag = `${r.id}: ${JSON.stringify(r)}`;
            assert.ok(r.av && Math.abs(r.av.w - inb.av.w) <= 0.5 && Math.abs(r.row.h - inb.row.h) <= 1, 'the same row and big icon as Inbox ' + tag);
            assert.equal(r.fromText, 'Trip', 'the top line names the tag ' + tag);
            // 2. The word right after the tag name, grey, the time's size.
            assert.ok(r.st && r.st.l >= r.from.l && r.st.l - r.from.l < 80 && Math.abs((r.st.t + r.st.h / 2) - (r.from.t + r.from.h / 2)) <= 3, 'the word sits right after the tag name ' + tag);
            assert.equal(r.stFont.fontSize, r.timeFont.fontSize, 'the word is the time\'s size ' + tag);
            assert.equal(r.stFont.color, S.onTag.muted, 'the word is light grey (the skin\'s muted text, the read time\'s colour) ' + tag);
            const real = archIds.includes(r.id) || r.id === 'qa-far' ? 'Archived' : inboxIds.includes(r.id) ? 'Inbox' : sentIds.includes(r.id) ? 'Sent' : '?';
            assert.equal(r.word, real, 'the word is the list the chat is in ' + tag);
          }
          assert.deepEqual(S.onTag.rows.map(r => r.word), ['Inbox', 'Sent', 'Archived', 'Archived'], 'Inbox, Sent and Archived all show, also a chat only the tag\'s own list has');
          assert.ok(S.onTag.rows.some(r => r.timeFont.color === S.onTag.muted), 'a read row\'s time is that same grey ' + JSON.stringify(S.onTag.rows.map(r => r.timeFont.color)));
          // A live skin change keeps the word in the time's colour.
          const other = skin === 'nebula' ? 'obsidian-light' : 'nebula';
          await page.evaluate(id => WosSkin.set(id), other).catch(() => {}); await nap(900);
          S.liveSkin = await list();
          assert.ok(S.liveSkin.tagSec && S.liveSkin.rows.every(r => r.stFont.color === S.liveSkin.muted), 'after a skin change the word is still the skin\'s grey');
          assert.notEqual(S.liveSkin.rows[0].stFont.color, S.onTag.rows[0].stFont.color, 'the grey follows the skin');
          await shot('after-tag-skin-' + other);
          await page.evaluate(id => WosSkin.set(id), skin).catch(() => {}); await nap(700);
          // Opening a row opens its chat.
          await tapAt('.ch-list [data-chopen="qa-sent"]'); await nap(900);
          S.opened = await page.evaluate(() => !!document.querySelector('.ch-thread, [data-chthread], .ch-compose textarea'));
          assert.ok(S.opened, 'a row opens its chat');
          await page.goBack().catch(() => {}); await nap(900);
          S.backToTag = await list(); assert.ok(S.backToTag.tagSec, 'Back from the chat returns to the tag list ' + JSON.stringify(S.backToTag.title));
          await page.goBack().catch(() => {}); await nap(900);
          S.backFromTag = { view: await curView(), url: page.url() };
          assert.equal(S.backFromTag.view, 'inbox', 'Back from the tag goes to Inbox');
          assert.ok(page.url().startsWith(origin + prefix), 'Wizard is still open');
          // An agent's list from the menu is still that agent's own list (never this tag list).
          await tapAt('.sec-tile[data-sec="chats"]');
          const ag = await page.evaluate(() => [...document.querySelectorAll('#chatsSwitch [data-csview]')].map(b => b.dataset.csview).find(k => /agent/.test(k)) || '');
          await page.evaluate(() => window.WizCore.chatsSwitcher.close());
          if (ag) { await view(ag); await nap(700); S.agent = await list(); assert.ok(!S.agent.tagSec, 'an agent\'s list is not a tag list'); await view('inbox'); }
          // 3. Search: compact rows, the tag line above the title, the word at its right.
          await search('trip');
          S.onSearch = await list(); await shot('after-search');
          assert.deepEqual([...new Set(S.onSearch.search.map(r => r.word))].sort(), ['Archived', 'Inbox', 'Sent'], 'search finds trip chats in each list ' + JSON.stringify(S.onSearch.search));
          for (const r of S.onSearch.search) {
            const tag = JSON.stringify(r);
            assert.ok(r.line && r.line.b <= r.tp.t + 1, 'the tag line is above the title ' + tag);
            assert.match(r.lineText, /Trip/, 'the tag is named ' + tag);
            assert.ok(['Inbox', 'Sent', 'Archived'].includes(r.word), 'the place word ' + tag);
            assert.ok(Math.abs(r.st.r - (r.row.r - r.padR)) <= 24, 'the word sits at the right ' + tag);
            assert.equal(r.stSize, r.timeSize, 'the word is the time\'s size ' + tag);
            const real = archIds.includes(r.id) || r.id === 'qa-far' ? 'Archived' : inboxIds.includes(r.id) ? 'Inbox' : sentIds.includes(r.id) ? 'Sent' : '?';
            assert.equal(r.word, real, 'the word is the list the chat is in ' + tag);
          }
          await clearSearch();
        }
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
