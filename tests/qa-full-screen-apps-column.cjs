'use strict';
// Full screen keeps the Apps column (wizard-ux issue 3237; a bug, on for everyone) in a real browser, on the AI apps
// desktop with a synthetic box (no owner data, every write answered locally), 1440x900, a dark skin (Nebula) and a
// light one (Sepia, with the Mac app's title bar):
//   - AI chats | Messages in Split View: Full screen from the title bar button, Alt+Shift+F, Alt+F and the command
//     palette's Full screen each shows the side in front alone and leaves the Apps column visible and clickable;
//     Half screen, Esc, and Alt+F / the palette again bring the same split back, the column where it was;
//   - in Full screen a click on Calendar in the column shows Calendar alone, still Full screen, the column still there;
//     Half screen brings a split back; Full screen from the app side shows that app alone and Half screen puts the
//     other side back where it was.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_OUT=dir] [QA_WEB=<web dir>] [QA_EXPECT=broken] node tests/qa-full-screen-apps-column.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://full-screen-column.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-full-screen-apps-column');
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const apps = [{ id: 'wizard-calendar', name: 'Calendar', type: 'service', url: '/fixture-app/wizard-calendar', colors: ['#4ccca3', '#62baf0'] },
  { id: 'wizard-messenger', name: 'Messages', type: 'service', url: '/fixture-app/wizard-messenger', colors: ['#4c8ccc', '#62baf0'] }];

async function open(browser, { width, height, phone = false, skin = 'nebula', mac = false }) {
  const now = Date.now(), iso = t => new Date(t).toISOString();
  const row = { id: 'qa-bar', title: 'Synthetic intro call', runtime: 'direct', status: 'idle', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, preview: 'A synthetic reply' };
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(({ phone, skin, mac }) => {
    if (window !== top) return;
    if (mac) window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
    const shell = phone ? 'phone' : 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {}, views: { desktop: 'miguel/ai-apps' } }) })) localStorage.setItem(k, v);
  }, { phone, skin, mac });
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith('/fixture-app/')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Synthetic app</title><body style="margin:0;background:#14141b;color:white;font:16px system-ui"><main style="padding:12px"><button>Synthetic app action</button><input aria-label="Synthetic field"></main></body>' });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Nebula' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Help me reply to the synthetic email', timestamp: now / 1000 - 60 }, { role: 'assistant', content: 'Here is a short synthetic reply.', timestamp: now / 1000 - 50 }] } : { session: row } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
  await page.waitForFunction(() => window.WosExperience?.state && !window.WosExperience.state.busy && (window.__wux || window.__wos), null, { timeout: 20000 });
  await nap(2500);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { ctx, page, errors };
}
const broken = process.env.QA_EXPECT === 'broken';
// what shows: the Apps column, the split, the arrangement buttons, the title bar's app name
const read = () => {
  const r = n => { if (!n || !n.getClientRects().length) return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const vt = document.querySelector('.aad-vt'), s = window.WosAppRail?.state, ex = document.getElementById('exitFull');
  const cal = [...document.querySelectorAll('.aad-vt [data-app]')].find(n => n.dataset.app === 'wizard-calendar');
  const cb = r(cal), hit = cb && document.elementFromPoint(cb.x + cb.w / 2, cb.y + cb.h / 2);
  return { vt: r(vt), vtShown: !!vt && getComputedStyle(vt).display !== 'none' && getComputedStyle(vt).visibility === 'visible',
    calendar: cb, calendarHit: !!hit && cal.contains(hit), split: !!s?.split, left: s?.left || null, right: s?.right || null,
    pressed: [...document.querySelectorAll('.aad-gbar [data-mode]')].map(b => b.dataset.mode + '=' + b.getAttribute('aria-pressed')).join(' '),
    app: document.querySelector('.aad-gbar .aad-gapp')?.textContent || null, exitPill: !!ex && !ex.hidden, mac: document.documentElement.dataset.nativeChrome || null };
};
const away = page => page.mouse.move(900, 600);   // (the column slides out under the pointer: measure it at rest)

async function run(browser, skin, mac) {
  const { ctx, page, errors } = await open(browser, { width: 1440, height: 900, skin, mac });
  const c = { errors, ways: {} };
  // (main, QA_EXPECT=broken: a step the old view can't do is noted by the checks below, not a crash)
  const act = fn => async () => { try { await fn(); } catch (e) { if (!broken) throw e; } };
  if (broken) page.setDefaultTimeout(4000);
  const shot = n => page.screenshot({ path: path.join(out, `desktop-1440-${skin}-${n}.png`) });
  const palette = async () => { await page.locator('.aad-gbar .aad-gfind').click(); await nap(500); await page.keyboard.type('Full screen'); await nap(500); await page.keyboard.press('Enter'); };
  const chatSide = act(() => page.locator('.ch-msgs').filter({ visible: true }).first().click({ position: { x: 40, y: 40 } }));
  await page.evaluate(() => window.__wux.openThread('qa-bar')); await nap(1200);
  await page.evaluate(() => window.WosAppRail.openSplit('wizard-messenger')); await nap(1500);
  await page.evaluate(() => window.__wux.openThread('qa-bar')); await nap(1200);
  await away(page); c.split = await page.evaluate(read);
  await shot('split');
  const ENTER0 = { bar: () => page.locator('.aad-gbar [data-mode="full"]').click(), altShiftF: () => page.keyboard.press('Alt+Shift+KeyF'), altF: () => page.keyboard.press('Alt+KeyF'), palette };
  const LEAVE0 = { bar: () => page.locator('.aad-gbar [data-mode="half"]').click(), altShiftF: () => page.keyboard.press('Escape'), altF: () => page.keyboard.press('Alt+KeyF'), palette };
  const ENTER = Object.fromEntries(Object.entries(ENTER0).map(([k, f]) => [k, act(f)])), LEAVE = Object.fromEntries(Object.entries(LEAVE0).map(([k, f]) => [k, act(f)]));
  for (const way of Object.keys(ENTER)) {
    await chatSide(); await nap(400);
    await ENTER[way](); await nap(1300); await away(page);
    const full = await page.evaluate(read);
    if (way === 'bar') await shot('full');
    await chatSide(); await nap(300);
    await LEAVE[way](); await nap(1500); await away(page);
    c.ways[way] = { full, back: await page.evaluate(read) };
    if (broken && !c.ways[way].back.split) { await LEAVE.bar(); await nap(1200); }
  }
  // a click on Calendar in the column, in Full screen
  await chatSide(); await nap(300);
  await ENTER.bar(); await nap(1300); await away(page);
  const at = (await page.evaluate(read)).calendar;
  if (at) { await act(() => page.mouse.click(at.x + at.w / 2, at.y + at.h / 2))(); await nap(1800); }
  await away(page); await nap(500);
  c.calendar = await page.evaluate(read);
  await shot('full-calendar');
  await LEAVE.bar(); await nap(1800); await away(page);
  c.calendarHalf = await page.evaluate(read);
  // Full screen from the app on the right, then Half screen: the left side back on the left
  const fr = page.frames().find(f => f.url().includes('/fixture-app/wizard-messenger'));
  if (fr) { await act(() => fr.click('input'))(); await nap(500); }
  await ENTER.bar(); await nap(1300); await away(page);
  c.appFull = await page.evaluate(read);
  await LEAVE.bar(); await nap(1800); await away(page);
  c.appHalf = await page.evaluate(read);
  await ctx.close();
  return c;
}

(async () => {
  const browser = await chromium.launch(), report = {};
  try {
    report.nebula = await run(browser, 'nebula', false);
    report.sepia = await run(browser, 'sepia', true);
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 1));
    const fails = [];
    const check = (ok, msg) => { if (!ok) fails.push(msg); };
    for (const [skin, c] of Object.entries(report)) {
      const col = c.split.vt;
      check(c.split.split && c.split.left === 'wizard' && c.split.right === 'wizard-messenger' && col && col.w > 0, `${skin}: AI chats | Messages in Split View with the Apps column`);
      for (const [way, { full, back }] of Object.entries(c.ways)) {
        check(full.vtShown && full.vt && full.vt.w > 0 && full.calendarHit, `${skin} ${way}: Full screen leaves the Apps column visible and clickable (${JSON.stringify(full.vt)})`);
        check(!full.split && full.pressed === 'full=true half=false' && full.app === 'Chats', `${skin} ${way}: Full screen shows the side in front (AI chats) alone (${full.pressed} ${full.app})`);
        check(!full.exitPill, `${skin} ${way}: no stray Exit full screen pill over the title bar`);
        check(back.split && back.left === 'wizard' && back.right === 'wizard-messenger', `${skin} ${way}: leaving Full screen brings AI chats | Messages back (${back.left} | ${back.right})`);
        check(JSON.stringify(back.vt) === JSON.stringify(col), `${skin} ${way}: the Apps column as it was (${JSON.stringify(back.vt)})`);
      }
      check(!c.calendar.split && c.calendar.app === 'Calendar' && c.calendar.pressed === 'full=true half=false' && c.calendar.vt?.w > 0, `${skin}: Calendar from the column shows alone, still Full screen, the column there (${c.calendar.app} ${c.calendar.pressed})`);
      check(c.calendarHalf.split && JSON.stringify(c.calendarHalf.vt) === JSON.stringify(col), `${skin}: Half screen brings a split back, the column as it was`);
      check(!c.appFull.split && c.appFull.app === 'Messages' && c.appFull.vt?.w > 0, `${skin}: Full screen from the app side shows that app alone, the column there (${c.appFull.app})`);
      check(c.appHalf.split && c.appHalf.left === c.calendarHalf.left && c.appHalf.right === c.calendarHalf.right, `${skin}: Half screen puts the other side back where it was (${c.appHalf.left} | ${c.appHalf.right})`);
      check(!c.errors.length, `${skin}: no page errors (${c.errors.join('; ')})`);
    }
    check(report.sepia.split.mac === 'mac', 'sepia: run with the Mac app\'s title bar');
    if (broken) { assert.ok(fails.length, 'expected the broken behaviour'); console.log('broken as expected:\n- ' + fails.join('\n- ')); return; }
    assert.deepEqual(fails, [], fails.join('\n'));
    console.log('ok: every Full screen keeps the Apps column; Calendar from it stays Full screen; Half screen and Esc bring the split back');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
