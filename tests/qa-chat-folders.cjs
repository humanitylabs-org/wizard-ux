'use strict';
// Folders (wizard-ux issue 2585, switch wizard/chat-folders, off by default; James, 8 Dec 2026: "Chat tags become
// folders, and a chat sits in exactly one folder"). Real Chromium, disposable synthetic box only (a fake Agent Service
// with Tags on: GET /wizard/v1/channels says `tags: true`, PUT membership and PUT tags behave as the store does: a move
// replaces the chat's primary tag and keeps its others, a move to null drops them all). Phone 412x915 (Android) and
// desktop 1440x960, Nebula. As a person does it:
//   1. the Chats menu (phone: the Chats tile; desktop: the title's ▾) lists the folders under "Folders";
//   2. a chat that carries two tags (Trip first, then Research) shows in Trip only: Research's list leaves it out;
//   3. its hold menu says "Move to folder…" and "Remove from folder · ✈️ Trip"; the picker is titled "Move to folder",
//      ticks only Trip, ends with "+ New folder", whose form reads "New folder" / "Folder name"; no row offers a
//      second folder;
//   4. choosing Research moves it (one PUT membership, never PUT tags), the sheet closes, the toast says "Moved to";
//      Research's list now has it and Trip's list doesn't;
//   5. nowhere in what was shown is the word "tag" or "tags" (text, aria-labels, titles, placeholders).
// QA_SWITCH=off: the same box with the switch off is today's Tags (the picker "Tags", both tags ticked, the chat in
// both lists), the Before shots. Shots and report.json go to QA_OUT. QA_SHELLS=phone,desktop picks the shells.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-folders-2585.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-folders-evidence');
const ON = (process.env.QA_SWITCH || 'on') !== 'off', ID = 'wizard/chat-folders';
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
  'qa-none': { title: 'Garden plan', at: now - 90 * M, tags: [], msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall.', 30]] },
});
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)[1], latest_message: { role: s.msgs.at(-1)[0], content: s.msgs.at(-1)[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: false, last_assistant_at: iso(s.at),
  ...(s.tags[0] ? { channel: s.tags[0] } : {}), tags: s.tags.slice() });
const report = { origin, web, switchOn: ON, cases: [] };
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

(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}-folders-${ON ? 'on' : 'off'}`;
      const entry = { stem, errors: [], refused: [], writes: [], steps: {}, tagWords: [] }; report.cases.push(entry);
      const threads = fresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block',
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, mix: ON ? { [ID]: true } : {} });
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
            // The store's move: the new primary replaces the old one, the chat's other tags stay; null drops them all.
            if (method === 'PUT' && p === '/wizard/v1/channels/membership') {
              const s = threads[b.sessionId]; if (!s) return r.fulfill({ status: 404, json: { error: 'not_found' } });
              s.tags = b.channelId ? [b.channelId, ...s.tags.slice(1).filter(x => x !== b.channelId)] : [];
              return r.fulfill({ json: { sessionId: b.sessionId, agent: 'hermes', channel: b.channelId || null } });
            }
            if (method === 'PUT' && p === '/wizard/v1/channels/tags') {
              const s = threads[b.sessionId]; if (!s) return r.fulfill({ status: 404, json: { error: 'not_found' } });
              if (b.add && !s.tags.includes(b.add)) s.tags.push(b.add); if (b.remove) s.tags = s.tags.filter(x => x !== b.remove);
              return r.fulfill({ json: { sessionId: b.sessionId, agent: 'hermes', channel: s.tags[0] || null, tags: s.tags } });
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
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS.map(c => ({ ...c, count: Object.values(threads).filter(t => t.tags.includes(c.id)).length })), tags: true } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
          if (p === '/wizard/v1/channels/tags') { const t = threads[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t ? t.tags : [] } }); }
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            // The store's channel list: every chat carrying that tag, also as its second one.
            const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.tags.includes(id)).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(threads).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && !window.WosWelcome?.active);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await nap(900);
        const S = entry.steps;
        S.tweakOn = (await page.evaluate(() => document.documentElement.dataset.tweaks || '')).split(' ').includes(ID);
        assert.equal(S.tweakOn, ON, 'the switch is ' + (ON ? 'on' : 'off'));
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
        // 1. The menu: the folders under one heading.
        await openMenu(); await nap(400);
        S.menu = await page.evaluate(() => { const m = document.getElementById('chatsSwitch'); return { text: m?.innerText.replace(/\s+/g, ' ').trim() || '', views: [...(m?.querySelectorAll('[data-csview]') || [])].map(b => b.dataset.csview) }; });
        await scan('menu'); await shot('1-menu');
        assert.ok(S.menu.views.includes('#trip') && S.menu.views.includes('#research'), 'both folders are in the menu ' + JSON.stringify(S.menu));
        if (phone) assert.match(S.menu.text, ON ? /\bFolders\b/ : /\bTags\b/, 'the menu names them ' + S.menu.text);
        await page.evaluate(() => window.WizCore.chatsSwitcher.close()); await nap(400);
        // 2. A chat with two tags sits in its first only.
        await view('#trip'); S.trip = await ids(); await scan('trip list'); await shot('2-trip');
        await view('#research'); S.research = await ids(); await scan('research list');
        assert.ok(S.trip.includes('qa-both') && S.trip.includes('qa-trip'), 'Trip lists its chats ' + JSON.stringify(S.trip));
        assert.ok(S.research.includes('qa-research'), 'Research lists its chat ' + JSON.stringify(S.research));
        assert.equal(S.research.includes('qa-both'), !ON, (ON ? 'one folder: the chat whose first tag is Trip is not in Research ' : 'off: the chat carries both tags ') + JSON.stringify(S.research));
        // 3. Its menu and the picker.
        await view('#trip');
        await hold('.ch-list .ch-row[data-chopen="qa-both"]');
        S.sheet = await page.evaluate(() => [...document.querySelectorAll('.ch-sheet button')].filter(n => n.getClientRects().length).map(n => n.innerText.trim()).filter(Boolean));
        await scan('chat menu'); await shot('3-chat-menu');
        if (ON) {
          assert.ok(S.sheet.includes('Move to folder…'), 'the chat menu moves it ' + JSON.stringify(S.sheet));
          assert.ok(S.sheet.includes('Remove from folder · ✈️ Trip') && !S.sheet.some(x => /Research/.test(x)), 'one folder to remove it from ' + JSON.stringify(S.sheet));
        } else assert.ok(S.sheet.includes('Tags…'), 'off: today\'s Tags… ' + JSON.stringify(S.sheet));
        await tapAt('.ch-sheet [data-rsspacepicker]'); await page.locator('.ch-space-picker').filter({ visible: true }).first().waitFor();
        S.picker = await page.evaluate(() => { const p = document.querySelector('.ch-space-picker'); return { title: p.querySelector('header b')?.textContent.trim(), ticked: [...p.querySelectorAll('[data-spspace][aria-pressed="true"]')].map(b => b.dataset.spspace), rows: [...p.querySelectorAll('.ch-fopt')].map(b => b.innerText.replace(/\s+/g, ' ').trim()), add: p.querySelector('[data-spnew]')?.textContent.trim() || '' }; });
        await scan('picker'); await shot('4-picker');
        if (ON) {
          assert.equal(S.picker.title, 'Move to folder');
          assert.deepEqual(S.picker.ticked, ['trip'], 'one folder ticked');
          assert.equal(S.picker.add, '+ New folder');
          await tapAt('.ch-space-picker [data-spnew]'); await nap(300);
          S.form = await page.evaluate(() => { const f = document.querySelector('.ch-space-form'); return { label: f?.querySelector('label')?.textContent.trim(), ph: f?.querySelector('input')?.placeholder }; });
          await scan('new folder form'); await shot('5-new-folder');
          assert.deepEqual(S.form, { label: 'New folder', ph: 'Folder name' });
          await page.keyboard.press('Escape'); await nap(300);
          // (desktop: Esc may close the whole picker; open it again the way a person would)
          if (!(await page.locator('.ch-space-picker').filter({ visible: true }).count())) {
            await hold('.ch-list .ch-row[data-chopen="qa-both"]');
            await tapAt('.ch-sheet [data-rsspacepicker]'); await page.locator('.ch-space-picker').filter({ visible: true }).first().waitFor();
          }
          // 4. Research: a move, the sheet closes.
          await tapAt('.ch-space-picker [data-spspace="research"]'); await nap(900);
          S.toast = await page.evaluate(() => [...document.querySelectorAll('.toast, [role="status"]')].map(n => n.textContent.trim()).filter(Boolean).join(' | '));
          S.pickerOpen = await page.locator('.ch-space-picker').filter({ visible: true }).count();
          assert.equal(S.pickerOpen, 0, 'the sheet closes after a move');
          S.moveWrites = entry.writes.filter(w => /\/channels\/(membership|tags)$/.test(w.path)).map(w => ({ path: w.path, body: w.body }));
          assert.deepEqual(S.moveWrites, [{ path: '/wizard/v1/channels/membership', body: { sessionId: 'qa-both', channelId: 'research', agent: 'hermes' } }], 'one move, no tag edit');
          await nap(600);
          S.tripAfter = await ids(); await shot('6-moved');
          await view('#research'); S.researchAfter = await ids(); await scan('research after move');
          assert.ok(S.researchAfter.includes('qa-both'), 'the chat is in Research now ' + JSON.stringify(S.researchAfter));
          await view('#trip'); await nap(600); S.tripAfter = await ids();
          assert.ok(!S.tripAfter.includes('qa-both') && S.tripAfter.includes('qa-trip'), 'and no longer in Trip ' + JSON.stringify(S.tripAfter));
          // A list read later (the box says tags [research]) keeps it in one folder.
          assert.deepEqual(threads['qa-both'].tags, ['research'], 'the box has it in Research only');
          assert.deepEqual(entry.tagWords, [], 'no "tag" wording: ' + JSON.stringify(entry.tagWords));
        } else {
          assert.equal(S.picker.title, 'Tags');
          assert.deepEqual(S.picker.ticked.sort(), ['research', 'trip'], 'off: both tags ticked');
          await page.keyboard.press('Escape'); await nap(300);
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switchOn: ON, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')), tagWords: report.cases.map(c => c.tagWords) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
