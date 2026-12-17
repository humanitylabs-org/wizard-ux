'use strict';
// Chats Filter without its Focus section (humanitylabs-org/wizard-ux#3088, on for everyone), in a real browser on a
// disposable synthetic box only. The update path: the page first loads QA_OLD_WEB (the shell before the change, where
// Filter still has Focus) and picks the ✈️ Trip focus there, then reloads on QA_WEB (this change). Checks: Filter shows
// Sort/Status/View only (no Focus heading, no agent or channel chips); the saved focus shows as current in the Inbox ▾
// menu and Inbox there returns the full list; a tag picked in ▾ then Inbox returns the full list. Phone 412x915,
// Classic desktop 1440x960, the desktop's narrow phone-bar window 900x800 and the AI apps sidebar; skins nebula + a
// light one. Fixture copied from tests/qa-chats-filter-menu.cjs.
// Usage: QA_PLAYWRIGHT=<module> QA_OLD_WEB=<web dir of main> [QA_WEB=<web dir>] [QA_OUT=dir] [QA_SHELLS=phone,classic,narrow,aiapps] [QA_SKINS=nebula,obsidian-light] node tests/qa-chats-filter-no-focus.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://filter-no-focus-3088.test', prefix = '/wizard-os-home/';
const NEW_WEB = process.env.QA_WEB || path.join(repo, 'web'), OLD_WEB = process.env.QA_OLD_WEB || '';
let web = NEW_WEB, out = process.env.QA_OUT || path.join(repo, 'filter-no-focus-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,narrow,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), ROWS = true; // Inbox rows are on for everyone (wizard-ux issue 1779)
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
  'qa-arch': { title: 'Old invoice', at: now - 6 * D, archived: true, msgs: [['user', 'Find the old invoice', 0], ['assistant', 'Found it in Mail.', 60]] },
  'qa-working': { title: 'Summarise the report', at: now - 2 * M, status: 'running', msgs: [['user', 'Summarise the quarterly report', 0]] },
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
const report = { origin, web: NEW_WEB, old: OLD_WEB, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', stem = `${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : shell === 'narrow' ? { width: 900, height: 800 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, 'wizard/tg-sizing': true, ...Object.fromEntries((process.env.QA_ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // QA_ALSO: other switches on beside it (e.g. wizard/top-tabs)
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
            entry.writes.push({ method, path: p, body: (q.postData() || '').slice(0, 2000) });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'PUT' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
            const am = /^\/wizard\/v1\/agent-inbox\/(inbox_[a-f0-9]{24})$/.exec(p);
            if (method === 'PATCH' && am) { const b = q.postDataJSON() || {}; BOX.patches.push({ id: am[1], ...b }); const rec = BOX.records.find(x => x.id === am[1]); if (!rec) return r.fulfill({ status: 404, json: { error: 'not_found' } }); if (b.action === 'archive') rec.state = 'archived'; return r.fulfill({ json: { record: rec } }); }
            const pm = /^\/wizard\/hermes\/api\/sessions\/([^/]+)$/.exec(p);
            if (method === 'PATCH' && pm && THREADS[decodeURIComponent(pm[1])]) { const s = THREADS[decodeURIComponent(pm[1])], b = q.postDataJSON() || {}; if ('archived' in b) s.archived = !!b.archived; return r.fulfill({ json: { session: raw(decodeURIComponent(pm[1]), s) } }); }
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { const b = q.postDataJSON() || {}; entry.created = b; return r.fulfill({ json: { session: { id: b.id } } }); }
            if (method === 'POST' && p === '/wizard/hermes/v1/runs') { entry.runs = (entry.runs || []).concat(q.postData() || ''); return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length } }); }
            // A new chat's send (Catch me up) is refused like every other write the fixture doesn't model: it is checked by its body.
            if (method === 'POST' && /catch me up/.test(q.postData() || '')) { entry.refused.push({ method, path: p, reason: 'catchup-send' }); return r.fulfill({ status: 503, json: { error: 'Synthetic fixture refuses this write' } }); }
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
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const boot = async () => {
          await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
          await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
          await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
          if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else if (shell !== 'aiapps') await page.evaluate(() => __wux.openChatsList());
          await vis('.ch-list [data-chopen]').waitFor({ timeout: 15000 }); await nap(900);
        };
        const rows = () => page.evaluate(() => { const seen = n => !!n && n.getClientRects().length > 0 && n.getBoundingClientRect().width > 0; return [...new Set([...document.querySelectorAll('.ch-list [data-chopen]')].filter(seen).map(b => b.dataset.chopen))]; });
        const sheet = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && n.getBoundingClientRect().width > 0;
          const card = [...document.querySelectorAll('.ch-fsheet .ch-fcard')].find(seen); if (!card) return null;
          // Colours as pixels (any CSS colour syntax): drawn on a canvas, the text over the card's own fill.
          const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
          const px = (c, under = '#808080') => { g.clearRect(0, 0, 1, 1); g.fillStyle = under; g.fillRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; };
          const cs = getComputedStyle(card), parse = c => px(c);
          const raw = cs.backgroundColor, bg = parse(raw), opaque = px(raw, '#000').join() === px(raw, '#fff').join() || cs.backgroundImage !== 'none';
          const fgc = getComputedStyle(card.querySelector('.ch-fopt') || card).color, fg = px(fgc, `rgb(${bg.slice(0, 3).join(',')})`); // (an option's words)
          const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
          const L1 = lum(bg), L2 = lum(fg);
          return { heads: [...card.querySelectorAll('h5')].map(h => h.textContent.trim()), focusChips: card.querySelectorAll('[data-chfocusopt], .ch-focus-group').length,
            opaque, contrast: +((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)).toFixed(2) };
        });
        const openFilter = async () => { await vis('.ch-list [data-chfbtn]').click(); await vis('.ch-fsheet .ch-fcard').waitFor({ timeout: 5000 }); await nap(400); };
        const closeFilter = async () => { if (!phone) await page.keyboard.press('Escape').catch(() => {}); await nap(200); if (await page.locator('.ch-fsheet').filter({ visible: true }).count()) await page.locator('.ch-fsheet').filter({ visible: true }).first().click({ position: { x: 5, y: 5 } }).catch(() => {}); await nap(400); };
        const openMenu = async () => { if (phone) await page.evaluate(() => window.WizCore.chatsSwitcher.open('tap')); else await vis('.ch-list [data-chswitch]').click(); await vis('#chatsSwitch [data-csview]').waitFor({ timeout: 5000 }); await nap(400);
          return page.evaluate(() => ({ cur: document.querySelector('#chatsSwitch [aria-current="true"]')?.dataset.csview || '', items: [...document.querySelectorAll('#chatsSwitch [data-csview]')].map(b => b.dataset.csview) })); };
        const pick = async key => { await vis(`#chatsSwitch [data-csview="${key}"]`).click(); await nap(1000); };
        // 1. Before the update (QA_OLD_WEB): Filter has Focus; pick ✈️ Trip there. The Inbox drops it as it paints (the
        // chips were a dead copy of the ▾ menu), so the focus is written into the saved window by hand too: a device that
        // kept one from an older shell.
        if (OLD_WEB) {
          web = OLD_WEB; await boot();
          await openFilter(); entry.old = await sheet(); await shot('0-old-filter');
          assert.ok(entry.old.heads.includes('Focus'), 'the old shell still has Focus in Filter ' + JSON.stringify(entry.old));
          await vis('.ch-fsheet [data-chfocusopt="space:trip"]').click(); await nap(1200);
          entry.oldFocused = await rows();
          entry.saved = await page.evaluate(() => { let n = 0; // (every saved Chats window: wos.wins4 on the phone, wux.desk.* on the desktop)
            const walk = o => { if (!o || typeof o !== 'object') return; if (o.app === 'chats' && 'focus' in o) { o.focus = { kind: 'space', key: 'trip' }; n++; } Object.values(o).forEach(walk); };
            for (const k of Object.keys(localStorage).filter(k => k === 'wos.wins4' || k.startsWith('wux.desk.'))) { let v; try { v = JSON.parse(localStorage.getItem(k)); } catch (_) { continue; } const before = n; walk(v); if (n > before) localStorage.setItem(k, JSON.stringify(v)); }
            return n; });
          assert.ok(entry.saved > 0, 'a Chats window was saved');
        }
        // 2. The update: the same device reloads on this change. Nobody is stuck in the old focus: the list is whole and
        // the ▾ menu shows Inbox as current.
        web = NEW_WEB; await boot();
        const ALL = ['qa-new', 'qa-read', 'qa-urgent'];
        const R0 = entry.afterUpdate = await rows();
        assert.ok(ALL.every(r => R0.includes(r)), 'after the update the list is not stuck in the old focus ' + JSON.stringify(R0));
        const M0 = entry.menuAfterUpdate = await openMenu(); await shot('1-menu-after-update');
        assert.equal(M0.cur, 'inbox', 'the ▾ menu shows Inbox as current ' + JSON.stringify(M0));
        assert.ok(['#priority', '#trip'].every(k => M0.items.includes(k)), 'the ▾ menu lists the channels ' + JSON.stringify(M0));
        await page.evaluate(() => window.WizCore.chatsSwitcher?.close?.()); if (!phone) await page.keyboard.press('Escape').catch(() => {}); await nap(500); // (Escape on the phone is Back: it leaves Chats)
        assert.equal(await page.locator('#chatsSwitch').filter({ visible: true }).count(), 0, 'the ▾ menu closed');
        // 3. Filter: Sort, Status and View only.
        await openFilter(); const S = entry.sheet = await sheet(); await shot('2-filter');
        assert.ok(!S.heads.includes('Focus') && S.focusChips === 0, 'no Focus heading or chips in Filter ' + JSON.stringify(S));
        assert.ok(S.heads.includes('Status') && S.heads.includes('View'), 'Status and View stay ' + JSON.stringify(S));
        assert.ok(S.opaque && S.contrast >= 4.5, 'the Filter card is opaque and readable ' + JSON.stringify(S));
        await closeFilter();
        // 4. The ▾ menu lists every channel and agent; a tag then Inbox returns to the full list.
        const M2 = entry.menu = await openMenu();
        assert.ok(['#priority', '#trip'].every(k => M2.items.includes(k)), 'the ▾ menu lists the channels ' + JSON.stringify(M2));
        await pick('#priority'); entry.tag = await rows();
        // (the AI apps sidebar opens a tag in the main pane beside its own Inbox list)
        assert.ok(entry.tag.includes('qa-prio') && (shell === 'aiapps' || !entry.tag.includes('qa-read')), 'the tag shows its chats ' + JSON.stringify(entry.tag));
        await openMenu(); await pick('inbox'); const R2 = entry.back = await rows();
        assert.ok(ALL.every(r => R2.includes(r)), 'Inbox returns to the full list ' + JSON.stringify(R2));
        entry.pass = true;
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
      } catch (e) { entry.pass = false; entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
