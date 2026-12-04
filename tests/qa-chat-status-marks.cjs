'use strict';
// Chats status marks (wizard-ux issue 2354, switch wizard/status-marks), in a real browser. Disposable synthetic
// transport only, every write refused or answered locally. Phone 412x915 (Android) and the AI apps desktop's chats pane
// (1440x960), in Nebula (dark) and Light (obsidian-light). Threads (Smart inbox off, so a finished chat he sent into is
// in Inbox and in Sent › Done):
//   s-run        working, read                                  Sent › Working: open arc
//   s-run-needs  working, asks him something                     Sent › Working: arc with an amber dot inside
//   s-run-new    working, a result ready to read                 Sent › Working: arc with a green dot inside
//   s-run-both   working, asks him and a result ready (mixed)    Sent › Working: arc with an amber dot (amber wins)
//   d-new        finished, unread result (he sent into it)       Inbox and Sent › Done: green dot
//   d-needs      finished, needs him (he sent into it)           Inbox and Sent › Done: amber dot
//   d-read       finished and read (he sent into it)             Sent › Done: no mark (Inbox: no mark)
//   i-both       finished, needs him and unread (mixed)          Inbox: amber dot (amber wins)
//   r-<agent>-*  routed host-profile / container / restricted chats: the main agent's marks for the same states
// QA_SWITCH=on (default): the marks above, one per row, Inbox never a spinner, the arc an open (not closed) ring that
// turns, no second unread dot, bold title = unread. QA_SWITCH=off: today's marks (recorded, not asserted beyond "the
// list draws"). Screenshots: QA_OUT/<shell>-<skin>-<on|off>-{inbox,sent}.png.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chat-status-marks-2354.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chat-status-marks-evidence');
const SHELLS = (process.env.QA_SHELLS || 'phone,aiapps').split(','), SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const SW = (process.env.QA_SWITCH || 'on') === 'on', ID = 'wizard/status-marks';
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
const report = { origin, web, switch: SW ? 'on' : 'off', cases: [] };
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shell of SHELLS) for (const skin of SKINS) {
      const phone = shell === 'phone', stem = `${shell}-${skin}-${SW ? 'on' : 'off'}`;
      const entry = { stem, errors: [], refused: [], writes: [] }; report.cases.push(entry);
      const context = await browser.newContext({ viewport: phone ? { width: 412, height: 915 } : { width: 1440, height: 960 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', colorScheme: skin.includes('light') ? 'light' : 'dark', ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' } : {}) });
      try {
        await context.routeWebSocket('**/*', w => w.close());
        const mix = SW ? { [ID]: true } : {};
        await context.addInitScript(({ shell, mix, skin }) => {
          if (window !== top) return;
          if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
          for (const [k, v] of Object.entries({ 'wos.shell': shell === 'phone' ? 'phone' : 'desktop', 'wux.shell': shell === 'phone' ? 'phone' : 'desktop', 'wos.desktop-view.v1': shell === 'aiapps' ? 'ai-apps' : 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
            'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
        }, { shell, mix, skin });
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
        entry.tweakOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
        assert.equal(entry.tweakOn, SW, 'switch worn as asked');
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
        const go = async k => { await vis(`[data-chpill="${k}"]`).click(); await nap(900); };
        await vis('[data-chopen="d-needs"]').waitFor({ timeout: 15000 });
        await page.waitForFunction(() => window.WizLive?.sentLog?.state?.().ok, null, { timeout: 15000 }); await nap(1200);
        entry.inbox = await rows(); await shot('inbox');
        await go('sent'); await vis('[data-chopen="s-run"]').waitFor({ timeout: 8000 }).catch(() => {});
        await nap(600); entry.sent = await rows(); await shot('sent');
        if (SW) {
          for (const [list, want] of Object.entries(WANT)) for (const [id, m] of Object.entries(want)) {
            const got = entry[list][id];
            assert.ok(got, `${list}: ${id} is listed ${JSON.stringify(entry[list])}`);
            assert.equal(got.mark, m, `${list}: ${id} shows ${m || 'no mark'} ${JSON.stringify(got)}`);
            assert.ok(got.dots + got.spins <= (m.startsWith('working-') ? 2 : 1), `${list}: ${id} one mark only ${JSON.stringify(got)}`);
            if (m.startsWith('working')) {
              assert.ok(got.arc, `${list}: ${id} draws the arc`);
              assert.equal(got.arc.cap, 'round', 'round caps');
              assert.ok(Math.abs(parseFloat(got.arc.sw) - 1.67) < 0.02, 'a 1.67 px stroke ' + got.arc.sw);
              assert.ok(Math.abs(got.arc.size - 12) < 0.6, 'a 12 px arc ' + got.arc.size);
              const [on, offLen] = got.arc.dash.split(/[ ,]+/).map(parseFloat), circ = on + offLen, deg = on / circ * 360;
              assert.ok(deg > 270 && deg < 305 && offLen > 1, `an open arc of about 288 degrees, not a closed ring: ${deg}`);
              assert.notEqual(got.arc.anim, 'none', 'the arc turns');
              assert.equal(!!got.inner, m !== 'working', `${id}: inner dot only for the two variants`);
            }
            if (m === 'new' || m === 'working-new') assert.ok(got.weight >= 600, `${id}: unread title is bold ${got.weight}`);
            if (m === 'needs' || m === 'working-needs') assert.ok(got.weight >= 600, `${id}: a row that needs him has the bold title ${got.weight}`);
            if (m === '') assert.ok(got.weight < 600, `${id}: a read row's title is not bold ${got.weight}`);
          }
          // Agent parity: a routed agent's running chat that asks him wears the main agent's mark for the same state where
          // it is listed (Sent › Working: the arc with amber inside; an Inbox: amber, never the arc), and is listed.
          entry.routedRun = Object.keys(ROUTED).map(a => [a, entry.inbox[`r-${a}-run`]?.mark ?? null, entry.sent[`r-${a}-run`]?.mark ?? null]);
          for (const a of Object.keys(ROUTED)) {
            const i = entry.inbox[`r-${a}-run`], st = entry.sent[`r-${a}-run`];
            assert.ok(i || st, `routed ${a}: its running chat is listed`);
            if (st) assert.equal(st.mark, entry.sent['s-run-needs'].mark, `routed ${a} in Sent: the main agent's mark ${JSON.stringify(st)}`);
            if (i) assert.equal(i.mark, 'needs', `routed ${a} in Inbox: amber, no arc ${JSON.stringify(i)}`);
          }
          for (const [id, r] of Object.entries(entry.inbox)) assert.ok(!r.mark.startsWith('working') && !r.spins, `Inbox shows no spinner (${id})`);
          assert.deepEqual([...new Set(Object.values(entry.sent).map(r => r.sec))].sort(), ['sentProcessed', 'sentWorking'], 'Sent keeps Working and Done');
          assert.ok(['s-run', 's-run-needs', 's-run-new', 's-run-both'].every(id => entry.sent[id].sec === 'sentWorking') && ['d-new', 'd-needs', 'd-read'].every(id => entry.sent[id].sec === 'sentProcessed'), 'Working / Done grouping ' + JSON.stringify(entry.sent));
        } else assert.ok(Object.keys(entry.inbox).length && Object.keys(entry.sent).length, 'off: both lists draw');
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; const pages = context.pages(); if (pages[0]) await pages[0].screenshot({ path: path.join(out, stem + '-failure.png') }).catch(() => {}); }
      finally { fs.writeFileSync(path.join(out, `report-${SW ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2)); await context.close(); }
    }
  } finally { await browser.close(); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: SW ? 'on' : 'off', cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n')[0]),
    seen: report.cases.map(c => [c.stem, Object.fromEntries(Object.entries(c.inbox || {}).map(([k, v]) => [k, v.mark])), Object.fromEntries(Object.entries(c.sent || {}).map(([k, v]) => [k, `${v.sec}:${v.mark}`]))]) }, null, 1));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
