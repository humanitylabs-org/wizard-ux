'use strict';
// Chats on its own home-screen icon (humanitylabs-org/wizard-os#1103, switch wizard/chats-home-icon, off by default).
// Real Chromium, synthetic transport (no box is read or written), a 412 px Android phone.
//   Part 1, the phone shell inside the Android app (a stand-in for the app's home-screen port, window.wizardHomeScreenPort,
//   answering as the Android app does): open Apps › All apps, hold Chats. Switch on: the menu offers Add to Home Screen and
//   the home-screen sheet asks the Android app to pin "Chats" (app id wizard). Switch off: no such entry (today's menu).
//   Part 2, what the new icon opens (index.html?app-session=wizard, the page the Android app's home-screen window loads):
//   switch on, the Chats list fills the screen with no bottom bar (no Home / Chats / orb / Messenger / Apps) and no orb;
//   tapping a chat opens it with its composer, Back (the Android app's back, window.__wosNativeBack) returns to the list,
//   and Back at the list stays put. Switch off: the old "App unavailable" note.
//   Part 3, a plain browser (no Android app): nothing new is offered (Chats has no page of its own to save).
// QA_EXPECT=off asserts today's behaviour for every part (the baseline); QA_OUT gets shots and report.json.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://chats-home-icon.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-home-icon-evidence');
const OFF = process.env.QA_EXPECT === 'off';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const SWITCH = 'wizard/chats-home-icon';
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes'], ['wizard-calendar', 'Calendar']]
  .map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
const now = Math.floor(Date.now() / 1000);
const SESSIONS = [
  { id: 'qa-chat-1', title: 'Trip to Lisbon', source: 'wizard', started_at: now - 7200, last_active: now - 60, message_count: 2, preview: 'Flights are booked for Friday.' },
  { id: 'qa-chat-2', title: 'Groceries', source: 'wizard', started_at: now - 9000, last_active: now - 3600, message_count: 2, preview: 'Milk, eggs and bread.' },
];
// Main versus routed threads (wizard-ux AGENTS.md, Agent chat parity): one thread each on a host-profile, a container and a
// restricted agent, read from that agent's own list (agent=<id>) as the Agent Service serves them.
const ROUTED = [['host-ops', 'Host ops', 'qa-host-1', 'Server disk report'], ['box', 'Box', 'qa-box-1', 'Sandbox build'], ['locked', 'Locked', 'qa-locked-1', 'Restricted notes']];
const AGENTS = { agents: [{ id: 'hermes', label: 'Wizard', is_default: true, status: 'running' }, ...ROUTED.map(([id, label]) => ({ id, label, status: 'running', privacy: 'standard' }))] };
const AGENT_SESSIONS = Object.fromEntries(ROUTED.map(([agent, , sid, title], i) => [agent, [{ id: sid, title, source: 'wizard', started_at: now - 5000, last_active: now - 600 - i * 60, message_count: 2, preview: `${title} is ready.` }]]));
const NOTE = { id: 'qa-note-1', title: 'Backup finished', message: 'Your nightly backup finished.', time: now - 300, source: 'agent', priority: 4, read: false, archived: false };
const ALL_IDS = ['qa-chat-1', 'qa-chat-2', ...ROUTED.map(r => r[2])].sort();
const MESSAGES = { 'qa-chat-1': [{ role: 'user', content: 'Book the Lisbon flights', timestamp: now - 7200 }, { role: 'assistant', content: 'Flights are booked for Friday.', timestamp: now - 60 }],
  'qa-chat-2': [{ role: 'user', content: 'Groceries list', timestamp: now - 9000 }, { role: 'assistant', content: 'Milk, eggs and bread.', timestamp: now - 3600 }],
  ...Object.fromEntries(ROUTED.map(([, , sid, title]) => [sid, [{ role: 'user', content: `${title}?`, timestamp: now - 5000 }, { role: 'assistant', content: `${title} is ready.`, timestamp: now - 600 }]])) };
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));

async function boot(browser, { on, url, port }) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', userAgent: ANDROID });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ APPS, on, SWITCH, port }) => {
    if (window !== top) return;
    if (!sessionStorage.getItem('qa-seeded')) {
      sessionStorage.setItem('qa-seeded', '1');
      const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { [SWITCH]: true } : {} }),
        // What the full shell last wore (core/skin-host.js writes it): the slim home-screen page paints it first.
        'wos.tweaks.expect': JSON.stringify(on ? [SWITCH] : []) };
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    }
    if (port) {
      // The Android app's home-screen port, answering the way HomeScreenShortcuts.java does (status, pin, refresh, pinned).
      window.__pinAsks = [];
      window.wizardHomeScreenPort = { postMessage(raw) {
        const d = JSON.parse(raw); window.__pinAsks.push({ op: d.op, appId: d.appId, name: d.name, icon: (d.icon || '').slice(0, 22) });
        const reply = d.op === 'pinned' ? { status: 'pinned-list', appIds: [] } : d.op === 'pin' ? { status: 'pending' } : d.op === 'status' ? { status: 'ready', chats: true } : { status: 'ready' };
        setTimeout(() => this.onmessage?.({ data: JSON.stringify({ requestId: d.requestId, ...reply }) }), 20);
      } };
    }
  }, { APPS, on, SWITCH, port });
  const writes = [];
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    // A send reaches Wizard's run endpoint: recorded (with what it carries), then refused, so nothing runs.
    if (p.includes('/v1/runs')) { writes.push(`${method} ${p} ${(q.postData() || '').slice(0, 400)}`); return r.abort(); }
    // Notifications in Chats (on for everyone): one alert from Notes, listed in Chats as a yellow row.
    if (p === '/notifications/api/items') return r.fulfill({ json: { items: [NOTE] } });
    if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
    if (p === '/notifications/api/count') return r.fulfill({ json: { unread: 1 } });
    if (p === '/notifications/api/routes') return r.fulfill({ json: { routes: {} } });
    if (APPS.some(a => p.startsWith(a.url))) return r.fulfill({ contentType: 'text/html', body: `<!doctype html><body style="background:#26324d;color:#fff"><h1>${p.split('/')[1]}</h1></body>` });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
    if (!['GET', 'HEAD'].includes(method)) { writes.push(method + ' ' + p + ' ' + (q.postData() || '').slice(0, 300)); return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true, state: { initializedAt: 1, threads: {} } } }); }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' }, settings: {} } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [...APPS, { id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }] } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    const agent = u.searchParams.get('agent') || '';
    if (p === '/wizard/v1/agents') return r.fulfill({ json: AGENTS });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: agent ? AGENT_SESSIONS[agent] || [] : SESSIONS, has_more: false, limit: 100, offset: 0, snapshot: 'qa-chats-home-icon' } });
    const m = p.match(/^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/);
    if (m) { const s = (agent ? AGENT_SESSIONS[agent] || [] : SESSIONS).find(x => x.id === decodeURIComponent(m[1])); return s ? r.fulfill({ json: { session: s, messages: MESSAGES[s.id], data: MESSAGES[s.id], has_more: false } }) : r.fulfill({ status: 404, json: { error: 'not_found' } }); }
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + url, { waitUntil: url.includes('app-session') ? 'commit' : 'load' });
  return { context, page, errors, writes };
}

const visible = (page, sel) => page.evaluate(s => [...document.querySelectorAll(s)].some(el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0 && r.bottom > 0 && r.top < innerHeight; }), sel);

(async () => {
  const browser = await chromium.launch(), report = { expect: OFF ? 'off' : 'on' };
  try {
    for (const on of OFF ? [false] : [true, false]) {
      const tag = on ? 'on' : 'off';
      /* ---- Part 1: hold Chats in Apps › All apps (inside the Android app) ---- */
      {
        const { context, page, errors } = await boot(browser, { on, url: 'index.html?phone', port: true });
        await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && document.querySelector('.sec-tile'));
        await nap(900); await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        const switchOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), SWITCH);
        assert.equal(switchOn, on, `switch ${on ? 'on' : 'off'} in the shell`);
        await page.touchscreen.tap(...Object.values(await page.evaluate(() => { const r = document.querySelector('.sec-tile[data-sec="apps"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })));
        await nap(600);
        if (await page.$('#appsPanel [data-apall]')) { await page.click('#appsPanel [data-apall]'); await nap(400); }
        const row = await page.evaluate(() => { const b = document.querySelector('#appsPanel [data-apopen="wizard"]'); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        assert.ok(row, 'Chats is listed in Apps › All apps');
        await page.screenshot({ path: path.join(out, `${tag}-apps.png`) });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [row] }); await nap(750);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await nap(400);
        const menu = await page.evaluate(() => [...document.querySelectorAll('.wos-context-menu [role="menuitem"], .wos-context-menu button')].map(b => b.textContent.trim()));
        await page.screenshot({ path: path.join(out, `${tag}-hold-chats.png`) });
        report[`${tag}.menu`] = menu;
        if (on) {
          assert.ok(menu.includes('Add to Home Screen'), `switch on: hold Chats offers Add to Home Screen (${menu})`);
          await page.getByRole('menuitem', { name: 'Add to Home Screen', exact: true }).click(); await nap(900);
          const sheet = await page.evaluate(() => { const s = document.querySelector('.home-pin-sheet'); const b = s?.querySelector('button'); return s ? { label: s.getAttribute('aria-label'), button: b?.textContent, disabled: b?.disabled } : null; });
          await page.screenshot({ path: path.join(out, `${tag}-pin-sheet.png`) });
          report[`${tag}.sheet`] = sheet;
          assert.ok(sheet && /^Chats/.test(sheet.label) && sheet.button === 'Add to home screen' && !sheet.disabled, `the home-screen sheet for Chats is ready (${JSON.stringify(sheet)})`);
          const b = await page.evaluate(() => { const r = document.querySelector('.home-pin-sheet button').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
          await page.touchscreen.tap(b.x, b.y); await nap(700);
          const asks = await page.evaluate(() => window.__pinAsks.filter(a => a.op === 'pin'));
          report[`${tag}.pinAsks`] = asks;
          assert.deepEqual(asks.map(a => [a.appId, a.name, a.icon]), [['wizard', 'Chats', 'data:image/png;base64,']], `the Android app is asked to pin Chats with its icon (${JSON.stringify(asks)})`);
        } else assert.ok(!menu.includes('Add to Home Screen'), `switch off: no Add to Home Screen for Chats (${menu})`);
        assert.deepEqual(errors, [], 'no page errors');
        await context.close();
      }
      /* ---- Part 2: what the Chats icon opens ---- */
      {
        const { context, page, errors, writes } = await boot(browser, { on, url: 'index.html?app-session=wizard', port: false });
        await page.waitForFunction(() => document.documentElement).then(() => page.evaluate(() => { window.__tw = []; const log = () => window.__tw.push([Math.round(performance.now()), document.documentElement.dataset.tweaks]); log(); new MutationObserver(log).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tweaks'] }); })).catch(() => {});
        const t0 = Date.now();
        if (on) {
          await page.waitForFunction(() => document.querySelector('[data-chats] [data-chopen]'), null, { timeout: 20000 }).catch(() => {});
          report[`${tag}.firstRowMs`] = Date.now() - t0;
          await page.waitForFunction(ids => ids.every(id => document.querySelector(`[data-chats] [data-chopen="${id}"]`)), ALL_IDS, { timeout: 25000 }).catch(() => {});
          report[`${tag}.allAgentsMs`] = Date.now() - t0;
        } else await nap(3500);
        report[`${tag}.errors0`] = errors.slice();
        const state = () => page.evaluate(() => ({
          list: [...document.querySelectorAll('[data-chats] [data-chopen]')].filter(r => r.getBoundingClientRect().height > 0).map(r => r.dataset.chopen),
          unavailable: document.querySelector('.single-unavailable')?.textContent || '',
          composer: !!document.querySelector('[data-chats] .ch-compose textarea'),
          thread: [...document.querySelectorAll('[data-chats] .ch-msg, [data-chats] .turn, [data-chats] .ch-turn')].length,
          title: document.title,
        }));
        const s0 = await state(); report[`${tag}.session`] = s0;
        await page.screenshot({ path: path.join(out, `${tag}-chats-icon-open.png`) });
        const bar = await visible(page, '#dock .sec-tile, #dock, .sec-tile');
        const orb = await visible(page, '#orbWrap, #orb');
        report[`${tag}.bar`] = bar; report[`${tag}.orb`] = orb;
        if (on) {
          assert.deepEqual([...new Set(s0.list)].sort(), ALL_IDS, `the Chats list fills the window, every agent's chats in it (${JSON.stringify(s0)})`);
          assert.equal(s0.unavailable, '', 'not the App unavailable note');
          // Notifications in Chats (on for everyone) are in this Chats too, and one opens in the window like in Chats.
          await page.waitForFunction(() => document.querySelector('[data-chats] [data-chnotif="qa-note-1"]'), null, { timeout: 15000 }).catch(() => {});
          const nr = await page.evaluate(() => { const n = document.querySelector('[data-chats] [data-chnotif="qa-note-1"]'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
          assert.ok(nr, 'the Notifications alert is listed in Chats');
          await page.touchscreen.tap(nr.x, nr.y); await nap(1200);
          const note = await page.evaluate(() => ({ text: document.querySelector('[data-chats]')?.textContent || '', composer: !!document.querySelector('[data-chats] .ch-compose textarea') }));
          await page.screenshot({ path: path.join(out, `${tag}-chats-icon-alert.png`) });
          report[`${tag}.alert`] = { composer: note.composer, shows: note.text.includes('Your nightly backup finished.') };
          assert.ok(note.text.includes('Your nightly backup finished.'), 'the alert opens in the window');
          assert.equal(await page.evaluate(() => window.__wosNativeBack()), 'thread', 'Back leaves the alert'); await nap(800);
          assert.equal(bar, false, 'no bottom bar (Home, Chats, orb, Messenger, Apps)'); assert.equal(orb, false, 'no orb');
          const box = await page.evaluate(() => { const r = document.querySelector('[data-chats]').getBoundingClientRect(); return { w: r.width, h: r.height }; });
          report[`${tag}.box`] = box;
          assert.ok(box.w >= 410 && box.h >= 860, `full screen (${JSON.stringify(box)})`);
          // Below Android's visible status bar / camera cutout (the app tells the page its height, AppSessionActivity).
          const inset = await page.evaluate(() => { window.__wosCutout(32); return new Promise(r => requestAnimationFrame(() => { const c = document.querySelector('[data-chats]').getBoundingClientRect(), t = document.querySelector('[data-chats] [data-chswitch]')?.getBoundingClientRect(); r({ top: c.top, h: c.height, title: t ? t.top : -1 }); })); });
          report[`${tag}.inset`] = inset;
          assert.ok(inset.top === 32 && inset.title >= 32 && Math.round(inset.top + inset.h) === 915, `Chats starts below a 32 px status bar (${JSON.stringify(inset)})`);
          await page.evaluate(() => window.__wosCutout(0));
          const row = await page.evaluate(() => { const r = document.querySelector('[data-chats] [data-chopen="qa-chat-1"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
          await page.touchscreen.tap(row.x, row.y); await nap(1800);
          const s1 = await state(); report[`${tag}.thread`] = s1;
          await page.screenshot({ path: path.join(out, `${tag}-chats-icon-thread.png`) });
          assert.ok(s1.composer, 'a chat opens with its composer');
          assert.ok(await page.evaluate(() => /Flights are booked/.test(document.querySelector('[data-chats]').textContent)), 'the chat shows its messages');
          assert.equal(await visible(page, '#dock .sec-tile, #dock'), false, 'still no bottom bar in a chat');
          const back1 = await page.evaluate(() => window.__wosNativeBack()); await nap(900);
          const s2 = await state(); report[`${tag}.back`] = { back1, s2 };
          assert.deepEqual([...new Set(s2.list)].sort(), ALL_IDS, `Back returns to the Chats list (${back1})`);
          const back2 = await page.evaluate(() => window.__wosNativeBack()); await nap(500);
          const s3 = await state(); report[`${tag}.backRoot`] = { back2, s3 };
          assert.equal(back2, 'root', 'Back at the list stays put (never exits)');
          assert.deepEqual([...new Set(s3.list)].sort(), ALL_IDS, 'still the list');
          // The title ▾ opens the views (Inbox, Sent, Archived, tags) as on the phone; Sent opens; Back steps back to Inbox.
          const tapSel = async sel => { const p = await page.evaluate(q => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await page.touchscreen.tap(p.x, p.y); await nap(700); };
          await tapSel('[data-chats] [data-chswitch]');
          const views = await page.evaluate(() => { const p = document.querySelector('#chatsSwitch'); return p && !p.hidden ? [...p.querySelectorAll('[data-csview]')].map(b => b.dataset.csview) : null; });
          await page.screenshot({ path: path.join(out, `${tag}-chats-icon-views.png`) });
          report[`${tag}.views`] = views;
          assert.ok(views && views.includes('inbox') && views.includes('sent'), `the title opens the views (${views})`);
          assert.equal(await page.evaluate(() => window.__wosNativeBack()), 'switcher', 'Back closes the views first');
          await tapSel('[data-chats] [data-chswitch]');
          await tapSel('#chatsSwitch [data-csview="sent"]');
          const sentTitle = await page.evaluate(() => document.querySelector('[data-chats] [data-chswitch]')?.textContent.trim());
          report[`${tag}.sentTitle`] = sentTitle;
          assert.match(sentTitle || '', /^Sent/, `Sent opens (${sentTitle})`);
          const back3 = await page.evaluate(() => window.__wosNativeBack()); await nap(700);
          const afterSent = await page.evaluate(() => document.querySelector('[data-chats] [data-chswitch]')?.textContent.trim());
          report[`${tag}.afterSentBack`] = { back3, afterSent };
          assert.match(afterSent || '', /^Inbox/, `Back from Sent returns to Inbox (${back3}, ${afterSent})`);
          // New chat: the + opens an empty chat with its composer; Back returns to the list.
          await page.evaluate(() => window.__wosNativeBack()); await nap(500);
          const plus = await page.$('[data-chats] [data-chnew], [data-chats] .ch-fab, [data-chats] [aria-label="New chat"]');
          report[`${tag}.plus`] = !!plus;
          if (plus) {
            await plus.tap(); await nap(900);
            const nw = await page.evaluate(() => ({ composer: !!document.querySelector('[data-chats] .ch-compose textarea'), head: document.querySelector('[data-chats] .ch-head .ti')?.textContent.trim() }));
            report[`${tag}.newChat`] = nw;
            await page.screenshot({ path: path.join(out, `${tag}-chats-icon-new.png`) });
            assert.ok(nw.composer, 'the + opens a new chat with a composer');
            await page.evaluate(() => window.__wosNativeBack()); await nap(700);
            assert.deepEqual([...new Set((await state()).list)].sort(), ALL_IDS, 'Back from a new chat returns to the list');
          }
          // A reply from this window goes to Wizard like any reply (the run request is refused here, so nothing runs),
          // and the ‹ in the chat's header returns to the list.
          const g = await page.evaluate(() => { const r = document.querySelector('[data-chats] [data-chopen="qa-chat-2"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
          await page.touchscreen.tap(g.x, g.y); await nap(1500);
          await page.fill('[data-chats] .ch-compose textarea', 'Also add apples');
          await nap(300);
          const send = await page.evaluate(() => { const r = document.querySelector('[data-chats] .ch-send').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
          await page.touchscreen.tap(send.x, send.y); await nap(2500);
          const sent = writes.filter(w => /\/v1\/runs/.test(w) && /Also add apples/.test(w));
          report[`${tag}.sent`] = sent.map(w => w.slice(0, 220));
          await page.screenshot({ path: path.join(out, `${tag}-chats-icon-sent.png`) });
          assert.ok(sent.length && sent.every(w => /"session_id":"qa-chat-2"/.test(w)), `the reply is sent into that chat (${sent})`);
          await page.evaluate(() => document.querySelector('[data-chats] .ch-back')?.click()); await nap(900);
          const s4 = await state(); report[`${tag}.chback`] = s4;
          report[`${tag}.tweaksLog`] = await page.evaluate(() => window.__tw); report[`${tag}.writes`] = writes.map(w => w.slice(0, 90));
          assert.ok(!s4.composer && ALL_IDS.every(i => s4.list.includes(i)), `the ‹ returns to the list (${JSON.stringify(s4)})`);
          // Each routed agent's chat (host-profile, container, restricted) opens from this list and a reply goes to that
          // agent's own thread (its agent id rides along), exactly as from the main Wizard's Chats.
          for (const [agentId, , sid, title] of ROUTED) {
            const at = await page.evaluate(id => { const n = [...document.querySelectorAll(`[data-chats] [data-chopen="${id}"]`)].find(x => x.getBoundingClientRect().height > 0); if (!n) return null; n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sid);
            if (!at) { await page.screenshot({ path: path.join(out, `${tag}-missing-${agentId}.png`) }); report[`${tag}.missing.${agentId}`] = await page.evaluate(() => ({ tw: window.__tw, title: document.querySelector('[data-chats] [data-chswitch], [data-chats] .ch-head .ti')?.textContent.trim(), rows: [...document.querySelectorAll('[data-chats] [data-chopen]')].map(n => n.dataset.chopen + ':' + n.getBoundingClientRect().height) })); }
            assert.ok(at, `${agentId}'s chat is in the list`);
            await page.touchscreen.tap(at.x, at.y); await nap(1500);
            const open = await page.evaluate(() => ({ head: document.querySelector('[data-chats] .ch-head .ti')?.textContent.trim(), text: document.querySelector('[data-chats]')?.textContent || document.body.textContent.slice(0, 200), tw: window.__tw }));
            report[`${tag}.open.${agentId}`] = { head: open.head, text: open.text.slice(0, 120) };
            assert.ok(open.head?.startsWith(title) && open.text.includes(`${title} is ready.`), `${agentId}: its chat opens (${open.head})`);
            await page.fill('[data-chats] .ch-compose textarea', `Reply to ${agentId}`); await nap(300);
            const sb = await page.evaluate(() => { const r = document.querySelector('[data-chats] .ch-send').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
            await page.touchscreen.tap(sb.x, sb.y); await nap(2000);
            const runs = writes.filter(w => w.includes(`Reply to ${agentId}`));
            report[`${tag}.routed.${agentId}`] = runs.map(w => w.slice(0, 140));
            assert.ok(runs.length && runs.every(w => (w.includes(`agent=${agentId}`) || w.includes(`"agent":"${agentId}"`)) && w.includes(`"session_id":"${sid}"`)), `${agentId}: the reply goes to its own thread (${runs})`);
            assert.equal(await page.evaluate(() => window.__wosNativeBack()), 'thread'); await nap(700);
          }
          // Past the skin host's 20 s boot guess the window is still Chats, wearing the owner's real switch list.
          await page.waitForFunction(() => performance.now() > 23000, null, { timeout: 40000 });
          const late = await page.evaluate(() => ({ chats: !!document.querySelector('[data-chats] [data-chopen]'), tweaks: document.documentElement.dataset.tweaks, exp: (window.WosExperience?.state?.tweaks || []).filter(t => t.on).map(t => t.id) }));
          report[`${tag}.after23s`] = late;
          assert.ok(late.chats && late.tweaks.split(' ').includes(SWITCH), `still Chats after 23 s (${JSON.stringify(late)})`);
          assert.ok(!writes.some(w => /workspaces/.test(w)), `the main Wizard's desks are untouched (${writes})`);
        } else {
          assert.ok(/App unavailable/.test(s0.unavailable), `switch off: the old note (${JSON.stringify(s0)})`);
          assert.deepEqual(s0.list, [], 'switch off: no Chats list');
        }
        assert.deepEqual(errors, [], 'no page errors');
        await context.close();
      }
      /* ---- Part 3: a plain browser has nothing new ---- */
      {
        const { context, page, errors } = await boot(browser, { on, url: 'index.html?phone', port: false });
        await page.waitForFunction(() => window.__wos && window.WosExperience?.state && !window.WosExperience.state.busy && document.querySelector('.sec-tile'));
        await nap(700);
        const offer = await page.evaluate(() => window.WizHomeScreenApps.canOffer(window.WizCore.apps('mobile').APP.wizard));
        report[`${tag}.browserOffer`] = offer;
        assert.equal(offer, false, 'a plain browser is not offered a Chats icon');
        assert.deepEqual(errors, [], 'no page errors');
        await context.close();
      }
    }
    report.ok = true;
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
