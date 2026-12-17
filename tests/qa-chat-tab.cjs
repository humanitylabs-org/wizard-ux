'use strict';
// The Chat view (switch wizard/chat-tab, off by default): humanitylabs-org/wizard-ux#3087, a real chat since #3113.
// In a real browser on a disposable synthetic box (nothing reaches a box). Phone 412x915, the desktop's AI apps view wide
// (1440x960) and narrow (900x800), a dark and a light skin. The box has a Daily channel (today's thread unread) and
// ordinary chats; a chat thread the shell starts gets a reply at once (unread, so it would count if it were listed).
//   off (QA_SWITCH=off): the pill bar is Inbox · Sent, Daily is the first Inbox row and counts, as on main.
//   on: the bar is Inbox · Sent · Chat and Daily is still the first Inbox row (it counts as before). One tap on Chat
//   opens an empty chat (agent name, New chat, Earlier chats; no thread controls) with the composer at the bottom. A send
//   there makes one chat thread (its run says wizard_chat: true) and stays in it: his words a right bubble, the reply a
//   left one, no Mark done / status mark / tracker / Snooze / Archive. A link in a reply opens that thread normally and
//   Back returns to the chat. The chat thread is no row in Inbox or Sent and adds nothing to the count; Chat again opens
//   the same thread; New chat starts an empty one; Earlier chats lists both and opens the first again.
// Screens: <stem>-*.png in QA_OUT. QA_WEB=<another web/> runs the same steps on other code (main: QA_SWITCH=off).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-tab-3113.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-tab-evidence');
const ON = process.env.QA_SWITCH !== 'off';
const SHELLS = (process.env.QA_SHELLS || 'phone,ai-apps,ai-narrow').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const dayOf = t => new Date(t).toISOString().slice(0, 10), D = 864e5, M = 60e3;
const T = dayOf(now), Y = dayOf(now - D);
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: 'Daily', order: -2, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 0, kind: 'daily', dayStartsAt: '05:00' },
  { id: 'alerts', agent: 'hermes', name: 'Alerts', order: -1, createdAt: iso(now - 9e8), archived: false, pinned: true, pinOrder: 1, kind: 'alerts' },
];
const OTHER = `wizard_${now - 2 * D}_0123456789ab`;
const fresh = () => ({
  'qa-d0': { day: T, at: now - 20 * M, channel: 'daily', opener: 'Signal: today', msgs: [['assistant', 'Signal: today. Two things wait on you.', 0]] },
  'qa-d1': { day: Y, at: now - D, channel: 'daily', opener: 'Signal: three things for Monday', msgs: [['assistant', 'Signal: three things for Monday.', 0]] },
  'qa-new': { title: 'Weather tomorrow', at: now - 30 * M, msgs: [['user', 'Tell me the weather tomorrow', 0], ['assistant', 'Sunny, 18 °C, light wind.', 30]] },
  'qa-read': { title: 'Garden plan', at: now - 3 * D, msgs: [['user', 'Plan the garden beds', 0], ['assistant', 'Tomatoes by the wall, herbs near the door.', 60]] },
  // a chat started on another device: only the box's mark (wizard_chat, wizard-agent-service#1000) says it is one
  [OTHER]: { title: 'Weather in Porto', at: now - 2 * D, boxChat: true, msgs: [['user', 'Weather in Porto?', 0], ['assistant', 'Rain, 14 degrees.', 5]] },
  'qa-sent': { title: 'Book the train', at: now - 2 * 3600e3, quiet: true, attention: { state: 'done', ask: 'Booked.' }, msgs: [['user', 'Book the 9:10 train to Porto', 0], ['assistant', 'Booked.', 30]] },
});
const ANSWER = { 'capital of Peru': 'Lima.', garden: 'Here it is: [Garden plan](/wizard-os-home/?session=qa-read)', second: 'Hi again, what can I do?' };
let THREADS, BOX;
const raw = (sid, s) => ({ id: sid, title: s.title || 'Daily · ' + s.day, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, last_assistant_at: iso(s.at),
  ...(s.attention ? { wizard_attention: s.attention } : {}), ...(s.quiet ? { wizard_quiet_reply: true } : {}), ...(s.channel ? { channel: s.channel } : {}), ...(s.boxChat ? { wizard_chat: true } : {}) });
const dayRow = id => ({ day: THREADS[id].day, sessionId: id, title: 'Daily · ' + THREADS[id].day, opener: THREADS[id].opener, count: THREADS[id].msgs.length, lastAt: iso(THREADS[id].at) });
// Read: every thread but today's Daily, qa-new and the chat threads (all unread).
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(THREADS).filter(([k, s]) => k !== 'qa-new' && k !== 'qa-d0' && !s.chat && !s.boxChat).map(([k, s]) => [`direct:${k}`, { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: s.at + 60e3 }])) } });
const sentRow = (c, thread, at, text) => ({ id: 'sent_' + c.padStart(24, '0').slice(-24), at, source: 'typed', text, route: 'agent', decided_by: 'owner_words', state: 'done', thread_id: thread, urgent: false, tags: [] });
const report = { origin, web, switch: ON ? 'on' : 'off', cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', narrow = shell === 'ai-narrow', stem = `${ON ? 'on' : 'off'}-${shell}-${skin}`;
      const entry = { stem, errors: [], refused: [], runs: [], sessions: [] }; report.cases.push(entry);
      THREADS = fresh(); BOX = { sent: [sentRow('b', 'qa-sent', now - 2 * 3600e3, 'Book the 9:10 train to Porto')] };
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
            if (method === 'POST' && p === '/wizard/v1/channels/daily/today') return r.fulfill({ json: { channel: 'daily', agent: 'hermes', day: T, sessionId: 'qa-d0', created: false } });
            if (method === 'POST' && p === '/wizard/hermes/api/sessions') {
              const id = (q.postDataJSON() || {}).id; entry.sessions.push(id);
              // (the box flags a reply that asks something as needing him: a chat still draws no Needs you line)
              if (id && !THREADS[id]) THREADS[id] = { title: 'Chat', at: Date.now(), msgs: [], chat: true, attention: { state: 'needs_you', ask: 'Anything else?' } };
              return r.fulfill({ json: { session: { id } } });
            }
            const steer = /^\/wizard\/hermes\/v1\/runs\/(run-qa-\d+)\/steer$/.exec(p); // (the shell still shows the run working: a second message steers it)
            if (method === 'POST' && (p === '/wizard/hermes/v1/runs' || steer)) {
              const b = q.postDataJSON() || {}, sid = steer ? entry.runs[Number(steer[1].slice(7)) - 1]?.session || '' : b.session_id || '', input = String(b.input || '');
              entry.runs.push({ session: sid, input: input.slice(0, 80), chat: b.wizard_chat === true });
              const s = THREADS[sid];
              if (s) { const t = (Date.now() - s.at) / 1000 + 3600; s.msgs.push(['user', input, t]); const k = Object.keys(ANSWER).find(k => input.includes(k)); if (k) s.msgs.push(['assistant', ANSWER[k], t + 2]); s.at = Date.now(); }
              BOX.sent.unshift({ ...sentRow(String(entry.runs.length), sid, Date.now(), input), state: 'done' });
              return r.fulfill({ json: steer ? { accepted: true, status: 'steered', run_id: steer[1] } : { run_id: 'run-qa-' + entry.runs.length, status: 'completed' } });
            }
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
          if (p === '/wizard/v1/channels/daily/days') return r.fulfill({ json: { channel: 'daily', agent: 'hermes', dayStartsAt: '05:00', today: 'qa-d0', days: ['qa-d0', 'qa-d1'].map(dayRow), next: null } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
            const id = u.searchParams.get('channel'), data = Object.entries(THREADS).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
            return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
          }
          if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: Object.entries(THREADS).map(([k, s]) => raw(k, s)), has_more: false } });
          const run = /^\/wizard\/hermes\/v1\/runs\/(run-qa-\d+)(\/events)?$/.exec(p); // (each fixture run is over at once)
          if (run) return run[2] ? r.fulfill({ status: 404, json: { error: 'gone' } }) : r.fulfill({ json: { run_id: run[1], id: run[1], status: 'completed' } });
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
        const until = async (fn, what, ms = 10000) => { const t = Date.now() + ms; while (!fn()) { if (Date.now() > t) throw new Error('timed out: ' + what); await nap(150); } };
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 });
        await vis('.ch-pbar [data-chpill="inbox"]').waitFor({ timeout: 15000 });
        await vis('.ch-list [data-chopen="qa-new"]').waitFor({ timeout: 15000 });
        await nap(900);
        const lay = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('.ch-pbar'));
          const ids = [...(list?.querySelectorAll('.ch-scroll [data-chopen], .ch-scroll [data-chsent]') || [])].filter(b => b.getClientRects().length).map(b => b.dataset.chopen || b.dataset.chsent);
          const pills = [...(list?.querySelectorAll('.ch-pbar [data-chpill]') || [])].map(b => b.textContent.trim());
          return { ids, pills, badge: window.WizCore?.activityReady?.(window.WizLive), unread: window.WizLive?.visibleUnread?.(window.WizLive.unified()).length };
        });
        entry.inbox = await lay();
        await shot('1-inbox');
        assert.equal(entry.inbox.ids[0], 'qa-d0', 'Daily is the first Inbox row ' + JSON.stringify(entry.inbox.ids));
        // (off, the other device's chat is an ordinary unread thread: three)
        assert.equal(entry.inbox.badge, ON ? 2 : 3, 'Daily counts ' + entry.inbox.badge);
        if (!ON) {
          assert.ok(entry.inbox.ids.includes(OTHER), 'off: nothing is hidden ' + JSON.stringify(entry.inbox.ids));
          assert.deepEqual(entry.inbox.pills, ['Inbox', 'Sent'], 'off: the bar is Inbox · Sent ' + JSON.stringify(entry.inbox.pills));
          entry.pass = entry.errors.length === 0; if (!entry.pass) entry.failure = entry.errors.join('; ');
          continue;
        }
        assert.deepEqual(entry.inbox.pills, ['Inbox', 'Sent', 'Chat'], 'the bar is Inbox · Sent · Chat ' + JSON.stringify(entry.inbox.pills));
        assert.ok(!entry.inbox.ids.includes(OTHER), 'the other device’s chat is no Inbox row (the box marks it) ' + JSON.stringify(entry.inbox.ids));
        const thread = () => page.locator('.ch-thread').filter({ visible: true }).first();
        const chatLook = () => thread().evaluate(t => {
          const box = t.getBoundingClientRect(), ta = t.querySelector('.ch-compose textarea')?.getBoundingClientRect();
          const bubs = [...t.querySelectorAll('.ch-msgs .bub')].filter(b => b.getClientRects().length).map(b => { const r = b.getBoundingClientRect(), cs = getComputedStyle(b); return { text: b.innerText.trim().slice(0, 40), left: Math.round(r.left - box.left), right: Math.round(box.right - r.right), bg: cs.backgroundColor, color: cs.color }; });
          const seen = sel => [...t.querySelectorAll(sel)].some(n => n.getClientRects().length);
          return { chat: t.classList.contains('ch-chatmode'), title: t.querySelector('.ch-head .ti')?.innerText.trim(), newChat: seen('[data-chatnew]'), earlier: seen('[data-chatearlier]'),
            chrome: { markDone: seen('[data-chmarkdone]'), acts: seen('.ch-tacts'), snooze: seen('[data-chact]'), rename: seen('[data-chrename]'), quick: seen('.ch-quick, [data-quick]') },
            composerBottom: ta ? Math.round(innerHeight - ta.bottom) : -1, bubs, threadBg: getComputedStyle(t).backgroundColor };
        });
        // 1. Chat: the newest chat, here the one started on another device; New chat: an empty chat, the agent's name and
        // New chat in the header, no thread controls, composer at the bottom.
        await vis('.ch-pbar [data-chpill="chat"]').click();
        await thread().getByText('Rain, 14 degrees.').waitFor({ timeout: 8000 });
        assert.ok((await chatLook()).chat, 'the other device’s chat opens as a chat');
        await thread().locator('[data-chatnew]').click();
        await page.waitForFunction(() => [...document.querySelectorAll('.ch-thread.ch-chatmode')].some(t => t.getClientRects().length && !t.querySelector('.ch-msgs .bub')), null, { timeout: 8000 });
        await nap(600);
        entry.empty = await chatLook();
        assert.ok(entry.empty.newChat && entry.empty.earlier, 'New chat and Earlier chats in the header ' + JSON.stringify(entry.empty));
        assert.ok(entry.empty.composerBottom >= 0 && entry.empty.composerBottom < (phone || narrow ? 140 : 60), 'the composer is at the bottom ' + entry.empty.composerBottom);
        await shot('2-chat-empty');
        const send = async text => { const ta = thread().locator('.ch-compose textarea'); await ta.click(); await ta.fill(text); await thread().locator('.ch-compose .ch-send').click(); };
        await send('Quick one: the capital of Peru?');
        await thread().getByText('Lima.').waitFor({ timeout: 10000 });
        await nap(800);
        assert.equal(entry.runs.length, 1, 'one send ' + JSON.stringify(entry.runs));
        const chat1 = entry.runs[0].session;
        assert.match(chat1, /^wizard_\d{13}_[0-9a-f]{12}$/, 'a new thread of its own (not Daily) ' + chat1);
        assert.ok(entry.runs[0].chat, 'the run says wizard_chat: true');
        entry.chat = await chatLook();
        assert.ok(entry.chat.chat, 'still in the chat after the send ' + JSON.stringify(entry.chat));
        assert.ok(!Object.values(entry.chat.chrome).some(Boolean), 'no thread controls ' + JSON.stringify(entry.chat.chrome));
        assert.ok(!(await thread().evaluate(t => /Needs you/.test(t.innerText))), 'no Needs you line in a chat');
        const mine = entry.chat.bubs.find(b => /Peru/.test(b.text)), his = entry.chat.bubs.find(b => /Lima/.test(b.text));
        assert.ok(mine && his && mine.right < mine.left && his.left < his.right, 'his words right, the reply left ' + JSON.stringify(entry.chat.bubs));
        assert.ok(entry.chat.composerBottom >= 0 && entry.chat.composerBottom < (phone || narrow ? 140 : 60), 'the composer stays at the bottom ' + entry.chat.composerBottom);
        await shot('3-chat');
        // 2. A link in a reply opens that thread normally; Back returns to the chat.
        await send('Where is the garden plan?');
        await thread().locator('a', { hasText: 'Garden plan' }).waitFor({ timeout: 10000 });
        assert.ok(entry.runs[1]?.session === chat1, 'the second message goes into the same chat ' + JSON.stringify(entry.runs));
        await thread().locator('a', { hasText: 'Garden plan' }).click();
        await thread().getByText('Tomatoes by the wall, herbs near the door.').waitFor({ timeout: 10000 });
        await nap(500);
        entry.linked = await chatLook();
        assert.ok(!entry.linked.chat, 'the linked thread is a normal thread ' + JSON.stringify(entry.linked));
        await shot('4-linked-thread');
        // (the AI apps view draws its own Back over a docked thread: Esc is that step)
        if (phone) await thread().locator('[data-chback]').click(); else await page.keyboard.press('Escape');
        await thread().getByText('Lima.').waitFor({ timeout: 8000 });
        assert.ok((await chatLook()).chat, 'Back returns to the chat');
        // 3. The chat thread is no row in Inbox or Sent and adds nothing to the count.
        await page.evaluate(() => window.WizLive?.refresh?.()); await nap(1500);
        if (phone) { await page.evaluate(() => __wos.onBack()); await nap(800); }
        entry.after = await lay();
        assert.ok(!entry.after.ids.includes(chat1), 'no chat row in Inbox ' + JSON.stringify(entry.after.ids));
        assert.equal(entry.after.ids[0], 'qa-d0', 'Daily still first in Inbox ' + JSON.stringify(entry.after.ids));
        assert.equal(entry.after.badge, 2, 'the unread chat adds nothing to the count ' + entry.after.badge);
        assert.equal(entry.after.unread, 2, 'nor to the unread threads (badges) ' + entry.after.unread);
        await vis('.ch-pbar [data-chpill="sent"]').click(); await nap(900);
        entry.sent = await lay();
        assert.ok(!entry.sent.ids.includes(chat1), 'no chat row in Sent ' + JSON.stringify(entry.sent.ids));
        await shot('5-sent');
        // 4. Chat again: the same thread. New chat: an empty one; Earlier chats lists both and opens the first.
        await vis('.ch-pbar [data-chpill="chat"]').click();
        await thread().getByText('Lima.').waitFor({ timeout: 8000 });
        await thread().locator('[data-chatnew]').click(); await nap(600);
        entry.fresh = await chatLook();
        assert.ok(entry.fresh.chat && entry.fresh.bubs.length === 0, 'New chat is empty ' + JSON.stringify(entry.fresh));
        const n0 = entry.runs.length;
        await send('A second chat');
        await until(() => entry.runs.length > n0, 'the second chat’s send');
        const chat2 = entry.runs.at(-1).session;
        assert.ok(chat2 !== chat1 && entry.runs.at(-1).chat, 'a second chat thread ' + JSON.stringify(entry.runs));
        await thread().getByText('Hi again, what can I do?').waitFor({ timeout: 8000 });
        await thread().locator('[data-chatearlier]').click(); await nap(400);
        entry.list = await thread().locator('[data-chatpick]').evaluateAll(b => b.map(x => x.dataset.chatpick));
        assert.deepEqual(entry.list, [chat2, chat1, OTHER], 'Earlier chats lists all three, newest first');
        await shot('6-earlier');
        await thread().locator(`[data-chatpick="${chat1}"]`).click();
        await thread().getByText('Lima.').waitFor({ timeout: 8000 });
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
