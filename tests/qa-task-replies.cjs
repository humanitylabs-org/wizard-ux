'use strict';
// Reply to one linked task inside its chat (humanitylabs-org/wizard-ux#3378).
// Real Chromium, disposable synthetic box only: phone 412x915, desktop 1440x900 (task beside the chat) and a narrow split
// (desktop 900x800: the task in front of the chat). QA_SHELLS=phone,desktop,narrow.
// QA_STAGE=baseline is an older Tasks (no links read, 404): no links and no task view, the chat as it always was.
// QA_TASKS=<url of a running Tasks app> reads the links from the real app instead of the fixture's own copy.
// The walk is the issue's own: "Keep 2, but name the call." for the welcome line, over to the setup check and back; the
// first words come back whole and only there; sent once; × returns to the general chat with its own words.
// QA_SKIN=<look> and QA_TEXT=larger walk it in another Look or at the larger text size.
// The ways back are walked in a chat whose two tasks belong to different replies, screens apart (QA_PART=ways: only those).
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://task-replies-3378.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(require('node:os').tmpdir(), 'task-replies-3378');
const SHELLS = (process.env.QA_SHELLS || 'phone,desktop,narrow').split(',').filter(Boolean), OLD = process.env.QA_STAGE === 'baseline', LIVE_TASKS = process.env.QA_TASKS || '';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const SID = 'qa-mac', WELCOME = '11111111-1111-4111-8111-111111111111', SETUP = '22222222-2222-4222-8222-222222222222';
const T0 = now - 120 * M; // the chat's first message
const WORDS = 'Keep 2, but name the call.', SAID = 'And make it one line shorter';
const AGENTS = [{ id: 'hermes', label: 'Nebula', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const chat = () => [
  ...Array.from({ length: 9 }, (_, i) => [['user', `Question ${i + 1} about the Mac setup`, i * 120], ['assistant', `Answer ${i + 1}. ${'It fits on every screen we tried so far. '.repeat(5)}`, i * 120 + 30]]).flat(),
  ['user', 'Give me three things I could ask on day one. And check that the setup button still fits when the text is bigger.', 6000],
  ['assistant', 'I’d use the second line. It gives someone a reason to try Wizard after their next call.', 6060],
];
const links = () => [
  { id: WELCOME, title: 'Choose the welcome line', completed: false, folder: '⚡ WizardOS', status: 'ready_for_review', replies: [{ reply: 'm20', at: iso(T0 + 6050e3) }],
    work: { now: { status: 'ready_for_review', text: 'Which line should go above the setup button?', items: ['Find my flight confirmation.', 'What did I promise on that call?', 'Catch me up on yesterday’s email.'], at: iso(T0 + 6050e3) }, earlier: ['Read the setup screen', 'Wrote six lines'] } },
  { id: SETUP, title: 'Check the setup screen', completed: false, folder: '⚡ WizardOS', status: 'working', replies: [{ reply: 'm20', at: iso(T0 + 6055e3) }],
    work: { now: { status: 'working', text: 'Trying the button at 150% text', at: iso(T0 + 6055e3) }, earlier: [] } },
];
// Two tasks, each from a reply of its own: the 5th answer and the 13th of 18.
const FAR = 'qa-far', FARA = '33333333-3333-4333-8333-333333333333', FARB = '44444444-4444-4444-8444-444444444444';
const farChat = () => Array.from({ length: 18 }, (_, i) => [['user', `Far question ${i + 1}`, i * 120], ['assistant', `Far answer ${i + 1}. ${'It fits on every screen we tried so far. '.repeat(9)}`, i * 120 + 30]]).flat();
const farLinks = () => [[FARA, 'Name the first call', 5], [FARB, 'Test the bigger text', 13]].map(([id, title, n]) => ({ id, title, completed: false, folder: '', status: id === FARB ? 'working' : 'ready_for_review', replies: [{ reply: 'm' + n * 2, at: iso(T0 + ((n - 1) * 120 + 30) * 1e3) }], work: { now: { status: 'ready_for_review', text: 'Is ' + title + ' right?', at: iso(now) }, earlier: ['One', 'Two'] } }));
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }), report = [];
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', entry = { shell, errors: [], refused: [], runs: [], steers: 0, writes: [], linkReads: 0 }, st = { far: farLinks(), tasks: links(), mode: 'ok', msgs: chat(), status: 'completed' };
      const stem = `${shell}${OLD ? '-baseline' : ''}`;
      const raw = () => ({ id: SID, title: 'Mac onboarding', runtime: 'direct', status: st.status, ...(st.status === 'running' ? { runId: 'run-live', run_id: 'run-live' } : {}), message_count: st.msgs.length, messageCount: st.msgs.length, lastUserAt: iso(T0 + 6000e3), last_active: (st.at || now - 5 * M) / 1000, last_assistant_at: iso(st.at || now - 5 * M), updated_at: iso(st.at || now - 5 * M), updatedAt: iso(st.at || now - 5 * M), createdAt: iso(T0), model: 'synthetic-main', provider: 'openai-codex', preview: 'I’d use the second line.' });
      const other = { ...raw(), id: 'qa-plain', title: 'Garden plan', status: 'completed', runId: undefined, run_id: undefined }, far = { ...other, id: FAR, title: 'Long setup' };
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : shell === 'narrow' ? { width: 900, height: 800 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', permissions: ['microphone'],
        ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }), 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula', 'wos.after-actions.v1': 'stay' })) localStorage.setItem(k, v);
        }, { shell: phone ? 'phone' : 'desktop' });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url() }); return r.abort(); }
          if (p === '/tasks/api/tasks/links') {
            entry.linkReads++;
            if (OLD) return r.fulfill({ status: 404, json: { error: 'Not found.' } });
            if (st.mode === 'gone') return r.fulfill({ status: 403, json: { error: 'no' } });
            if (st.mode === 'down') return r.abort('internetdisconnected');
            if (LIVE_TASKS) { const a = await fetch(LIVE_TASKS + '/api/tasks/links' + u.search); return r.fulfill({ status: a.status, json: await a.json() }); }
            return r.fulfill({ json: { tasks: u.searchParams.get('chat') === SID ? st.tasks : u.searchParams.get('chat') === FAR ? st.far : [] } });
          }
          if (method === 'POST' && /\/runs\/[^/]+\/steer$/.test(p)) { entry.steers++; return r.fulfill({ json: { accepted: true } }); }
          if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
            const b = q.postDataJSON() || {}; entry.runs.push({ session: b.session_id, input: String(b.input || ''), files: b.wizard_file_ids || [] });
            st.msgs.push(['user', String(b.input || ''), (Date.now() - T0) / 1000]);
            return r.fulfill({ status: 202, json: { run_id: 'run-' + entry.runs.length, status: 'queued', user_message_id: 'm' + st.msgs.length } });
          }
          if (method === 'POST' && /\/(transcribe|transcriptions|stt)\b/.test(p)) return r.fulfill({ json: { text: SAID, transcript: SAID } });
          if (p.includes('/v1/runs')) return r.fulfill({ json: { run_id: p.split('/').pop(), session_id: SID, status: st.status === 'running' ? 'running' : 'completed' } });
          if (!['GET', 'HEAD'].includes(method)) {
            let b = null; try { b = q.postDataJSON(); } catch (_) {}
            entry.writes.push({ method, path: p });
            if (p === '/wizard/files/upload') return r.fulfill({ json: { file: { id: 'qa-up-' + entry.writes.length, filename: 'button.png', mime: 'image/png', bytes: 10 } } });
            return r.fulfill({ json: { ok: true, ...(b && typeof b === 'object' ? b : {}) } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: { voice: true }, endpoints: { apps: '/wizard/v1/apps', transcribe: '/wizard/voice/transcribe' } } });
          if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'tasks', name: 'Tasks', type: 'service', source: 'apps.json', url: '/tasks/', provides: ['task-list'] }] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (abs.startsWith(path.resolve(web) + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
          if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now), channels: [], tags: true, autoTags: true } });
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [raw(), other, far], has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) return r.fulfill({ json: m[2] ? { messages: (m[1] === SID ? st.msgs : m[1] === FAR ? farChat() : [['user', 'Plan the garden', 0], ['assistant', 'Tomatoes by the wall.', 30]]).map(([role, content, dt], i) => ({ id: 'm' + (i + 1), role, content, timestamp: T0 / 1000 + dt })) } : { session: m[1] === SID ? raw() : m[1] === FAR ? far : other } });
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && !window.WosWelcome?.active);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' }); await nap(900);
        if (process.env.QA_SKIN) await page.evaluate(s => window.WosSkin.set(s), process.env.QA_SKIN); if (process.env.QA_TEXT) await page.evaluate(s => window.WosSkin.setTextSize(s), process.env.QA_TEXT); await nap(400);
        const shot = async n => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${n}.png`) }); };
        const seen = s => page.locator(s).filter({ visible: true });
        const tap = async s => { const n = seen(s).first(); await n.waitFor(); if (phone) await n.tap(); else await n.click(); await nap(400); };
        const openList = async () => { if (phone) { if (await seen('.ch-head [data-chback]').count()) await tap('.ch-head [data-chback]'); else if (await seen('.sec-tile[data-sec="chats"]').count()) await tap('.sec-tile[data-sec="chats"]'); } else await page.evaluate(() => window.__wux?.openChatsList?.()); await nap(700); };
        const openThread = async id => { await openList(); await tap(`.ch-list [data-chopen="${id}"]`); await seen('.ch-thread .ch-msgs .bub').first().waitFor(); await nap(900); };
        await openThread(SID);
        await shot('1-chat');
        if (OLD) {
          assert.equal(await page.locator('.ch-tasklinks, .ch-tlp').count(), 0, 'an older Tasks: no task link and no task view');
          entry.ok = true; report.push(entry); continue;
        }
        const box = () => page.evaluate(() => { const f = [...document.querySelectorAll('.ch-thread .ch-compose')].find(n => n.getClientRects().length); return { words: f.querySelector('textarea').value, to: f.querySelector('.ch-reply-task b')?.textContent || '', hint: f.querySelector('textarea').placeholder, files: f.querySelectorAll('.ch-tray > *').length, boxes: [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).length }; });
        const view = () => page.evaluate(() => { const p = [...document.querySelectorAll('.ch-tlp')].find(n => n.getClientRects().length); if (!p) return null; const r = p.getBoundingClientRect(), t = p.closest('.ch-thread').getBoundingClientRect(), f = p.closest('.ch-thread').querySelector('.ch-compose').getBoundingClientRect(); return { words: p.innerText.replace(/\s+/g, ' ').trim(), beside: p.closest('.ch-thread').classList.contains('ch-tl-beside'), left: r.left - t.left, bottom: r.bottom, boxTop: f.top, wide: p.scrollWidth - p.clientWidth }; });
        const place = () => page.evaluate(() => { const n = [...document.querySelectorAll('.ch-tasklinks')].at(-1); return n ? Math.round(n.getBoundingClientRect().top) : null; });
        const linksOf = () => page.evaluate(() => [...document.querySelectorAll('.ch-tasklinks')].filter(n => n.getClientRects().length).map(g => ({ next: g.nextElementSibling?.innerText.slice(0, 24) || '', rows: [...g.querySelectorAll('.ch-tl')].map(b => b.innerText.replace(/\s+/g, ' ').trim()) })));
        const type = async t => { await seen('.ch-compose textarea').first().fill(t); await nap(150); };
        const wait = async (fn, ok, what) => { let v; for (let i = 0; i < 80; i++) { v = await fn(); if (ok(v)) return v; await nap(150); } assert.fail(what + ' ' + JSON.stringify(v)); };
        const WTITLE = 'Choose the welcome line', STITLE = 'Check the setup screen';
        // Every way back, with the two tasks on different replies.
        if (!LIVE_TASKS) {
          // Where the top of the visible messages is, and where that task's link and its reply are against it.
          const spot = id => page.evaluate(id => { const b = [...document.querySelectorAll(`[data-tlopen="${id}"]`)].find(n => n.getClientRects().length); if (!b) return null; const T = b.closest('.ch-thread'), head = T.querySelector('.ch-head').getBoundingClientRect().bottom, low = T.querySelector('.ch-compose').getBoundingClientRect().top; const l = b.closest('.ch-tasklinks').getBoundingClientRect(), m = b.closest('.ch-tasklinks').nextElementSibling; return { link: Math.round(l.top - head), room: Math.round(low - head), reply: m.innerText.trim().slice(0, 13) }; }, id);
          const onReply = async (id, what) => { for (const ms of [500, 1500, 2500]) { await nap(ms); const at = await spot(id); assert.ok(at && at.link >= -2 && at.link < at.room / 3, `${what}: its reply is at the top of the messages, and stays there ${JSON.stringify(at)}`); } };
          const same = async (id, was, what) => { await nap(1200); const at = await spot(id); assert.ok(Math.abs(at.link - was.link) <= 24, `${what}: the reading place is kept (${was.link} -> ${at.link})`); };
          const scrollTo = async id => { await page.evaluate(id => document.querySelector(`[data-tlopen="${id}"]`).scrollIntoView({ block: 'center' }), id); await nap(900); };
          await openThread(FAR); await wait(() => page.locator('[data-tlopen]').count(), n => n === 2, 'both links');
          const apart = await page.evaluate(([a, b]) => Math.abs(document.querySelector(`[data-tlopen="${a}"]`).getBoundingClientRect().top - document.querySelector(`[data-tlopen="${b}"]`).getBoundingClientRect().top) / innerHeight, [FARA, FARB]); assert.ok(apart > 1.5, 'the two replies are screens apart ' + apart);
          for (const [from, to, step] of [[FARA, FARB, 1], [FARB, FARA, -1]]) {
            const title = x => farLinks().find(t => t.id === x).title;
            await scrollTo(from); const was = await spot(from);
            // Opened and shown: its own reply.
            await tap(`[data-tlopen="${from}"]`); assert.ok((await view()).words.includes(title(from))); await tap('[data-tlsource]'); assert.equal(!!(await view()), shell === 'desktop'); await onReply(from, 'Show the reply');
            // Over to the other task, whose reply is screens away.
            if (!(await view())) await tap(`[data-tlopen="${from}"]`); await tap(`[data-tlstep="${step}"]`); assert.ok((await view()).words.includes(title(to))); await tap('[data-tlsource]'); await onReply(to, 'Show the reply after previous or next'); if (step === 1) await shot('0-shown');
            if (await view()) await tap('[data-tlclose]');
            // Back to chat, Escape or the phone's Back, and ×: where he was reading.
            await scrollTo(from); const at = await spot(from); assert.ok(Math.abs(at.link - was.link) < 40);
            await tap(`[data-tlopen="${from}"]`); await tap(`[data-tlstep="${step}"]`); await tap('[data-tlclose]'); assert.equal(await view(), null); await same(from, at, 'Back to chat');
            await tap(`[data-tlopen="${from}"]`); if (phone) await page.goBack().catch(() => {}); else await page.keyboard.press('Escape'); await nap(500); assert.equal(await view(), null); await same(from, at, phone ? 'Back' : 'Escape');
            await tap(`[data-tlopen="${from}"]`); await tap('.ch-reply-task [data-chreplyx]'); assert.equal(await view(), null); assert.equal((await box()).to, ''); await same(from, at, '×');
            // The same task tapped again closes it beside the chat too.
            if (shell === 'desktop') { await tap(`[data-tlopen="${from}"]`); await tap(`[data-tlopen="${from}"]`); assert.equal(await view(), null); await same(from, at, 'its link again'); }
          }
          // Words kept for a task that is gone: their row leads back to them, and × back to the chat.
          await tap(`[data-tlopen="${FARA}"]`); await type('Kept words'); st.far = st.far.slice(1); await wait(box, b => b.to === 'This task is no longer available', 'gone'); await tap('.ch-reply-task [data-chreplyx]');
          await wait(() => page.locator('[data-tldraft]').count(), n => n === 1, 'the kept words have a row'); await page.evaluate(() => document.querySelector('[data-tldraft]').scrollIntoView({ block: 'center' })); await nap(900);
          await tap(`[data-tldraft="${FARA}"]`); assert.equal((await box()).words, 'Kept words'); await type(''); await tap('.ch-reply-task [data-chreplyx]'); assert.equal((await box()).to, ''); await wait(() => page.locator('[data-tldraft]').count(), n => !n, 'no words, no row');
          assert.equal(entry.runs.length, 0); assert.deepEqual(entry.errors, [], 'no page error');
          if (process.env.QA_PART === 'ways') { entry.ok = true; report.push(entry); continue; }
          await openThread(SID);
        }
        // The links, by name and status, right above their reply.
        const L = await wait(linksOf, l => l.length, 'the links'); assert.equal(L.length, 1); assert.match(L[0].next, /^I’d use the second line/);
        assert.deepEqual(L[0].rows, [WTITLE + ' Ready for review', STITLE + ' Working']);
        await type('A thought for the whole chat'); 
        // Reading a little above the end: not pinned to the newest message.
        await page.evaluate(() => { [...document.querySelectorAll('.ch-msgs')].find(n => n.getClientRects().length).scrollTop -= 160; }); await nap(500); const before = await place();
        // Open the first task.
        await tap(`[data-tlopen="${WELCOME}"]`); let v = await view(); await shot('2-task-open');
        assert.equal(v.beside, shell === 'desktop'); assert.ok(v.wide <= 0, 'nothing runs off the side'); if (!v.beside) assert.ok(v.bottom <= v.boxTop + 1, 'the view ends at the message box');
        for (const x of ['Task 1 of 2', 'Which line should go above the setup button?', 'What did I promise on that call?', '2 earlier steps']) assert.ok(v.words.includes(x), x);
        assert.ok(!v.words.includes('Wrote six lines'), 'earlier steps stay folded'); await tap('[data-tlsteps]'); assert.ok((await view()).words.includes('Wrote six lines')); await tap('[data-tlsteps]');
        assert.deepEqual(await box(), { words: '', to: WTITLE, hint: 'Reply to task', files: 0, boxes: 1 });
        await type(WORDS); await shot('3-typed'); const png = { name: 'button.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
        await page.locator('input[data-chfile]').first().evaluate(n => { n.click = () => {}; }); await tap('.ch-compose [data-chattach]'); await page.locator('input[data-chfile]').first().setInputFiles(png); await nap(900); await shot('3-first-draft');
        const files = (await box()).files; assert.equal(files, 1, 'the photo is in this task’s box');
        // Over to the second task: its own empty box; the first draft is only on the first.
        await tap('[data-tlstep="1"]'); v = await view(); assert.ok(v.words.includes('Task 2 of 2') && v.words.includes('Trying the button at 150% text')); assert.ok(await seen('[data-tlstep="1"]').isDisabled());
        assert.deepEqual(await box(), { words: '', to: STITLE, hint: 'Reply to task', files: 0, boxes: 1 }); await shot('4-second-task');
        await type('Also try 200%');
        await tap('[data-tlstep="-1"]'); assert.deepEqual(await box(), { words: WORDS, to: WTITLE, hint: 'Reply to task', files, boxes: 1 }, 'the first draft is whole');
        // Back to the chat: the same reading place, and the words still wait for that task.
        if (phone) { await page.goBack().catch(() => {}); await nap(600); } else if (shell === 'desktop') { await page.keyboard.press('Escape'); await nap(500); } else await tap('[data-tlclose]');
        assert.equal(await view(), null, 'Back (phone) or Back to chat closes the task, and the chat is still open');
        assert.equal((await box()).to, WTITLE); const after = await place(); assert.ok(Math.abs(after - before) <= 24, `reading place kept (${before} → ${after})`);
        // × is the general chat again: nothing sent, no draft lost.
        await tap('.ch-reply-task [data-chreplyx]'); assert.deepEqual({ ...(await box()), hint: '' }, { words: 'A thought for the whole chat', to: '', hint: '', files: 0, boxes: 1 }); assert.equal(entry.runs.length, 0); await shot('5-general');
        const rows = (await linksOf())[0].rows; assert.ok(rows[0].includes('Draft') && rows[1].includes('Draft'), 'each task says it has a draft');
        // A reload keeps every draft on its own task.
        await page.reload(); await page.waitForFunction(() => window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy); await nap(900);
        if (!(await seen('.ch-thread .ch-tasklinks').count())) await openThread(SID); await wait(linksOf, l => l.length, 'the links after a reload');
        assert.equal((await box()).words, 'A thought for the whole chat'); await tap(`[data-tlopen="${WELCOME}"]`); assert.equal((await box()).words, WORDS);
        // A pick under the newest reply answers the chat, never the task the box is on, whose words stay.
        const last = st.msgs.at(-1), plain = last[1]; last[1] += '\n\n[WIZARD_CHOICES_V1]{"choices":["Yes, please","Not now"]}[/WIZARD_CHOICES_V1]'; st.at = Date.now(); await page.evaluate(() => window.WizLive?.refresh?.());
        if (shell !== 'desktop') await tap('[data-tlclose]'); await page.reload(); await nap(1500); if (!(await seen('.ch-thread .ch-tasklinks').count())) await openThread(SID);
        await wait(() => seen('[data-chchoice]').count(), n => n, 'the picks'); if (!(await box()).to) { await tap(`[data-tlopen="${WELCOME}"]`); await tap('[data-tlclose]'); } assert.deepEqual([(await box()).to, (await box()).words], [WTITLE, WORDS]);
        await tap('[data-chchoice="Yes, please"]'); await wait(async () => entry.runs.length, n => n === 1, 'the pick is sent');
        assert.equal(entry.runs[0].input.trim(), 'Yes, please'); assert.equal(entry.runs[0].files.length, 0); assert.equal(await page.evaluate(k => window.WosChat.drafts.get(k).text, `task:${WELCOME}:${SID}`), WORDS);
        last[1] = plain; st.msgs.push(['assistant', 'I will check that too.', (Date.now() - T0) / 1000 + 1]); entry.runs.length = 0; await nap(600);
        if (!(await linksOf()).length) await openThread(SID); await tap(`[data-tlopen="${WELCOME}"]`); assert.equal((await box()).words, WORDS);
        // A voice take started on the task goes to that task: until it is sent the box stays there; the chat's own words stay.
        if (!LIVE_TASKS) {
          const mic = () => phone ? tap('.ch-compose [data-chmic]') : page.evaluate(() => { window.dispatchEvent(new CustomEvent('wizard:orb', { detail: { action: 'toggle' } })); }); // (the desktop app's orb)
          const voiceBox = async words => { await tap('.ch-compose textarea'); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Delete'); if (words) await page.keyboard.type(words); await nap(400); };
          await voiceBox(''); const tray = (await box()).files; assert.equal(tray, files);
          await mic(); await nap(1800); await tap('.ch-reply-task [data-chreplyx]'); assert.equal((await box()).to, WTITLE, 'the name stays while his voice is recorded'); await shot('5-voice');
          await mic(); await wait(async () => entry.runs.length, n => n === 1, 'the take is sent'); const said = entry.runs[0];
          assert.ok(said.input.includes(SAID) && said.input.includes('Task id: ' + WELCOME), said.input.slice(0, 400)); assert.equal(said.files.length >= files, true);
          assert.equal(await page.evaluate(k => window.WosChat.drafts.get(k).text, 'direct:' + SID), 'A thought for the whole chat');
          st.msgs.push(['assistant', 'One line shorter.', (Date.now() - T0) / 1000 + 1]); entry.runs.length = 0; entry.steers = 0; await nap(1200); if (!(await linksOf()).length) await openThread(SID); if ((await box()).to !== WTITLE || !(await view())) await tap(`[data-tlopen="${WELCOME}"]`);
          await voiceBox(WORDS); await tap('.ch-compose [data-chattach]'); await page.locator('input[data-chfile]').first().setInputFiles(png); await nap(900); assert.equal((await box()).files, files);
        }
        // Sent once, to this chat, about this task only, and not into the run that is working on the other one.
        st.status = 'running'; await nap(300); await page.evaluate(() => window.WizLive?.refresh?.()); await nap(1500);
        await tap('.ch-compose .ch-send'); await wait(async () => entry.runs.length, n => n === 1, 'one send'); await nap(1500);
        assert.equal(entry.runs.length, 1); assert.equal(entry.steers, 0, 'the working run is not steered'); const sent = entry.runs[0];
        assert.equal(sent.session, SID); assert.ok(sent.input.startsWith(WORDS)); assert.ok(sent.input.includes('Task id: ' + WELCOME) && sent.input.includes('Title: ' + WTITLE) && !sent.input.includes(SETUP)); assert.equal(sent.files.length, files);
        st.msgs.push(['assistant', 'Naming the call in line 2.', (Date.now() - T0) / 1000 + 1]); st.status = 'completed'; st.at = Date.now() + 2000; await page.evaluate(() => window.WizLive?.refresh?.()); await nap(1500);
        // Only its result changes.
        if (!(await linksOf()).length) await openThread(SID); if (!(await view())) await tap(`[data-tlopen="${WELCOME}"]`);
        assert.ok((await view()).words.includes('You ' + WORDS), 'his message shows in the task’s own view'); await shot('6-sent');
        if (!LIVE_TASKS) {
          Object.assign(st.tasks[0], { status: 'working' }); st.tasks[0].work = { now: { status: 'working', text: 'Naming the call in line 2', at: iso(Date.now()) }, earlier: ['Read the setup screen', 'Wrote six lines'] };
          await tap('[data-tlclose]');
          const r2 = await wait(linksOf, l => l[0]?.rows[0]?.includes('Working'), 'the first task updates by itself'); assert.ok(r2[0].rows[1].includes('Working') && r2[0].rows[1].includes('Draft'), 'the other task and its draft are as they were'); await shot('6-updated');
          // Gone: nothing of it stays, and nothing is sent anywhere.
          if (!(await view())) await tap(`[data-tlopen="${SETUP}"]`); else if (!(await view()).words.includes(STITLE)) await tap('[data-tlstep="1"]');
          assert.equal((await box()).words, 'Also try 200%'); st.all = st.tasks; st.tasks = st.tasks.slice(0, 1);
          await wait(box, b => b.to === 'This task is no longer available', 'the task is gone'); assert.ok(!(await page.evaluate(() => document.body.innerText)).includes(STITLE)); await shot('7-gone');
          await tap('.ch-compose .ch-send'); await nap(800); assert.equal(entry.runs.length, 1, 'never sent elsewhere'); assert.equal((await box()).words, 'Also try 200%');
          await tap('.ch-reply-task [data-chreplyx]'); assert.equal((await box()).words, 'A thought for the whole chat');
          // The words kept for the gone task have a row of their own that leads back to them.
          await wait(linksOf, l => l.some(g => g.rows.some(r => /no longer available.*Draft/.test(r))), 'a way back to the kept words'); await shot('7-kept-words');
          await tap(`[data-tldraft="${SETUP}"]`); assert.equal((await box()).words, 'Also try 200%'); await tap('.ch-reply-task [data-chreplyx]'); assert.equal((await box()).words, 'A thought for the whole chat');
          // "Reply to task" in the Tasks app opens this chat with the box on that task.
          assert.equal(entry.runs.length, 1); st.mode = 'gone'; await wait(linksOf, l => !JSON.stringify(l).includes(WTITLE), 'no access: no links'); st.mode = 'ok';
          // Gone in the moment before Send, when this page can't know yet: kept in the chat as not sent, with Retry; never sent to the chat.
          const both = st.all; st.tasks = both; await wait(linksOf, l => l[0]?.rows.length === 2 && l[0].rows[1].includes(STITLE), 'both tasks again');
          if (!(await view())?.words.includes(STITLE)) await tap(`[data-tlopen="${SETUP}"]`); await tap('.ch-compose textarea'); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('One moment too late');
          st.tasks = both.slice(0, 1); await tap('.ch-compose .ch-send'); await wait(() => page.evaluate(() => window.WosOutbox.unsent().map(i => [i.state, i.error].join(' '))), l => /^failed .*no longer available/.test(l[0]), 'kept, not sent');
          assert.equal(entry.runs.length, 1); if (await view()) await tap('[data-tlclose]'); await wait(() => page.evaluate(() => document.body.innerText), t => t.includes('One moment too late') && /no longer available/.test(t) && !t.includes(STITLE), 'he sees it, and nothing of the task'); await shot('7-kept');
          st.tasks = both; await page.evaluate(() => window.WosOutbox.retry(window.WosOutbox.unsent()[0].id)); await wait(async () => entry.runs.length, n => n === 2, 'Retry sends it once the task is back'); assert.ok(entry.runs[1].input.includes('Task id: ' + SETUP));
        }
        // A chat with no linked task is as it was.
        await openThread('qa-plain'); assert.equal((await linksOf()).length, 0); assert.equal((await box()).to, ''); await shot('8-plain');
        assert.deepEqual(entry.errors, [], 'no page error'); entry.ok = true; report.push(entry);
      } catch (e) { entry.failed = e.message; report.push(entry); const pg = context.pages()[0]; if (pg) await pg.screenshot({ path: path.join(out, `${stem}-failed.png`) }).catch(() => {}); throw e; }
      finally { await context.close(); }
    }
  } finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1)); await browser.close(); }
  console.log(report.map(r => `${r.shell}: ok`).join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
