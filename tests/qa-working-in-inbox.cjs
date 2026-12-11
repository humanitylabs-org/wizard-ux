'use strict';
// Working chats at the bottom of Inbox (humanitylabs-org/wizard-ux#2799, switch wizard/working-in-inbox, off by default),
// in a real browser. The synthetic box of tests/qa-chat-status-marks.cjs (disposable transport, every write refused or
// answered locally): 4 running chats he sent into, 3 running chats of routed agents (host-profile, container,
// restricted), finished ones. Phone 412x915 and the desktop AI apps chats pane, switch off and on (QA_MODES=off,on).
// Off: Inbox lists no running chat (they wait in Sent). On: Inbox ends with "Working 7" below every Inbox item, Sent's
// working rows (the arc), a tap opens the chat; Sent still lists them. Screenshots: QA_OUT/<shell>-<skin>-<mode>-*.png.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://working-in-inbox-2799.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'working-in-inbox-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula').split(','), MODES = (process.env.QA_MODES || 'off,on').split(',');
const SWITCH = 'wizard/working-in-inbox';
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
const needs = ask => ({ state: 'needs_you', ask }), fyi = ask => ({ state: 'fyi', ask });
const T = {
  's-run': { title: 'Booking the ferry to Vancouver', at: now - 3 * M, status: 'running', msgs: [['user', 'Book the ferry to Vancouver', 0]] },
  's-run-needs': { title: 'Release notes for 0.3.531', at: now - 8 * M, status: 'running', attention: needs('Which date goes on the notes?'), msgs: [['user', 'Write the release notes', 0], ['assistant', 'Which date goes on the notes?', 20]], unseen: true },
  's-run-new': { title: 'Competitor scan for the spring drop', at: now - 15 * M, status: 'running', attention: fyi('First three competitors done.'), msgs: [['user', 'Scan the competitors', 0], ['assistant', 'First three competitors done.', 20]], unseen: true },
  's-run-both': { title: 'Venue shortlist', at: now - 18 * M, status: 'running', attention: needs('Indoor or outdoor?'), msgs: [['user', 'Find venues', 0], ['assistant', 'Indoor or outdoor?', 20]], unseen: true },
  'd-new': { title: 'Size chart for the heavyweight tee', at: now - 50 * M, attention: fyi('Here is the size chart.'), msgs: [['user', 'Make a size chart', 0], ['assistant', 'Here is the size chart.', 30]], unseen: true },
  'd-needs': { title: 'Flights to Tokyo in March', at: now - 70 * M, attention: needs('Window or aisle?'), msgs: [['user', 'Find flights to Tokyo', 0], ['assistant', 'Window or aisle?', 30]] },
  'd-read': { title: 'Grocery order for Saturday', at: now - 90 * M, attention: fyi('Ordered.'), msgs: [['user', 'Order groceries', 0], ['assistant', 'Ordered.', 30]] },
  'i-both': { title: 'Dentist slot for Thursday', at: now - 30 * M, attention: needs('9:00 or 14:00?'), msgs: [['assistant', '9:00 or 14:00?', 0]], unseen: true },
};
// Agent parity (main vs routed): three routed agents (host-profile, container, restricted), each with a running chat that
// asks him, a finished unread one and a finished read one, served by their own ?agent= list. Their rows join the phone's
// and the AI apps pane's Inbox: amber, green or none, never the arc (a routed agent has no Sent).
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }]
  .concat([['host', 'Host ops'], ['container', 'Box'], ['restricted', 'Locked']].map(([id, label]) => ({ id, label, harness: 'hermes', privacy: 'standard', status: 'running', appearance: { glyph: id[0], hue: 120 } })));
const ROUTED = Object.fromEntries(['host', 'container', 'restricted'].map(a => [a, {
  [`r-${a}-run`]: { title: `${a} run`, at: now - 5 * M, status: 'running', attention: needs('Go ahead?'), msgs: [['user', 'Start', 0], ['assistant', 'Go ahead?', 20]], unseen: true },
  [`r-${a}-new`]: { title: `${a} result`, at: now - 25 * M, attention: fyi('Done.'), msgs: [['user', 'Do it', 0], ['assistant', 'Done.', 20]], unseen: true },
  [`r-${a}-read`]: { title: `${a} old`, at: now - 95 * M, attention: fyi('Ok.'), msgs: [['user', 'Hi', 0], ['assistant', 'Ok.', 20]] },
}]));
const routedOf = id => { for (const [a, t] of Object.entries(ROUTED)) if (t[id]) return [a, t[id]]; return null; };
const sid = c => 'sent_' + c.repeat(24);
const SENT = ['s-run', 's-run-needs', 's-run-new', 's-run-both', 'd-new', 'd-needs', 'd-read'].map((t, i) => ({ id: sid('abcdef0'[i]), at: T[t].at, source: 'typed', text: T[t].msgs[0][1], route: 'agent', decided_by: 'owner_words', rules_matched: ['typed'], tags: [], urgent: false, thread_id: t, record_id: null, state: T[t].status === 'running' ? 'running' : 'done', wants_reply: true }));
const raw = (id, s) => ({ id, title: s.title, runtime: 'direct', status: s.status || 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: s.msgs.length, messageCount: s.msgs.length, preview: s.msgs.at(-1)?.[1] || '', preview_role: s.msgs.at(-1)?.[0], ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}),
  ...(s.attention ? { wizard_attention: s.attention } : {}) });
const seenRec = s => ({ updatedAt: iso(s.at), assistantActivityAt: iso(s.unseen ? s.at - M : s.at), seenAt: s.unseen ? 0 : now });
const SEEN = () => ({ state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(T).map(([id, s]) => [`direct:${id}`, seenRec(s)])
  .concat(Object.entries(ROUTED).flatMap(([a, t]) => Object.entries(t).map(([id, s]) => [`agent/${a}/direct:${id}`, seenRec(s)])))) } });
// What each row must show with the switch on (null: the row is not in that list).
const WANT = {
  inbox: { 'd-new': 'new', 'd-needs': 'needs', 'i-both': 'needs', 'd-read': '', ...Object.fromEntries(Object.keys(ROUTED).flatMap(a => [[`r-${a}-new`, 'new'], [`r-${a}-read`, '']])) },
  sent: { 's-run': 'working', 's-run-needs': 'working-needs', 's-run-new': 'working-new', 's-run-both': 'working-needs', 'd-new': 'new', 'd-needs': 'needs', 'd-read': '' },
};
const report = { origin, web, cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) for (const mode of MODES) {
      const phone = shell === 'phone', stem = `${shell}-${skin}-${mode}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', colorScheme: skin.includes('light') ? 'light' : 'dark', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        await context.addInitScript(({ shell, skin, mix }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, skin, mix: mode === 'on' ? { [SWITCH]: true } : {} });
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
          if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
          if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: SENT, next: null, check: null } });
          if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
          if (p === '/wizard/thread-seen') return r.fulfill({ json: SEEN() });
          if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
          if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
          if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
          if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
          if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: u.searchParams.get('channel'), order: 'recent' } });
          if (p === '/wizard/hermes/api/sessions') {
            const ag = u.searchParams.get('agent') || '';
            if (ag && ag !== 'hermes') return r.fulfill({ json: { data: Object.entries(ROUTED[ag] || {}).map(([id, s]) => raw(id, s)), has_more: false } });
            return r.fulfill({ json: { data: Object.entries(T).map(([id, s]) => raw(id, s)), has_more: false } });
          }
          const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
          if (m) {
            const id = decodeURIComponent(m[1]), s = T[id] || routedOf(id)?.[1]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
            const t0 = s.at / 1000 - 600;
            return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(id, s) } });
          }
          return r.fulfill({ json: ownerRead(p) });
        });
        const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
        await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
        await page.waitForFunction(() => (window.__wux || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
        await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
        // (the mouse off the left edge: the AI apps view's Apps sidebar flies out on a hover there)
        if (shell === 'aiapps') { await page.mouse.move(900, 500); await page.waitForFunction(() => document.documentElement.dataset.layout === 'ai-apps', null, { timeout: 15000 }); await nap(2500); }
        else await page.evaluate(() => __wos.openSheet('inbox'));
        const vis = sel => page.locator(sel).filter({ visible: true }).first();
        // Each visible row: its list section, its one mark, the title's weight and the arc's geometry.
        const rows = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('[data-chopen]')), o = {};
          if (!list) return o;
          for (const b of list.querySelectorAll('[data-chopen]')) {
            if (!b.getClientRects().length) continue;
            const wrap = b.closest('.ch-row-wrap'), mk = wrap?.querySelector('.ch-ib-mk'), sec = b.closest('section.ch-sec[data-sec]')?.dataset.sec || '';
            const dots = wrap ? [...wrap.querySelectorAll('.ch-chan-dot, .ch-sm-dot')].filter(n => n.getClientRects().length) : [];
            const spins = wrap ? [...wrap.querySelectorAll('.ch-spin, .ch-sm-arc')].filter(n => n.getClientRects().length) : [];
            const arc = wrap?.querySelector('.ch-sm-arc circle.ch-sm-track');
            const t = wrap?.querySelector('.ch-ib-t'), arcSvg = wrap?.querySelector('svg.ch-sm-arc');
            o[b.dataset.chopen] = { sec, agent: b.closest('[data-agent]')?.dataset.agent || '', mark: mk?.dataset.mark ?? (spins.length ? 'working' : dots.length ? (dots[0].classList.contains('new') ? 'new' : 'needs') : ''), dots: dots.length, spins: spins.length,
              label: mk?.querySelector('[aria-label]')?.getAttribute('aria-label') || '', weight: t ? Number(getComputedStyle(t).fontWeight) : 0,
              arc: arc ? { dash: getComputedStyle(arc).strokeDasharray, cap: getComputedStyle(arc).strokeLinecap, sw: getComputedStyle(arc).strokeWidth, size: parseFloat(getComputedStyle(arcSvg).width), anim: getComputedStyle(arcSvg).animationName } : null,
              inner: wrap?.querySelector('.ch-sm-arc .ch-sm-in') ? getComputedStyle(wrap.querySelector('.ch-sm-arc .ch-sm-in')).fill : '',
              dot: dots[0] ? getComputedStyle(dots[0]).backgroundColor : '' };
          }
          return o;
        });
        const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(400); await page.screenshot({ path: path.join(out, `${stem}-${name}.png`) }); };
        const SWITCH_ID = SWITCH; const go = async k => { await vis(`[data-chpill="${k}"]`).click(); await nap(900); };
        await vis('[data-chopen="d-needs"]').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1500);
        entry.tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
        assert.equal(entry.tweaks.split(' ').includes(SWITCH_ID), mode === 'on', 'switch state ' + entry.tweaks);
        // Each visible row in list order with its section; the Working section's heading and its place.
        const listed = () => page.evaluate(() => {
          const list = [...document.querySelectorAll('.ch-list')].find(n => n.getClientRects().length && n.querySelector('[data-chopen]'));
          if (!list) return { rows: [], head: null };
          const rows = [...list.querySelectorAll('[data-chopen]')].filter(b => b.getClientRects().length).map(b => ({ id: b.dataset.chopen, sec: b.closest('section.ch-sec[data-sec]')?.dataset.sec || '', y: Math.round(b.getBoundingClientRect().top), mark: b.closest('.ch-row-wrap')?.querySelector('.ch-ib-mk')?.dataset.mark || '' }));
          const h = list.querySelector('[data-sec="inboxWorking"] > .ch-sec-h'), r = h?.getBoundingClientRect();
          return { rows, head: h ? { text: h.innerText.replace(/\s+/g, ' ').trim(), expanded: h.getAttribute('aria-expanded'), y: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width) } : null };
        });
        const RUN = ['s-run', 's-run-needs', 's-run-new', 's-run-both', 'r-host-run', 'r-container-run', 'r-restricted-run'];
        entry.inbox = await listed(); await shot('inbox');
        const inb = entry.inbox.rows, work = inb.filter(r => r.sec === 'inboxWorking');
        if (mode === 'off') {
          assert.equal(entry.inbox.head, null, 'off: no Working section in Inbox');
          for (const id of RUN) assert.ok(!inb.some(r => r.id === id), 'off: no running chat in Inbox ' + id);
        } else {
          assert.ok(entry.inbox.head, 'on: Inbox has a Working section');
          assert.equal(entry.inbox.head.text, `Working ${RUN.length}`, 'its heading and count');
          assert.deepEqual(work.map(r => r.id).sort(), [...RUN].sort(), 'every running chat, his and the routed agents\'');
          const lastItem = Math.max(...inb.filter(r => r.sec !== 'inboxWorking').map(r => r.y));
          assert.ok(entry.inbox.head.y > lastItem, 'below every Inbox item');
          for (const r of work) assert.ok(r.mark.startsWith('working'), 'Sent\'s working mark ' + JSON.stringify(r));
          await page.evaluate(() => { const r = [...document.querySelectorAll('[data-sec="inboxWorking"] [data-chopen]')].filter(n => n.getClientRects().length).pop(); r?.scrollIntoView({ block: 'center' }); });
          await shot('inbox-bottom');
          // a tap opens the running chat
          await vis('[data-sec="inboxWorking"] [data-chopen="s-run"]').click(); await nap(900);
          entry.opened = await page.evaluate(() => !!document.querySelector('[data-thread-id="s-run"], [data-chthread="s-run"]') || /Booking the ferry/.test(document.body.innerText));
          assert.ok(entry.opened, 'tapping a Working row opens its chat');
          await page.goBack().catch(() => {}); await nap(400);
        }
        // Sent still lists every running chat (Working stays in Sent too)
        if (phone) await page.evaluate(() => __wos.openSheet('inbox')).catch(() => {});
        await nap(600); await go('sent'); await nap(600);
        entry.sent = await listed(); await shot('sent');
        for (const id of RUN) assert.ok(entry.sent.rows.some(r => r.id === id), 'Sent lists ' + id);
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]),
    seen: report.cases.map(c => [c.stem, c.inbox?.head || null, (c.inbox?.rows || []).map(r => `${r.sec}:${r.id}`).join(' ')]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
