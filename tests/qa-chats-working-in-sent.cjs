'use strict';
// Working chats wait in Sent (wizard-ux issue 2123, switch wizard/working-in-sent), in a real browser. Disposable
// synthetic transport only. Phone 412x915, the Classic desktop Chats list and the AI apps desktop's Chats sidebar (the
// same shared list, 1440x960). Threads:
//   qa-run    he sent into it and it is working now (a Sent row, state running)
//   qa-watch  a run the agent started itself (no Sent row), working now
//   qa-mac    he asked, it answered (done)        qa-alert  a scheduled report he didn't start (done)
// QA_SWITCH=on (default): Inbox draws no Working section and holds qa-mac and qa-alert; Sent › Working lists qa-run and
// qa-watch with the spinner. Then both runs finish: both are back in Inbox, Sent › Working is gone (qa-run is in Sent ›
// Processed, as today with Smart inbox off). QA_SWITCH=off: today's Inbox › Working with qa-run and qa-watch on top.
// Screenshots: QA_OUT (phone-on-1-inbox.png is the After shot, phone-off-1-inbox.png the Before).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-working-in-sent-2123.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-working-in-sent-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,classic,aiapps').split(','), SW = (process.env.QA_SWITCH || 'on') === 'on';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const fyi = ask => ({ state: 'fyi', ask });
let THREADS, SENT;
const fresh = () => ({
  'qa-run': { title: 'Fix the phone build', at: now - 2 * M, status: 'running', msgs: [['user', 'Fix the phone build', 0]] },
  'qa-watch': { title: 'Price watch', at: now - 3 * M, status: 'running', msgs: [['assistant', 'Watching the price.', 0]] },
  'qa-mac': { title: 'Mac app', at: now - 8 * M, attention: fyi('The Mac app build is still running.'), msgs: [['user', 'is the mac app ready?', 0], ['assistant', 'The Mac app build is still running.', 30]] },
  'qa-alert': { title: 'Morning report', at: now - 20 * M, attention: fyi('Three meetings today, first at 9.'), msgs: [['assistant', 'Three meetings today, first at 9.', 0]] },
});
const sid = c => 'sent_' + c.repeat(24);
const freshSent = () => [
  { id: sid('a'), at: now - 2 * M, source: 'typed', text: 'Fix the phone build', route: 'agent', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: 'qa-run', record_id: null, state: 'running', wants_reply: true },
  { id: sid('c'), at: now - 8 * M, source: 'reply', text: 'is the mac app ready?', route: 'thread', decided_by: 'owner_words', rules_matched: ['short_question'], tags: [], urgent: false, thread_id: 'qa-mac', record_id: null, state: 'done', wants_reply: true, answer: 'The Mac app build is still running.' },
];
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0],
  ...(s.attention ? { wizard_attention: s.attention } : {}) });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).map(([id, s]) => [id, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.unseen ? 0 : now }])) } });
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) {
      const phone = shell === 'phone', stem = `${shell}-${SW ? 'on' : 'off'}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      THREADS = fresh(); SENT = freshSent();
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(SW ? { 'wizard/working-in-sent': true } : {}) };
        await context.addInitScript(({ shell, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            entry.writes.push({ method, path: p });
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([id, s]) => raw(id, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = THREADS[id]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (shell === 'aiapps') { await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 }); await nap(3000); await page.screenshot({ path: path.join(out, `${stem}-0-aiapps.png`) }); }
        else if (phone) await page.evaluate(() => __wos.openSheet('inbox')); else await page.evaluate(() => __wux.openChatsList());
        entry.tweakOn = await page.evaluate(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/working-in-sent'));
        assert.equal(entry.tweakOn, SW, 'switch worn as asked');
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(300); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        // Each visible thread row and the section it sits in.
        const sections = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length), o = {}, spin = {};
          for (const s of list.querySelectorAll('section.ch-sec[data-sec]')) for (const r of s.querySelectorAll('[data-chopen]')) if (r.getClientRects().length) { o[r.dataset.chopen] = s.dataset.sec; spin[r.dataset.chopen] = !!r.closest('.ch-row-wrap')?.querySelector('.ch-spin'); }
          const heads = [...list.querySelectorAll('section.ch-sec[data-sec] .ch-sec-h span:first-child')].filter(n => n.getClientRects().length).map(n => n.textContent);
          return { o, spin, heads };
        });
        const view = async key => {
          await vis('[data-chswitch]').click(); await vis(`[data-csview="${key}"]`).click(); await nap(800);
          await page.waitForFunction(k => { const b = [...document.querySelectorAll('[data-chswitch]')].find(n => n.getClientRects().length); return b && b.textContent.trim().startsWith(k === 'sent' ? 'Sent' : 'Inbox'); }, key, { timeout: 8000 });
        };
        await vis('[data-chopen="qa-mac"]').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1200);
        entry.inbox1 = await sections(); await shot('1-inbox');
        await view('sent'); await vis('[data-chopen="qa-run"]').waitFor({ timeout: 8000 }).catch(() => {});
        entry.sent1 = await sections(); await shot('2-sent');
        await view('inbox');
        if (SW) {
          assert.deepEqual(entry.inbox1.o, { 'qa-alert': 'ready', 'qa-mac': 'ready' }, 'Inbox holds only what is done ' + JSON.stringify(entry.inbox1));
          assert.ok(!entry.inbox1.heads.includes('Working'), 'no Working section in Inbox ' + JSON.stringify(entry.inbox1.heads));
          assert.equal(entry.sent1.o['qa-run'], 'sentWorking', 'his running chat: Sent › Working ' + JSON.stringify(entry.sent1));
          assert.equal(entry.sent1.o['qa-watch'], 'sentWorking', 'the agent-started running chat: Sent › Working ' + JSON.stringify(entry.sent1));
          assert.ok(entry.sent1.spin['qa-run'] && entry.sent1.spin['qa-watch'], 'both carry the spinner ' + JSON.stringify(entry.sent1.spin));
          // Both runs finish with a reply: back to Inbox, out of Sent › Working.
          const t = Date.now();
          Object.assign(THREADS['qa-run'], { status: 'completed', at: t, unseen: true, msgs: [...THREADS['qa-run'].msgs, ['assistant', 'Fixed: the phone build is green.', 60]] });
          Object.assign(THREADS['qa-watch'], { status: 'completed', at: t - 1000, unseen: true, msgs: [...THREADS['qa-watch'].msgs, ['assistant', 'The price dropped to 120.', 60]] });
          SENT = SENT.map(r => r.id === sid('a') ? { ...r, state: 'done', answer: 'Fixed: the phone build is green.' } : r);
          await page.evaluate(() => { window.WizLive?.refresh?.(); window.WizLive?.sentLog?.fresh?.(); });
          await page.waitForFunction(() => [...document.querySelectorAll('[data-chopen="qa-run"],[data-chopen="qa-watch"]')].filter(n => n.getClientRects().length).length === 2, null, { timeout: 20000 });
          await nap(1200);
          entry.inbox2 = await sections(); await shot('3-inbox-done');
          await view('sent'); entry.sent2 = await sections(); await shot('4-sent-done'); await view('inbox');
          assert.equal(entry.inbox2.o['qa-run'], 'ready', 'done: his chat is back in Inbox ' + JSON.stringify(entry.inbox2));
          assert.equal(entry.inbox2.o['qa-watch'], 'ready', 'done: the agent-started chat is in Inbox ' + JSON.stringify(entry.inbox2));
          assert.ok(!Object.values(entry.sent2.o).includes('sentWorking'), 'nothing Working in Sent ' + JSON.stringify(entry.sent2));
          assert.equal(entry.sent2.o['qa-watch'], undefined, 'the agent-started chat left Sent');
        } else {
          assert.equal(entry.inbox1.o['qa-run'], 'working', 'off: Inbox › Working as today ' + JSON.stringify(entry.inbox1));
          assert.equal(entry.inbox1.o['qa-watch'], 'working', 'off: Inbox › Working as today');
          assert.ok(entry.inbox1.heads.includes('Working'), 'off: the Working section is drawn');
          assert.equal(entry.sent1.o['qa-watch'], undefined, 'off: an agent-started chat is not in Sent');
        }
        entry.html = await page.evaluate(() => [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length)?.outerHTML.length || 0);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, `report-${SW ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SW ? 'on' : 'off', cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]), seen: report.cases.map(c => [c.stem, c.inbox1?.o, c.sent1?.o, c.inbox2?.o, c.sent2?.o]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
