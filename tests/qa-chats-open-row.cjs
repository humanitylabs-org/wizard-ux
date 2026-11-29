'use strict';
// The open chat's row in the Chats list beside its thread (wizard-ux issue 2126, a bug: fixed on for everyone), in a real
// browser on a disposable synthetic box only. Desks (Classic) Chats window with its list pane and the AI apps sidebar
// list, 1440x960, Nebula and a light skin:
//   Opening a chat marks its row (aria-current) with Messenger's selected look: an accent-tinted fill (accent 16%),
//   clearly stronger than hover, kept while the pointer is on it; opening another chat moves it. The same for a
//   main-agent thread and a routed host-profile, container and restricted agent's thread in the same list (each read
//   with its own agent; agent parity, wizard-agent-service qa/agent-parity feature chats-open-row).
// QA_EXPECT=broken checks the same steps against a baseline web dir (QA_WEB) and expects the open row to be unmarked
// or no stronger than hover there.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-open-row-2126.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-open-row-evidence');
const SHELLS = (process.env.QA_SHELLS || 'classic,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), BROKEN = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const REC = 'inbox_' + 'b'.repeat(24), TODAY = new Date(now).toISOString().slice(0, 10);
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: 'Daily', order: -2, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 0, kind: 'daily' },
  { id: 'priority', agent: 'hermes', name: '🔥 Priority', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
// Main plus one routed agent of each runtime kind (host-profile, container, restricted: wizard-agent-service
// qa/agent-parity). The shell draws every agent's rows with the same shared row, so each kind's open thread is marked alike.
const ROUTED = [['host-ops', 'Host ops', 'host-profile'], ['box', 'Box', 'container'], ['locked', 'Locked', 'restricted']];
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'wizard' }, model: {} },
  ...ROUTED.map(([id, label], i) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 40 + 90 * i }, model: {} }))];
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
  'qa-urgent': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
  ...Object.fromEntries(ROUTED.map(([id, label, kind], i) => ['qa-' + kind, { agent: id, title: label + ' check', at: now - (6 + i) * D, msgs: [['user', 'Check the ' + kind + ' run', 0], ['assistant', 'All fine on ' + kind + '.', 60]] }])),
});
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }], patches: [] });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + sid, wizard_last_run_status: 'running' } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.archived ? { archived: true } : {}), ...(s.agent ? { agent: s.agent } : {}) });
// Seen: every thread but qa-new was read at its last reply (qa-new is the one new reply).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Urgent: the kitchen tap is leaking', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-urgent', urgent: true, tags: [] }], next: null, check: null });
const report = { origin, web, expect: BROKEN ? 'broken' : 'fixed', cases: [] };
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
        const mix = { 'wizard/desktop-chats': true };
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
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          const ag = u.searchParams.get('agent') || '', mine = s => (s.agent || '') === (ag === 'hermes' ? '' : ag);
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).filter(([, s]) => mine(s)).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]);
            if (sid === 'qa-bg') return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Renew the parking permit', timestamp: now / 1000 - 3 * 3600 }, { role: 'assistant', content: 'The council site asked for a login; I stopped there.', timestamp: now / 1000 - 1800 }] } : { session: { ...raw('qa-bg', { title: 'Renew the parking permit', at: now - 30 * M, msgs: [['user', 'x', 0], ['assistant', 'y', 1]] }), hidden: true } } });
            const s = THREADS[sid]; if (!s || !mine(s)) return r.fulfill({ status: 404, json: { error: 'missing' } });
            if (m[2]) (entry.reads ||= []).push(sid + '@' + (ag || 'hermes'));
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + 'desktop.html');
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (shell !== 'aiapps') await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        // What a person sees: each visible row's fill painted over the list's own background, and how far it stands out.
        const look = (sel = '.ch-list [data-chopen]') => page.evaluate(sel => {
          const seen = n => !!n && n.getClientRects().length > 0;
          const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
          const paint = (...cs) => { g.clearRect(0, 0, 1, 1); for (const c of cs) { g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); } return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); };
          // the first ancestor painted opaque (the same on white as on black) is what the row sits on
          const base = n => { for (let a = n.parentElement; a; a = a.parentElement) { const b = getComputedStyle(a).backgroundColor; if (paint('#fff', b).join() === paint('#000', b).join()) return b; } return '#000'; };
          const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
          // Messenger's selected chat: its accent at 16% (wizard-messenger static/unified.css, .u-person.selected)
          const probe = document.createElement('i'); probe.style.cssText = 'background: color-mix(in srgb, var(--wz-accent) 16%, transparent)'; document.body.appendChild(probe); const messenger = getComputedStyle(probe).backgroundColor; probe.remove();
          return [...document.querySelectorAll(sel)].filter(seen).map(b => {
            const bg0 = base(b), under = paint(bg0), over = paint(bg0, getComputedStyle(b).backgroundColor), like = paint(bg0, messenger);
            return { id: b.dataset.chopen, cur: b.getAttribute('aria-current') === 'page', bg: getComputedStyle(b).backgroundColor, under, over, stand: Math.round(dist(under, over)),
              // how far the painted row is from Messenger's selected look over the same background
              offMessenger: Math.round(dist(over, like)) };
          });
        }, sel);
        const rowOf = (rows, id) => rows.find(r => r.id === id);
        await vis('.ch-list [data-chopen="qa-read"]').waitFor({ timeout: 15000 });
        await nap(800);
        // Hover look on a row that is not open (the comparison the issue names).
        await vis('.ch-list [data-chopen="qa-urgent"]').hover(); await nap(250);
        entry.hover = rowOf(await look(), 'qa-urgent');
        await vis('.ch-list [data-chopen="qa-read"]').click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-msgs')].some(n => n.getClientRects().length), null, { timeout: 10000 });
        await nap(1200); await page.mouse.move(900, 500); await nap(300);
        entry.open = await look();
        await shot('1-open');
        const cur = rowOf(entry.open, 'qa-read'), marked = entry.open.filter(r => r.cur).map(r => r.id);
        entry.cur = cur; entry.marked = marked;
        const clear = !!cur && cur.cur && cur.stand >= Math.max(18, 2 * entry.hover.stand) && cur.offMessenger <= 3;
        if (BROKEN) { assert.ok(!clear, 'baseline: the open row is unmarked or no clearer than hover ' + JSON.stringify({ cur, hover: entry.hover })); entry.pass = true; }
        else {
          assert.deepEqual(marked, ['qa-read'], 'exactly the open chat is marked ' + JSON.stringify(marked));
          assert.ok(cur.stand >= 18, 'the open row is a clear fill: stands out ' + cur.stand + ' ' + JSON.stringify(cur));
          assert.ok(cur.stand >= 2 * entry.hover.stand, 'clearly stronger than hover: open ' + cur.stand + ' vs hover ' + entry.hover.stand);
          assert.ok(cur.offMessenger <= 3, 'the accent-tinted fill Messenger uses ' + JSON.stringify(cur));
          for (const r of entry.open) if (!r.cur) assert.ok(r.stand <= 2, 'other rows stay plain ' + JSON.stringify(r));
          // Kept while the pointer is on it.
          await vis('.ch-list [data-chopen="qa-read"]').hover(); await nap(250);
          entry.curHover = rowOf(await look(), 'qa-read');
          assert.equal(entry.curHover.bg, cur.bg, 'hovering the open row keeps its look');
          // Opening another chat moves the mark.
          await vis('.ch-list [data-chopen="qa-urgent"]').click();
          await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-urgent"][aria-current="page"]') && !document.querySelector('.ch-list [data-chopen="qa-read"][aria-current="page"]'), null, { timeout: 8000 });
          await page.mouse.move(900, 500); await nap(500);
          entry.moved = await look();
          assert.deepEqual(entry.moved.filter(r => r.cur).map(r => r.id), ['qa-urgent'], 'the mark follows the open chat');
          assert.ok(rowOf(entry.moved, 'qa-urgent').stand >= 18 && rowOf(entry.moved, 'qa-read').stand <= 2, 'the old row is plain again');
          await shot('2-moved');
          // Every agent kind's thread is marked the same way when it is the open one, and opens with its own agent.
          for (const [id, , kind] of ROUTED) {
            const sid = 'qa-' + kind;
            await vis(`.ch-list [data-chopen="${sid}"]`).click();
            await page.waitForFunction(sid => !!document.querySelector(`.ch-list [data-chopen="${sid}"][aria-current="page"]`), sid, { timeout: 8000 });
            await page.mouse.move(900, 500); await nap(500);
            const rows = await look(), r = rowOf(rows, sid);
            (entry.routed ||= {})[kind] = r;
            assert.deepEqual(rows.filter(x => x.cur).map(x => x.id), [sid], kind + ': exactly its open thread is marked');
            assert.ok(r.stand >= 18 && r.stand >= 2 * entry.hover.stand && r.offMessenger <= 3, kind + ': the same clear accent fill ' + JSON.stringify(r));
            assert.ok(entry.reads.includes(sid + '@' + id), kind + ': opened with its own agent ' + JSON.stringify(entry.reads));
          }
          await shot('3-routed');
          entry.pass = true;
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
