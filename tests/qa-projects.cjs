'use strict';
// Projects (wizard-ux issue 3201, switch wizard/projects, off by default; Miguel, 22 Dec 2026: "Chats' Folders become
// Projects ... Chats with no folder land in a built-in project called Other"). Real Chromium, disposable synthetic box
// only (the same fake Agent Service as tests/qa-chat-folders.cjs, plus a chat that is still running). Phone 412x915 and
// desktop 1440x960 (QA_SHELLS; 900x800 with QA_NARROW=1; QA_DESKVIEW=ai-apps for the AI apps view). QA_SWITCH=on (default) or off. As a person does it:
//   1. the Chats menu names the folders' heading Projects (off: Folders), and General reads Other (off: General);
//   2. opening a project lands in its coordinator chat, made on the first open (an empty chat, filed in the project,
//      claimed with PATCH claimCoordinator); Back is the project's page: the Coordinator row, Instructions & memory,
//      then its chats under Needs you, Running and Done with counts (off: one plain list, no coordinator, no writes);
//      the note sheet saves with one PATCH {id, note} and the row shows it; opening the project again lands in the
//      same coordinator with no second chat made;
//   3. Other lists the chats in no folder; a chat's hold menu says Move to project… (off: Move to folder…);
//   4. no browser errors and no unexpected writes.
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-projects-3201.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'projects-3201-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'research', agent: 'hermes', name: '🔎 Research', order: 1, createdAt: iso(now - 8e8), archived: false, pinned: false },
];
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const fresh = () => ({
  'qa-both': { title: 'Hotel near the conference', at: now - 20 * M, tags: ['trip', 'research'], msgs: [['user', 'Find a hotel near the venue', 0], ['assistant', 'Three options.', 30]] },
  'qa-trip': { title: 'Weather for the trip', at: now - 40 * M, tags: ['trip'], msgs: [['user', 'Weather in Lisbon tomorrow?', 0], ['assistant', 'Sunny.', 30]] },
  'qa-research': { title: 'Standing desks compared', at: now - 60 * M, tags: ['research'], msgs: [['user', 'Find me a standing desk', 0], ['assistant', 'Here are three.', 30]] },
  'qa-run': { title: 'Booking the flights', at: now - 5 * M, tags: ['trip'], status: 'running', msgs: [['user', 'Book the flights', 0], ['assistant', 'Looking now.', 30]] },
  'qa-none': { title: 'Garden plan', at: now - 90 * M, tags: [], msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 30]] },
});
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: s.msgs.at(-1)[0], content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: false, last_assistant_at: iso(s.at),
  ...(s.tags[0] ? { channel: s.tags[0] } : {}), tags: s.tags.slice() });
const report = { origin, web, cases: [] };
// Every word a person can read or hear: text, aria-label, title, placeholder.
const WORDS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  const out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode(); t; t = walk.nextNode()) if (t.textContent.trim() && seen(t.parentElement)) out.push(t.textContent.trim());
  for (const n of document.querySelectorAll('[aria-label],[title],[placeholder]')) if (seen(n)) for (const a of ['aria-label', 'title', 'placeholder']) if (n.getAttribute(a)) out.push(n.getAttribute(a));
  return out;
};
const TAGWORD = /\btag(s|ged)?\b/i;
const ON = (process.env.QA_SWITCH || 'on') !== 'off', NARROW = process.env.QA_NARROW === '1', AIAPPS = process.env.QA_DESKVIEW === 'ai-apps';

(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}${NARROW && !phone ? '-narrow' : ''}-projects-${ON ? 'on' : 'off'}`;
      const entry = { stem, errors: [], refused: [], writes: [], steps: {}, tagWords: [] }; report.cases.push(entry);
      const threads = fresh(), CH = Object.fromEntries(CHANNELS.map(c => [c.id, structuredClone(c)]));
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : NARROW ? { width: 900, height: 800 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, on, deskView }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { 'wizard/projects': true } : {} }), 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': deskView, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula' })) localStorage.setItem(k, v);
        }, { shell, on: ON, deskView: process.env.QA_DESKVIEW || 'classic' });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (p.includes('/v1/runs')) return r.abort();
          if (!['GET', 'HEAD'].includes(method)) {
            const b = (() => { try { return q.postDataJSON(); } catch (_) { return null; } })();
            entry.writes.push({ method, path: p, body: b });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: b } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
            if (p === '/wizard/v1/ui-preferences' && ['PUT', 'PATCH'].includes(method)) return r.fulfill({ json: { ...(b || {}) } });
            // The store's move: the new primary replaces the old one; null drops it.
            if (method === 'PUT' && p === '/wizard/v1/channels/membership') {
              const s = threads[b.sessionId]; if (!s) return r.fulfill({ status: 404, json: { error: 'not_found' } });
              s.tags = b.channelId ? [b.channelId] : [];
              return r.fulfill({ json: { sessionId: b.sessionId, agent: 'hermes', channel: b.channelId || null } });
            }
            // Projects: a new (empty) chat, and a channel's note / coordinator claim (the store keeps the first claim).
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') { threads[b.id] = { title: '', at: Date.now(), tags: [], msgs: [] }; return r.fulfill({ json: { session: { id: b.id } } }); }
            if (method === 'PATCH' && p === '/wizard/v1/channels') {
              const c = CH[b.id]; if (!c) return r.fulfill({ status: 404, json: { error: 'channel_not_found' } });
              if (typeof b.note === 'string') { if (b.note.trim()) c.note = b.note.trim(); else delete c.note; }
              if (typeof b.claimCoordinator === 'string' && !c.coordinator) c.coordinator = b.claimCoordinator;
              return r.fulfill({ json: c });
            }
            if (method === 'POST' && p === '/wizard/v1/channel-emoji') return r.fulfill({ status: 503, json: { error: 'channel_emoji_unavailable' } });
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
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: Object.values(CH).map(c => ({ ...c, count: Object.values(threads).filter(t => t.tags.includes(c.id)).length })), tags: true } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
          if (p === '/wizard/v1/channels/tags') { const t = threads[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t ? t.tags : [] } }); }
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            // The store's channel list: every chat carrying that tag, also as its second one.
            const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.tags.includes(id) && s.msgs.length).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(threads).filter(([, s]) => s.msgs.length).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: s.msgs.length ? raw(sid, s) : { id: sid, title: '', message_count: 0, messageCount: 0 } } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && !window.WosWelcome?.active);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(900);
        const S = entry.steps;
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const scan = async where => { const w = await page.evaluate(WORDS); const bad = [...new Set(w.filter(x => TAGWORD.test(x)))]; if (bad.length) entry.tagWords.push({ where, words: bad }); return bad; };
        const center = sel => page.evaluate(s => { const n = [...document.querySelectorAll(s)].find(x => x.getClientRects().length); n?.scrollIntoView?.({ block: 'nearest' }); const r = n.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
        const tapAt = async sel => { const p = await center(sel); if (phone) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await nap(700); };
        const curView = () => page.evaluate(() => window.WizCore.chatsSwitcher?.view?.() || '');
        const openMenu = async () => {
          if (phone) await tapAt('.sec-tile[data-sec="chats"]');
          else await tapAt('.ch-list .ch-tbar [data-chswitch]');
          await page.locator('#chatsSwitch [data-csview]').filter({ visible: true }).first().waitFor({ timeout: 5000 });
        };
        const view = async v => {
          for (let i = 0; i < 3 && await curView() !== v; i++) {
            await openMenu().catch(() => {});
            if (await page.locator(`#chatsSwitch [data-csview="${v}"]`).filter({ visible: true }).count()) await tapAt(`#chatsSwitch [data-csview="${v}"]`);
            await nap(900);
          }
          assert.equal(await curView(), v, 'the menu shows ' + v);
        };
        const ids = () => page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return [...(L?.querySelectorAll('.ch-ib-wrap .ch-row[data-chopen]') || [])].filter(n => n.getClientRects().length).map(n => n.dataset.chopen); });
        const hold = async sel => {
          if (!phone) { const p = await center(sel); await page.mouse.click(p.x, p.y, { button: 'right' }); await nap(700); return; }
          const loc = page.locator(sel).filter({ visible: true }).first(), b = await loc.boundingBox(), at = { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 };
          await loc.dispatchEvent('pointerdown', at); await nap(700); await loc.dispatchEvent('pointerup', at); await nap(500);
        };
        if (phone) { await page.waitForFunction(() => document.querySelector('.sec-tile[data-sec="chats"]')); await tapAt('.sec-tile[data-sec="chats"]'); await nap(900); }
        else await page.evaluate(() => window.__wux?.openChatsList?.());
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-both"]'), null, { timeout: 15000 });
        await nap(800);
        S.switchOn = await page.evaluate(() => !!window.WizCore.projectsOn?.());
        assert.equal(S.switchOn, ON, 'the switch is ' + (ON ? 'on' : 'off'));
        // 1. The menu: the projects under one heading, General read as Other.
        await openMenu(); await nap(400);
        S.menu = await page.evaluate(() => { const m = document.getElementById('chatsSwitch'); return { text: m?.innerText.replace(/\s+/g, ' ').trim() || '', views: [...(m?.querySelectorAll('[data-csview]') || [])].map(b => ({ key: b.dataset.csview, name: b.querySelector('.ap-nm')?.textContent.trim() || b.textContent.trim() })), head: [...(m?.querySelectorAll('.ap-ht') || [])].map(n => n.textContent.trim()) }; });
        await shot('1-menu');
        assert.ok(S.menu.head.includes(ON ? 'Projects' : 'Folders') && !S.menu.head.includes(ON ? 'Folders' : 'Projects'), 'the heading ' + JSON.stringify(S.menu.head));
        const gen = S.menu.views.find(v => v.key === '#__general__' || /^(Other|General)$/.test(v.name));
        assert.equal(gen?.name, ON ? 'Other' : 'General', 'the no-folder row ' + JSON.stringify(S.menu.views));
        await page.evaluate(() => window.WizCore.chatsSwitcher.close()); await nap(400);
        // 2. Opening a project: its coordinator chat (made now), then Back to its page.
        const made = () => entry.writes.filter(x => x.method === 'POST' && x.path === '/wizard/hermes/api/sessions');
        // (the phone shows the chat itself, with its Back; the desktop opens it beside the list)
        const landed = () => page.evaluate(() => [...document.querySelectorAll('[data-part="thread"]')].some(n => n.getClientRects().length));
        const pageOf = () => page.evaluate(() => { const L = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length); return { secs: [...(L?.querySelectorAll('[data-pjstate]') || [])].map(n => ({ state: n.dataset.pjstate, head: n.querySelector('.ch-sec-h span')?.textContent.trim(), n: n.querySelector('.ch-sec-h small')?.textContent.trim(), rows: [...n.querySelectorAll('.ch-row[data-chopen]')].map(r => r.dataset.chopen) })), rows: [...(L?.querySelectorAll('.ch-row[data-chopen]') || [])].filter(n => n.getClientRects().length).map(n => n.dataset.chopen), talk: L?.querySelector('.ch-pj-talk')?.dataset.chopen || '', note: L?.querySelector('.ch-pj-note')?.innerText.replace(/\s+/g, ' ').trim() || '' }; });
        const back = async () => { if (phone && await page.evaluate(() => [...document.querySelectorAll('[data-chback]')].some(n => n.getClientRects().length))) { await tapAt('[data-chback]'); await nap(900); } };
        await openMenu(); await tapAt('#chatsSwitch [data-csview="#trip"]'); await nap(2500);
        // (the AI apps view draws the project's page in its main column: the page stays, its Coordinator row first, and
        // a tap on it makes and opens the coordinator)
        if (ON && AIAPPS && !phone) {
          assert.equal(made().length, 0, 'AI apps: the page opens, nothing made yet');
          assert.equal(await page.locator('.ch-pj-talk[data-pjcoord="trip"]').filter({ visible: true }).count(), 1, 'AI apps: the Coordinator row is first');
          await shot('2a-page-first'); await tapAt('.ch-pj-talk[data-pjcoord="trip"]'); await nap(2000);
          await openMenu(); await tapAt('#chatsSwitch [data-csview="#trip"]'); await nap(1500);
        }
        if (ON) {
          S.made = made().map(x => x.body?.id);
          assert.equal(S.made.length, 1, 'one coordinator chat made ' + JSON.stringify(entry.writes));
          const sid = S.made[0];
          // the chat is filed right after it is made (the claim comes first): give that write a moment
          for (let i = 0; i < 30 && !entry.writes.some(x => x.path === '/wizard/v1/channels/membership'); i++) await nap(100);
          assert.deepEqual(entry.writes.filter(x => x.path === '/wizard/v1/channels/membership').map(x => x.body), [{ sessionId: sid, channelId: 'trip', agent: 'hermes' }], 'filed in the project');
          assert.deepEqual(entry.writes.filter(x => x.method === 'PATCH' && x.path === '/wizard/v1/channels').map(x => x.body), [{ id: 'trip', claimCoordinator: sid }], 'claimed as its coordinator');
          if (!AIAPPS || phone) assert.ok(await landed(), 'the project opens in its coordinator chat'); await shot('2-coordinator');
          await back();
        }
        S.trip = await pageOf();
        await shot('3-project');
        assert.ok(['qa-both', 'qa-trip', 'qa-run'].every(id => S.trip.rows.includes(id)), 'Trip lists its chats ' + JSON.stringify(S.trip));
        if (ON) {
          assert.equal(S.trip.talk, S.made[0], 'the page starts with its coordinator ' + JSON.stringify(S.trip));
          assert.match(S.trip.note, /Instructions & memory/);
          const run = S.trip.secs.find(x => x.state === 'running');
          assert.deepEqual(run?.rows, ['qa-run'], 'the running chat is under Running ' + JSON.stringify(S.trip.secs));
          assert.equal(run.head, 'Running'); assert.equal(run.n, '1');
          assert.ok(S.trip.secs.every(x => ({ needs: 'Needs you', running: 'Running', done: 'Done' })[x.state] === x.head), 'headings ' + JSON.stringify(S.trip.secs));
          assert.equal(S.trip.secs.reduce((m, x) => m + x.rows.length, 0), 3, 'every chat once ' + JSON.stringify(S.trip.secs));
          // A heading folds its chats and opens them again.
          await tapAt('.ch-list [data-sectoggle="projRunningShut"]'); await nap(400);
          S.folded = await page.evaluate(() => [...document.querySelectorAll('[data-pjstate="running"] .ch-row')].filter(n => n.getClientRects().length).length);
          assert.equal(S.folded, 0, 'Running folds');
          await tapAt('.ch-list [data-sectoggle="projRunningShut"]'); await nap(400);
          // The note: the sheet, one PATCH, the row shows it.
          await tapAt('.ch-list [data-pjnote]'); await page.locator('.ch-pj-sheet textarea').waitFor();
          await page.locator('.ch-pj-sheet textarea').fill('Budget is 2000 EUR. Prefer trains.'); await shot('4-note');
          await tapAt('.ch-pj-sheet [data-pjnotesave]'); await nap(1200);
          assert.deepEqual(entry.writes.filter(x => x.method === 'PATCH' && x.path === '/wizard/v1/channels').map(x => x.body).at(-1), { id: 'trip', note: 'Budget is 2000 EUR. Prefer trains.' });
          S.noteRow = (await pageOf()).note; await shot('5-noted');
          assert.match(S.noteRow, /Budget is 2000 EUR/, 'the row shows the note ' + S.noteRow);
          // Again: the same coordinator, nothing new made.
          await openMenu(); await tapAt('#chatsSwitch [data-csview="#research"]'); await nap(2000); await back();
          await openMenu(); await tapAt('#chatsSwitch [data-csview="#trip"]'); await nap(2000);
          if (!AIAPPS || phone) assert.ok(await landed(), 'opening Trip again lands in its coordinator');
          assert.equal(made().length, AIAPPS && !phone ? 1 : 2, 'only Research made one, Trip kept its own ' + JSON.stringify(made().map(x => x.body?.id)));
          await back();
        } else {
          assert.deepEqual(S.trip.secs, [], 'off: one plain list');
          assert.equal(S.trip.talk + S.trip.note, '', 'off: no coordinator or note rows');
          assert.equal(made().length, 0, 'off: nothing made');
        }
        // 3. Other: the chat in no folder; the hold menu's words.
        await openMenu(); await tapAt('#chatsSwitch [data-csview="#__general__"]'); await nap(1500);
        assert.equal(entry.writes.filter(x => x.method === 'PATCH' && x.body?.claimCoordinator && x.body.id === '__general__').length, 0, 'Other has no coordinator');
        S.other = await ids(); await shot('3-other');
        assert.ok(S.other.includes('qa-none'), 'Other lists the chat in no folder ' + JSON.stringify(S.other));
        await openMenu(); await tapAt('#chatsSwitch [data-csview="#trip"]'); await nap(1800);
        await back();
        await hold('.ch-list .ch-row[data-chopen="qa-trip"]');
        S.sheet = await page.evaluate(() => [...document.querySelectorAll('.ch-sheet button')].filter(n => n.getClientRects().length).map(n => n.innerText.trim()).filter(Boolean));
        await shot('4-chat-menu');
        assert.ok(S.sheet.includes(ON ? 'Move to project…' : 'Move to folder…'), 'the chat menu ' + JSON.stringify(S.sheet));
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')), tagWords: report.cases.map(c => c.tagWords) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
