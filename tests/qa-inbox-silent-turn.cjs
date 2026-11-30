'use strict';
// wizard-ux issue 2203 in a real browser (James, 30 Nov 2026: "I had already replied to it and it moved out of the
// inbox. And so it should only come back into my inbox once there is something that needs me to handle"). Smart inbox
// on (wizard/smart-inbox), disposable synthetic transport only (no write reaches a box). Today's Daily (the Daily
// channel's today, Hermes-pinned): he answered with a thanks, read the answer, and it is in Sent. A helper receipt then
// ends [SILENT]: the box keeps it out of latest_message (the preview and its time stay on the readable answer) but
// last_assistant_at moves 47 minutes on. The Daily must stay in Sent (main: back in Inbox). Then a readable post lands
// and it is in Inbox again. Phone 412x915 and Classic desktop 1440x960.
// Run: QA_PLAYWRIGHT=<playwright> node tests/qa-inbox-silent-turn.cjs   (QA_EXPECT=broken with QA_WEB=<main>/web)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://inbox-silent-turn-2203.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'inbox-silent-turn-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic').split(','), BROKEN = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const TODAY = new Date(now).toISOString().slice(0, 10), DAILY = 'wizard_1795993204041_91dcb5450388';
const SEND = now - 60 * M; // his thanks; the readable answer a minute later
const CHANNELS = [{ id: 'daily', agent: 'hermes', name: 'Daily', order: -2, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 0, kind: 'daily' }];
let THREADS;
const fresh = () => ({
  [DAILY]: { title: 'Daily · Mon 30 Nov', channel: 'daily', hermesPin: true, lastAssistantAt: SEND + M, attention: { state: 'done', ask: 'Moved all three to Thursday.' },
    msgs: [['assistant', 'Three meetings clash on Tuesday. Move them to Thursday?', SEND - 30 * M], ['user', 'Perfect, thanks 👍', SEND], ['assistant', 'Moved all three to Thursday.', SEND + M]] },
  'qa-needs': { title: 'Dentist slot', attention: { state: 'needs_you', ask: 'Tuesday 10:00 or Thursday 16:00?' }, lastAssistantAt: now - 50 * M,
    msgs: [['user', 'Find a dentist slot this week', now - 55 * M], ['assistant', 'Two slots are free. Tuesday 10:00 or Thursday 16:00?', now - 50 * M]] },
});
// The Agent Service's list row: latest_message is the newest visible message (never a [SILENT] reply);
// last_assistant_at is the newest reply of any kind.
const raw = (sid, s) => { const last = s.msgs.at(-1); return { id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(last[2]), last_active: last[2] / 1000,
  message_count: s.msgs.length + (s.hidden || 0), preview: last[1], latest_message: { role: last[0], content: last[1], timestamp: last[2] / 1000 }, last_assistant_at: iso(s.lastAssistantAt),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.hermesPin ? { pinned: true } : {}) }; };
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.msgs.at(-1)[2]), assistantActivityAt: iso(s.msgs.at(-1)[2]), seenAt: s.msgs.at(-1)[2] + 30e3 }])) } });
const SENT = () => ({ rows: [{ id: 'sent_' + 'd'.repeat(24), at: SEND, source: 'reply', text: 'Perfect, thanks 👍', route: 'thread', decided_by: 'owner_words', rules_matched: ['statement'], wants_reply: false, state: 'done', thread_id: DAILY, tags: [] }], next: null, check: null });
const report = { origin, web, broken: BROKEN, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = shell;
      const entry = { stem, errors: [], refused: [] }; report.cases.push(entry);
      THREADS = fresh();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { 'wizard/smart-inbox': true } }) })) localStorage.setItem(k, v);
        }, { shell });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/attention-votes') return r.fulfill({ json: { votes: [] } });
          if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - 864e5), channels: CHANNELS } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/v1/channels/daily/days') return r.fulfill({ json: { today: DAILY, days: [{ day: TODAY, sessionId: DAILY, title: THREADS[DAILY].title, opener: 'signal sweep', count: 3, lastAt: iso(THREADS[DAILY].lastAssistantAt) }], next: null } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '' }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, at]) => ({ role, content, timestamp: at / 1000 })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        await page.waitForFunction(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/smart-inbox'), null, { timeout: 15000 });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        await page.locator('.ch-list [data-chopen="qa-needs"]').filter({ visible: true }).first().waitFor({ timeout: 20000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1500);
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        // Where the Daily is, as the shell decides it and as a person sees it (a visible Inbox row).
        const where = () => page.evaluate(id => ({ inboxIds: [...(window.WizCore.inboxIds?.() || [])].sort(), row: [...document.querySelectorAll(`.ch-list [data-chopen="${id}"]`)].some(n => n.getClientRects().length && !n.closest('.ch-st, .ch-sr, .ch-sent')),
          count: window.WizCore.activityReady?.() }), DAILY);
        const reload = async () => { await page.evaluate(() => { window.WizLive?.refresh?.(); window.WizLive?.sentLog?.fresh?.(); window.WizLive?.sentLog?.read?.(); }); await nap(2500); };
        entry.answered = await where(); await shot('1-answered');
        // A helper receipt 47 minutes after his send ends [SILENT]: hidden from the preview, last_assistant_at moves.
        THREADS[DAILY].lastAssistantAt = SEND + 47 * M; THREADS[DAILY].hidden = 2;
        await reload(); entry.silent = await where(); await shot('2-after-silent-turn');
        // A readable post that is news to him lands later: Inbox.
        THREADS[DAILY].msgs.push(['assistant', 'Your 3pm moved to 4pm: the room was double-booked.', now - 2 * M]); THREADS[DAILY].lastAssistantAt = now - 2 * M; THREADS[DAILY].attention = { state: 'fyi', ask: 'Your 3pm moved to 4pm.' };
        await reload(); entry.readable = await where(); await shot('3-after-readable-post');
        assert.equal(entry.answered.inboxIds.includes(DAILY), false, 'answered with a thanks and read: not Inbox ' + JSON.stringify(entry.answered));
        if (BROKEN) assert.equal(entry.silent.inboxIds.includes(DAILY), true, 'baseline: the [SILENT] turn brings it back');
        else {
          assert.equal(entry.silent.inboxIds.includes(DAILY), false, 'a [SILENT] turn leaves it out of Inbox ' + JSON.stringify(entry.silent));
          assert.equal(entry.silent.row, false, 'no Inbox row');
          assert.equal(entry.silent.count, entry.answered.count, 'the Inbox count does not move');
          assert.equal(entry.readable.inboxIds.includes(DAILY), true, 'a readable post brings it back ' + JSON.stringify(entry.readable));
        }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.deepEqual(entry.refused.filter(x => x.reason === 'unexpected-write'), [], 'no unexpected writes');
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pg = context.pages()[0]; if (pg) await pg.screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ broken: BROKEN, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]),
    places: report.cases.map(c => ({ stem: c.stem, answered: c.answered?.inboxIds, silent: c.silent?.inboxIds, readable: c.readable?.inboxIds, counts: [c.answered?.count, c.silent?.count, c.readable?.count] })) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
