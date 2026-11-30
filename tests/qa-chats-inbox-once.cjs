'use strict';
// Inbox once (wizard-ux issue 2121, switch wizard/inbox-once, off by default, in no bundle) in a real browser, disposable
// synthetic box only. Harness from tests/qa-chats-top-tabs.cjs (same fixture: nine Inbox rows and one Working thread,
// so Inbox's section row is drawn today). Phone 412x915 and Classic desktop 1440x960, Nebula and a light skin.
// QA_BASE=top-tabs (default) or matched (the Matched Chats bundle, Miguel's set).
//   On (with the top tabs): "Inbox" and its count show once, on the tab; the title bar says "Chats" with no count, smaller
//   (16 px, the bar 36 px), its ▾ still opens the switcher; no Inbox section row above the rows, also under Working; Sent
//   and Tags tabs: the title stays "Chats"; the first Inbox row moves up (phone: QA_MIN_GAIN px, default 60; desktop 40, measured against
//   the same run with the switch off, which the report keeps).
//   QA_SWITCH=off: today's look; writes list-<stem>.html for a byte compare with QA_WEB=<git archive origin/main>/web.
//   QA_TOPTABS=off with the switch on: the switch alone changes nothing (also writes list-<stem>.html).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-inbox-once-2121.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-inbox-once-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), ROWS = true; // Inbox rows are on for everyone (wizard-ux issue 1779)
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
  'qa-run': { title: 'Compare flights', at: now - 2 * M, status: 'running', msgs: [['user', 'Compare flights to Porto on Friday', 0]] },
  'qa-urgent': { title: 'Call the plumber', at: now - 5 * D, msgs: [['user', 'Urgent: the kitchen tap is leaking', 0], ['assistant', 'The plumber can come at 15:00.', 60]] },
});
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M }], patches: [] });
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 },
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.status === 'running' ? { wizard_run_id: 'run-' + sid, wizard_last_run_status: 'running' } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.archived ? { archived: true } : {}) });
// Seen: every thread but qa-new was read at its last reply (qa-new is the one new reply).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const SENT = () => ({ rows: [{ id: 'sent_' + 'c'.repeat(24), at: now - 5 * D, source: 'orb', text: 'Urgent: the kitchen tap is leaking', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-urgent', urgent: true, tags: [] },
  { id: 'sent_' + 'd'.repeat(24), at: now - 2 * M, source: 'orb', text: 'Compare flights to Porto on Friday', route: 'agent', decided_by: 'model', state: 'running', thread_id: 'qa-run', tags: [] }], next: null, check: null });
const SWITCH = process.env.QA_SWITCH !== 'off';
const TOPTABS = process.env.QA_TOPTABS !== 'off', BASE = process.env.QA_BASE === 'matched' ? 'wizard/matched-chats' : 'wizard/top-tabs', MIN_GAIN = Number(process.env.QA_MIN_GAIN || 60);
const report = { origin, web, switch: SWITCH, toptabs: TOPTABS, base: BASE, cases: [] };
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
        const mix = { 'wizard/desktop-chats': true, ...(TOPTABS ? { [BASE]: true } : {}), ...(SWITCH ? { 'wizard/inbox-once': true } : {}) };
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
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else if (shell !== 'aiapps') await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${SWITCH ? 'on' : 'off'}${TOPTABS ? '' : '-notabs'}-${name}.png`) }); };
        const top = () => page.evaluate(() => {
          const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
          const list = [...document.querySelectorAll('.ch-list')].find(l => seen(l) && l.querySelector('.ch-tbar'));
          const tb = list?.querySelector('.ch-tbar'), row = list?.querySelector('.ch-toptabs');
          const tabs = seen(row) ? [...row.querySelectorAll('[data-chtab]')].map(b => ({ k: b.dataset.chtab, word: b.querySelector('span')?.textContent || '', n: b.querySelector('i')?.textContent || '', on: b.getAttribute('aria-selected') === 'true' })) : [];
          const ready = list?.querySelector('section.ch-sec[data-sec="ready"]'), rh = ready?.querySelector('.ch-sec-h'), first = ready?.querySelector('.ch-sec-b > *');
          // Every visible place that says "Inbox" above the first row (title, tab, section row).
          const firstTop = seen(first) ? first.getBoundingClientRect().top : Infinity, inboxes = [];
          const walk = document.createTreeWalker(list || document.body, NodeFilter.SHOW_TEXT);
          for (let t; (t = walk.nextNode());) { if (!/^\s*Inbox\s*$/.test(t.textContent) || !seen(t.parentElement)) continue; const r = t.parentElement.getBoundingClientRect(); if (r.bottom <= firstTop + 1) inboxes.push(Math.round(r.top)); }
          const tt = tb?.querySelector('.ch-tbar-t');
          return { title: seen(tb) ? tt?.querySelector('span')?.textContent.trim() : '', tn: seen(tb) ? tb.querySelector('.ch-tbar-n')?.textContent.trim() || '' : '',
            titleFont: tt ? getComputedStyle(tt).fontSize : '', barH: seen(tb) ? Math.round(tb.getBoundingClientRect().height) : 0, pick: seen(tb?.querySelector('[data-chswitch]')), pickH: seen(tb?.querySelector('[data-chswitch]')) ? Math.round(tb.querySelector('[data-chswitch]').getBoundingClientRect().height) : 0,
            tabs, readyHead: seen(rh), readyHeadText: seen(rh) ? rh.textContent.trim() : '', working: !!list?.querySelector('section.ch-sec[data-sec="working"]'),
            firstRowY: seen(first) ? Math.round(first.getBoundingClientRect().top) : null, inboxes };
        });
        await vis('.ch-list [data-chopen="qa-new"], .ch-list [data-chrunopen="qa-bg"]').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => !!document.querySelector('.ch-list [data-chrunopen="qa-bg"]'), null, { timeout: 15000 }).catch(() => {});
        await nap(1200);
        entry.first = await top();
        await shot('1-inbox');
        const T = entry.first;
        if (!SWITCH || !TOPTABS) {
          fs.writeFileSync(path.join(out, `list-${stem}.html`), await page.evaluate(() => [...document.querySelectorAll('.ch-list')].filter(l => l.getClientRects().length).map(l => l.outerHTML).join('\n')));
          if (!TOPTABS) assert.equal(T.tabs.length, 0, 'no top tabs: no row');
          assert.notEqual(T.title, 'Chats', 'switch off or no top tabs: the title names the view ' + JSON.stringify(T));
          if (TOPTABS) assert.ok(T.working && T.readyHead, 'today (switch off): Inbox section row under Working ' + JSON.stringify(T));
        } else {
          assert.ok(T.working, 'the fixture has a Working section ' + JSON.stringify(T));
          assert.deepEqual(T.tabs.map(t => t.word), ['Inbox', 'Sent', 'Tags'], 'the top tabs stay ' + JSON.stringify(T.tabs));
          assert.ok(T.tabs[0].on && Number(T.tabs[0].n) > 0, 'the Inbox tab keeps Inbox and its count ' + JSON.stringify(T.tabs));
          assert.equal(T.title, 'Chats', 'the title says Chats'); assert.equal(T.tn, '', 'no count in the title');
          assert.equal(T.titleFont, '16px', 'smaller title ' + T.titleFont);
          assert.ok(T.barH <= 38, 'the title bar is short ' + T.barH);
          assert.ok(T.pick === true, 'the title still opens the view switcher');
          assert.ok(T.pickH >= 44, 'its tap target stays 44 px ' + T.pickH);
          assert.equal(T.readyHead, false, 'no Inbox section row above the rows (Working above it) ' + T.readyHeadText);
          assert.equal(T.inboxes.length, 1, '"Inbox" once above the rows ' + JSON.stringify(T.inboxes));
          const offRep = process.env.QA_OFF_REPORT && JSON.parse(fs.readFileSync(process.env.QA_OFF_REPORT, 'utf8')).cases.find(c => c.stem === stem);
          if (offRep?.first?.firstRowY != null) { entry.gain = offRep.first.firstRowY - T.firstRowY; assert.ok(entry.gain >= (phone ? MIN_GAIN : 40), `the first Inbox row moved up ${entry.gain} px (want >= ${phone ? MIN_GAIN : 40})`); }
          await page.locator('.ch-list .ch-tbar [data-chswitch]').filter({ visible: true }).first().click(); await nap(700);
          entry.switcher = await page.evaluate(() => !!document.querySelector('[data-cssheet], .cs-sheet, [data-chswsheet], .ch-sw-sheet, [role="dialog"]'));
          await shot('1b-switcher');
          await page.keyboard.press('Escape'); await nap(400);
          if (await page.locator('[role="dialog"]').filter({ visible: true }).count()) { await page.mouse.click(5, 5); await nap(400); }
          await vis('.ch-toptabs [data-chtab="sent"]').click(); await nap(900);
          entry.sent = await top(); assert.equal(entry.sent.title, 'Chats', 'Sent: title stays Chats'); assert.ok(entry.sent.tabs[1].on, 'Sent selected');
          await shot('2-sent');
          await vis('.ch-toptabs [data-chtab="tags"]').click(); await nap(900);
          entry.tags = await top(); assert.equal(entry.tags.title, 'Chats', 'Tags: title stays Chats'); assert.ok(entry.tags.tabs[2].on, 'Tags selected');
          await shot('3-tags');
          // Flipped while Tags is open (no Inbox rows on screen): the title follows at once, both ways (Codex P2).
          await page.evaluate(() => window.WosExperience.toggle?.('wizard/inbox-once')); await nap(1200);
          entry.tagsOff = await top(); assert.equal(entry.tagsOff.title, 'Tags', 'switch off on Tags: today\'s title at once ' + JSON.stringify(entry.tagsOff));
          await page.evaluate(() => window.WosExperience.toggle?.('wizard/inbox-once')); await nap(1200);
          entry.tagsOn = await top(); assert.equal(entry.tagsOn.title, 'Chats', 'switch on on Tags: Chats at once ' + JSON.stringify(entry.tagsOn));
          await vis('.ch-toptabs [data-chtab="inbox"]').click(); await nap(900);
          // Turning the switch off at runtime brings today's look back on the next paint.
          await page.evaluate(() => window.WosExperience.toggle?.('wizard/inbox-once')); await nap(1500);
          entry.offAgain = await top();
          assert.ok(entry.offAgain.title !== 'Chats' && entry.offAgain.readyHead, 'switch off at runtime: today\'s title and section row ' + JSON.stringify(entry.offAgain));
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1500); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SWITCH, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), screenshots: fs.readdirSync(out).filter(f => f.endsWith('.png')).length }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
