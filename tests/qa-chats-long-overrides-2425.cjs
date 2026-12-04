'use strict';
// wizard-ux issue 2425 in a real browser, disposable synthetic box only: a phone (412x915) and a desktop (1280x800)
// on one Wizard whose snooze records (thread-dispositions) are many, behind a proxy that refuses a request URL over
// 8 KB with HTTP 414, as the phone-facing ingress did. A chat started on the desktop must show on the phone and one
// started on the phone must show on the desktop, on a list refresh and after a reload, and no list read may stay
// refused. QA_WEB=<another web/ dir> runs a baseline. Shots and report.json go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = process.env.QA_ORIGIN || 'https://chats-long-overrides-2425.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'chats-long-overrides-evidence');
const URL_MAX = Number(process.env.QA_URL_MAX || 8192), RECORDS = Number(process.env.QA_RECORDS || 400);
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms)), M = 60e3;
// The box: a few chats, and many snooze records for older synthetic chats (each un-snooze writes one, forever).
const threads = {
  'qa2425-garden': { title: 'Garden plan', at: now - 50 * M },
  'qa2425-weather': { title: 'Weather tomorrow', at: now - 90 * M },
};
const dispositions = Object.fromEntries(Array.from({ length: RECORDS }, (_, i) => {
  const id = 'qa2425_disposition_' + String(i).padStart(4, '0');
  return [`direct:${id}`, { deferred: i % 10 === 0, updatedAt: iso(now - i * 5 * M), agent_id: 'hermes', session_id: id }];
}));
const raw = (sid, s) => ({ id: sid, title: s.title, runtime: 'direct', status: 'completed', source: 'wizard-mobile', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000,
  message_count: 2, messageCount: 2, preview: 'Synthetic answer', latest_message: { role: 'assistant', content: 'Synthetic answer', timestamp: s.at / 1000 },
  last_assistant_at: iso(s.at), startedAt: iso(s.at - 6e5), archived: false, tags: [] });
const report = { origin, web, urlMax: URL_MAX, records: RECORDS, devices: {} };

async function device(browser, kind) {
  const phone = kind === 'phone', d = report.devices[kind] = { lists: 0, refused: 0, longest: 0, errors: [] };
  const context = await browser.newContext(phone
    ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ phone }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {} }) })) if (localStorage.getItem(k) == null) localStorage.setItem(k, v);
  }, { phone });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (p === '/wizard/hermes/api/sessions') {
      d.lists++; d.longest = Math.max(d.longest, q.url().length);
      // The ingress: a request target over 8 KB never reaches the box.
      if (q.url().length > URL_MAX) { d.refused++; return r.fulfill({ status: 414, contentType: 'text/html', body: '<html><body>414 Request-URI Too Large</body></html>' }); }
      const all = Object.entries(threads).sort((a, b) => b[1].at - a[1].at), build = 'b' + all.length;
      if (u.searchParams.get('agent')) return r.fulfill({ json: { data: [], has_more: false } });
      if (u.searchParams.get('fields') === 'slim') return r.fulfill({ json: { object: 'list', fields: 'slim', account_scope: 'qa', build, snapshot: 's-' + build, has_more: false, archive_cursor: null, list_version: 1, window: 'archive-50',
        data: all.map(([k, s]) => ({ id: k, agent: 'hermes', title: s.title, preview: 'Synthetic answer', status: 'completed', cardTime: iso(s.at), archived: false })) } });
      if (u.searchParams.get('window') === 'archive-50') return r.fulfill({ json: { object: 'list', list_version: 1, window: 'archive-50', build, snapshot: 's-' + build, has_more: false,
        archive_total: 0, archive_returned: 0, archive_cursor: null, data: all.map(([k, s]) => ({ ...raw(k, s), listVersion: 1 })) } });
      return r.fulfill({ json: { data: all.map(([k, s]) => raw(k, s)), has_more: false } });
    }
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
      return r.fulfill({ status: 403, json: { error: 'QA refuses this write' } });
    }
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'No synthetic static asset' });
    }
    if (p === '/wizard/thread-dispositions') return r.fulfill({ json: { state: dispositions } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/agents') return r.fulfill({ json: { agents: [{ id: 'hermes', label: 'Wizard', harness: 'hermes', privacy: 'standard', is_default: true, status: 'running' }] } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] } });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const sid = decodeURIComponent(m[1]), s = threads[sid]; if (!s) return r.fulfill({ status: 404, json: { error: 'missing' } });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Synthetic question', timestamp: s.at / 1000 - 60 }, { role: 'assistant', content: 'Synthetic answer', timestamp: s.at / 1000 }] } : { session: raw(sid, s) } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => d.errors.push(e.message));
  const open = async () => {
    await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
    await page.waitForFunction(() => window.WizLive && !window.WosWelcome?.active);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' }).catch(() => {});
    if (phone) { await page.waitForFunction(() => document.querySelector('.sec-tile[data-sec="chats"]')); await nap(600); await page.click('.sec-tile[data-sec="chats"]'); }
    await page.waitForFunction(() => document.querySelector('[data-chopen="qa2425-garden"]'));
    await nap(800);
  };
  await open();
  // Polls run every few seconds; ask now, as the next poll would, twice so the snooze records are loaded.
  const refresh = async () => { for (let i = 0; i < 2; i++) { await page.evaluate(() => window.WizLive.refresh()); await nap(500); } };
  await refresh();
  const shows = id => page.evaluate(id => { const n = document.querySelector(`[data-chopen="${id}"]`); return !!n && n.getClientRects().length > 0; }, id);
  const state = () => page.evaluate(() => ({ error: window.WizLive.error, ok: window.WizLive.ok, cached: window.WizLive.cached }));
  const shot = name => page.screenshot({ path: path.join(out, `${kind}-${name}.png`) });
  return { page, context, open, refresh, shows, state, shot, d };
}

(async () => {
  const browser = await chromium.launch();
  const steps = report.steps = {};
  try {
    const desktop = await device(browser, 'desktop'), phone = await device(browser, 'phone');
    // 1. Started on the desktop: shows on the phone after its list refresh.
    threads['qa2425-from-desktop'] = { title: 'Started on desktop', at: Date.now() };
    await phone.refresh();
    steps.phoneSeesDesktop = { shows: await phone.shows('qa2425-from-desktop'), ...(await phone.state()) }; await phone.shot('1-refresh');
    // 2. Started on the phone: shows on the desktop after its list refresh.
    threads['qa2425-from-phone'] = { title: 'Started on phone', at: Date.now() };
    await desktop.refresh();
    steps.desktopSeesPhone = { shows: await desktop.shows('qa2425-from-phone'), ...(await desktop.state()) }; await desktop.shot('2-refresh');
    // 3. Reload both: the stored snooze records and the stored list must not leave either stuck.
    threads['qa2425-after-reload'] = { title: 'Started after reload', at: Date.now() };
    for (const [name, dev] of Object.entries({ phone, desktop })) {
      await dev.open(); await dev.refresh();
      steps[name + 'Reload'] = { all: await Promise.all(['qa2425-from-desktop', 'qa2425-from-phone', 'qa2425-after-reload'].map(dev.shows)), ...(await dev.state()) };
      await dev.shot('3-reload');
    }
    for (const dev of [phone, desktop]) await dev.context.close();
    assert.ok(steps.phoneSeesDesktop.shows, 'the desktop chat shows on the phone');
    assert.ok(steps.desktopSeesPhone.shows, 'the phone chat shows on the desktop');
    for (const k of ['phoneReload', 'desktopReload']) { assert.deepEqual(steps[k].all, [true, true, true], k); assert.equal(steps[k].error, '', k + ' list error'); }
    for (const [k, d] of Object.entries(report.devices)) assert.equal(d.errors.length, 0, k + ' browser errors: ' + d.errors.join('; '));
    report.pass = true;
  } catch (e) { report.failure = e.stack; }
  finally { fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
  console.log(JSON.stringify({ pass: !!report.pass, steps, devices: report.devices, failure: report.failure && report.failure.split('\n').slice(0, 2).join(' ') }));
  if (!report.pass) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
