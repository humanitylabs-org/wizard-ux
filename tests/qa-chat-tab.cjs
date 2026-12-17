'use strict';
// The Chat view beside Inbox and Sent (humanitylabs-org/wizard-ux#3087, switch wizard/chat-tab, off by default), in a
// real browser on a disposable synthetic box (nothing reaches a box). Phone 412x915, the desktop's AI apps view wide
// (1440x960) and narrow (900x800), a dark and a light skin. The box has a Daily channel whose today thread (qa-d0) is
// unread, yesterday's (qa-d1, sent into) and two earlier days, plus ordinary chats.
//   off (QA_SWITCH=off): the pill bar is Inbox · Sent, Daily is the first Inbox row and counts, as on main.
//   on: the bar is Inbox · Sent · Chat; no Daily thread is a row in Inbox or Sent and Inbox's count / the badge leave it
//   out; one tap on Chat opens today's Daily thread with its newest message on screen and the composer under it;
//   yesterday's messages are above it (scrolling up reads on into the day before that); a send goes into today's thread
//   and no row appears for it in Inbox or Sent; Back (phone) returns to the list view he came from (Sent here).
// Screens: <stem>-*.png in QA_OUT. QA_WEB=<another web/> runs the same steps on other code (main: QA_SWITCH=off).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-tab-3087.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-tab-evidence');
const ON = process.env.QA_SWITCH !== 'off';
const SHELLS = (process.env.QA_SHELLS || 'phone,ai-apps,ai-narrow').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const dayOf = t => new Date(t).toISOString().slice(0, 10), D = 864e5, M = 60e3;
const T = dayOf(now), Y = dayOf(now - D), Y2 = dayOf(now - 2 * D), Y3 = dayOf(now - 3 * D);
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: 'Daily', order: -2, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 0, kind: 'daily', dayStartsAt: '05:00' },
  { id: 'alerts', agent: 'hermes', name: 'Alerts', order: -1, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 1, kind: 'alerts' },
];
const fresh = () => ({
  'qa-d0': { day: T, at: now - 20 * M, channel: 'daily', opener: 'Signal: today', msgs: [['assistant', 'Signal: today. Two things wait on you.', 0], ['user', 'What is the weather in Lisbon?', 600], ['assistant', 'Lisbon today: sunny, 18 degrees.', 660]] },
  'qa-d1': { day: Y, at: now - D, channel: 'daily', opener: 'Signal: three things for Monday', msgs: [['assistant', 'Signal: three things for Monday.', 0], ['user', 'Move the bank call to Tuesday', 3600], ['assistant', 'Done, the bank call is on Tuesday at 10:00.', 3660]] },
  'qa-d2': { day: Y2, at: now - 2 * D, channel: 'daily', opener: 'Signal: a quiet Sunday', msgs: [['assistant', 'Signal: a quiet Sunday.', 0], ['user', 'Remind me to water the plants', 600], ['assistant', 'I will remind you at 18:00.', 660]] },
  'qa-d3': { day: Y3, at: now - 3 * D, channel: 'daily', opener: 'Signal: travel day', msgs: [['assistant', 'Signal: travel day. Your flight leaves at 14:20.', 0]] },
  'qa-new': { title: 'Weather tomorrow', at: now - 30 * M, msgs: [['user', 'Tell me the weather tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
  'qa-sent': { title: 'Book the train', at: now - 2 * 3600e3, quiet: true, attention: { state: 'done', ask: 'Booked.' }, msgs: [['user', 'Book the 9:10 train to Porto', 0], ['assistant', 'Booked.', 30]] },
});
const DAILY = ['qa-d0', 'qa-d1', 'qa-d2', 'qa-d3'];
let THREADS, BOX;
const raw = (sid, s) => ({ id: sid, title: s.title || 'Daily · ' + s.day, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}) });
const dayRow = id => ({ day: THREADS[id].day, sessionId: id, title: 'Daily · ' + THREADS[id].day, opener: THREADS[id].opener, count: THREADS[id].msgs.length, lastAt: iso(THREADS[id].at) });
// Read: every thread but today's Daily and qa-new (both unread).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k]) => k !== 'qa-new' && k !== 'qa-d0').map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const sentRow = (c, thread, at, text) => ({ id: 'sent_' + c.repeat(24), at, source: 'typed', text, route: 'agent', decided_by: 'owner_words', state: 'done', thread_id: thread, urgent: false, tags: [] });
const report = { origin, web, switch: ON ? 'on' : 'off', cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', narrow = shell === 'ai-narrow', stem = `${ON ? 'on' : 'off'}-${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], runs: [], today: 0 }; report.cases.push(entry);
      THREADS = fresh(); BOX = { sent: [sentRow('a', 'qa-d1', now - D + 3600e3, 'Move the bank call to Tuesday'), sentRow('b', 'qa-sent', now - 2 * 3600e3, 'Book the 9:10 train to Porto')] };
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : narrow ? { width: 900, height: 800 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = { 'wizard/desktop-chats': true, ...(ON ? { 'wizard/chat-tab': true } : {}) };
        await context.addInitScript(({ phone, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { phone, skin, mix });
        await context.route('**/*', async r => {
          const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
          if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
          if (!['GET', 'HEAD'].includes(method)) {
            if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
            if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
            if (method === 'POST' && p === '/wizard/v1/channels/daily/today') { entry.today++; return r.fulfill({ json: { channel: 'daily', agent: 'hermes', day: T, sessionId: 'qa-d0', created: false } }); }
            if (method === 'POST' && p === '/wizard/hermes/v1/runs') {
              const b = q.postDataJSON() || {}, sid = b.session_id || b.sessionId || b.session || '';
              entry.runs.push({ session: sid, input: String(b.input || b.message || '').slice(0, 80) });
              const s = THREADS[sid]; if (s) { s.msgs.push(['user', String(b.input || ''), (Date.now() - s.at) / 1000 + 600]); }
              BOX.sent.unshift({ ...sentRow(String(entry.runs.length), sid, Date.now(), String(b.input || '')), state: 'running' });
              return r.fulfill({ json: { run_id: 'run-qa-' + entry.runs.length } });
            }
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { session: { id: (q.postDataJSON() || {}).id } } });
            if (method === 'PATCH' && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
            if (method === 'POST' && p === '/wizard/v1/phone/reply-notes') return r.fulfill({ json: { ok: true } });
            entry.refused.push({ method, path: p, reason: 'unexpected-write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
          }
          if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
          if (p.startsWith(prefix)) {
            const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
            if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
            return r.fulfill({ status: 404, body: 'No synthetic static asset' });
          }
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: CHANNELS } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: BOX.sent, next: null, check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/channels/daily/days') {
            const cursor = u.searchParams.get('cursor');
            const list = cursor ? DAILY.filter(id => THREADS[id].day < cursor) : DAILY.slice(0, 3);
            return r.fulfill({ json: { channel: 'daily', agent: 'hermes', dayStartsAt: '05:00', today: 'qa-d0', days: list.map(dayRow), next: !cursor ? THREADS[list.at(-1)].day : null } });
          }
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const sid = decodeURIComponent(m[1]), s = THREADS[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 3600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        if (!phone) await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 });
        if (phone) await page.evaluate(() => __wos.openSheet('inbox'));
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(400); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok && window.WizLive?.chanDaily?.state?.('daily')?.ok, null, { timeout: 15000 });
        await vis('.ch-pbar [data-chpill="inbox"]').waitFor({ timeout: 15000 });
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 });
        await nap(900);
        const lay = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('.ch-pbar'));
          const ids = [...(list?.querySelectorAll('.ch-scroll [data-chopen], .ch-scroll [data-chsent]') || [])].filter(b => b.getClientRects().length).map(b => b.dataset.chopen || b.dataset.chsent);
          const pills = [...(list?.querySelectorAll('.ch-pbar [data-chpill]') || [])].map(b => b.textContent.trim());
          const bar = list?.querySelector('.ch-pbar'), cs = bar ? getComputedStyle(bar) : null;
          return { ids, pills, badge: window.WizCore?.activityReady?.(window.WizLive), barBg: cs?.backgroundColor || '', barH: bar ? Math.round(bar.getBoundingClientRect().height) : 0 };
        });
        entry.inbox = await lay();
        await shot('1-inbox');
        if (!ON) {
          assert.deepEqual(entry.inbox.pills, ['Inbox', 'Sent'], 'off: the bar is Inbox · Sent ' + JSON.stringify(entry.inbox.pills));
          assert.equal(entry.inbox.ids[0], 'qa-d0', 'off: Daily is the first Inbox row ' + JSON.stringify(entry.inbox.ids));
          assert.equal(entry.inbox.badge, 2, 'off: Daily counts (two unread) ' + entry.inbox.badge);
          await vis('.ch-pbar [data-chpill="sent"]').click(); await nap(900);
          entry.sent = await lay(); await shot('2-sent');
          assert.deepEqual(entry.sent.pills, ['Inbox', 'Sent'], 'off: Sent has no Chat pill either');
          entry.pass = entry.errors.length === 0; if (!entry.pass) entry.failure = entry.errors.join('; ');
          continue;
        }
        // 1. Inbox · Sent · Chat; Daily is not in Inbox and doesn't count.
        assert.deepEqual(entry.inbox.pills, ['Inbox', 'Sent', 'Chat'], 'the bar is Inbox · Sent · Chat ' + JSON.stringify(entry.inbox.pills));
        assert.ok(!entry.inbox.ids.some(id => DAILY.includes(id)), 'no Daily thread in Inbox ' + JSON.stringify(entry.inbox.ids));
        assert.ok(entry.inbox.ids.includes('qa-new'), 'other chats stay ' + JSON.stringify(entry.inbox.ids));
        assert.equal(entry.inbox.badge, 1, 'Inbox count leaves the unread Daily out ' + entry.inbox.badge);
        assert.ok(entry.inbox.barBg && !/rgba\(.*, 0\)$/.test(entry.inbox.barBg) && entry.inbox.barBg !== 'transparent', 'the bar is opaque ' + entry.inbox.barBg);
        // 5. The title's ▾ menu lists Chat too, and its Chat opens the same chat (the desktop's way to a view).
        if (!phone && await page.locator('[data-chswitch]').filter({ visible: true }).count()) {
          await page.evaluate(() => [...document.querySelectorAll('.ch-list [data-chswitch]')].find(b => b.getClientRects().length && b.closest('.ch-list').querySelector('.ch-pbar'))?.click());
          await vis('[data-csview="chat"]').waitFor({ timeout: 5000 });
          entry.menu = await page.locator('[data-csview]').filter({ visible: true }).evaluateAll(b => b.map(x => x.dataset.csview));
          entry.menuIcon = await vis('[data-csview="chat"]').evaluate(b => !/undefined/.test(b.innerHTML));
          await shot('1b-menu');
          assert.ok(entry.menuIcon, 'the menu row draws its icon');
          await vis('[data-csview="chat"]').click();
          await page.locator('.ch-thread').filter({ visible: true }).first().getByText('Lisbon today: sunny, 18 degrees.').waitFor({ timeout: 10000 });
          entry.menuOpened = true;
          await page.keyboard.press('Escape'); await nap(600);
        }
        // Sent: no Daily thread either (he sent into yesterday's).
        await vis('.ch-pbar [data-chpill="sent"]').click();
        await page.waitForFunction(() => document.querySelector('.ch-pbar [data-chpill="sent"][aria-selected="true"]'), null, { timeout: 8000 });
        await nap(700);
        entry.sent = await lay();
        await shot('2-sent');
        assert.ok(!entry.sent.ids.some(id => DAILY.includes(id)), 'no Daily thread in Sent ' + JSON.stringify(entry.sent.ids));
        // 2. One tap on Chat: today's Daily, newest message on screen, composer under it.
        const t0 = Date.now();
        await vis('.ch-pbar [data-chpill="chat"]').click();
        const thread = () => page.locator('.ch-thread').filter({ visible: true }).first();
        await thread().getByText('Lisbon today: sunny, 18 degrees.').waitFor({ timeout: 10000 });
        entry.openMs = Date.now() - t0;
        await nap(900);
        entry.open = await thread().evaluate(t => {
          const last = [...t.querySelectorAll('.ch-msgs *')].filter(n => n.childElementCount === 0 && /Lisbon today/.test(n.textContent)).pop(), r = last?.getBoundingClientRect(), ta = t.querySelector('.ch-compose textarea'), tr = ta?.getBoundingClientRect();
          return { lastOn: !!r && r.top >= 0 && r.bottom <= innerHeight, composer: !!tr && tr.height > 0 && tr.bottom <= innerHeight + 1, threadOf: window.__wos ? null : null, days: [...t.querySelectorAll('.ch-dday')].map(s => ({ day: s.querySelector('[data-chdday]')?.dataset.chdday, open: s.classList.contains('open') })) };
        });
        assert.ok(entry.open.lastOn, 'the newest message is on screen ' + JSON.stringify(entry.open));
        assert.ok(entry.open.composer, 'the composer is there ' + JSON.stringify(entry.open));
        await shot('3-chat');
        // 4. Yesterday's messages are above today's (open from the start); scrolling up reads on.
        await thread().getByText('Done, the bank call is on Tuesday at 10:00.').waitFor({ timeout: 8000 });
        const order = await thread().evaluate(t => { const s = t.innerText; return [s.indexOf('Done, the bank call is on Tuesday'), s.indexOf('Lisbon today')]; });
        assert.ok(order[0] >= 0 && order[0] < order[1], 'yesterday above today ' + JSON.stringify(order));
        await thread().locator('.ch-dday-h[data-chdday="' + Y + '"]').scrollIntoViewIfNeeded();
        await nap(300);
        await thread().locator('.ch-dday-h[data-chdday="' + Y2 + '"]').scrollIntoViewIfNeeded().catch(() => {});
        await thread().getByText('I will remind you at 18:00.').waitFor({ timeout: 8000 });
        entry.scrolledUp = true;
        await shot('4-scrolled-up');
        // 2. A send from Chat goes into today's Daily thread; no row appears in Inbox or Sent.
        const ta = thread().locator('.ch-compose textarea');
        await ta.click(); await ta.fill('Quick one: the capital of Peru?');
        await thread().locator('.ch-compose .ch-send').click();
        await page.waitForFunction(() => true); await nap(1500);
        assert.ok(entry.runs.some(x => x.session === 'qa-d0'), 'the send went into today’s Daily: ' + JSON.stringify(entry.runs));
        assert.equal(entry.runs.length, 1, 'one send ' + JSON.stringify(entry.runs));
        await shot('5-sent-from-chat');
        // 5. Back: the view he came from (Sent), never out of the app.
        if (phone) {
          await page.evaluate(() => __wos.onBack());
          await nap(800);
          assert.equal(await page.locator('.ch-thread').filter({ visible: true }).count(), 0, 'Back leaves the chat');
        }
        await page.evaluate(() => window.WizLive?.refresh?.());
        await nap(1200);
        entry.after = await lay();
        assert.ok(!entry.after.ids.some(id => DAILY.includes(id)), 'no Daily row in Sent after the send ' + JSON.stringify(entry.after.ids));
        assert.ok(await page.locator('.ch-pbar [data-chpill="sent"][aria-selected="true"]').filter({ visible: true }).count(), 'back on Sent');
        await vis('.ch-pbar [data-chpill="inbox"]').click(); await nap(900);
        entry.inboxAfter = await lay();
        assert.ok(!entry.inboxAfter.ids.some(id => DAILY.includes(id)), 'no Daily row in Inbox after the send ' + JSON.stringify(entry.inboxAfter.ids));
        await shot('6-back');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        assert.equal(entry.refused.filter(x => x.reason === 'unexpected-write').length, 0, 'unexpected writes: ' + JSON.stringify(entry.refused));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) { entry.body = (await pages[0].locator('body').innerText().catch(() => '')).slice(0, 1200); await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); } }
      finally { fs.writeFileSync(path.join(out, `report-${ON ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: report.switch, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
