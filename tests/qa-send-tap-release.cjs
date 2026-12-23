'use strict';
// wizard-ux issue 3211 in a real browser: "In an existing iPhone chat, the Send arrow looked enabled with a multiline
// draft and the keyboard open. Tapping it gave no visible feedback, and no send request reached the server." iPhone
// Safari can withhold the click that follows a tap (the tap blurs the field, the keyboard starts closing, the page
// moves); Send used to depend on that click alone. QA_WITHHOLD (default on) plays that part of the iPhone: touch events
// arrive, the click that follows a touch never does. Disposable synthetic box (no write leaves this page).
// Cases, in an existing thread with a three-line draft:
//   phone 390x844 (iPhone user agent, touch): a tap on Send with the click withheld sends once; a tap with the click
//   delivered still sends once (never twice); a finger that slides off Send sends nothing and keeps the draft; Send
//   shows it is pressed while the finger is on it.
//   desktop 1440x900 (mouse click) and desktop 900x800 (touch, click withheld): sends once.
// QA_EXPECT=broken with QA_WEB=<main checkout>/web checks the baseline still fails the withheld-click tap.
// Usage: QA_PLAYWRIGHT=<playwright-core> node tests/qa-send-tap-release.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const repo = path.resolve(__dirname, '..'), web = process.env.QA_WEB || path.join(repo, 'web');
const out = process.env.QA_OUT || path.join(process.env.TMPDIR || '/tmp', 'qa-send-tap-release-evidence');
const origin = 'https://send-tap-3211.test', prefix = '/wizard-os-home/', BROKEN = process.env.QA_EXPECT === 'broken';
const WITHHOLD = process.env.QA_WITHHOLD !== 'off';
const CASES = (process.env.QA_CASES || 'phone-tap,phone-click,phone-slide,desktop-wide,desktop-narrow').split(',');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const DRAFT = 'Line one of the draft\nline two\nline three';
const MSGS = [['user', 'What flights are there on Friday?', 0], ['assistant', 'Two flights on Friday, 9:10 and 14:40.', 30]];
const raw = id => ({ id, title: 'Flight options', runtime: 'direct', status: 'completed', updated_at: iso(now - 6e5), updatedAt: iso(now - 6e5), last_active: (now - 6e5) / 1000,
  message_count: 2, messageCount: 2, preview: MSGS[1][1], preview_role: 'assistant', wizard_last_assistant_at: (now - 6e5) / 1000 });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const SHAPES = {
  'phone-tap': { w: 390, h: 844, phone: true, touch: true, withhold: WITHHOLD, act: 'tap' },
  'phone-click': { w: 390, h: 844, phone: true, touch: true, withhold: false, act: 'tap' },
  'phone-slide': { w: 390, h: 844, phone: true, touch: true, withhold: false, act: 'slide' },
  'desktop-wide': { w: 1440, h: 900, phone: false, touch: false, withhold: false, act: 'click' },
  'desktop-narrow': { w: 900, h: 800, phone: false, touch: true, withhold: WITHHOLD, act: 'tap' },
};
const report = { web, withhold: WITHHOLD, cases: [] };
async function run(browser, name) {
  const S = SHAPES[name], entry = { name, errors: [], runs: 0, foreign: 0 }; report.cases.push(entry);
  const context = await browser.newContext({ viewport: { width: S.w, height: S.h }, isMobile: S.phone, hasTouch: S.touch, deviceScaleFactor: 1, serviceWorkers: 'block',
    ...(S.phone ? { userAgent: IPHONE } : {}) });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ phone }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1',
        'wos.welcome.v1': 'done', 'wos.skin': 'nebula', 'wos.voiceTipSeen': 'true' })) localStorage.setItem(k, v);
    }, { phone: S.phone });
    // The iPhone's part: the click that follows a touch is never delivered (the touch events are).
    if (S.withhold) await context.addInitScript(() => {
      let touchAt = 0; addEventListener('touchend', () => { touchAt = Date.now(); }, true);
      addEventListener('click', e => { if (e.isTrusted && Date.now() - touchAt < 800) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname;
      if (u.origin !== origin) { entry.foreign++; return r.abort(); }
      if (!['GET', 'HEAD'].includes(q.method())) {
        if (p === '/wizard/hermes/v1/runs') { entry.runs++; entry.body = q.postDataJSON(); return r.fulfill({ status: 202, json: { run_id: 'qa-run-' + entry.runs, status: 'queued' } }); }
        return r.fulfill({ json: { ok: true } });
      }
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
      await page.evaluate(() => { const w = Object.values(__wos.wins).find(x => x.app === 'chats'); __wos.chats.openChat(w.id, 'qa-thread'); });
    } else {
      await page.evaluate(() => __wux.openChatsList());
      const row = vis('[data-chopen="qa-thread"]'); await row.waitFor({ timeout: 15000 });
      await row.click(); // opening the thread is not what this checks
    }
    const ta = vis('.ch-thread .ch-compose textarea');
    await ta.waitFor({ timeout: 15000 });
    await vis('.ch-thread').getByText('Two flights on Friday').first().waitFor({ timeout: 10000 });
    await nap(800);
    if (S.touch) await ta.tap(); else await ta.click();
    await ta.fill(DRAFT); await nap(250);
    const send = vis('.ch-thread .ch-compose .ch-send'), b = await send.boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.screenshot({ path: path.join(out, name + '-1-draft.png') });
    if (S.act === 'click') await page.mouse.click(x, y);
    else {
      const cdp = await context.newCDPSession(page);
      const touch = (type, px, py) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: px, y: py, id: 1 }] });
      await touch('touchStart', x, y); await nap(60);
      entry.pressed = await send.evaluate(n => n.classList.contains('is-pressing') || getComputedStyle(n).transform !== 'none');
      if (S.act === 'slide') { for (let i = 1; i <= 6; i++) { await touch('touchMove', x - i * 12, y - i * 20); await nap(16); } }
      await touch('touchEnd');
    }
    await nap(1500);
    entry.draft = await page.evaluate(() => [...document.querySelectorAll('.ch-compose textarea')].filter(n => n.getClientRects().length).map(n => n.value));
    await page.screenshot({ path: path.join(out, name + '-2-after.png') });
    entry.ok = S.act === 'slide' ? entry.runs === 0 && entry.draft.includes(DRAFT) : entry.runs === 1 && !entry.draft.includes(DRAFT) && JSON.stringify(entry.body || {}).includes('line three');
  } finally { await context.close(); }
  return entry;
}
(async () => {
  const browser = await chromium.launch();
  try {
    for (const name of CASES) {
      const e = await run(browser, name).catch(err => { const x = { name, crash: String(err && err.stack || err) }; report.cases.push(x); return x; });
      console.log(`${e.ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify({ runs: e.runs, draft: e.draft, pressed: e.pressed, errors: e.errors, crash: e.crash })}`);
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  const byName = Object.fromEntries(report.cases.map(c => [c.name, c]));
  if (BROKEN) {
    assert.ok(!byName['phone-tap']?.ok, 'baseline: a tap whose click the iPhone withholds sends nothing (the report)');
    console.log('baseline reproduces wizard-ux#3211'); return;
  }
  for (const c of report.cases) {
    assert.ok(!c.crash, `${c.name} ran: ${c.crash}`);
    assert.deepEqual(c.errors, [], `${c.name}: no page errors`);
    assert.equal(c.foreign, 0, `${c.name}: no request left the synthetic box`);
    assert.ok(c.ok, `${c.name}: ${JSON.stringify({ runs: c.runs, draft: c.draft })}`);
    if (SHAPES[c.name].act === 'tap') assert.ok(c.pressed, `${c.name}: Send shows it is pressed under the finger`);
  }
  console.log(`all ${report.cases.length} cases pass · evidence ${out}`);
})().catch(e => { console.error(e); process.exit(1); });
