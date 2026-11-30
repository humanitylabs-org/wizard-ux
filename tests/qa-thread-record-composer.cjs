'use strict';
// wizard-os issue 1114 in a real browser: on the phone, recording a voice reply from an open chat's own mic puts the
// recording buttons (Cancel, Pause, Screenshot, Attach) on top of the chat's message box. Phone 412x915, disposable
// synthetic box (fixture from tests/qa-thread-no-bar.cjs), a fake microphone. With the bottom bar hidden in the open chat
// (switch wizard/thread-no-bar, QA_SWITCH=on, the default) and with the bar (QA_SWITCH=off); phone = browser shell,
// phone-doc = the Android app's document-scrolled thread (`WizardOS-DocScroll`). While recording no voice button may
// overlap the message box or its buttons, also paused and with a held command on the paused reply; Cancel ends the take
// and the composer is whole again.
// wizard-ux issue 2175 (the chat's mic stops early on the Android app): the chat's mic, which turns into the send
// arrow, moves no more than 4 px over the first 600 ms after the tap (with the bar hidden the whole message box jumped up
// by the bar's height); a second tap right after the start doesn't send; then, through a stand-in for the Android
// recorder bridge (WizardOSDevice, same method names and JSON shapes), a native `stopped` event for the live take
// (Android took the mic away) leaves it paused and kept with a message, the send arrow sends it, and its voice file
// name carries how the take ended (via) and how long it ran.
// QA_EXPECT=broken (with QA_WEB=<main>/web) checks the baseline still shows the overlap.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://rec-compose-1114.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'thread-record-composer-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off', BROKEN = process.env.QA_EXPECT === 'broken';
const SHELLS = (process.env.QA_SHELLS || 'phone,phone-doc').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(','), ROWS = true; // Inbox rows are on for everyone (wizard-ux issue 1779)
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
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell.startsWith('phone'), doc = shell === 'phone-doc', stem = `${SWITCH ? 'on' : 'off'}-${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = boxFresh();
      const context = await browser.newContext({ permissions: ['microphone'], viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' + (doc ? ' WizardOS-DocScroll' : '') } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(SWITCH ? { 'wizard/thread-no-bar': true } : {}), ...Object.fromEntries((process.env.QA_ALSO || '').split(',').filter(Boolean).map(k => [k, true])) }; // QA_ALSO: other switches on beside it (e.g. wizard/top-tabs)
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell: phone ? 'phone' : shell, skin, mix });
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
            if (method === 'POST' && p === '/wizard/files/upload') { const name = q.headers()['x-wizard-filename'] || ''; entry.uploads = (entry.uploads || []).concat(name); return r.fulfill({ json: { file: { id: 'file-qa-' + entry.uploads.length, filename: name, mime: q.headers()['x-wizard-mime'] || '', bytes: (q.postDataBuffer() || []).length } } }); }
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
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else if (shell !== 'aiapps') await page.evaluate(() => __wux.openChatsList());
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 });
        await nap(900);
        await vis('.ch-list [data-chopen="qa-new"]').click();
        await vis('.ch-thread .ch-compose').waitFor({ timeout: 8000 }); await nap(900);
        // What overlaps: every visible voice button against the message box and every control in it.
        const measure = () => page.evaluate(() => {
          const R = n => { const b = n.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }; };
          const seen = n => { if (!n.getClientRects().length) return false; const cs = getComputedStyle(n); return cs.visibility !== 'hidden' && +cs.opacity > 0.05 && cs.display !== 'none'; };
          const comp = [...document.querySelectorAll('.ch-thread .ch-compose')].find(seen);
          const parts = comp ? [comp, ...comp.querySelectorAll('button, textarea, input, [contenteditable]')].filter(seen).map(n => ({ n: n.className || n.tagName, ...R(n) })) : [];
          const arcs = [...document.querySelectorAll('#voice .arc')].filter(seen).filter(n => getComputedStyle(n).pointerEvents !== 'none').map(n => ({ n: n.id, ...R(n) }));
          const hit = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
          const over = []; for (const a of arcs) for (const p of parts) if (hit(a, p)) over.push(a.n + '×' + p.n);
          return { voice: document.getElementById('device').dataset.voice || '', on: document.getElementById('voice').classList.contains('on'), compose: parts[0] || null, arcs, over, cls: document.getElementById('device').className };
        });
        entry.before = await measure(); await shot('1-thread');
        // Where the chat's mic / send arrow is on every frame from just before the tap to 900 ms after (issue 2175).
        const watchMic = () => page.evaluate(() => { window.__qaMic = []; const t0 = performance.now(); const f = () => { const n = [...document.querySelectorAll('.ch-thread .ch-compose [data-chmic]')].find(x => x.getClientRects().length), b = n?.getBoundingClientRect(); if (b) window.__qaMic.push({ t: Math.round(performance.now() - t0), x: Math.round(b.left), y: Math.round(b.top), v: document.getElementById('device').dataset.voice }); if (performance.now() - t0 < 900) requestAnimationFrame(f); }; f(); });
        const micMoved = async () => { const s = await page.evaluate(() => window.__qaMic); return { frames: s.length, last: s.at(-1)?.t || 0, recordingFrames: s.filter(p => p.v === 'listen').length, moved: Math.max(...s.map(p => Math.max(Math.abs(p.x - s[0].x), Math.abs(p.y - s[0].y)))) }; };
        const mb = await vis('.ch-thread .ch-compose [data-chmic]').boundingBox(), mx = mb.x + mb.width / 2, my = mb.y + mb.height / 2;
        await watchMic();
        await page.mouse.click(mx, my);
        if (!BROKEN) { await nap(150); await page.mouse.click(mx, my); } // a ghost second tap on the same spot right after the start
        await page.waitForFunction(() => document.getElementById('voice').classList.contains('on'), null, { timeout: 8000 }); await nap(900);
        entry.micMove = await micMoved();
        entry.recording = await measure(); await shot('2-recording');
        if (!BROKEN) {
          // Every painted frame counts (a loaded test machine may paint only a few): some must show the take recording.
          assert.ok(entry.micMove.recordingFrames >= 1 && entry.micMove.last >= 600, 'the send arrow was watched for 600 ms while recording ' + JSON.stringify(entry.micMove));
          assert.ok(entry.micMove.moved <= 4, 'the chat mic / send arrow stays under the thumb (moved ' + entry.micMove.moved + ' px over 900 ms) ' + JSON.stringify(entry.micMove));
          assert.equal(entry.recording.voice, 'listen', 'a second tap right after the start does not send the take ' + JSON.stringify(entry.recording.voice));
        }
        if (BROKEN) {
          assert.ok(entry.recording.over.length, 'baseline: the voice buttons overlap the message box ' + JSON.stringify(entry.recording));
        } else {
          assert.equal(entry.recording.arcs.length >= 2, true, 'recording: the voice buttons show ' + JSON.stringify(entry.recording));
          assert.deepEqual(entry.recording.over, [], 'recording: no voice button sits on the message box or its buttons ' + JSON.stringify(entry.recording));
          for (const a of entry.recording.arcs) assert.ok(a.t >= 0 && a.b <= 915 && a.l >= 0 && a.r <= 412, 'recording: ' + a.n + ' stays on screen ' + JSON.stringify(a));
        }
        // Paused, then a held orb starts a command on top of the paused reply (app-orbswipe.js): still nothing on the box.
        if (!BROKEN) {
          await page.locator('#arcPause').click(); await page.waitForFunction(() => document.getElementById('device').dataset.voice === 'paused', null, { timeout: 5000 }); await nap(700);
          entry.paused = await measure(); await shot('2b-paused');
          assert.deepEqual(entry.paused.over, [], 'paused: no voice button on the message box ' + JSON.stringify(entry.paused));
          const o = await page.locator('#orb').boundingBox(); await page.mouse.move(o.x + o.width / 2, o.y + o.height / 2); await page.mouse.down();
          try {
            await page.waitForFunction(() => document.getElementById('device').dataset.voice === 'command', null, { timeout: 4000 }); await nap(700);
            entry.command = await measure(); await shot('2c-command');
          } finally { await page.mouse.up(); }
          assert.deepEqual(entry.command.over, [], 'held command on a paused reply: no voice button on the message box ' + JSON.stringify(entry.command));
          assert.ok(entry.command.compose && entry.command.compose.b <= entry.paused.compose.b + 1, 'held command: the message box stays above the bar ' + JSON.stringify([entry.paused.compose, entry.command.compose]));
          await page.waitForFunction(() => document.getElementById('device').dataset.voice !== 'command', null, { timeout: 8000 }).catch(() => {}); await nap(900);
          if (!(await page.locator('#arcCancel').isVisible())) { entry.afterCommand = await measure(); }
        }
        // Cancel ends the take; the normal message box is back and no voice button remains.
        if (await page.locator('#arcCancel').isVisible()) await page.locator('#arcCancel').click(); await nap(1200);
        entry.after = await measure(); await shot('3-cancelled');
        assert.ok(!entry.after.on && entry.after.arcs.length === 0, 'after Cancel no voice button remains ' + JSON.stringify(entry.after));
        assert.ok(entry.after.compose && Math.abs(entry.after.compose.b - entry.before.compose.b) <= 2, 'after Cancel the message box is where it was ' + JSON.stringify([entry.before.compose, entry.after.compose]));
        // The Android app records in its own recorder: a stand-in bridge, then Android ends the live take (mic lost).
        if (!BROKEN && phone) {
          await page.evaluate(() => {
            const S = window.__qaDev = { takes: {}, active: null, calls: [] }, bytes = n => Array.from({ length: n }, (_, i) => (i * 7) & 255);
            const b64 = a => btoa(String.fromCharCode(...a)), chunk = (arr, off) => { if (!arr) return 'null'; const end = Math.min(off + 3000, arr.length); return JSON.stringify({ b64: b64(arr.slice(off, end)), next: end >= arr.length ? -1 : end, size: arr.length }); };
            const meta = t => ({ id: t.id, kind: t.kind, state: t.state, ms: t.ms, via: t.via, bytes: t.data.length, mime: 'audio/aac' });
            window.WizardOSDevice = {
              version: () => 1, recLevel: () => 35, recPause(on) { S.calls.push('recPause:' + on); },
              recStart(kind) { S.calls.push('recStart'); const id = 'rec-qa-' + Date.now(); S.takes[id] = { id, kind, state: 'recording', startedAt: Date.now(), data: bytes(9000) }; S.active = id; return id; },
              recActive() { return S.active ? JSON.stringify({ id: S.active, kind: S.takes[S.active].kind, ms: Date.now() - S.takes[S.active].startedAt, paused: false, source: 'qa' }) : 'null'; },
              recStop(id) { S.calls.push('recStop'); const t = S.takes[id]; if (!t) return 'null'; if (S.active === id) { Object.assign(t, { state: 'stopped', via: 'app', ms: Date.now() - t.startedAt }); S.active = null; } t.claimed = true; return JSON.stringify(meta(t)); },
              recCancel(id) { S.calls.push('recCancel'); if (S.active === id) { delete S.takes[id]; S.active = null; } },
              recClaim(id) { const t = S.takes[id]; if (!t) return 'null'; t.claimed = true; return JSON.stringify(meta(t)); },
              recRead(id, off) { return chunk(S.takes[id]?.data, off); },
              recDone(id) { S.calls.push('recDone'); delete S.takes[id]; },
              recPending() { return JSON.stringify(Object.values(S.takes).filter(t => t.id !== S.active && !t.claimed).map(meta)); },
              // Android's RecorderService: the MediaRecorder failed (mic taken away) → finishTake("stopped", "mic-lost").
              qaMicLost() { const id = S.active, t = S.takes[id]; Object.assign(t, { state: 'stopped', via: 'mic-lost', ms: Date.now() - t.startedAt }); S.active = null; window.WosDevice.event('rec', { type: 'stopped', id }); return id; },
            };
          });
          await vis('.ch-thread .ch-compose [data-chmic]').click();
          await page.waitForFunction(() => document.getElementById('device').dataset.voice === 'listen' && window.__wos.V.native, null, { timeout: 8000 }); await nap(2500);
          entry.nativeTake = await page.evaluate(() => window.WizardOSDevice.qaMicLost()); await nap(700);
          entry.lost = { ...(await measure()), text: await page.locator('#txRouteText').textContent(), toast: await page.locator('#toast').textContent() };
          await shot('4-mic-lost');
          assert.equal(entry.lost.voice, 'paused', 'Android took the mic: the take stays paused, not idle ' + JSON.stringify(entry.lost));
          assert.ok(entry.lost.on && entry.lost.arcs.length >= 2, 'Android took the mic: the voice buttons stay ' + JSON.stringify(entry.lost));
          assert.match(entry.lost.text + ' ' + entry.lost.toast, /Mic interrupted · .*kept/, 'Android took the mic: a visible message says it was kept ' + JSON.stringify(entry.lost));
          // Resume can't reopen Android's closed file: it says so and stays paused.
          await page.locator('#arcPause').click(); await nap(500);
          assert.equal(await page.evaluate(() => document.getElementById('device').dataset.voice), 'paused', 'Resume on a take Android closed stays paused');
          // The chat's send arrow sends it to this thread; the voice file's name says how the take ended.
          await vis('.ch-thread .ch-compose [data-chmic]').click();
          await page.waitForFunction(() => document.getElementById('device').dataset.voice !== 'paused', null, { timeout: 8000 });
          await page.waitForFunction(id => [...(window.WosOutbox?._items?.values() || [])].some(it => it.nativeId === id || it.nativeIds?.includes(id)), entry.nativeTake, { timeout: 8000 });
          entry.sentItem = await page.evaluate(id => { const it = [...window.WosOutbox._items.values()].find(x => x.nativeId === id || x.nativeIds?.includes(id)); return { kind: it.kind, sessionId: it.sessionId, nativeVia: it.nativeVia, nativeMs: it.nativeMs, state: it.state }; }, entry.nativeTake);
          for (let i = 0; i < 80 && !(entry.uploads || []).some(n => /\.aac$/.test(n)); i++) await nap(250);
          entry.calls = await page.evaluate(() => window.__qaDev.calls);
          assert.equal(entry.sentItem.kind, 'reply', 'the kept take is sent as a reply ' + JSON.stringify(entry.sentItem));
          assert.equal(entry.sentItem.sessionId, 'qa-new', 'the kept take goes to the thread it was recorded in ' + JSON.stringify(entry.sentItem));
          assert.equal(entry.sentItem.nativeVia, 'mic-lost', 'the outbox keeps how the take ended ' + JSON.stringify(entry.sentItem));
          assert.ok(entry.sentItem.nativeMs >= 2000, 'the outbox keeps how long it ran ' + JSON.stringify(entry.sentItem));
          assert.ok((entry.uploads || []).some(n => /^wizard-voice-.*Z-mic-lost-\d+ms\.aac$/.test(n)), 'the voice upload carries via and ms in its name ' + JSON.stringify(entry.uploads));
        }
        entry.pass = true;
      } catch (e) { entry.fail = String(e.stack || e); console.error(stem, e); process.exitCode = 1; } finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1)); console.log(JSON.stringify(report.cases.map(c => ({ stem: c.stem, pass: !!c.pass, errors: c.errors, micMove: c.micMove, lost: c.lost && { voice: c.lost.voice, text: c.lost.text }, sent: c.sentItem, uploads: c.uploads, over: c.recording?.over, compose: c.recording?.compose, arcs: c.recording?.arcs, fail: c.fail && c.fail.split('\n')[0].slice(0, 300) })), null, 1)); }
})().catch(e => { console.error(e); process.exit(1); });
