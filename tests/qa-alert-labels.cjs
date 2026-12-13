'use strict';
// Alerts look like alerts (humanitylabs-org/wizard-ux#2867, switch wizard/alert-labels, off by default) in a real browser,
// disposable synthetic box only (every write is answered locally, nothing leaves). Phone 412x892 (QA_W x QA_H; Android) on
// Nebula and the Light skin. Four alerts in Notifications (an agent note, a scheduled job's result, a System notice, an
// app's alert) beside plain chats from the agent:
//   off: every alert row reads exactly as before (the agent's note's sender line is the agent's name, "Wizard");
//   on:  1. each alert row's sender line is an "Alert" chip plus its real source (Notifications, Scheduled job,
//           App updates, Mail), never the agent's name; plain chat rows are unchanged; the chip reads on the skin
//           (contrast >= 3:1) and keeps the row's height;
//        2. opening the agent's alert and tapping Have Wizard handle it starts a chat whose message quotes it as
//           "From alert" (chip) + "Notifications · Disk almost full".
// QA_STAGE=baseline (QA_WEB=<origin/main's web>): the same walk and shots with no assertions.
// Shots and report.json go to QA_OUT. Run: QA_PLAYWRIGHT=<playwright> node tests/qa-alert-labels.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://alert-labels-2867.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'alert-labels-evidence');
const SW = process.env.QA_STAGE !== 'baseline';
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',').filter(Boolean);
const MODES = (process.env.QA_MODES || 'off,on').split(',').filter(Boolean);
let ALSO = [];
const DESKTOP = false, VW = Number(process.env.QA_W || 412), VH = Number(process.env.QA_H || 892);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), sec = Math.floor(now / 1000), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3, D = 864e5;
const CHANNELS = [];
const AGENTS = [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running', appearance: { glyph: 'a', hue: 260 } }];
const fresh = () => ({
  'qa-plain': { title: 'WHOOP recovery check', at: now - 20 * M, msgs: [['user', 'How did I sleep?', 0], ['assistant', 'Recovery 71%.', 30]] },
  'qa-plain2': { title: 'Weekend plan', at: now - 50 * M, msgs: [['user', 'Plan my weekend', 0], ['assistant', 'Three ideas.', 30]] },
});
const ROUTED = {};
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: s.msgs.length, messageCount: s.msgs.length,
  preview: s.msgs.at(-1)?.[1] || '', latest_message: { role: s.msgs.at(-1)?.[0], content: s.msgs.at(-1)?.[1], timestamp: s.at / 1000 }, startedAt: iso(s.at - 6e5), archived: !!s.archived,
  ...(s.msgs.some(m => m[0] === 'assistant') ? { last_assistant_at: iso(s.at) } : {}), tags: [] });
const SENT = () => ({ rows: [], next: null, check: null });
const NOTES = () => [
  { id: 'qa-n-agent', title: 'Disk almost full', message: 'The disk is 92% full.', time: sec - 10 * 60, source: 'agent', tags: [], priority: 4, read: false, archived: false },
  { id: 'qa-n-cron', title: 'Firecrawl credit watch', message: 'Credits are low: 120 left.', time: sec - 25 * 60, source: 'cron', tags: ['cron'], priority: 4, read: false, archived: false },
  { id: 'qa-n-sys', title: 'App updates need a look', message: 'Two apps have updates waiting for your OK.', time: sec - 30 * 60, source: 'agent', tags: [], priority: 3, read: false, archived: false },
  { id: 'qa-n-mail', title: 'wizard-mail keeps crashing', message: 'wizard-mail keeps restarting.', time: sec - 40 * 60, source: 'agent', tags: ['app:wizard-mail'], from: 'wizard-mail', fromName: 'Mail', priority: 3, read: false, archived: false },
];
const report = { origin, web, stage: SW ? 'candidate' : 'baseline', cases: [] };

const ROWS_JS = () => {
  const seen = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).display !== 'none';
  const out = {};
  for (const list of [...document.querySelectorAll('.ch-list')].filter(seen)) for (const w of list.querySelectorAll('.ch-ib-wrap')) {
    if (!seen(w)) continue;
    const b = w.querySelector('.ch-row'), f = w.querySelector('.ch-ib-from'), chip = f?.querySelector('.ch-al-chip');
    const id = b.dataset.chopen || (b.dataset.chnotif ? 'n:' + b.dataset.chnotif : '');
    let bgEl = w, bg = 'rgba(0, 0, 0, 0)'; while (bgEl && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; }
    out[id] = { from: f ? f.textContent.trim() : '', chip: chip ? chip.textContent.trim() : '', chipColor: chip ? getComputedStyle(chip).color : '', chipH: chip ? Math.round(chip.getBoundingClientRect().height) : 0,
      fromH: f ? Math.round(f.getBoundingClientRect().height) : 0, rowH: Math.round(b.getBoundingClientRect().height), rowBg: bg, bell: !!f?.querySelector('.ch-al-mk'), label: b.getAttribute('aria-label') || '' };
  }
  return out;
};
const rgb = c => {
  const s = /color\(srgb ([^)]+)\)/.exec(c);
  if (s) { const [v] = s[1].split('/'); return v.trim().split(/\s+/).map(x => Number(x) * 255); }
  return (/rgba?\(([^)]+)\)/.exec(c) || [, '0,0,0'])[1].split(',').map(Number);
};
const lum = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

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


(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) for (const mode of MODES) {
      ALSO = mode === 'on' ? ['wizard/alert-labels'] : [];
      const on = SW && mode === 'on';
      const entry = { stem: `phone-${skin}-${mode}`, errors: [], steps: {} }; report.cases.push(entry);
      const { context, page } = await boot(browser, skin, false, entry);
      const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(250); await page.screenshot({ path: path.join(out, `${SW ? 'candidate' : 'baseline'}-${skin}-${mode}-${name}.png`) }); };
      try {
        const A = assert, S = entry.steps;
        const tapAt = async sel => { await page.evaluate(s => document.querySelector(s)?.scrollIntoView?.({ block: 'nearest' }), sel); const b = await page.evaluate(s => { const r = [...document.querySelectorAll(s)].find(n => n.getClientRects().length).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await page.touchscreen.tap(b.x, b.y); await nap(800); };
        await page.waitForFunction(() => document.querySelector('.sec-tile'));
        await tapAt('.sec-tile[data-sec="chats"]'); await nap(900);
        await page.waitForFunction(() => document.querySelector('.ch-list [data-chopen="qa-plain"]') && document.querySelector('.ch-list [data-chnotif="qa-n-agent"]'), null, { timeout: 20000 });
        await nap(600);
        S.switchOn = await page.evaluate(() => (document.documentElement.dataset.tweaks || '').split(' ').includes('wizard/alert-labels'));
        S.rows = await page.evaluate(ROWS_JS); await shot('inbox');
        const r = S.rows;
        if (SW) {
          A.equal(S.switchOn, mode === 'on', 'the switch is ' + mode);
          A.equal(r['qa-plain']?.chip, '', 'a plain chat has no chip');
        }
        if (on) {
          const want = { 'n:qa-n-agent': 'Notifications', 'n:qa-n-cron': 'Scheduled job', 'n:qa-n-sys': 'App updates', 'n:qa-n-mail': 'Mail' };
          for (const [id, src] of Object.entries(want)) {
            const x = r[id]; A.ok(x, `row ${id} drawn ` + JSON.stringify(Object.keys(r)));
            A.equal(x.chip, 'Alert', `${id}: the Alert chip`);
            A.equal(x.from, 'Alert' + src, `${id}: the source after the chip (${x.from})`);
            A.ok(!x.from.includes('Wizard'), `${id}: never the agent's name`);
            A.ok(!x.bell, `${id}: the chip replaces the small bell`);
            A.ok(x.label.startsWith('Alert from ' + src), `${id}: read aloud as an alert from ${src} (${x.label})`);
            const cr = contrast(x.chipColor, x.rowBg);
            A.ok(cr >= 3, `${id}: the chip reads on ${skin} (${x.chipColor} on ${x.rowBg}: ${cr.toFixed(2)})`);
            A.ok(x.chipH <= x.fromH + 2, `${id}: the chip fits the sender line (${x.chipH} vs ${x.fromH})`);
            A.equal(x.rowH, r['qa-plain'].rowH, `${id}: same row height as a chat row`);
          }
        } else if (SW) {
          A.equal(r['n:qa-n-agent']?.from, 'Wizard', 'off: the agent note reads Wizard as before');
          for (const id of ['n:qa-n-agent', 'n:qa-n-cron', 'n:qa-n-sys', 'n:qa-n-mail']) A.equal(r[id]?.chip, '', `off: ${id} has no chip`);
        }
        // 2. Have Wizard handle it on the agent's alert: the quote above the composer.
        await tapAt('.ch-list [data-chnotif="qa-n-agent"]'); await nap(900);
        await shot('alert-open');
        await tapAt('[data-chact="resolve"]'); await nap(900);
        S.quote = await page.evaluate(() => { const b = [...document.querySelectorAll('.msg.u .ch-rq b, .ch-reply .ch-reply-t b')].find(n => n.getClientRects().length); return { title: b?.textContent.trim() || '', chip: b?.querySelector('.ch-al-chip')?.textContent.trim() || '' }; });
        await shot('handle-it');
        if (on) {
          A.equal(S.quote.chip, 'From alert', 'the quote starts with the From alert chip ' + JSON.stringify(S.quote));
          A.equal(S.quote.title, 'From alertNotifications · Disk almost full');
        } else if (SW) A.equal(S.quote.title, 'Disk almost full', 'off: the quote is the alert title as before ' + JSON.stringify(S.quote));
        A.equal(entry.errors.length, 0, 'browser errors: ' + entry.errors.join('; '));
        entry.pass = true;
      } catch (e) { entry.failure = e.stack; await page.screenshot({ path: path.join(out, entry.stem + '-failure.png') }).catch(() => {}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); }
  const failed = report.cases.filter(c => !c.pass);
  console.log(JSON.stringify({ stage: report.stage, cases: report.cases.length, passed: report.cases.length - failed.length, failed: failed.map(c => c.stem + ': ' + String(c.failure).split('\n').slice(0, 2).join(' ')) }));
  if (failed.length || !report.cases.length) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
