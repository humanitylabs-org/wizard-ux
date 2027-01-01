'use strict';
// wizard-ux issue 3392 in a real browser: on the desktop the "Sending · New chat" pill sat 1 px over the Inbox | Sent bar.
// Disposable synthetic box (no write leaves this page). A message is really sent from New chat and the box answers in one
// of four ways: never (Sending), 422 (Not sent, with Retry), a dropped connection (waiting), no network at all (offline).
// Desktop 1280x860, 900x800 (the pane under 376 px) and 1680x900 with the pane dragged wider: the pill floats 12 px over
// the bar, on the bar's left edge, clear of the +. Phone 390x844: its own 19 px gap is unchanged.
// QA_EXPECT=broken with QA_WEB=<main checkout>/web checks the baseline gap is 1 px.
// QA_SWITCH=wizard/two-sidebars: with that switch on (its four tabs fill the row).
// Usage: QA_PLAYWRIGHT=<playwright> [QA_CASES=wide,narrow,dragged,phone] [QA_STATES=sending,fail,wait,offline] node tests/qa-send-pill-gap.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '..'), web = process.env.QA_WEB || path.join(repo, 'web');
const out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'qa-send-pill-gap-evidence');
const origin = 'https://send-pill-3392.test', prefix = '/wizard-os-home/', BROKEN = process.env.QA_EXPECT === 'broken';
const CASES = (process.env.QA_CASES || 'wide,narrow,dragged,phone').split(','), STATES = (process.env.QA_STATES || 'sending,fail,wait,offline').split(',');
const SAYS = { sending: /^Sending · New chat/, fail: /^Not sent · .*Retry/, wait: /Retry now/, offline: /online|offline/i };
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MSGS = [['user', 'What flights are there on Friday?', 0], ['assistant', 'Two flights on Friday, 9:10 and 14:40.', 30]];
const raw = id => ({ id, title: 'Flight options', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5), updatedAt: iso(now - 6e5), last_active: (now - 6e5) / 1000,
  message_count: 2, messageCount: 2, preview: MSGS[1][1], preview_role: 'assistant', wizard_last_assistant_at: (now - 6e5) / 1000 });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const SHAPES = {
  wide: { w: 1280, h: 860, phone: false },
  narrow: { w: 900, h: 800, phone: false },
  dragged: { w: 1680, h: 900, phone: false, drag: 120 },
  phone: { w: 390, h: 844, phone: true },
};
const report = { web, cases: [] };
async function run(browser, shape, state) {
  const name = `${shape}-${state}`, S = SHAPES[shape], entry = { name, shape, state, errors: [], foreign: 0 }; report.cases.push(entry);
  const context = await browser.newContext({ viewport: { width: S.w, height: S.h }, isMobile: S.phone, hasTouch: S.phone, deviceScaleFactor: 1, serviceWorkers: 'block',
    ...(S.phone ? { userAgent: IPHONE } : {}) });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ phone, sw }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1',
        'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.voiceTipSeen': 'true',
        ...(sw ? { 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [sw]: true } }) } : {}) })) localStorage.setItem(k, v);
    }, { phone: S.phone, sw: process.env.QA_SWITCH || '' });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname;
      if (u.origin !== origin) { entry.foreign++; return r.abort(); }
      if (q.method() === 'POST' && p === '/wizard/hermes/api/sessions') {
        if (state === 'sending') return; // the box never answers: the message stays in flight
        return state === 'fail' ? r.fulfill({ status: 422, json: { error: 'Synthetic refusal' } }) : r.abort('connectionreset');
      }
      if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ json: { ok: true } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: '' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [] } });
      if (p === '/wizard/v1/channels/read') return r.fulfill({ json: { at: {} } });
      if (p === '/wizard/hermes/api/sessions' && u.searchParams.has('channel')) return r.fulfill({ json: { object: 'list', data: [], has_more: false } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [raw('qa-thread')], has_more: false } });
      const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
      if (m) { const t0 = (now - 6e5) / 1000 - 600; return r.fulfill({ json: m[2] ? { messages: MSGS.map(([role, content, dt]) => ({ role, content, timestamp: t0 + dt })) } : { session: raw('qa-thread') } }); }
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + (S.phone ? 'index.html' : 'desktop.html'));
    await page.waitForFunction(() => (window.__wos?.chats || window.__wux) && !window.WosWelcome?.active, null, { timeout: 20000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const vis = sel => page.locator(sel).filter({ visible: true }).first();
    await page.evaluate(phone => phone ? __wos.openSheet('inbox') : __wux.openChatsList(), S.phone);
    await vis('.ch-list.ch-pills .ch-pbar').waitFor({ timeout: 15000 }); await nap(800);
    if (S.drag) {
      const g = await vis('.aad-grip[data-grip="side"]').boundingBox(), y = g.y + g.height / 2;
      await page.mouse.move(g.x + g.width / 2, y); await page.mouse.down(); await page.mouse.move(g.x + S.drag, y, { steps: 6 }); await page.mouse.up(); await nap(400);
    }
    await vis(S.phone ? '.ch-list .ch-fab' : '.aad-panel .aad-new').click();
    const box = vis('.ch-compose textarea'); await box.waitFor({ timeout: 15000 });
    if (state === 'offline') await context.setOffline(true);
    // The Sending pill shows only until the list knows the new chat (a blink here): keep that moment, in the real pill's own code.
    if (state === 'sending') await page.evaluate(() => { const unsent = WosOutbox.unsent; WosOutbox.unsent = () => unsent().map(it => ({ ...it, sessionId: '' })); });
    await box.fill('Plan the weekend in Lisbon'); await vis('.ch-compose .ch-send').click(); await nap(600);
    if (S.phone) await page.evaluate(() => __wos.openSheet('inbox'));
    await vis('.ch-list.ch-pills > .ch-pill').filter({ hasText: SAYS[state] }).waitFor({ timeout: 40000 }); await nap(700);
    entry.m = await page.evaluate(() => {
      const shown = s => [...document.querySelectorAll(s)].find(n => n.getClientRects().length);
      const box = n => { const r = n.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, h: r.height }; };
      const list = shown('.ch-list.ch-pills'), pill = list.querySelector(':scope > .ch-pill'), plus = shown('.aad-panel .aad-new') || shown('.ch-list .ch-fab');
      return { pill: box(pill), bar: box(list.querySelector('.ch-pbar')), plus: box(plus), list: box(list), tabs: list.querySelectorAll('.ch-ppill').length, words: pill.innerText.replace(/\s+/g, ' ').trim() };
    });
    await page.screenshot({ path: path.join(out, name + '.png') });
    const m = entry.m, near = (a, b) => Math.abs(a - b) <= 0.5;
    entry.gap = +(m.bar.t - m.pill.b).toFixed(1); entry.left = +(m.pill.l - m.bar.l).toFixed(1); entry.pane = m.list.r - m.list.l;
    entry.ok = S.phone ? near(entry.gap, 19) : near(entry.gap, 12) && near(entry.left, 0) && m.pill.b <= m.plus.t && m.pill.r <= m.list.r;
  } finally { await context.close(); }
  return entry;
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const shape of CASES) for (const state of STATES) {
      const e = await run(browser, shape, state).catch(err => { const x = report.cases.at(-1); x.ok = false; x.crash = String(err && err.stack || err); return x; });
      console.log(`${e.ok ? 'PASS' : 'FAIL'} ${e.name} ${JSON.stringify({ gap: e.gap, left: e.left, pane: e.pane, tabs: e.m?.tabs, words: e.m?.words, errors: e.errors, crash: e.crash })}`);
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  for (const c of report.cases) {
    assert.ok(!c.crash, `${c.name} ran: ${c.crash}`);
    assert.deepEqual(c.errors, [], `${c.name}: no page errors`);
    assert.equal(c.foreign, 0, `${c.name}: no request left the synthetic box`);
    if (BROKEN && c.shape !== 'phone') assert.equal(Math.round(c.gap), 1, `${c.name}: baseline, the pill touches the bar (the report)`);
    else assert.ok(c.ok, `${c.name}: gap ${c.gap}, left ${c.left}: ${JSON.stringify(c.m)}`);
  }
  console.log(`all ${report.cases.length} cases pass · evidence ${out}`);
})().catch(e => { console.error(e); process.exit(1); });
