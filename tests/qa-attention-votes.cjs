'use strict';
// Attention votes (wizard-ux issue 2112, switch wizard/attention-votes) in a real browser, disposable synthetic box
// only (the fake Service speaks wizard-agent-service issue 746's API). Phone 412x915, Classic and AI apps desktop
// 1440x960, Nebula, Obsidian light and Signal; Smart inbox on so Inbox and Sent both have threads:
//   switch on: an idle Inbox thread shows Didn't need me under its last agent message, a chip at the left end of
//   the Snooze / Archive row (issue 2183), an idle Sent thread Should've notified me, a running one nothing; one tap is ✓ Noted
//   (PUT), a second takes it back (DELETE), Enter and Space toggle it; before and after each tap the Inbox ids and
//   order, the thread's archived / attention / deferred / read state, Ready count and badges are identical and the only
//   writes are the vote's; a reload and a second device show ✓ Noted; a new agent turn gets a fresh footer.
//   QA_SWITCH=off: no footer and no vote request.
// Issue 2182 (same switch): the vote moves the thread. Didn't need me takes an Inbox thread to Sent at once (out of the
//   Inbox ids, rows and count; since issue 2246 the same tap leaves the thread for the list it came from, desktop with no
//   thread selected, and reopening it reads ✓ Moved to Sent), Should've notified me brings
//   a Sent thread to Inbox (✓ Moved to Inbox); a second tap puts it back; a second device shows the move after its list
//   read (GET /wizard/v1/attention-votes); the thread's archived / attention / snooze / read state never changes, and
//   Archive on a moved thread archives it.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://attention-votes-2112.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'attention-votes-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light,signal').split(','), SW = process.env.QA_SWITCH !== 'off', ID = 'wizard/attention-votes', VOTES = new Map(); // thread -> Map(turn -> vote), shared by every device of a case
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const REC = 'inbox_' + 'b'.repeat(24), REC2 = 'inbox_' + 'd'.repeat(24), TODAY = new Date(now).toISOString().slice(0, 10);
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
const boxFresh = () => ({ records: [{ id: REC, kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'qa-bg', title: 'Renew the parking permit', last_update: 'Stalled: the council site asked for a login.', created_at: now - 3 * 3600e3, updated_at: now - 30 * M },
  // Issue 2200: a waiting record (a confirm ask) whose hidden worker thread the owner votes on (James's "Wisdom update hold").
  { id: REC2, kind: 'needs_you', confirm: true, state: 'new', agent: 'hermes', thread_id: 'qa-hold', title: 'Wisdom update hold', last_update: 'Hold the Wisdom update until Monday?', created_at: now - 2 * 3600e3, updated_at: now - 40 * M }], patches: [] });
// The hidden worker threads of the records (a background task's thread is never a list row).
let HIDDEN;
const hiddenFresh = () => ({
  'qa-bg': { title: 'Renew the parking permit', at: now - 30 * M, msgs: [['user', 'Renew the parking permit', -9000], ['assistant', 'The council site asked for a login; I stopped there.', 0]] },
  'qa-hold': { title: 'Wisdom update hold', at: now - 40 * M, msgs: [['user', 'Update Wisdom when it is safe', -3600], ['assistant', 'Wisdom 0.9 is ready. Hold the update until Monday?', 0]] },
});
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
      const entry = { stem, errors: [], refused: [], writes: [], votes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh(); HIDDEN = hiddenFresh(); VOTES.clear();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = SW ? { [ID]: true, 'wizard/smart-inbox': true } : { 'wizard/smart-inbox': true };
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
            const vm = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(p);
            if (vm) {
              const sid = decodeURIComponent(vm[1]); if (!THREADS[sid] && !HIDDEN[sid]) return r.fulfill({ status: 404, json: { error: 'unknown_thread' } });
              const t = VOTES.get(sid) || new Map(); VOTES.set(sid, t);
              if (method === 'PUT') { const b = q.postDataJSON() || {}; entry.votes.push({ method, sid, ...b }); if (!['needed', 'not_needed'].includes(b.vote)) return r.fulfill({ status: 400, json: { error: 'bad_vote' } }); const v = { ...b, at: Date.now() }; t.set(b.turn, v); return r.fulfill({ json: { vote: { thread_id: sid, ...v } } }); }
              if (method === 'DELETE') { const turn = u.searchParams.get('turn'); entry.votes.push({ method, sid, turn }); t.delete(turn); return r.fulfill({ json: { ok: true } }); }
            }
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
          // Every thread's newest vote (issue 2182; wizard-agent-service's list route).
          if (p === '/wizard/v1/attention-votes') { entry.listReads = (entry.listReads || 0) + 1; const snapshot = { votes: [...VOTES].map(([sid, t]) => [...t.values()].sort((a, b) => b.at - a.at)[0] && { thread_id: sid, ...[...t.values()].sort((a, b) => b.at - a.at)[0] }).filter(Boolean) }; await nap(400); return r.fulfill({ json: snapshot }); } // a box answers after the box state it read (a slow read lands after a tap's save)
          const vg = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(p);
          if (vg) { entry.voteReads = (entry.voteReads || 0) + 1; const sid = decodeURIComponent(vg[1]); return r.fulfill({ json: { votes: [...(VOTES.get(sid) || new Map()).values()] } }); }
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
            const hs = HIDDEN[sid];
            if (hs) return r.fulfill({ json: m[2] ? { messages: hs.msgs.map(([role, content, dt]) => ({ role, content, timestamp: hs.at / 1000 + dt })) } : { session: { ...raw(sid, hs), hidden: true } } });
            const s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        const boot = async pg => {
          await pg.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
          await pg.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
          await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
          if (phone) await pg.evaluate(() => __wos.openSheet('inbox')); else await pg.evaluate(() => __wux.openChatsList());
          await pg.locator('.ch-list [data-chopen="qa-urgent"]').filter({ visible: true }).first().waitFor({ timeout: 20000 });
          await nap(900);
        };
        await boot(page);
        const back = pg => pg.evaluate(() => window.__wos ? __wos.onBack() : __wux.escStep());
        // Issue 2246: after Didn't need me no thread is on screen and the chats list is.
        const left = (pg = page) => pg.evaluate(() => { const vis = n => n.getClientRects().length && n.getBoundingClientRect().width; return ![...document.querySelectorAll('.ch-thread')].some(vis) && [...document.querySelectorAll('.ch-list')].some(vis); });
        const shot = async (name, pg = page) => { await pg.evaluate(() => document.fonts.ready); await nap(300); await pg.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const open = async (sid, words, pg = page) => {
          if (phone && await pg.locator('.ch-thread').filter({ visible: true }).count()) { await back(pg); await nap(700); }
          // An Inbox thread from its row, as a person taps it; a Sent one (behind the Inbox menu) through the shell's own open.
          const row = pg.locator(`.ch-list [data-chopen="${sid}"]`).filter({ visible: true }).first();
          if (await row.count()) await row.click();
          else await pg.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, sid]);
          await pg.locator('.ch-thread').filter({ visible: true }).first().getByText(words).first().waitFor({ timeout: 10000 }); await nap(1000);
        };
        // The vote line as a person sees it: words, pressed, where it sits against the last message and its actions.
        const foot = (pg = page) => pg.evaluate(() => {
          const th = [...document.querySelectorAll('.ch-thread')].find(n => n.getClientRects().length && n.getBoundingClientRect().width);
          const b = th && [...th.querySelectorAll('.ch-avote-b')].find(n => n.getClientRects().length);
          if (!b) return null;
          const r = b.getBoundingClientRect(), cs = getComputedStyle(b), last = [...th.querySelectorAll('.msg.a')].pop(), lr = last?.getBoundingClientRect();
          const above = [...th.querySelectorAll('.ch-msgs .msg, .ch-msgs .ch-tacts, .ch-msgs .ch-rb, .ch-msgs .appr')].filter(n => n.getClientRects().length && !n.contains(b)).map(n => n.getBoundingClientRect().bottom);
          const comp = th.querySelector('.ch-compose')?.getBoundingClientRect();
          const probe = document.createElement('i'); probe.style.color = 'var(--ink-3)'; document.body.append(probe); const ink3 = getComputedStyle(probe).color; probe.style.color = 'var(--wz-accent, var(--accent))'; const accent = getComputedStyle(probe).color; probe.remove();
          return { text: b.textContent, inRow: !!b.closest('.ch-tacts'), pressed: b.getAttribute('aria-pressed'), desc: document.getElementById(b.getAttribute('aria-describedby'))?.textContent || '', w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y),
            color: cs.color, ink3, accent, font: cs.fontFamily, size: cs.fontSize, belowAll: above.every(y => y <= r.top + 1), lastLeft: lr ? Math.round(lr.left) : null, overComposer: !!comp && r.bottom > comp.top, inMsgs: !!b.closest('.ch-msgs') };
        });
        // Everything a vote must leave alone: the Inbox (ids and order), the thread's own state, Ready and the badges.
        const snap = (sid, pg = page) => pg.evaluate(sid => {
          const L = window.WizLive, s = (L?.sessions || []).find(x => x.id === sid) || {};
          const rows = [...document.querySelectorAll('.ch-list [data-chopen]')].map(n => n.dataset.chopen);
          return { inbox: [...(window.WizCore.inboxIds?.() || [])].sort(), ready: window.WizCore.activityReady?.(), rows,
            sess: { archived: !!s.archived, deferred: s.deferred || null, attention: s.attention || null, status: s.status, hidden: !!s.hidden, unread: !!L?.isUnread?.(s), pinned: !!s.pinned },
            badges: [...document.querySelectorAll('.badge, .nav-badge, [data-badge], .ch-sec-h small')].map(n => n.textContent.trim()).join('|') };
        }, sid);
        const nonVoteWrites = () => entry.writes.filter(x => !x.path.startsWith('/wizard/v1/attention-votes/') && !['/wizard/thread-seen', '/wizard/v1/channels/read', '/wizard/v1/ui-preferences'].includes(x.path));
        entry.switchOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(/\s+/).includes(id), ID);
        assert.equal(entry.switchOn, SW, 'the switch is ' + (SW ? 'on' : 'off'));
        entry.place = await page.evaluate(() => ({ inbox: [...(window.WizCore.inboxIds?.() || [])].sort() }));
        if (!SW) {
          for (const [sid, words] of [['qa-urgent', 'plumber can come'], ['qa-read', 'Tomatoes by the wall']]) { await open(sid, words); assert.equal(await foot(), null, 'switch off: no vote line on ' + sid); }
          await shot('off-sent-thread');
          if (phone) { await back(page); await nap(800); await shot('off-inbox-list'); }
          assert.equal(entry.voteReads || 0, 0, 'switch off: the votes are never read');
          assert.equal(entry.votes.length, 0, 'switch off: nothing voted');
        } else {
          // Inbox thread: Didn't need me. Sent thread: Should've notified me. Running: nothing.
          assert.ok(entry.place.inbox.includes('qa-urgent') && !entry.place.inbox.includes('qa-read'), 'fixture places ' + JSON.stringify(entry.place));
          // Issue 2200: a thread with a waiting Inbox record (a background task's hidden worker thread, the normal case for
          // agent results). Didn't need me takes the record row out of Inbox (row, ids, count, badge) within a second and
          // lists the thread in Sent; the record itself stays `new` on the box (no write); a second tap brings it back;
          // another device shows it after its read; a new agent reply places it by the normal rule again.
          if (process.env.QA_RECORDS !== 'skip') {
            const recRow = (pg = page) => pg.locator(`[data-morph-key="ibrec:${REC2}"]`).filter({ visible: true }).count();
            const sentHas = (pg = page) => pg.evaluate(() => { const L = window.WizLive, rows = (L.sessionsFor ? L.sessionsFor('') : L.sessions).filter(s => !s.hidden); return (window.WizCore.inboxRowsFacts?.()?.sentRecs?.(rows) || []).some(r => r.thread === 'qa-hold'); }); // what Sent lists (core/chats-sent.js stGroups)
            const r0 = await snap('qa-hold'); entry.rec0 = { inbox: r0.inbox.includes(REC2) || r0.inbox.includes('qa-hold'), ready: r0.ready, row: await recRow(), sent: await sentHas() };
            assert.deepEqual([entry.rec0.inbox, entry.rec0.row, entry.rec0.sent], [true, 1, false], 'fixture: the record row is in Inbox ' + JSON.stringify(entry.rec0));
            await shot('2200-0-inbox-with-record');
            if (phone && await page.locator('.ch-thread').filter({ visible: true }).count()) { await back(page); await nap(700); }
            await page.locator(`[data-morph-key="ibrec:${REC2}"] [data-chrunopen]`).filter({ visible: true }).first().click();
            await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Hold the update until Monday').first().waitFor({ timeout: 10000 }); await nap(1000);
            const h0 = await foot(); entry.recFoot0 = h0?.text;
            assert.equal(h0?.text, 'Didn’t need me', 'the record thread offers Didn’t need me ' + JSON.stringify(h0));
            const w0 = nonVoteWrites().length, t0 = Date.now();
            await page.locator('.ch-thread .ch-avote-b').filter({ visible: true }).first().click();
            await page.waitForFunction(([rec, sid]) => { const ids = window.WizCore.inboxIds(); return !ids.has(rec) && !ids.has(sid); }, [REC2, 'qa-hold'], { timeout: 5000 }).catch(() => {});
            entry.recMoveMs = Date.now() - t0; await nap(500);
            const r1 = await snap('qa-hold'); entry.rec1 = { left: await left(), inbox: r1.inbox.includes(REC2) || r1.inbox.includes('qa-hold'), ready: r1.ready, sent: await sentHas(), ms: entry.recMoveMs };
            entry.rec1.row = await recRow(); entry.rec1.badges = (await snap('qa-hold')).badges;
            await shot('2200-2-inbox-after-vote');
            assert.equal(entry.rec1.left, true, 'issue 2246: the same tap left the thread for the list ' + JSON.stringify(entry.rec1));
            await page.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, 'qa-hold']);
            await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Hold the update until Monday').first().waitFor({ timeout: 10000 }); await nap(1000);
            entry.rec1.foot = (await foot())?.text; await shot('2200-1-thread-moved');
            if (phone) { await back(page); await nap(900); }
            assert.equal(entry.rec1.foot, 'Moved to Sent', 'the words when reopened ' + JSON.stringify(entry.rec1));
            assert.equal(entry.rec1.inbox, false, 'out of the Inbox ids ' + JSON.stringify(entry.rec1));
            assert.ok(entry.rec1.ms < 1500, 'within a second of the save ' + JSON.stringify(entry.rec1));
            assert.equal(entry.rec1.ready, entry.rec0.ready - 1, 'the Inbox count and badge drop by one ' + JSON.stringify([entry.rec0, entry.rec1]));
            assert.equal(entry.rec1.row, 0, 'its record row left the Inbox');
            assert.equal(entry.rec1.sent, true, 'listed in Sent');
            if (phone) {
              const tabTo = async k => { await page.getByRole('button', { name: /^(Inbox|Sent)\b/ }).filter({ visible: true }).first().click(); await nap(700); await page.getByText(k === 'sent' ? 'Sent' : 'Inbox', { exact: true }).filter({ visible: true }).last().click(); };
              await tabTo('sent'); await nap(1200); await shot('2200-3-sent-tab');
              entry.rec1.sentRow = await page.locator('.ch-list').filter({ visible: true }).getByText('Wisdom update hold').count();
              await tabTo('inbox'); await nap(800);
              assert.ok(entry.rec1.sentRow >= 1, 'a Wisdom update hold row in the Sent tab');
            }
            assert.equal(BOX.records.find(x => x.id === REC2).state, 'new', 'the record is untouched on the box');
            assert.equal(nonVoteWrites().length, w0, 'no write but the vote: ' + JSON.stringify(nonVoteWrites().slice(w0)));
            // Another device after its read.
            const other = await context.newPage(); other.on('pageerror', e => entry.errors.push(e.message)); await boot(other); await nap(2500);
            entry.recOther = { inbox: (await snap('qa-hold', other)).inbox.includes(REC2), row: await recRow(other) };
            await other.close();
            assert.deepEqual(entry.recOther, { inbox: false, row: 0 }, 'another device leaves it out of Inbox after its read');
            // Second tap: back in Inbox with its record row.
            await page.locator(`[data-chopen="qa-hold"], [data-chrunopen="qa-hold"]`).count();
            await page.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, 'qa-hold']);
            await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Hold the update until Monday').first().waitFor({ timeout: 10000 }); await nap(1000);
            await page.locator('.ch-thread .ch-avote-b').filter({ visible: true }).first().click(); await nap(1200);
            const r2 = await snap('qa-hold'); entry.rec2 = { foot: (await foot())?.text, inbox: r2.inbox.includes(REC2), ready: r2.ready, sent: await sentHas() };
            if (phone) { await back(page); await nap(900); }
            entry.rec2.row = await recRow();
            assert.deepEqual(entry.rec2, { foot: 'Didn’t need me', inbox: true, ready: entry.rec0.ready, sent: false, row: 1 }, 'the second tap brings it back with its record row');
            // Vote again, then a new agent reply in that thread: the normal rule places it (the waiting record: Inbox).
            await page.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, 'qa-hold']);
            await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Hold the update until Monday').first().waitFor({ timeout: 10000 }); await nap(1000);
            await page.locator('.ch-thread .ch-avote-b').filter({ visible: true }).first().click(); await nap(1200);
            assert.equal((await snap('qa-hold')).inbox.includes(REC2), false, 'voted out again'); assert.equal(await left(), true, 'and left the thread again');
            HIDDEN['qa-hold'].msgs.push(['user', 'What changed?', 60], ['assistant', 'Monday is a holiday: hold until Tuesday?', 120]); HIDDEN['qa-hold'].at = Date.now();
            await page.evaluate(() => sessionStorage.removeItem('qaBoot'));
            await page.reload(); await boot(page); await nap(2500);
            entry.rec3 = { inbox: (await snap('qa-hold')).inbox.includes(REC2), row: await recRow() };
            assert.deepEqual(entry.rec3, { inbox: true, row: 1 }, 'a new agent reply places it by the normal rule again');
            await shot('2200-4-new-reply-back-in-inbox');
            // Leave the box as the rest of this case expects: no vote, the first reply.
            VOTES.delete('qa-hold'); HIDDEN = hiddenFresh();
            await page.evaluate(() => sessionStorage.removeItem('qaBoot'));
            await page.reload(); await boot(page);
            entry.place = await page.evaluate(() => ({ inbox: [...(window.WizCore.inboxIds?.() || [])].sort() }));
          }
          await open('qa-read', 'Tomatoes by the wall'); entry.sent = await foot(); await shot('1-sent-before');
          assert.equal(entry.sent?.text, 'Should’ve notified me', 'a Sent thread ' + JSON.stringify(entry.sent));
          await open('qa-working', 'Summarise the quarterly report'); entry.running = await foot();
          assert.equal(entry.running, null, 'a running thread has no vote line');
          await open('qa-urgent', 'plumber can come'); const f0 = await foot(); entry.inbox = f0; await shot('2-inbox-before');
          assert.equal(f0?.text, 'Didn’t need me', 'an Inbox thread ' + JSON.stringify(f0));
          assert.equal(f0.pressed, 'false'); assert.equal(f0.desc, ', tells Wizard to learn from this');
          assert.ok(f0.w >= 44 && f0.h >= 32, 'hit area at least 44x32 ' + JSON.stringify(f0));
          assert.ok(f0.belowAll && f0.inMsgs && !f0.overComposer, 'under the last message (on its actions row since issue 2183), never over the composer ' + JSON.stringify(f0));
          assert.equal(f0.color, f0.ink3, 'muted (--ink-3)'); assert.equal(f0.size, '12.5px'); assert.ok(f0.inRow, 'issue 2183: a chip on the actions row');
          if (skin === 'signal') assert.match(f0.font, /mono/i, 'Signal: monospace');
          // No interference: before, after a vote, after taking it back.
          const w0 = nonVoteWrites().length, s0 = await snap('qa-urgent');
          const btn = page.locator('.ch-thread .ch-avote-b').filter({ visible: true }).first();
          // Read it the way people do first (issue 2182 tester: past the 15 s vote-list read, the tap's own list read raced
          // the save), then tap: the move must be there within a second.
          await nap(Number(process.env.QA_READ_MS ?? 16000));
          await btn.click(); await nap(900);
          // Issue 2246: the same tap returns to the list (desktop: no thread selected); the list already has it in Sent.
          entry.left = await left(); await shot('3-list-after-vote');
          assert.equal(entry.left, true, 'the same tap leaves the thread for the list');
          // Issue 2182: it left Inbox (ids, rows, count) for Sent; the thread itself and its state are untouched.
          const s1 = await snap('qa-urgent');
          entry.moved = { inboxBefore: s0.inbox.includes('qa-urgent'), inboxAfter: s1.inbox.includes('qa-urgent'), readyBefore: s0.ready, readyAfter: s1.ready, rowAfter: s1.rows.includes('qa-urgent') };
          assert.ok(s0.inbox.includes('qa-urgent') && !s1.inbox.includes('qa-urgent'), 'moved out of Inbox ' + JSON.stringify(entry.moved));
          assert.equal(s1.ready, s0.ready - 1, 'the Inbox count drops by one');
          assert.ok(!s1.rows.includes('qa-urgent'), 'its Inbox row is gone');
          assert.deepEqual(s1.sess, s0.sess, 'archived, snooze, attention (needs you stays), status, read state: unchanged');
          assert.deepEqual(s1.inbox, s0.inbox.filter(x => x !== 'qa-urgent'), 'no other thread moves');
          entry.inSent = await page.evaluate(() => { const L = window.WizLive, M = window.WizChatsListModel, ids = window.WizCore.inboxIds(); return M.sentRest(L.sessions, ids, new Set(), {}).some(g => g.thread === 'qa-urgent'); });
          assert.ok(entry.inSent, 'listed in Sent');
          if (phone) {
            // The list it landed on: no plumber row in Inbox, and it is in the Sent tab.
            await shot('3a-inbox-list-after-move');
            entry.inboxRowAfter = await page.locator('.ch-list [data-chopen="qa-urgent"]').filter({ visible: true }).count();
            // Sent sits behind the Inbox title's menu on the phone: the same data-chtab tap the menu makes.
            const tabTo = async k => { await page.getByRole('button', { name: /^(Inbox|Sent)\b/ }).filter({ visible: true }).first().click(); await nap(700); await page.getByText(k === 'sent' ? 'Sent' : 'Inbox', { exact: true }).filter({ visible: true }).last().click(); return true; };
            assert.ok(await tabTo('sent'), 'a Sent tab'); await nap(1200); await shot('3b-sent-tab-after-move');
            entry.sentRowAfter = await page.locator('[data-chopen="qa-urgent"], [data-chsent="qa-urgent"]').filter({ visible: true }).count();
            await tabTo('inbox'); await nap(800);
            assert.equal(entry.inboxRowAfter, 0, 'no Inbox row after the move');
          }
          // Reopened (through the shell's own open: it is in Sent now): ✓ Moved to Sent, and the take-back stays here.
          await page.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, 'qa-urgent']);
          await page.locator('.ch-thread').filter({ visible: true }).first().getByText('plumber can come').first().waitFor({ timeout: 10000 }); await nap(1000);
          const f1 = await foot(); entry.noted = f1; await shot('3-inbox-noted');
          assert.equal(f1.text, 'Moved to Sent'); assert.equal(f1.pressed, 'true'); assert.equal(f1.color, f1.accent, 'accent colour when noted');
          assert.deepEqual(entry.votes.at(-1), { method: 'PUT', sid: 'qa-urgent', turn: entry.votes.at(-1).turn, vote: 'not_needed', shown_in: 'inbox' });
          await btn.click(); await nap(900);
          assert.equal((await foot()).text, 'Didn’t need me', 'the second tap takes it back, in the thread'); assert.equal(entry.votes.at(-1).method, 'DELETE');
          assert.deepEqual(await snap('qa-urgent'), s0, 'taking it back puts it back where the rule had it');
          // Keyboard: Enter votes (and leaves, issue 2246), Space on the reopened chip takes it back.
          const v0 = entry.votes.length;
          await btn.focus(); await page.keyboard.press('Enter'); await nap(700); entry.kbdLeft = await left();
          await page.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, 'qa-urgent']);
          await page.locator('.ch-thread').filter({ visible: true }).first().getByText('plumber can come').first().waitFor({ timeout: 10000 }); await nap(1000);
          entry.kbdOn = (await foot()).text;
          await page.locator('.ch-thread .ch-avote-b').filter({ visible: true }).first().focus(); await page.keyboard.press('Space'); await nap(700); entry.kbdOff = (await foot()).text;
          entry.kbdVotes = entry.votes.slice(v0).map(v => v.method);
          assert.equal(entry.kbdLeft, true, 'Enter leaves like a tap');
          assert.deepEqual([entry.kbdOn, entry.kbdOff], ['Moved to Sent', 'Didn’t need me'], 'Enter and Space toggle');
          assert.deepEqual(entry.kbdVotes, ['PUT', 'DELETE'], 'each key press saves on the box');
          assert.equal(nonVoteWrites().length, w0, 'no other write: ' + JSON.stringify(nonVoteWrites().slice(w0)));
          // Vote on the Sent thread too, then reload: ✓ Noted from the box; and on a second device.
          await open('qa-read', 'Tomatoes by the wall'); const r0 = await snap('qa-read'); await page.locator('.ch-thread .ch-avote-b').filter({ visible: true }).first().click(); await nap(900);
          assert.deepEqual([entry.votes.at(-1).vote, entry.votes.at(-1).shown_in], ['needed', 'sent']);
          const r1 = await snap('qa-read'); entry.toInbox = { before: r0.inbox.includes('qa-read'), after: r1.inbox.includes('qa-read'), text: (await foot())?.text, ready: [r0.ready, r1.ready] };
          assert.deepEqual([entry.toInbox.before, entry.toInbox.after, entry.toInbox.text], [false, true, 'Moved to Inbox'], 'Should’ve notified me brings it to Inbox ' + JSON.stringify(entry.toInbox));
          assert.deepEqual(r1.sess, r0.sess, 'its own state unchanged'); await shot('4-sent-moved-to-inbox');
          await page.evaluate(() => sessionStorage.removeItem('qaBoot'));
          await page.reload(); await boot(page); await open('qa-read', 'Tomatoes by the wall');
          entry.afterReload = (await foot())?.text; assert.equal(entry.afterReload, 'Moved to Inbox', 'kept after a reload');
          assert.ok((await snap('qa-read')).inbox.includes('qa-read'), 'still in Inbox after a reload');
          const other = await context.newPage(); other.on('pageerror', e => entry.errors.push(e.message)); await boot(other);
          // The second device places it from the list read, before ever opening it.
          entry.secondDeviceInbox = (await snap('qa-read', other)).inbox.includes('qa-read');
          assert.ok(entry.secondDeviceInbox, 'a second device lists it in Inbox after its list read');
          await open('qa-read', 'Tomatoes by the wall', other);
          entry.secondDevice = (await foot(other))?.text; assert.equal(entry.secondDevice, 'Moved to Inbox', 'shown on a second device'); await other.close();
          // A new agent turn: a fresh footer for it, the old vote kept on the box.
          THREADS['qa-read'].msgs.push(['user', 'And the shed?', 120], ['assistant', 'Paint the shed green.', 150]); THREADS['qa-read'].at = Date.now();
          await page.evaluate(() => sessionStorage.removeItem('qaBoot'));
          await page.reload(); await boot(page); await open('qa-read', 'Paint the shed green');
          entry.newTurn = (await foot())?.text; assert.ok(['Should’ve notified me', 'Didn’t need me'].includes(entry.newTurn), 'a fresh footer for the new turn: ' + entry.newTurn);
          assert.equal([...(VOTES.get('qa-read') || new Map()).values()].length, 1, 'the old turn\'s vote stays on the box');
          // Flipping the switch with the thread open: the line goes and comes back.
          await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200); entry.flipOff = await foot();
          await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200); entry.flipOn = (await foot())?.text;
          assert.equal(entry.flipOff, null, 'switch flipped off: gone'); assert.ok(entry.flipOn, 'switch back on: shown');
          entry.newTurnInbox = (await snap('qa-read')).inbox.includes('qa-read');
          assert.equal(entry.newTurnInbox, false, 'the new reply is placed by the normal rule again (Sent)');
          // A needs_you thread: Didn't need me moves it to Sent; the stored attention state stays needs_you.
          await open('qa-needs', 'Tuesday 10:00 or Thursday 16:00'); const n0 = await snap('qa-needs');
          await page.locator('.ch-thread .ch-avote-b').filter({ visible: true }).first().click(); await nap(900);
          const n1 = await snap('qa-needs'); entry.needsMoved = { before: n0.inbox.includes('qa-needs'), after: n1.inbox.includes('qa-needs'), attention: n1.sess.attention?.state, left: await left() };
          assert.deepEqual(entry.needsMoved, { before: true, after: false, attention: 'needs_you', left: true }, 'needs you moves to Sent, stays needs_you, and the tap leaves the thread');
          await shot('5-needs-you-moved-to-sent');
          // Archive on a moved thread archives it, and the vote never brings it back into a tab.
          await open('qa-urgent', 'plumber can come'); await page.locator('.ch-thread .ch-avote-b').filter({ visible: true }).first().click(); await nap(900);
          assert.equal((await snap('qa-urgent')).inbox.includes('qa-urgent'), false, 'moved to Sent');
          await page.evaluate(([phone, sid]) => phone ? __wos.openWizardThread(sid) : __wux.openThread(sid), [phone, 'qa-urgent']);
          await page.locator('.ch-thread').filter({ visible: true }).first().getByText('plumber can come').first().waitFor({ timeout: 10000 }); await nap(1000);
          await page.locator('.ch-thread [data-chact="done"]').filter({ visible: true }).first().click(); await nap(1500);
          entry.archivedMoved = await snap('qa-urgent');
          assert.equal(entry.archivedMoved.sess.archived, true, 'Archive archives the moved thread');
          assert.equal(entry.archivedMoved.inbox.includes('qa-urgent'), false, 'not in Inbox');
          entry.archivedInSent = await page.evaluate(() => { const L = window.WizLive, M = window.WizChatsListModel; return M.sentRest(L.sessions, window.WizCore.inboxIds(), new Set(), {}).some(g => g.thread === 'qa-urgent'); });
          assert.equal(entry.archivedInSent, false, 'nor in Sent');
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
