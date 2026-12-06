'use strict';
// A tag's list has the new-chat button (wizard-ux issue 2494, a bug: on for everyone) in a real browser, disposable
// synthetic box only. Phone (QA_W x QA_H, default 412x844, Android), Nebula and a light skin. As a person does it:
// 1. Chats ▾ → the tag ✈️ Trip: Inbox's new-chat button is there, same size, look and right edge as on Inbox, right above
//    the tag's message box; it covers neither the box nor any row (the last row scrolls clear of it).
// 2. Tapping it opens a blank new chat; its first message saves the chat and adds the Trip tag to it (PUT
//    /wizard/v1/channels/tags), and the chat then shows in the Trip list.
// 3. Inbox and Sent keep their button as before (same place, same look).
// Main versus routed: a host-profile, a container and a restricted agent's tag do the same, each chat with its own agent.
// QA_EXPECT=broken (with QA_WEB=<main's web>) proves the tag list has no button before the fix. Shots + report.json to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://tag-new-chat-2494.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'tag-new-chat-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), EXPECT = process.env.QA_EXPECT || 'fixed';
const VW = Number(process.env.QA_W || 412), VH = Number(process.env.QA_H || 844);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
// Main plus one routed agent of each runtime kind (host-profile, container, restricted: wizard-agent-service
// qa/agent-parity), each with a tag of its own: its button starts the chat with that agent and files it in that tag.
const ROUTED = [['host-ops', 'Host ops', 'host-profile'], ['box', 'Box', 'container'], ['locked', 'Locked', 'restricted']];
const CHANNELS = [
  ...ROUTED.map(([id, label], i) => ({ id: 'tag-' + id, agent: id, name: label + ' notes', order: 2 + i, createdAt: iso(now - 8e8), archived: false, pinned: false })),
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'research', agent: 'hermes', name: '🔎 Research', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
const AGENTS = [
  { id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  ...ROUTED.map(([id, label], i) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 40 + 90 * i }, model: { model: 'qa-' + id, provider: 'fixture', allowed_models: ['qa-' + id] } })),
];
const LONG = 'Compare three standing desks under 600 euros with a motor, memory presets and a wide top for two screens';
const fresh = () => ({
  ...Object.fromEntries(ROUTED.map(([id, label, kind], i) => ['qa-' + kind, { agent: id, channel: 'tag-' + id, title: label + ' check', at: now - (2 + i) * D, msgs: [['user', 'Check the ' + kind + ' run', 0], ['assistant', 'All fine on ' + kind + '.', 60]] }])),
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
  ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }), ...(s.agent ? { agent: s.agent } : {}) });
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
      const stem = `tag-new-chat-${skin}`, entry = { stem, errors: [], refused: [], writes: [], steps: {} }; report.cases.push(entry);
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
          if (p.includes('/v1/runs') && method === 'GET') return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p, body: q.postData() || '' });
            // A new chat: the box saves it, starts its run, and the tag is added to it (live-channels.js tag).
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { const b = q.postDataJSON() || {}; (entry.created = entry.created || []).push(b.id); (entry.createdBy = entry.createdBy || []).push([b.id, u.searchParams.get('agent') || 'hermes']); return r.fulfill({ json: { session: { id: b.id, model: 'fixture-model', provider: 'fixture' } } }); }
            if (method === 'POST' && /\/v1\/runs$/.test(p)) { (entry.runs = entry.runs || []).push(q.postData() || ''); return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length } }); }
            if (method === 'POST' && p === '/wizard/v1/phone/reply-notes') return r.fulfill({ json: { ok: true } });
            if (method === 'PUT' && p === '/wizard/v1/channels/tags') { const b = q.postDataJSON() || {}; (entry.tagged = entry.tagged || []).push(b); return r.fulfill({ json: { sessionId: b.sessionId, tags: b.add ? [b.add] : [] } }); }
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
          if (p === '/wizard/hermes/api/model/options') return r.fulfill({ json: { model: 'fixture-model', provider: 'fixture', providers: [{ slug: 'fixture', name: 'Synthetic', authenticated: true, is_current: true, models: ['fixture-model'] }] } });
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
          const ag = u.searchParams.get('agent') || '', mine = s => (s.agent || '') === (ag === 'hermes' ? '' : ag);
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.channel === id && mine(s)).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: s.agent || '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') {
            const all = Object.entries(threads).filter(([, s]) => !s.feedOnly && mine(s));
            return r.fulfill({ json: { data: all.map(([k, s]) => raw(k, s)), has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]);
            if (sid === 'qa-bg') return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Renew the parking permit', timestamp: now / 1000 - 3 * 3600 }, { role: 'assistant', content: 'The council site asked for a login; I stopped there.', timestamp: now / 1000 - 1800 }] } : { session: { ...raw('qa-bg', { title: 'Renew the parking permit', at: now - 30 * M, msgs: [['user', 'x', 0], ['assistant', 'y', 1]] }), hidden: true } } });
            const s = threads[sid]; if (!s || !mine(s)) return r.fulfill({ status: 404, json: { error: 'missing' } });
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
        const S = entry.steps;
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-new"]'), null, { timeout: 15000 });
        await nap(700);
        // The list on screen: its new-chat button (box, look), the tag's message box and the rows, as a person sees them.
        const look = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
          const L = [...document.querySelectorAll('.ch-list')].find(seen), bx = n => { if (!seen(n)) return null; const r = n.getBoundingClientRect(); return { l: +r.left.toFixed(1), t: +r.top.toFixed(1), r: +r.right.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
          const fabs = [...(L?.querySelectorAll('.ch-fab') || [])].filter(seen), f = fabs[0], cs = f && getComputedStyle(f), sc = L?.querySelector(':scope > .ch-scroll');
          const at = f && (() => { const r = f.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); })();
          return { fabs: fabs.length, fab: bx(f), label: f?.getAttribute('aria-label') || '', bg: cs?.backgroundColor || '', radius: cs?.borderRadius || '', pen: !!f?.querySelector('.ch-fab-pen'), onTop: !!(f && at && f.contains(at)),
            box: bx(L?.querySelector('.ch-chan-compose')), scroll: bx(sc), rows: [...(L?.querySelectorAll('.ch-ib-wrap') || [])].filter(seen).map(w => ({ id: w.querySelector('.ch-row')?.dataset.chopen || '', ...bx(w) })) };
        });
        const hit = (a, b) => !!a && !!b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
        S.inbox = await look(); await shot('inbox');
        assert.equal(S.inbox.fabs, 1, 'Inbox has its new-chat button ' + JSON.stringify(S.inbox));
        await view('#trip'); await nap(900);
        S.tag = await look(); await shot(EXPECT === 'broken' ? 'tag-before' : 'tag-after');
        fs.writeFileSync(path.join(out, `${skin}-tag.json`), JSON.stringify(S.tag, null, 1));
        if (EXPECT === 'broken') {
          assert.ok(S.tag.box && S.tag.rows.length, 'the tag list and its message box show ' + JSON.stringify(S.tag));
          assert.equal(S.tag.fabs, 0, 'before the fix the tag list has no new-chat button');
        } else {
          // 1. The same button as Inbox, same right edge and size, right above the message box; it covers nothing.
          const a = S.inbox.fab, b = S.tag.fab;
          assert.equal(S.tag.fabs, 1, 'the tag list has one new-chat button ' + JSON.stringify(S.tag));
          assert.ok(Math.abs(a.r - b.r) <= 1 && Math.abs(a.w - b.w) <= 1 && Math.abs(a.h - b.h) <= 1, 'same size and right edge as Inbox ' + JSON.stringify({ a, b }));
          assert.ok(S.tag.bg === S.inbox.bg && S.tag.radius === S.inbox.radius && S.tag.pen === S.inbox.pen, 'same look as Inbox ' + JSON.stringify({ inbox: [S.inbox.bg, S.inbox.radius, S.inbox.pen], tag: [S.tag.bg, S.tag.radius, S.tag.pen] }));
          assert.ok(S.tag.box && b.b <= S.tag.box.t - 8 && b.b >= S.tag.box.t - 24, 'it sits right above the message box, clear of it ' + JSON.stringify({ b, box: S.tag.box }));
          assert.ok(Math.abs((S.inbox.scroll.b - a.b) - (S.tag.box.t - b.b)) <= 2, 'the same gap under it as on Inbox ' + JSON.stringify({ inbox: S.inbox.scroll.b - a.b, tag: S.tag.box.t - b.b }));
          assert.ok(S.tag.onTop, 'nothing covers the button (a tap lands on it)');
          for (const r of S.tag.rows) assert.ok(!hit(r, b), 'it covers no row ' + JSON.stringify(r));
          assert.match(S.tag.label, /New chat in .*Trip/, 'its name says where the chat goes ' + S.tag.label);
          // A long tag list: the last row scrolls clear of the button.
          await page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length), sc = L.querySelector(':scope > .ch-scroll'), body = sc.querySelector('[data-sec="tag-view"] .ch-sec-b') || sc.querySelector('.ch-ib-wrap').parentElement, w = body.querySelector('.ch-ib-wrap');
            for (let i = 0; i < 14; i++) { const c = w.cloneNode(true); c.querySelector('.ch-row').dataset.chopen = 'qa-pad-' + i; body.append(c); } sc.scrollTop = sc.scrollHeight; });
          await nap(400); S.long = await look(); await shot('tag-long-end');
          const last = S.long.rows.at(-1);
          assert.ok(last && last.b <= S.long.fab.t, 'scrolled to the end, the last row sits above the button ' + JSON.stringify({ last, fab: S.long.fab }));
          assert.ok(!S.long.rows.some(r => hit(r, S.long.box)), 'no row under the message box');
          await view('inbox'); await nap(500); await view('#trip'); await nap(900);
          // 2. Tap it: a blank new chat; the first message tags it.
          await tapAt('.ch-list .ch-tagfab .ch-fab'); await nap(900);
          S.newChat = await page.evaluate(() => { const seen = n => !!n && n.getClientRects().length > 0; const th = [...document.querySelectorAll('.ch-thread')].find(seen), ta = th?.querySelector('.ch-compose textarea');
            return { thread: !!th, text: ta?.value ?? null, msgs: th ? [...th.querySelectorAll('.ch-msg, .msg, [data-msgid]')].filter(seen).length : -1 }; });
          await shot('new-chat');
          assert.ok(S.newChat.thread && S.newChat.text === '' && S.newChat.msgs === 0, 'a blank new chat opens ' + JSON.stringify(S.newChat));
          const ta = page.locator('.ch-thread .ch-compose textarea').filter({ visible: true }).first();
          await ta.click(); await ta.fill('Plan the ferry day'); await nap(200);
          await page.locator('.ch-thread .ch-compose [data-chsend], .ch-thread .ch-compose button[type="submit"]').filter({ visible: true }).first().click();
          await page.waitForFunction(() => true); for (let i = 0; i < 30 && !(entry.tagged || []).length; i++) await nap(300);
          await nap(900);
          S.sent = { created: entry.created || [], tagged: entry.tagged || [], runs: (entry.runs || []).length };
          assert.equal(S.sent.created.length, 1, 'the first message saves one new chat ' + JSON.stringify(S.sent));
          assert.deepEqual(S.sent.tagged.map(t => [t.sessionId, t.add]), [[S.sent.created[0], 'trip']], 'that chat carries the Trip tag ' + JSON.stringify(S.sent));
          await shot('after-send');
          // Back from the new chat: the Trip list, and the chat is in it.
          await tapAt('.ch-thread [data-chback]'); await nap(1200);
          S.back = { view: await curView(), rows: (await look()).rows.map(r => r.id) }; await shot('back-in-tag');
          assert.equal(S.back.view, '#trip', 'Back from the new chat returns to the Trip list ' + JSON.stringify(S.back));
          assert.ok(S.back.rows.includes(S.sent.created[0]), 'the new chat is in the Trip list ' + JSON.stringify(S.back));
          // Main versus routed: each routed agent's tag (host-profile, container, restricted) has the same button, and its new
          // chat is that agent's own chat, filed in that tag.
          S.routed = [];
          for (const [id, label, kind] of ROUTED) {
            const r = { id, kind }; S.routed.push(r);
            await view('#tag-' + id); await nap(900);
            r.look = await look(); await shot('routed-' + kind);
            assert.ok(r.look.fabs === 1 && Math.abs(r.look.fab.r - a.r) <= 1 && r.look.box && r.look.fab.b <= r.look.box.t - 8, kind + ': the routed tag has the button above its box ' + JSON.stringify(r.look));
            assert.ok(r.look.rows.some(x => x.id === 'qa-' + kind), kind + ': the tag lists its agent\'s chat ' + JSON.stringify(r.look.rows));
            const n0 = (entry.created || []).length, t0 = (entry.tagged || []).length;
            await tapAt('.ch-list .ch-tagfab .ch-fab'); await nap(900);
            const box = page.locator('.ch-thread .ch-compose textarea').filter({ visible: true }).first();
            r.blank = await box.inputValue();
            await box.click(); await box.fill('Check the ' + kind + ' notes'); await nap(200);
            await page.locator('.ch-thread .ch-compose [data-chsend], .ch-thread .ch-compose button[type="submit"]').filter({ visible: true }).first().click();
            for (let i = 0; i < 30 && (entry.tagged || []).length === t0; i++) await nap(300);
            await nap(700);
            r.created = (entry.createdBy || []).slice(n0); r.tagged = (entry.tagged || []).slice(t0);
            assert.equal(r.blank, '', kind + ': a blank new chat');
            assert.deepEqual(r.created.map(c => c[1]), [id], kind + ': the chat is saved with the tag\'s own agent ' + JSON.stringify(r));
            assert.deepEqual(r.tagged.map(t => [t.sessionId, t.add, t.agent]), [[r.created[0][0], 'tag-' + id, id]], kind + ': that agent\'s chat carries the tag ' + JSON.stringify(r));
            await tapAt('.ch-thread [data-chback]'); await nap(1200);
            r.back = { view: await curView(), rows: (await look()).rows.map(x => x.id) };
            assert.equal(r.back.view, '#tag-' + id, kind + ': Back returns to the tag ' + JSON.stringify(r.back));
            assert.ok(r.back.rows.includes(r.created[0][0]), kind + ': the new chat is in the tag ' + JSON.stringify(r.back));
          }
          // 3. Inbox keeps its button.
          await view('inbox'); await nap(700);
          S.inbox2 = await look();
          assert.ok(S.inbox2.fabs === 1 && JSON.stringify(S.inbox2.fab) === JSON.stringify(S.inbox.fab) && S.inbox2.bg === S.inbox.bg, 'Inbox\'s button is unchanged ' + JSON.stringify({ before: S.inbox.fab, after: S.inbox2.fab }));
          await view('sent'); await nap(700);
          S.sentView = await look(); await shot('sent');
          assert.ok(S.sentView.fabs === 1 && JSON.stringify(S.sentView.fab) === JSON.stringify(S.inbox.fab), 'Sent keeps the same button ' + JSON.stringify(S.sentView.fab));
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
