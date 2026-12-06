'use strict';
// Agents list: 48 px tag pictures inside the existing 60 px rows (wizard-ux issue 2501, switch wizard/tag-pictures-48,
// off by default) in a real browser, disposable synthetic box only. Phone 393x852 and 320x852 (Android) on two skins
// (QA_SKINS, default nebula + grove), Inbox and Sent, plus the desktop AI apps sidebar. Measures every visible row:
//   1. the row is 60 px tall; the circle is 48 px (switch off: 38 px), its tag glyph 48/38 of today's (off: 24 px);
//   2. at 393 px the circle runs x 20..68 and the text and the hairline divider start at x 80 (12 px gap after it);
//   3. a long title ends in an ellipsis before the time; nothing in the row runs past the time or the right edge;
//   4. the status marks (dot, arc) and the time are where they were (same right edge, same size);
//   5. desktop is untouched: the same numbers with the switch on and off.
// QA_SWITCH=off: the same walk and shots with the switch off (the before). With QA_WEB=<origin/main's web> and
// QA_SWITCH=off the report must equal the branch's off report (nothing changes with the switch off).
// Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://tag-pictures-48-2501.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'tag-pictures-48-evidence');
const ON = process.env.QA_SWITCH !== 'off', ID = 'wizard/tag-pictures-48', SW = ON;
const SKINS = (process.env.QA_SKINS || 'nebula,grove').split(',').filter(Boolean);
const ALSO = [...(process.env.QA_ALSO || '').split(',').filter(Boolean), ...(ON ? [ID] : [])];
const DESKTOP = process.env.QA_DESKTOP !== '0', WIDTHS = (process.env.QA_WIDTHS || '393,320').split(',').map(Number), VH = 852;
let VW = WIDTHS[0];
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [
  { id: 'daily', agent: 'hermes', name: '📅 Daily', order: 0 }, { id: 'launch', agent: 'hermes', name: '🚀 WizardOS Launch', order: 1 },
  { id: 'alerts', agent: 'hermes', name: '⚠️ Alerts', order: 2 }, { id: 'ideas', agent: 'hermes', name: '🦄 Ideas', order: 3 },
  // A routed agent's own Daily tag (agent parity: its list draws the same tinted rows).
  { id: 'claude-daily', agent: 'claude', name: '📅 Daily', order: 4 },
].map(c => ({ ...c, createdAt: iso(now - 8e8), archived: false, pinned: false }));
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } },
  { id: 'claude', label: 'Claude', harness: 'claude', privacy: 'standard', status: 'running', appearance: { glyph: 'c', hue: 20 } }];
const fresh = () => ({
  'qa-d1': { title: 'Morning sweep', at: now - 10 * M, channel: 'daily', msgs: [['user', 'Sweep my morning', 0], ['assistant', 'Three things today.', 30]] },
  'qa-d2': { title: 'Evening sweep', at: now - 12 * M, channel: 'daily', msgs: [['user', 'Sweep my evening', 0], ['assistant', 'All clear.', 30]] },
  'qa-launch': { title: 'Launch checklist', at: now - 14 * M, channel: 'launch', msgs: [['user', 'What is left for launch?', 0], ['assistant', 'The press kit.', 30]] },
  'qa-alert': { title: 'Disk almost full', at: now - 16 * M, channel: 'alerts', msgs: [['user', 'Check the disk', 0], ['assistant', '92% used.', 30]] },
  'qa-idea': { title: 'Unicorn ideas', at: now - 18 * M, channel: 'ideas', msgs: [['user', 'Ideas for the weekend', 0], ['assistant', 'Three ideas.', 30]] },
  'qa-long': { title: 'A very long chat title that keeps going well past the time at the right edge of the row', at: now - 19 * M, channel: 'launch', msgs: [['user', 'Long one', 0], ['assistant', 'Yes.', 30]] },
  'qa-plain': { title: 'WHOOP recovery check', at: now - 20 * M, msgs: [['user', 'How did I sleep?', 0], ['assistant', 'Recovery 71%.', 30]] },
  'qa-old': { title: 'Old launch notes', at: now - 6 * D, archived: true, channel: 'launch', msgs: [['user', 'Old notes', 0], ['assistant', 'Old answer', 60]] },
  'qa-sent': { title: 'Book the launch venue', at: now - 2 * 3600e3, channel: 'launch', msgs: [['user', 'Book the launch venue', 0]] },
});
const ROUTED = { 'qa-claude-d': { title: 'Claude morning sweep', at: now - 11 * M, channel: 'claude-daily', msgs: [['user', 'Sweep my morning', 0], ['assistant', 'Two things.', 30]] },
  'qa-claude-plain': { title: 'Claude essay', at: now - 40 * M, msgs: [['user', 'Draft an essay', 0], ['assistant', 'Here is a draft.', 60]] } };
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), ...(s.channel ? { channel: s.channel, tags: [s.channel] } : { tags: [] }) });
const SENT = () => ({ rows: [{ id: 'sent_' + 'e'.repeat(24), at: now - 2 * 3600e3, source: 'orb', text: 'Book the launch venue', route: 'agent', decided_by: 'model', state: 'done', thread_id: 'qa-sent', tags: ['launch'] }], next: null, check: null });
const NOTES = () => [
  { id: 'qa-n-agent', title: 'App updates need a look', message: 'Two apps have updates waiting for your OK.', time: sec - 25 * 60, source: 'agent', priority: 3, read: false, archived: false },
  { id: 'qa-n-mail', title: 'wizard-mail keeps crashing', message: 'wizard-mail keeps restarting.', time: sec - 30 * 60, source: 'agent', tags: ['app:wizard-mail'], from: 'wizard-mail', fromName: 'Mail', priority: 3, read: false, archived: false },
];
const report = { origin, web, switch: ON ? 'on' : 'off', also: ALSO, cases: [] };

// Every visible row of the visible list: geometry as a person sees it.
const ROWS_JS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden';
  const L = [...document.querySelectorAll('.ch-list')].filter(seen), out = { rows: {} }, r = n => n.getBoundingClientRect(), q = v => Math.round(v * 10) / 10;
  for (const list of L) for (const w of list.querySelectorAll('.ch-ib-wrap')) {
    if (!seen(w)) continue;
    const b = w.querySelector('.ch-row'), av = w.querySelector('.ch-ib-av'), ic = av?.querySelector('svg, .ag-sig'), bd = w.querySelector('.ch-ib-bd');
    const t = w.querySelector('.ch-ib-t'), tm = w.querySelector('.ch-ib-meta time'), mk = w.querySelector('.ch-ib-mk'), from = w.querySelector('.ch-ib-from');
    const id = b.dataset.chopen || b.dataset.chrunopen || (b.dataset.chnotif ? 'n:' + b.dataset.chnotif : '') || (b.dataset.chsent ? 's:' + b.dataset.chsentthread : '');
    const bef = getComputedStyle(w, '::before'), hasLine = bef.content !== 'none' && bef.content !== 'normal' && bef.height === '1px';
    const wr = r(w), br = r(b), ar = av ? r(av) : null, ir = ic ? r(ic) : null;
    const sw = ic ? getComputedStyle(ic).strokeWidth : '';
    out.rows[id] = { cls: w.className, h: q(br.height), avW: ar ? q(ar.width) : 0, avH: ar ? q(ar.height) : 0, avL: ar ? q(ar.left) : 0, avR: ar ? q(ar.right) : 0,
      icW: ir ? q(ir.width) : 0, icStroke: sw, tinted: !!av?.classList.contains('ch-ib-ti'), textL: bd ? q(r(bd).left) : 0, fromL: from ? q(r(from).left) : 0, titleL: t ? q(r(t).left) : 0,
      line: hasLine ? q(wr.left + parseFloat(bef.left)) : null, rowR: q(br.right), listR: q(r(list).right),
      titleR: t ? q(r(t).right) : 0, titleClip: t ? t.scrollWidth > t.clientWidth : false, titleEllipsis: t ? getComputedStyle(t).textOverflow : '',
      timeL: tm ? q(r(tm).left) : 0, timeR: tm ? q(r(tm).right) : 0, timeTxt: tm?.textContent || '', mkR: mk ? q(r(mk).right) : 0, mkW: mk ? q(r(mk).width) : 0, mk: mk ? mk.innerHTML.replace(/\s+/g, ' ').slice(0, 120) : '' };
  }
  return out;
};

async function boot(browser, skin, desktop, entry) {
  const threads = fresh(), notes = NOTES();
  const context = await browser.newContext(desktop ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }
    : { viewport: { width: VW, height: VH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.routeWebSocket('**/*', w => w.close());
  const mix = Object.fromEntries(ALSO.map(t => [t, true]));
  await context.addInitScript(({ skin, mix, desktop }) => {
    if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': desktop ? 'desktop' : 'phone', 'wux.shell': desktop ? 'desktop' : 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.channel.v1': 'latest', 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    if (desktop) localStorage.setItem('wos.desktop-view.v1', 'ai-apps');
  }, { skin, mix, desktop });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      if (method === 'PUT' && p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { ...(q.postDataJSON() || {}) } });
      return r.fulfill({ json: { ok: true } });
    }
    if (p === '/notifications/api/items') return r.fulfill({ json: { items: notes } });
    if (p === '/notifications/api/count') return r.fulfill({ json: { unread: notes.length, needs: 0 } });
    if (p === '/notifications/api/marks') return r.fulfill({ json: { marks: {} } });
    if (p.startsWith('/notifications/')) return r.fulfill({ json: {} });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'notifications', name: 'Notifications', type: 'agent', source: 'apps.json' }, { id: 'wizard-mail', name: 'Mail', type: 'app', source: 'apps.json', url: '/wizard-mail/' }] } });
    if (/^\/wizard-mail\//.test(p)) return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: AGENTS } });
    if (p === '/wizard/v1/sent') return r.fulfill({ json: SENT() });
    if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null, stay: [] } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: Object.fromEntries(Object.entries(threads).map(([k, s]) => [`direct:${k}`, k === 'qa-sent' ? { updatedAt: iso(s.at), messageCount: s.msgs.length, status: 'completed', seenAt: s.at + 60e3 } : { updatedAt: iso(s.at), assistantActivityAt: iso(s.at), seenAt: k === 'qa-d1' ? 0 : s.at + 60e3 }])) } } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', migratedAt: iso(now - D), channels: CHANNELS.map(c => ({ ...c, count: Object.values(threads).filter(t => t.channel === c.id).length })), tags: true } });
    if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { schema: 'wizard.channel-reads/1', at: {} } });
    if (p === '/wizard/v1/channels/tags') { const t = threads[u.searchParams.get('sessionId')] || ROUTED[u.searchParams.get('sessionId')]; return r.fulfill({ json: { sessionId: u.searchParams.get('sessionId'), tags: t?.channel ? [t.channel] : [] } }); }
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) {
      const id = u.searchParams.get('channel'), data = Object.entries(threads).filter(([, s]) => s.channel === id).map(([k, s]) => ({ ...raw(k, s), listVersion: 1, agent: '', createdAt: iso(s.at) }));
      return r.fulfill({ json: { object: 'list', data, offset: 0, limit: 100, has_more: false, snapshot: 'snap', window: 'channel', channel: id, order: 'oldest', channel_total: data.length, view: 'list', list_version: 1 } });
    }
    if (p === '/wizard/hermes/api/sessions') {
      const ag = u.searchParams.get('agent') || '';
      if (ag && ag !== 'hermes') return r.fulfill({ json: { data: ag === 'claude' ? Object.entries(ROUTED).map(([k, s]) => raw(k, s)) : [], has_more: false } });
      return r.fulfill({ json: { data: Object.entries(threads).map(([k, s]) => raw(k, s)), has_more: false } });
    }
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) {
      const sid = decodeURIComponent(m[1]), s = threads[sid] || ROUTED[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
      const t0 = s.at / 1000 - 600;
      return r.fulfill({ json: m[2] ? { messages: s.msgs.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw(sid, s) } });
    }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + (desktop ? 'desktop.html' : 'index.html?phone'));
  await page.waitForFunction(desktop => (desktop || window.__wos) && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, desktop)
    .catch(async e => { throw new Error(e.message + ' ' + JSON.stringify(await page.evaluate(() => ({ wos: !!window.__wos, welcome: window.WosWelcome?.active, tweaks: window.WosExperience?.state?.tweaks?.length, busy: window.WosExperience?.state?.busy, url: location.href })))); });
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page };
}

const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;
function checkRows(R, where, A, { w, base }) {
  const rows = Object.entries(R.rows); A.ok(rows.length >= 4, `${where}: rows drawn ${rows.length}`);
  for (const [id, x] of rows) {
    if (/ch-ib-slim/.test(x.cls)) A.ok(near(x.h, 60), `${where} ${id}: the row stays 60 px (${x.h})`);
    if (!x.avW) continue;
    A.ok(x.titleR <= x.rowR - 8, `${where} ${id}: the title stays clear of the right edge (${x.titleR} vs ${x.rowR})`);
    if (x.timeL) A.ok(x.timeR <= x.rowR - 8 && x.timeL > x.textL, `${where} ${id}: the time stays in the row`);
    if (!ON) continue;
    A.ok(near(x.avW, 48) && near(x.avH, 48), `${where} ${id}: the picture is 48 px (${x.avW}x${x.avH})`);
    A.ok(near(x.textL - x.avR, 12), `${where} ${id}: 12 px from the picture to the text (${x.textL - x.avR})`);
    if (w === 393) { A.ok(near(x.avL, 20) && near(x.avR, 68), `${where} ${id}: the picture runs x 20..68 (${x.avL}..${x.avR})`); A.ok(near(x.textL, 80), `${where} ${id}: the text starts at x 80 (${x.textL})`); }
    if (x.line !== null) A.ok(near(x.line, x.textL), `${where} ${id}: the divider starts with the text (${x.line} vs ${x.textL})`);
    if (x.tinted && x.icW) A.ok(near(x.icW, 24 * 48 / 38, 0.8), `${where} ${id}: the tag glyph grows by 48/38 (${x.icW})`);
    const o = base?.rows[id];
    if (o) {
      A.equal(x.mk, o.mk, `${where} ${id}: the same status mark`);
      A.ok(near(x.timeR, o.timeR) && near(x.mkR, o.mkR) && near(x.mkW, o.mkW), `${where} ${id}: the time and mark stay where they were`);
      A.equal(x.icStroke, o.icStroke, `${where} ${id}: the same stroke`);
    }
  }
  const lg = R.rows['qa-long']; A.ok(lg && lg.titleClip && lg.titleEllipsis === 'ellipsis', `${where}: the long title ends in an ellipsis ${JSON.stringify(lg)}`);
}

(async () => {
  const browser = await chromium.launch();
  const offRef = process.env.QA_OFF_REF ? JSON.parse(fs.readFileSync(process.env.QA_OFF_REF, 'utf8')) : null;
  try {
    for (const skin of SKINS) for (const w of WIDTHS) {
      VW = w;
      const entry = { stem: `phone-${skin}-${w}`, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, skin, false, entry);
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${ON ? 'on' : 'off'}-${skin}-${w}-${name}.png`) }); };
      try {
        const A = assert, S = entry.steps, rows = () => page.evaluate(ROWS_JS);
        const curView = () => page.evaluate(() => window.WizCore.chatsSwitcher?.view?.() || '');
        const tapAt = async sel => { await page.evaluate(s => document.querySelector(s)?.scrollIntoView?.({ block: 'nearest' }), sel); const b = await page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await page.touchscreen.tap(b.x, b.y); await nap(700); };
        const view = async v => { for (let i = 0; i < 3 && await curView() !== v; i++) { const pill = page.locator(`[data-csview="${v}"]`).filter({ visible: true }); if (await pill.count()) await pill.first().tap(); else await tapAt('.sec-tile[data-sec="chats"]'); await nap(800); } A.equal(await curView(), v, 'the list shows ' + v); };
        await page.waitForFunction(() => document.querySelector('.sec-tile'));
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-d1"]'), null, { timeout: 20000 });
        await view('inbox'); await nap(800);
        S.inbox = await rows(); await shot('inbox');
        S.html = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
        A.equal(S.html.split(' ').includes(ID), ON, 'the switch is ' + (ON ? 'on' : 'off'));
        const ref = offRef?.cases.find(c => c.stem === entry.stem)?.steps;
        checkRows(S.inbox, `${skin} ${w} Inbox`, A, { w, base: ref?.inbox });
        await view('sent'); await nap(900); S.sent = await rows(); await shot('sent');
        A.ok(Object.keys(S.sent.rows).length >= 1, 'Sent drawn');
        for (const [id, x] of Object.entries(S.sent.rows)) { if (/ch-ib-slim/.test(x.cls)) A.ok(near(x.h, 60), `Sent ${id}: 60 px row (${x.h})`); if (ON && x.avW) A.ok(near(x.avW, 48) && near(x.textL - x.avR, 12), `Sent ${id}: 48 px picture, 12 px gap ${JSON.stringify(x)}`); }
        await view('inbox'); await nap(600);
        A.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
    if (DESKTOP) {
      const entry = { stem: 'desktop-ai-apps', errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, 'nebula', true, entry);
      try {
        await page.waitForFunction(() => document.querySelector('[data-chopen="qa-d1"] .ch-ib-av'), null, { timeout: 20000 }); await nap(1000);
        await page.mouse.move(900, 450); await nap(800);
        entry.steps.side = await page.evaluate(ROWS_JS);
        await page.screenshot({ path: path.join(out, `${ON ? 'on' : 'off'}-desktop-ai-apps.png`) });
        const ref = offRef?.cases.find(c => c.stem === entry.stem)?.steps.side;
        if (ref) for (const [id, x] of Object.entries(entry.steps.side.rows)) { const o = ref.rows[id]; if (!o) continue; for (const k of ['h', 'avW', 'avL', 'textL', 'line', 'icW', 'timeR']) assert.equal(x[k], o[k], `desktop ${id}: ${k} unchanged`); }
        assert.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ switch: ON ? 'on' : 'off', cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
