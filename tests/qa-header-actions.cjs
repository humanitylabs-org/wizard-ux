'use strict';
// Archive and Snooze at the top (wizard-ux issue 2080, switch wizard/header-actions) in a real browser, disposable
// synthetic box only. Phone 412x915, Classic desktop and AI apps desktop 1440x960:
//   switch on: the open chat's Snooze and Archive sit in its header at the top right (AI apps: the column's top row),
//   at the same spot on a short and a long chat, never under the last reply; the list rows have no Archive icon;
//   header Snooze opens the Snooze sheet, header Archive archives (PATCH archived), ⌥E still archives on AI apps, and a
//   phone row swipe still archives.
//   QA_SWITCH=off: today's layout (row icons, buttons under the reply, no header buttons).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://header-actions-2080.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'header-actions-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula').split(','), SW = process.env.QA_SWITCH !== 'off', ID = 'wizard/header-actions';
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
  'qa-long': { title: 'Long read', at: now - 4 * D, msgs: Array.from({ length: 12 }, (_, i) => [i % 2 ? 'assistant' : 'user', (i % 2 ? 'Here is part ' + i + ' of the long answer. ' : 'Go on with part ' + i + '. ').repeat(i % 2 ? 9 : 1), i * 30]) },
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
const report = { origin, web, switch: SW ? 'on' : 'off', cases: [] };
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
        const mix = SW ? { [ID]: true } : {};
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
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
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
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const back = () => page.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep());
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        // The Inbox as a person sees it: each row in order with its parts.
        const lay = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length);
          const sec = list.querySelector('section.ch-sec[data-sec="ready"]');
          const rows = [...(sec?.querySelectorAll('.ch-sec-b > .ch-row-wrap') || [])].map(w => {
            const b = w.querySelector('.ch-row'), r = b.getBoundingClientRect(), av = w.querySelector('.ch-ib-av');
            return { id: b.dataset.chopen || b.dataset.chrunopen || b.dataset.chnotif || '', pinned: w.classList.contains('pinned'), from: w.querySelector('.ch-ib-from')?.textContent.trim() || '', title: w.querySelector('.ch-ib-t')?.textContent.trim() || '', pv: (w.querySelector('[aria-description]')?.getAttribute('aria-description') || '').trim(),
              time: w.querySelector('.ch-ib-l1 time')?.textContent.trim() || '', dot: w.querySelector('.ch-ib-mk .ch-chan-dot.new') ? 'new' : w.querySelector('.ch-ib-mk .ch-chan-dot') ? 'needs' : '', arch: !!w.querySelector('.ch-ib-arch'),
              avatar: av ? { round: getComputedStyle(av).borderRadius, w: Math.round(av.getBoundingClientRect().width), text: av.textContent.trim(), svg: !!av.querySelector('svg, .ag-sig') && Math.round((av.querySelector('svg, .ag-sig')?.getBoundingClientRect().width) || 0) >= 20 } : null, h: Math.round(r.height) };
          });
          const secs = [...list.querySelectorAll('section.ch-sec[data-sec]')].map(s => ({ k: s.dataset.sec, h: (s.querySelector('.ch-sec-h span')?.textContent || '').trim(), n: (s.querySelector('.ch-sec-h small')?.textContent || '').trim(), rows: [...s.querySelectorAll('[data-chopen],[data-chrunopen]')].map(r => r.dataset.chopen || r.dataset.chrunopen) }));
          const panel = sec ? getComputedStyle(sec.querySelector('.ch-sec-b')).backgroundColor : '';
          return { rows, secs, panel, ids: rows.map(r => r.id), where: Object.fromEntries(secs.flatMap(s => s.rows.map(r => [r, s.k]))) };
        });
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 20000 });
        await nap(800);
        const ai = shell === 'aiapps';
        entry.switchOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(/\s+/).includes(id), ID);
        assert.equal(entry.switchOn, SW, 'the switch is ' + (SW ? 'on' : 'off'));
        entry.rowArch = await page.evaluate(() => [...document.querySelectorAll('.ch-list .ch-ib-arch:not(.ch-ib-restore)')].filter(n => n.getClientRects().length && n.getBoundingClientRect().width).length);
        await shot('1-list');
        // Where the chat's Snooze / Archive are, as a person sees them.
        const acts = () => page.evaluate(() => [...document.querySelectorAll('[data-chact], [data-aadact]')].filter(n => n.getClientRects().length && n.getBoundingClientRect().width).map(n => { const r = n.getBoundingClientRect(); return { a: n.dataset.chact || n.dataset.aadact, x: Math.round(r.x), y: Math.round(r.y), right: Math.round((n.closest('.ch-head, .aad-ctop') || document.documentElement).getBoundingClientRect().right - r.right), head: !!n.closest('.ch-head, .aad-ctop'), underReply: !!n.closest('.ch-msgs') }; }));
        const open = async (sid, words) => { await vis(`.ch-list [data-chopen="${sid}"]`).click(); await page.locator('.ch-thread').filter({ visible: true }).first().getByText(words).first().waitFor({ timeout: 10000 }); await nap(900); };
        await open('qa-read', 'Tomatoes by the wall'); entry.short = await acts(); await shot('2-short-chat');
        // QA_SWITCH=off with QA_WEB=<main>/web gives the same chat and list, byte for byte (cmp the off-*.html files).
        if (!SW) fs.writeFileSync(path.join(out, `off-${stem}.html`), await page.evaluate(() => [...document.querySelectorAll('.ch-thread, .ch-list, .aad-ctop')].filter(n => n.getClientRects().length).map(n => n.outerHTML).join('\n').replace(/\b\d+(m|h)\b/g, 'T').replace(/\d\d:\d\d/g, 'T')));
        if (SW) {
          // Flipping the switch with the chat open moves the buttons at once, both ways (no reload).
          const where = () => page.evaluate(() => [...document.querySelectorAll('[data-chact="done"], [data-aadact="done"]')].filter(n => n.getClientRects().length && n.getBoundingClientRect().width).map(n => n.closest('.ch-msgs') ? 'reply' : 'head'));
          await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200); entry.flipOff = await where();
          await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200); entry.flipOn = await where();
          assert.deepEqual([entry.flipOff, entry.flipOn], [['reply'], ['head']], 'the open chat follows the switch');
        }
        if (phone) { await back(); await nap(700); }
        await open('qa-long', 'part 11 of the long answer'); entry.long = await acts(); await shot('3-long-chat');
        const pick = (l, a) => l.find(b => b.a === a);
        for (const a of ['snooze', 'done']) {
          const s = pick(entry.short, a), l = pick(entry.long, a);
          assert.ok(s && l, a + ' on screen in both chats ' + JSON.stringify({ s, l }));
          if (SW) {
            assert.ok(s.head && l.head && !s.underReply && !l.underReply, a + ': in the header, not under the reply ' + JSON.stringify({ s, l }));
            assert.equal(s.y, l.y, a + ': the same height on a short and a long chat'); assert.equal(s.x, l.x, a + ': the same place');
            assert.ok(s.y < 140 && s.right < 100, a + ': top right of the chat header ' + JSON.stringify(s));
          } else assert.ok(s.underReply && l.underReply && !s.head, a + ': switch off, under the reply as today ' + JSON.stringify({ s, l }));
        }
        if (SW) {
          assert.equal(entry.rowArch, 0, 'no Archive icon on the list rows');
          assert.ok(pick(entry.short, 'snooze').x < pick(entry.short, 'done').x, 'Snooze, then Archive at the far right');
          // Snooze from the header opens the Snooze sheet.
          await page.locator('[data-chact="snooze"], [data-aadact="snooze"]').filter({ visible: true }).first().click();
          await page.locator('.boom-sheet').filter({ visible: true }).first().waitFor({ timeout: 8000 });
          await shot('4-snooze-sheet'); entry.snoozeSheet = true;
          await page.keyboard.press('Escape'); await nap(600);
          if (await page.locator('.boom-sheet').filter({ visible: true }).count()) { await page.mouse.click(5, 5); await nap(400); }
          // Archive from the header.
          const before = entry.writes.length;
          await page.locator('[data-chact="done"], [data-aadact="done"]').filter({ visible: true }).first().click();
          await page.waitForFunction(() => true); await nap(1200);
          entry.archived = entry.writes.slice(before).filter(x => x.method === 'PATCH').map(x => x.path);
          assert.ok(entry.archived.some(p => p.endsWith('/qa-long')), 'header Archive archived the chat ' + JSON.stringify(entry.archived));
          assert.ok(THREADS['qa-long'].archived, 'the box holds it archived');
          await shot('5-after-archive');
          if (ai) {
            // ⌥E still archives the docked chat (the key finds the top row's Archive).
            await open('qa-read', 'Tomatoes by the wall');
            const b2 = entry.writes.length;
            await page.keyboard.down('Alt'); await page.keyboard.press('KeyE'); await page.keyboard.up('Alt'); await nap(1200);
            entry.altE = entry.writes.slice(b2).filter(x => x.method === 'PATCH').map(x => x.path);
            assert.ok(entry.altE.some(p => p.endsWith('/qa-read')), '⌥E archived the docked chat ' + JSON.stringify(entry.altE));
          }
        } else {
          assert.equal(entry.rowArch, 0, 'switch off: no row Archive icon either (slim rows, issue 2225)');
          assert.equal(await page.locator('.ch-hacts, .aad-hacts').filter({ visible: true }).count(), 0, 'switch off: no header buttons');
        }
        if (phone) {
          // Swipe a row to archive, as before.
          if (await page.locator('.ch-thread').filter({ visible: true }).count()) { await back(); await nap(800); }
          await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 10000 });
          const cdp = await context.newCDPSession(page), rect = await vis('.ch-list [data-chopen="qa-new"]').boundingBox();
          const x = rect.x + rect.width * .72, y = rect.y + rect.height / 2, touch = (type, xx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: xx, y, id: 1 }] });
          await touch('touchStart', x); for (let i = 1; i <= 10; i++) { await touch('touchMove', x - 280 * i / 10); await nap(16); } await touch('touchEnd', x - 280); await nap(400);
          const b3 = entry.writes.length;
          // (a skin with the swipe tray shows Archive in the tray; the stock list opens the row's actions, Archive in it)
          const tray = page.locator('.ch-swipe-acts [data-chswipe="done"], [data-rsact="done"]').filter({ visible: true }).first();
          await tray.waitFor({ timeout: 5000 }); entry.swipeVia = await tray.evaluate(n => n.dataset.chswipe ? 'tray' : 'sheet'); await tray.click();
          await nap(1200);
          entry.swipe = entry.writes.slice(b3).filter(x => x.method === 'PATCH').map(x => x.path);
          assert.ok(THREADS['qa-new'].archived, 'a row swipe still archives ' + JSON.stringify(entry.swipe));
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SW ? 'on' : 'off', cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
