'use strict';
// wizard-ux issue 2336 in a real browser: on the phone (412x915) a tap on a bottom-bar tab (Home, Chats, the Messenger
// slot, Apps) paints the destination with no slide: no transform transition starts on the desk track or on the Settings
// panel parked on Home, and the track already stands on the destination desk in the next frame. A finger swipe still
// slides (it follows the finger and settles). Settings still survives Home → Chats → Home (issue 2307). Synthetic
// transport only (no box is reached).
// Run: QA_PLAYWRIGHT=<playwright> node tests/qa-tab-tap-instant.cjs  (QA_WEB=<web dir> to try another build)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://tab-tap-instant.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'tab-tap-instant-evidence');
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const APPS = [{ id: 'messenger', name: 'Messenger', url: '/messenger/' }, { id: 'notes', name: 'Notes', url: '/notes/' }].map(a => ({ ...a, kind: 'app', source: 'apps.json' }));

async function shell(browser) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  const errors = [];
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(() => {
    if (window !== top) return;
    const seed = { 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.desk-tour.v1': 'done' };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    // Every transition that starts on the desk track, the Settings panel, the scrim, a desk (its blur) or the background.
    window.__slides = [];
    document.addEventListener('transitionrun', e => {
      const t = e.target; if (!t || !t.matches) return;
      const who = t.matches('.track') ? 'track' : t.id === 'settings' ? 'settings' : t.matches('.scrim') ? 'scrim' : t.matches('.desk, .desk > *') ? 'desk' : t.matches('.nebula') ? 'background' : t.matches('.sheet, #appsPanel, #apScrim') ? 'sheet' : '';
      if (who) window.__slides.push({ who, prop: e.propertyName, at: performance.now() });
    }, true);
  });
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
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 30000 });
  await nap(1200);
  return { context, page, errors };
}

const state = page => page.evaluate(() => {
  const st = document.getElementById('settings'), body = document.getElementById('settingsBody'), r = st.getBoundingClientRect();
  const onScreen = st.classList.contains('open') && !st.inert && r.left > -5 && r.right < innerWidth + 5;
  return { open: onScreen && window.__wos.sheet === 'settings', page: body.dataset.settingsPage || '', scroll: body.scrollTop, idx: window.__wos.idx, sec: document.querySelector('#dock .sec-tile[aria-current="page"]')?.dataset.sec || '' };
});
// Tap a tile and look at the very next frame: where the track stands (its left edge against the screen) and which slides started.
async function tapAndLook(page, sec) {
  await page.evaluate(() => { window.__slides = []; });
  await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).first().tap();
  const frame = await page.evaluate(() => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => {
    const track = document.querySelector('.track'), idx = window.__wos.idx, w = (document.getElementById('device') || document.body).clientWidth || innerWidth;
    const m = new DOMMatrix(getComputedStyle(track).transform), st = document.getElementById('settings');
    const sm = new DOMMatrix(getComputedStyle(st).transform);
    res({ idx, trackX: Math.round(m.m41), want: -idx * w, trackTransition: getComputedStyle(track).transitionDuration, settingsX: Math.round(sm.m41), slides: window.__slides.slice() });
  }))));
  await nap(700);
  frame.slidesLater = await page.evaluate(() => window.__slides.slice());
  return frame;
}
async function openSettings(page) {
  await page.evaluate(() => window.__wos.openSettings()); await nap(700);
  await page.evaluate(() => { const bs = [...document.querySelectorAll('#settingsBody button[data-st-page]')]; (bs.find(x => /appearance|look|chats/.test(x.dataset.stPage)) || bs[0])?.click(); });
  await nap(500);
  await page.evaluate(() => { const b = document.getElementById('settingsBody'); b.scrollTop = Math.min(140, b.scrollHeight - b.clientHeight); });
  await nap(200);
}
async function swipe(page, dx) {
  await page.evaluate(() => { window.__slides = []; });
  const cdp = await page.context().newCDPSession(page);
  const y = await page.evaluate(() => { const r = document.getElementById('dock').getBoundingClientRect(); return r.top + r.height / 2; });
  const x0 = dx < 0 ? 80 : 40, steps = 6;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dx * i / steps, y }] }); await nap(12); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await nap(900);
  return page.evaluate(() => window.__slides.slice());
}

(async () => {
  const browser = await chromium.launch(), report = [], failures = [];
  const check = (name, fn) => { try { fn(); report.push(['PASS', name]); } catch (e) { failures.push(name); report.push(['FAIL', name, e.message.split('\n')[0]]); } };
  const noSlide = (name, f) => check(`${name}: no slide, destination in the next frame (${JSON.stringify(f)})`, () => {
    assert.deepEqual(f.slidesLater, [], 'a transition started');
    assert.ok(Math.abs(f.trackX - f.want) < 2, `track at ${f.trackX}, destination at ${f.want}`);
  });
  try {
    const { context, page, errors } = await shell(browser);
    // Make each section exist once (Chats, the Messenger slot, an app in Apps), then go Home. These first taps open apps.
    noSlide('first tap on Chats (opens it)', await tapAndLook(page, 'chats'));
    noSlide('first tap on the Messenger slot (opens it)', await tapAndLook(page, 'slot'));
    // A tap that moves no desk keeps its sheet animation: the first Apps tap opens the App selector as before.
    const sel = await tapAndLook(page, 'apps');
    check(`first tap on Apps: the App selector still animates in (${JSON.stringify(sel.slidesLater)})`, () => assert.ok(sel.slidesLater.some(x => x.who === 'sheet' || x.who === 'scrim')));
    await page.evaluate(() => [...document.querySelectorAll('[data-apopen="notes"], button.lapp[data-app="notes"]')].find(b => b.offsetParent)?.click()); await nap(1200);
    await tapAndLook(page, 'home');
    for (const sec of ['chats', 'slot', 'apps']) {
      const go = await tapAndLook(page, sec); noSlide(`tap Home → ${sec}`, go);
      check(`tap Home → ${sec}: lands on ${sec} (${go.idx})`, () => assert.notEqual(go.idx, 0));
      const back = await tapAndLook(page, 'home'); noSlide(`tap ${sec} → Home`, back);
      check(`tap ${sec} → Home: lands on Home`, () => assert.equal(back.idx, 0));
    }
    // Settings open on Home: it does not slide or fade away or back in, and it is there on the same page and scroll.
    await openSettings(page);
    const before = await state(page);
    await page.screenshot({ path: path.join(out, 'phone-1-home-settings.png') });
    const go = await tapAndLook(page, 'chats'); noSlide('Settings open, tap Home → Chats', go);
    check(`Settings open, tap Home → Chats: no transition on the Settings panel, scrim or desk blur (${JSON.stringify(go.slidesLater)})`, () => assert.deepEqual(go.slidesLater, []));
    await page.screenshot({ path: path.join(out, 'phone-2-chats.png') });
    const back = await tapAndLook(page, 'home'); noSlide('Settings open, tap Chats → Home', back);
    check(`Settings open, tap Chats → Home: Settings neither slides nor fades back in, it stands in place (${JSON.stringify(back)})`, () => {
      assert.deepEqual(back.slidesLater, []); assert.ok(Math.abs(back.settingsX) < 2, `Settings at ${back.settingsX}`);
    });
    const after = await state(page);
    await page.screenshot({ path: path.join(out, 'phone-3-home-settings-again.png') });
    check(`Settings still open on the same page and scroll (${JSON.stringify(before)} → ${JSON.stringify(after)})`, () => {
      assert.ok(before.open && after.open); assert.equal(after.page, before.page); assert.ok(Math.abs(after.scroll - before.scroll) < 2);
    });
    // Home tapped on Home closes Settings, and that close still animates (it is not a tab switch).
    {
      await page.evaluate(() => { window.__slides = []; });
      await page.locator('#dock .sec-tile[data-sec="home"]').first().tap(); await nap(700);
      const shut = await page.evaluate(() => window.__slides.slice()), st = await state(page);
      check(`Home tapped on Home closes Settings with its usual animation (${JSON.stringify(shut)})`, () => { assert.equal(st.open, false); assert.ok(shut.some(x => x.who === 'settings' || x.who === 'scrim')); });
      await openSettings(page);
      await tapAndLook(page, 'chats'); await tapAndLook(page, 'home');
    }
    // Back closes one layer at a time.
    await page.evaluate(() => history.back()); await nap(600); const up = await state(page);
    await page.evaluate(() => history.back()); await nap(600); const shut = await state(page);
    check(`Back: one level up (${JSON.stringify(up)}), then Settings closes (${JSON.stringify(shut)})`, () => { assert.ok(up.open); assert.equal(up.page, ''); assert.equal(shut.open, false); assert.equal(shut.idx, 0); });
    // A finger swipe still slides to the next section (it settles with the track's transition).
    const sw = await swipe(page, -30), swIdx = (await state(page)).idx;
    check(`a swipe on the bar still slides (${JSON.stringify(sw)}, idx ${swIdx})`, () => { assert.notEqual(swIdx, 0); assert.ok(sw.some(s => s.who === 'track' && s.prop === 'transform')); });
    check('no page errors', () => assert.deepEqual(errors, []));
    await context.close();
  } finally {
    await browser.close();
    for (const r of report) console.log(r.join('  '));
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    if (failures.length) { console.log(`${failures.length} failed`); process.exitCode = 1; } else console.log('all passed');
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
