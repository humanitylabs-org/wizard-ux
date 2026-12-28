'use strict';
// wizard-ux issue 3213 in a real browser: "In desktop AI Chats, the Inbox/Sent tabs and the round New chat (+) button sit
// slightly lower than the message box. Keep the message box where it is and move the tabs and sidebar + up so all three
// share the same horizontal centreline." Disposable synthetic box (no write leaves this page), an open thread.
// Cases: desktop 1440x900 and desktop 900x800 (below ONE.from): the Inbox/Sent bar, the sidebar's New chat + and the
// message box share one centreline (within 1 px), the message box stays 24 px above the pane's bottom, the bar and +
// keep their 48 px size and the bar its gap to the +. Phone 390x844: the phone's bar keeps its place (25 px up).
// QA_EXPECT=broken with QA_WEB=<main checkout>/web checks the baseline is off by 11 px.
// Usage: QA_PLAYWRIGHT=<playwright-core> node tests/qa-chats-foot-align.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '..'), web = process.env.QA_WEB || path.join(repo, 'web');
const out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'qa-chats-foot-align-evidence');
const origin = 'https://foot-align-3213.test', prefix = '/wizard-os-home/', BROKEN = process.env.QA_EXPECT === 'broken';
const CASES = (process.env.QA_CASES || 'desktop-wide,desktop-narrow,phone').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const MSGS = [['user', 'What flights are there on Friday?', 0], ['assistant', 'Two flights on Friday, 9:10 and 14:40.', 30]];
const raw = id => ({ id, title: 'Flight options', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5), updatedAt: iso(now - 6e5), last_active: (now - 6e5) / 1000,
  message_count: 2, messageCount: 2, preview: MSGS[1][1], preview_role: 'assistant', wizard_last_assistant_at: (now - 6e5) / 1000 });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const SHAPES = {
  'desktop-wide': { w: 1440, h: 900, phone: false, x: [72, 288, 376] },
  'desktop-narrow': { w: 900, h: 800, phone: false, x: [12, 232, 256] },
  phone: { w: 390, h: 844, phone: true },
};
const report = { web, cases: [] };
async function run(browser, name) {
  const S = SHAPES[name], entry = { name, errors: [], foreign: 0 }; report.cases.push(entry);
  const context = await browser.newContext({ viewport: { width: S.w, height: S.h }, isMobile: S.phone, hasTouch: S.phone, deviceScaleFactor: 1, serviceWorkers: 'block',
    ...(S.phone ? { userAgent: IPHONE } : {}) });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ phone }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1',
        'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.voiceTipSeen': 'true' })) localStorage.setItem(k, v);
    }, { phone: S.phone });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname;
      if (u.origin !== origin) { entry.foreign++; return r.abort(); }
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
    if (S.phone) {
      await page.evaluate(() => __wos.openApp(WizCore.apps('mobile').APPS.find(app => app.id === 'wizard')));
      await page.waitForFunction(() => Object.values(__wos.wins).some(win => win.app === 'chats'));
      await vis('.ch-list.ch-pills .ch-pbar').waitFor({ timeout: 15000 }); await nap(800);
      entry.m = await page.evaluate(() => {
        const bar = [...document.querySelectorAll('.ch-list.ch-pills > .ch-pdock > .ch-pbar')].find(n => n.getClientRects().length);
        return { barBottom: getComputedStyle(bar).bottom, barH: bar.getBoundingClientRect().height };
      });
      await page.screenshot({ path: path.join(out, name + '.png') });
      entry.ok = entry.m.barBottom === '25px';
      return entry;
    }
    await page.evaluate(() => __wux.openChatsList());
    const row = vis('[data-chopen="qa-thread"]'); await row.waitFor({ timeout: 15000 });
    await row.click();
    await vis('.ch-thread .ch-compose textarea').waitFor({ timeout: 15000 });
    await vis('.ch-thread').getByText('Two flights on Friday').first().waitFor({ timeout: 10000 });
    await nap(1000);
    entry.m = await page.evaluate(() => {
      const shown = s => [...document.querySelectorAll(s)].find(n => n.getClientRects().length);
      const box = n => { const r = n.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, h: r.height, w: r.width, cy: (r.top + r.bottom) / 2 }; };
      const compose = shown('.ch-thread .ch-compose'), field = compose.querySelector('.ch-row2'), pane = compose.closest('.ch-thread');
      const bar = shown('.aad-chan .ch-list.ch-pills > .ch-pdock > .ch-pbar'), plus = shown('.aad-panel .aad-new'), pills = [...bar.querySelectorAll('.ch-ppill')].map(n => n.textContent.trim());
      return { field: box(field), pane: box(pane), bar: box(bar), plus: box(plus), pills, attach: !!compose.querySelector('.ch-attach') };
    });
    await page.screenshot({ path: path.join(out, name + '.png') });
    await page.screenshot({ path: path.join(out, name + '-foot.png'), clip: { x: 0, y: S.h - (S.w < 1100 ? 260 : 160), width: S.w, height: S.w < 1100 ? 260 : 160 } });
    const m = entry.m;
    entry.off = { bar: +(m.bar.cy - m.field.cy).toFixed(1), plus: +(m.plus.cy - m.field.cy).toFixed(1) };
    entry.ok = Math.abs(entry.off.bar) <= 1 && Math.abs(entry.off.plus) <= 1;
  } finally { await context.close(); }
  return entry;
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const name of CASES) {
      const e = await run(browser, name).catch(err => { const x = { name, crash: String(err && err.stack || err) }; report.cases.push(x); return x; });
      console.log(`${e.ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify({ off: e.off, m: e.m, errors: e.errors, crash: e.crash })}`);
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const byName = Object.fromEntries(report.cases.map(c => [c.name, c]));
  if (BROKEN) {
    assert.ok(byName['desktop-wide']?.off?.bar >= 5, 'baseline: the Inbox/Sent bar sits lower than the message box (the report)');
    console.log('baseline reproduces wizard-ux#3213'); return;
  }
  for (const c of report.cases) {
    assert.ok(!c.crash, `${c.name} ran: ${c.crash}`);
    assert.deepEqual(c.errors, [], `${c.name}: no page errors`);
    assert.equal(c.foreign, 0, `${c.name}: no request left the synthetic box`);
    if (c.name === 'phone') { assert.ok(c.ok, `phone: the bar keeps its place (25 px up): ${JSON.stringify(c.m)}`); continue; }
    const m = c.m;
    assert.ok(c.ok, `${c.name}: tabs, + and message box share one centreline (±1 px): ${JSON.stringify(c.off)}`);
    assert.equal(Math.round(m.pane.b - (m.field.b)), 24, `${c.name}: the message box stays 24 px above the pane bottom`);
    assert.equal(Math.round(m.bar.h), 48, `${c.name}: the tab bar keeps its 48 px height`);
    assert.equal(Math.round(m.plus.h), 48, `${c.name}: the + keeps its 48 px size`);
    // horizontal places (the bar 288 px, or the room less 12 px each side, wizard-ux issue 3293): [bar left, bar width, + left]
    assert.deepEqual([m.bar.l, m.bar.w, m.plus.l].map(Math.round), SHAPES[c.name].x, `${c.name}: horizontal places and sizes kept`);
    assert.deepEqual(m.pills, ['Inbox', 'Sent'], `${c.name}: Inbox and Sent are still the tabs`);
    assert.ok(m.attach, `${c.name}: the + inside the message box is still there`);
  }
  console.log(`all ${report.cases.length} cases pass · evidence ${out}`);
})().catch(e => { console.error(e); process.exit(1); });
