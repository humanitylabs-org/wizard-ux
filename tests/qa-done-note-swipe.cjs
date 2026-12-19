'use strict';
// The long-task done note swipes away (wizard-ux issue 3159; the shared gesture of issue 2596, on for everyone). The
// real shells on a synthetic box (every write refused, service workers blocked); real touches through CDP on the
// phone (412 x 915) and a real mouse on the desktop in a wide (1440 x 900) and a narrow phone-bar (900 x 800) window.
// Each case raises the note the way a finished long run does (WosFirstRun._noteDone, core/first-run-touches.js) and:
//   1. a short slow drag (20 px) springs back: the note stays, back in its place;
//   2. a long drag left, and one right, slide it off and remove it, never calling the open route;
//   3. a finger / mouse held on it keeps it past its 7 s auto-hide; after it lifts (a slide that springs back) it goes
//      on its own;
//   4. a plain tap on the note opens the chat (the route is called once); a tap on × only closes it;
//   5. with reduced motion (the note's is-still path) a swipe still dismisses it.
// QA_OUT=<dir> saves screenshots (mid-drag at 412 px for the hand-back). QA_WEB=<checkout>/web points at another build.
// QA_EXPECT=broken prints the failures instead of failing (run against main to show the probe catches it).
// Usage: QA_PLAYWRIGHT=<module> node tests/qa-done-note-swipe.cjs   (QA_CASES=phone,desktop,narrow)
const pw = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://done-note-3159.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || ''; if (out) fs.mkdirSync(out, { recursive: true });
const BROKEN = process.env.QA_EXPECT === 'broken';
const CASES = (process.env.QA_CASES || 'phone,desktop,narrow').split(',');
const nap = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const SIZES = { phone: { width: 412, height: 915 }, desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 } };

async function one(browser, name) {
  const phone = name === 'phone';
  const check = (c, what, extra) => { const line = `${name}: ${what}${extra === undefined ? '' : ' ' + JSON.stringify(extra)}`; console.log((c ? 'ok   ' : 'FAIL ') + line); if (!c) { fails.push(line); if (!BROKEN) assert.ok(c, line); } };
  const ctx = await browser.newContext({ viewport: SIZES[name], isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'block',
    ...(phone ? { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' } : {}) });
  try {
    await ctx.routeWebSocket('**/*', ws => ws.close());
    await ctx.addInitScript(({ phone }) => {
      if (window !== top) return;
      for (const [k, v] of Object.entries({ 'wos.shell': phone ? 'phone' : 'desktop', 'wux.shell': phone ? 'phone' : 'desktop', 'wos.skin': 'nebula', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
    }, { phone });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname; if (u.origin !== origin) return r.abort();
      if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'refused by test' } });
      if (p.startsWith(prefix)) { const f = path.resolve(web, decodeURIComponent(p.slice(prefix.length)) || 'index.html'); if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ path: f }); return r.fulfill({ status: 404, body: 'none' }); }
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const pg = await ctx.newPage(); const errors = []; pg.on('pageerror', e => errors.push(e.message));
    const cdp = phone ? await ctx.newCDPSession(pg) : null;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const drag = async (x, y, dx, dy, { steps = 12, ms = 16, shot = '' } = {}) => {
      if (phone) await touch('touchStart', [{ x, y }]); else { await pg.mouse.move(x, y); await pg.mouse.down(); }
      for (let i = 1; i <= steps; i++) {
        const px = x + dx * i / steps, py = y + dy * i / steps;
        if (phone) await touch('touchMove', [{ x: px, y: py }]); else await pg.mouse.move(px, py);
        await nap(ms);
        if (shot && out && i === Math.round(steps / 2)) await pg.screenshot({ path: path.join(out, `${name}-${shot}.png`) });
      }
      if (phone) await touch('touchEnd', []); else await pg.mouse.up();
    };
    const down = async (x, y) => { if (phone) await touch('touchStart', [{ x, y }]); else { await pg.mouse.move(x, y); await pg.mouse.down(); } };
    const up = async () => { if (phone) await touch('touchEnd', []); else await pg.mouse.up(); };
    const tap = async (x, y) => { if (phone) { await touch('touchStart', [{ x, y }]); await touch('touchEnd', []); } else await pg.mouse.click(x, y); };
    const note = () => pg.evaluate(() => { const e = document.querySelector('.wfr-cele.wfr-done'); if (!e) return null; const r = e.getBoundingClientRect(), x = e.querySelector('.wfr-x').getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2, xx: x.left + x.width / 2, xy: x.top + x.height / 2, tr: e.style.translate || '', still: e.classList.contains('is-still') }; });
    const raise = async (title = 'Plan the Lisbon trip') => { await pg.evaluate(t => { window.__opened = []; window.WosFirstRun._noteDone('wizard_r1_aaaaaaaaaaaa', t); }, title); await nap(450); return note(); };
    const opened = () => pg.evaluate(() => window.__opened.length);
    await pg.goto(origin + prefix + (phone ? 'index.html?phone' : 'desktop.html'));
    await pg.waitForFunction(() => (window.__wux || window.__wos) && window.WosFirstRun && window.WizCore?.deeplink, null, { timeout: 30000 });
    await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await pg.evaluate(() => { if (window.WosWelcome?.active) window.WosWelcome.close?.(); window.WizCore.deeplink.route = u => { window.__opened.push(u); return true; }; });
    await nap(600);
    check(phone ? !(await pg.evaluate(() => document.documentElement.dataset.shell === 'desktop')) : await pg.evaluate(() => document.documentElement.dataset.shell === 'desktop'), 'the expected shell');

    // 1. a short slow drag springs back
    let n = await raise(); check(!!n, 'the done note is shown', n);
    if (out && phone) await pg.screenshot({ path: path.join(out, `${name}-note.png`) });
    await drag(n.cx - 60, n.cy, 20, 0, { steps: 10, ms: 40 }); await nap(400);
    let m = await note(); check(!!m && Math.abs(m.x - n.x) < 2 && !m.tr, 'a 20 px slow drag springs back', m);
    check(await opened() === 0, 'the short drag did not open the chat');
    // 2. long drags left and right slide it off, never open it
    for (const [dir, dx] of [['left', -160], ['right', 160]]) {
      n = await raise();
      await drag(n.cx - 40, n.cy, dx, 4, { shot: dir === 'left' ? 'mid-swipe' : '' }); await nap(500);
      check(!(await note()), `a long drag ${dir} removes the note`);
      check(await opened() === 0, `the ${dir} swipe did not open the chat`);
    }
    // 3. a held finger keeps it past its 7 s auto-hide; it lifts after a small slide that springs back (a lift with no
    // move at all is a tap, which opens the chat, step 4), and then the note goes on its own
    n = await raise();
    await down(n.cx - 40, n.cy); await nap(8000);
    check(!!(await note()), 'held 8 s: still there');
    for (let i = 1; i <= 5; i++) { const px = n.cx - 40 + 4 * i; if (phone) await touch('touchMove', [{ x: px, y: n.cy }]); else await pg.mouse.move(px, n.cy); await nap(40); }
    await up(); await nap(300);
    check(!!(await note()), 'just released: still there');
    // the press paused it with about 6.5 s left; that runs from the lift (swipeAway.timer), then the 0.4 s fade
    await nap(4000);
    check(!!(await note()), 'released 4 s ago: still there (what was left of its 7 s runs from the lift)');
    await nap(3500);
    check(!(await note()), 'released: gone on its own');
    check(await opened() === 0, 'the hold did not open the chat');
    // 4. a tap opens; × only closes
    n = await raise();
    await tap(n.cx - 40, n.cy); await nap(300);
    check(await opened() === 1 && !(await note()), 'a tap on the note opens the chat once and closes the note', await opened());
    n = await raise();
    await tap(n.xx, n.xy); await nap(300);
    check(await opened() === 0 && !(await note()), 'a tap on \u00d7 only closes it');
    // 5. reduced motion
    await pg.emulateMedia({ reducedMotion: 'reduce' });
    n = await raise(); check(!!n && n.still, 'reduced motion: the still note', n);
    await drag(n.cx - 40, n.cy, 160, 0); await nap(500);
    check(!(await note()) && await opened() === 0, 'reduced motion: a swipe still dismisses it');
    check(!errors.length, 'no page errors', errors.slice(0, 3));
  } finally { await ctx.close(); }
}
(async () => {
  const browser = await pw.chromium.launch({ headless: true, ...(process.env.QA_CHROMIUM ? { executablePath: process.env.QA_CHROMIUM } : {}) });
  let code = 0;
  for (const c of CASES) { try { await one(browser, c); } catch (e) { code = 1; console.log('FAIL', c, e.message.slice(0, 800)); } }
  await browser.close();
  if (BROKEN) console.log(`broken run: ${fails.length} failure(s)`);
  else if (!code) console.log('PASS done note swipe');
  process.exit(BROKEN ? 0 : code);
})();
