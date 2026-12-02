'use strict';
// wizard-ux issue 2307 in a real browser: Settings opened on Home stays open (same page, same scroll) after
// Home → Chats → Home, on the phone (412x915: bar tap, swipe, the Messenger and Apps slots) and on the desktop
// (1440x900). Back still closes it one layer at a time. Synthetic transport only (no box is reached).
// Run: QA_PLAYWRIGHT=<playwright> node tests/qa-settings-roundtrip.cjs  (QA_WEB=<web dir> to try another build)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://settings-roundtrip.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'settings-roundtrip-evidence');
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/' }, { id: 'notes', name: 'Notes', url: '/notes/' }].map(a => ({ ...a, kind: 'app', source: 'apps.json' }));

async function shell(browser, phone, view = '') {
  const context = await browser.newContext(phone
    ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const errors = [];
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(([phone, view]) => {
    if (window !== top) return;
    const seed = { 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.desk-tour.v1': 'done', 'wux.desk.homeOpen': 'true' };
    if (view) { seed['wos.desktop-view.v1'] = view; seed['wos.desktop-view-migration.v1'] = 'done'; }
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, [phone, view]);
  const prefs = { migrations: { 'launcher-seed-v1': true } };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: p === '/wizard/v1/ui-preferences' ? prefs : { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS } });
    if (p === '/messenger/' || p === '/notes/') return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${p}</title><body style="background:#123;color:#fff">${p}</body>` });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
  if (phone) await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  else await page.waitForSelector('[data-home-settings]', { state: 'visible', timeout: 30000 });
  await nap(1200);
  return { context, page, errors };
}

/* ---- phone ---- */
const P = {
  state: page => page.evaluate(() => {
    const st = document.getElementById('settings'), body = document.getElementById('settingsBody'), dev = document.getElementById('device') || document.querySelector('.device');
    const r = st.getBoundingClientRect();
    const onScreen = st.classList.contains('open') && !st.inert && r.left > -5 && r.right < innerWidth + 5 && getComputedStyle(st).visibility !== 'hidden';
    return { open: onScreen && window.__wos.sheet === 'settings', sheet: window.__wos.sheet, page: body.dataset.settingsPage || '', scroll: body.scrollTop, idx: window.__wos.idx, sec: document.querySelector('#dock .sec-tile[aria-current="page"]')?.dataset.sec || '' };
  }),
  tile: async (page, sec) => { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).first().tap(); await nap(900); },
  openSettings: async page => {
    await page.evaluate(() => window.__wos.openSettings());
    await nap(700);
    // a sub-page, scrolled a little
    const sub = await page.evaluate(() => { const bs = [...document.querySelectorAll('#settingsBody button[data-st-page]')]; const b = bs.find(x => /appearance|look|chats/.test(x.dataset.stPage)) || bs[0]; if (!b) return ''; b.click(); return b.dataset.stPage; });
    await nap(500);
    await page.evaluate(() => { const b = document.getElementById('settingsBody'); b.scrollTop = Math.min(140, b.scrollHeight - b.clientHeight); });
    await nap(200);
    return sub;
  },
  swipe: async (page, dx) => {
    // the desk area's sideways swipe (real CDP touches)
    const cdp = await page.context().newCDPSession(page);
    const box = await page.evaluate(() => { const r = document.getElementById('dock').getBoundingClientRect(); return { y: r.top + r.height / 2 }; });
    const y = box.y, x0 = dx < 0 ? 80 : 40, steps = 6; // on the Home tile (the Messenger tile's own hold is not this test)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dx * i / steps, y }] }); await nap(12); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await nap(900);
  },
};

(async () => {
  const browser = await chromium.launch(), report = [], failures = [];
  const check = (name, fn) => { try { fn(); report.push(['PASS', name]); } catch (e) { failures.push(name); report.push(['FAIL', name, e.message.split('\n')[0]]); } };
  try {
    const { context, page, errors } = await shell(browser, true), steps = {};
    if (process.env.QA_DEBUG) console.log(await page.evaluate(() => JSON.stringify([...document.querySelectorAll('#dock .sec-tile, #orbWrap')].map(b => [b.dataset.sec || b.id, Math.round(b.getBoundingClientRect().left), Math.round(b.getBoundingClientRect().right)]))));
    // Open Chats once so the Chats desk exists, and the Messenger slot app, then go Home.
    await P.tile(page, 'chats'); await P.tile(page, 'slot'); await P.tile(page, 'apps');
    await page.evaluate(() => [...document.querySelectorAll('[data-apopen="notes"], button.lapp[data-app="notes"]')].find(b => b.offsetParent)?.click()); await nap(1200);
    steps.apps = await P.state(page);
    await P.tile(page, 'home');
    for (const [name, go] of [
      ['bar tap Chats', async () => { await P.tile(page, 'chats'); }],
      ['bar tap Messenger slot', async () => { await P.tile(page, 'slot'); }],
      ['swipe to Chats', async () => { await P.swipe(page, -30); }],
      ['bar tap Apps', async () => { await P.tile(page, 'apps'); }],
    ]) {
      await P.openSettings(page);
      const before = await P.state(page);
      await page.screenshot({ path: path.join(out, `phone-${name.replace(/\W+/g, '-')}-1-before.png`) });
      await go();
      const away = await P.state(page);
      await P.tile(page, 'home');
      const after = await P.state(page);
      await page.screenshot({ path: path.join(out, `phone-${name.replace(/\W+/g, '-')}-2-after.png`) });
      check(`phone ${name}: left Home (${JSON.stringify(away)})`, () => assert.notEqual(away.idx, before.idx));
      check(`phone ${name}: Settings open on Home again, same page and scroll (${JSON.stringify(before)} → ${JSON.stringify(after)})`, () => {
        assert.equal(after.idx, before.idx); assert.ok(before.open, 'opened'); assert.ok(after.open, 'still open');
        assert.equal(after.page, before.page); assert.ok(Math.abs(after.scroll - before.scroll) < 2, 'scroll kept');
      });
      // Back: the sub-page goes up one level, then Settings closes, then Back stays on Home.
      await page.evaluate(() => history.back()); await nap(600);
      const up = await P.state(page);
      await page.evaluate(() => history.back()); await nap(600);
      const closed = await P.state(page);
      await page.evaluate(() => history.back()); await nap(600);
      const still = await P.state(page);
      check(`phone ${name}: Back goes one level up (${JSON.stringify(up)}), then closes Settings (${JSON.stringify(closed)}), then stays Home (${JSON.stringify(still)})`, () => {
        assert.ok(up.open); assert.equal(up.page, '');
        assert.equal(closed.open, false); assert.equal(closed.idx, before.idx);
        assert.equal(still.open, false); assert.equal(still.idx, 0);
      });
    }
    check(`phone: an app opened from the Apps selector is the Apps section (${JSON.stringify(steps.apps)})`, () => assert.equal(steps.apps.sec, 'apps'));
    check('phone: no page errors', () => assert.deepEqual(errors, []));
    await context.close();
    // Desktop: Settings from Home is the centred panel (wizard-ux#777); Home → a desk with Chats → Home keeps it.
    for (const view of ['ai-apps', 'classic']) {
      const { context, page, errors } = await shell(browser, false, view);
      const D = () => page.evaluate(() => {
        const s = document.getElementById('dsettings'), r = s?.getBoundingClientRect(), body = s?.querySelector('[data-settings-page]') || s?.querySelector('.st-inner')?.parentNode;
        const home = !!window.__wux?.homeOpen;
        return { open: !!s && !s.hidden && r.width > 0, modal: !!s?.classList.contains('is-modal'), page: body?.dataset.settingsPage || '', scroll: Math.round(s?.querySelector('.st-page')?.scrollTop || 0), home, chats: !!document.querySelector('.win .pane-list, .win[data-app="chats"]')?.getClientRects().length };
      });
      // Classic: a second desktop, so ⌥1 goes to a desktop that is not the current one (goWs's own path, not leaveHome).
      if (view === 'classic') { await page.keyboard.press('Alt+KeyT'); await nap(700); await page.keyboard.press('Alt+Backquote'); await nap(700); }
      await page.evaluate(() => document.querySelector('[data-home-settings]').click()); await nap(800);
      await page.evaluate(() => { const b = [...document.querySelectorAll('#dsettings button[data-st-page]')].find(x => /chats/.test(x.dataset.stPage)); b?.click(); }); await nap(500);
      await page.evaluate(() => { const p = document.querySelector('#dsettings .st-page'); if (p) p.scrollTop = 120; }); await nap(200);
      const before = await D();
      await page.screenshot({ path: path.join(out, `desktop-${view}-1-before.png`) });
      // The AI apps view (the default) has Settings over every page (html[data-settings-over]): it covers the page and the
      // view holds its keys while it is open, so it cannot be left with Settings open; it stays as it was. Classic has a
      // Home: ⌥` goes to the last desk (Chats) and back, ⌥1 to desktop 1.
      const over = view === 'ai-apps';
      check(`desktop ${view}: Settings from Home is the centred panel (${JSON.stringify(before)})`, () => { assert.ok(before.open && before.modal); assert.equal(before.page, 'chats'); if (!over) assert.ok(before.home); });
      if (over) { const reach = await page.evaluate(() => [...document.querySelectorAll('button, a[href]')].filter(b => { const r = b.getBoundingClientRect(); if (!r.width || document.getElementById('dsettings').contains(b)) return false; const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && b.contains(e); }).length); check(`desktop ${view}: no control outside Settings is reachable while it is open (${reach})`, () => assert.equal(reach, 0)); }
      for (const [name, keys] of [['⌥` to the last desk and ⌥` Home', ['Alt+Backquote', 'Alt+Backquote']], ['⌥1 to desktop 1 (not the current one in classic) and ⌥` Home', ['Alt+Digit1', 'Alt+Backquote']]]) {
        await page.keyboard.press(keys[0]); await nap(700);
        const away = await D();
        await page.keyboard.press(keys[1]); await nap(700);
        const after = await D();
        if (over) check(`desktop ${view} ${name}: Settings stays the centred panel, same page and scroll (${JSON.stringify(away)} → ${JSON.stringify(after)})`, () => {
          for (const x of [away, after]) { assert.ok(x.open && x.modal); assert.equal(x.page, before.page); assert.ok(Math.abs(x.scroll - before.scroll) < 2); }
        });
        else {
          check(`desktop ${view} ${name}: away from Home, Settings is not over the desk (${JSON.stringify(away)})`, () => { assert.equal(away.home, false); assert.equal(away.open, false); });
          check(`desktop ${view} ${name}: back on Home the centred panel is open on the same page and scroll (${JSON.stringify(before)} → ${JSON.stringify(after)})`, () => {
            assert.ok(after.home); assert.ok(after.open && after.modal); assert.equal(after.page, before.page); assert.ok(Math.abs(after.scroll - before.scroll) < 2);
          });
        }
      }
      await page.screenshot({ path: path.join(out, `desktop-${view}-2-after.png`) });
      await page.keyboard.press('Escape'); await nap(300);
      const up = await D();
      await page.keyboard.press('Escape'); await nap(300);
      const shut = await D();
      check(`desktop ${view}: Esc goes one level up (${JSON.stringify(up)}), then closes (${JSON.stringify(shut)})`, () => { assert.ok(up.open); assert.equal(up.page, ''); assert.equal(shut.open, false); if (!over) assert.ok(shut.home); });
      check(`desktop ${view}: no page errors`, () => assert.deepEqual(errors, []));
      await context.close();
    }
  } finally {
    await browser.close();
    for (const r of report) console.log(r.join('  '));
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    if (failures.length) { console.log(`${failures.length} failed`); process.exitCode = 1; } else console.log('all passed');
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
