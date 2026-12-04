'use strict';
// wizard-ux issue 2464: Wisdom opened from its own home-screen icon with the in-app orb (core/single-app-session.js).
// The real pinned page (index.html?app-session=wisdom) with Wisdom's real front end and its real server (the wisdom
// repo's own qa.browser_fixture: made-up library, never a live box), at phone size (412 px, touch), Wisdom declared
// as it is (home_screen.offline). Fails when the page stops answering, the main thread is busy for long stretches,
// the window has no header or no orb, or a tap on Wisdom's hero does nothing.
// Needs QA_WISDOM=<humanitylabs-org/wisdom checkout> (python3 runs its fixture). Optional: QA_WEB=<web dir> for another
// build, QA_BOUNDARY=1 (browser boundary on: the app sandboxed), QA_SW=1 (service workers on), QA_CPU=<n> (CPU n times
// slower, as a phone), QA_READ=1 (open three chapters first, so Home leads with Continue reading), QA_OUT=<dir> (shots).
const { chromium } = require('../tools/qa-playwright.cjs');
const { spawn } = require('child_process'), { createInterface } = require('readline');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
const WIS = process.env.QA_WISDOM ? path.resolve(process.env.QA_WISDOM) : '';
if (!WIS) { console.log('qa-wisdom-pinned-orb: set QA_WISDOM=<wisdom checkout>; skipped'); process.exit(0); }
const ORIGIN = 'https://wisdom-2464.test', PREFIX = '/wizard-os-home/';
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const APPS = [{ id: 'wisdom', name: 'Wisdom', url: '/wisdom/', kind: 'app', source: 'apps.json', home_screen: { offline: true, position_keys: ['wisdom:*:pos:*'], route_state: 'wisdom' } }];
const nap = ms => new Promise(r => setTimeout(r, ms));
const inTime = (p, ms) => Promise.race([p, nap(ms).then(() => 'TIMEOUT')]);

(async () => {
  const fx = spawn('python3', ['-m', 'qa.browser_fixture'], { cwd: WIS, env: { ...process.env, WISDOM_QA_CORE: path.join(web, 'core/app-client.js'), PYTHONPATH: WIS }, stdio: ['ignore', 'pipe', 'inherit'] });
  const info = await new Promise((res, rej) => { fx.once('exit', c => rej(Error('wisdom fixture exit ' + c))); createInterface({ input: fx.stdout }).once('line', l => res(JSON.parse(l))); });
  const b = await chromium.launch({ headless: true });
  try {
    const ctx = await b.newContext({ viewport: { width: 412, height: 892 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: process.env.QA_SW ? 'allow' : 'block' });
    await ctx.routeWebSocket('**/*', w => w.close());
    await ctx.addInitScript(() => {
      if (window !== top || location.protocol === 'about:') return;
      for (const [k, v] of Object.entries({ 'wux.shell': 'phone', 'wos.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
      window.__long = []; try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); } catch (_) {}
    });
    await ctx.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname;
      if (u.origin !== ORIGIN) return r.abort();
      const json = body => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      if (p.startsWith('/wisdom/')) {
        try { return r.fulfill({ response: await r.fetch({ url: info.url.replace(/\/$/, '') + p.slice('/wisdom'.length) + u.search }) }); } catch (_) { return r.abort(); }
      }
      if (!['GET', 'HEAD'].includes(q.method())) return json({});
      if (/\/v1\/setup$/.test(p)) return json({ first_run: false });
      if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
      if (p === '/wizard/v1/apps') return json({ apps: APPS });
      if (p === PREFIX + 'installed-apps.json') return json({ apps: [] });
      if (p.startsWith(PREFIX)) {
        const rel = decodeURIComponent(p.slice(PREFIX.length)) || 'index.html', f = path.resolve(web, rel);
        if (!f.startsWith(web + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({ status: 404, body: '' });
        let body = fs.readFileSync(f);
        if (process.env.QA_BOUNDARY && rel === 'index.html') body = String(body).replace('<meta name="wizard-shell-token" content="off">', '<meta name="wizard-shell-token" content="' + 'a'.repeat(64) + '">');
        return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body });
      }
      return json({});
    });
    const pg = await ctx.newPage(), errs = [];
    // Playwright's serviceWorkers:'block' throws this in sandboxed frames on every build (not the app, not the orb).
    pg.on('pageerror', e => { if (!/serviceWorker.*sandboxed/.test(e.message)) errs.push(e.message); });
    if (process.env.QA_READ) {
      await pg.goto(`${ORIGIN}/wisdom/`); await pg.waitForSelector('.wb-home');
      const data = await pg.evaluate(async () => (await fetch('api/wisdom')).json());
      for (const c of data.collections.slice(0, 3)) {
        const e = c.entries.find(i => i !== c.overview) || c.entries[0];
        await pg.goto('about:blank'); await pg.goto(`${ORIGIN}/wisdom/#/read/${e}/${c.id}`); await pg.waitForSelector('.wb-reader'); await nap(1200);
      }
      await pg.goto('about:blank');
    }
    const cdp = await ctx.newCDPSession(pg);
    if (+process.env.QA_CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +process.env.QA_CPU });
    await pg.goto(`${ORIGIN}${PREFIX}index.html?app-session=wisdom`, { waitUntil: 'commit' });
    // The page keeps answering: one round trip every half second for 12 s.
    const lat = [];
    for (let i = 0; i < 24; i++) { const s = Date.now(); lat.push((await inTime(pg.evaluate(() => 1), 5000)) === 'TIMEOUT' ? Infinity : Date.now() - s); await nap(500); }
    const r = await inTime(pg.evaluate(() => {
      const f = document.querySelector('#singleApp iframe'), o = document.querySelector('#singleApp > .wapp-orb'), h = document.querySelector('#singleApp > .wapp-head');
      const box = el => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), w: Math.round(b.width), shown: getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none' }; };
      return { head: box(h), title: h?.querySelector('.wt')?.textContent, orb: box(o), frame: box(f), long: window.__long };
    }), 8000);
    assert.notEqual(r, 'TIMEOUT', 'the pinned page answers');
    const settled = lat.slice(4);
    const long = { n: r.long.length, sum: r.long.reduce((a, x) => a + x, 0), max: Math.max(0, ...r.long) };
    console.log(JSON.stringify({ lat, long, head: r.head, orb: r.orb, frame: r.frame }));
    assert.ok(Math.max(...settled) < 1000, `the page answers within 1 s once loaded: ${settled.join(',')}`);
    // Never busy for long stretches: no single task of 1 s or more, and busy for under a third of the 12 s.
    assert.ok(long.max < 1000, `no long freeze of the main thread (longest task ${long.max} ms)`);
    assert.ok(long.sum < 4000, `the main thread is mostly free (${long.sum} ms busy in ${long.n} long tasks over 12 s)`);
    assert.ok(r.head?.shown && r.title === 'Wisdom', `the window has the Wisdom header ${JSON.stringify(r.head)}`);
    assert.ok(r.orb?.shown && r.orb.w >= 40, `the in-app orb is drawn ${JSON.stringify(r.orb)}`);
    assert.ok(r.frame && r.frame.top >= r.head.bottom - 1, 'Wisdom sits under its header');
    if (out) { fs.mkdirSync(out, { recursive: true }); await pg.screenshot({ path: path.join(out, 'wisdom-pinned.png') }); }
    // A person's tap on Wisdom's hero opens it.
    const frameReadable = await pg.evaluate(() => { try { return !!document.querySelector('#singleApp iframe').contentDocument; } catch (_) { return false; } });
    if (frameReadable) {
      await pg.evaluate(() => { const w = document.querySelector('#singleApp iframe').contentWindow; if (w.location.hash) w.location.hash = ''; });
      await pg.waitForFunction(() => !!document.querySelector('#singleApp iframe').contentDocument?.querySelector('.wb-hero'), null, { timeout: 8000 });
      const at = await pg.evaluate(() => { const f = document.querySelector('#singleApp iframe'), el = f.contentDocument.querySelector('.wb-hero'), b = el.getBoundingClientRect(), fr = f.getBoundingClientRect(); return { x: fr.left + b.left + b.width / 2, y: fr.top + b.top + Math.min(b.height / 2, 200), route: el.dataset.wisdomRoute }; });
      await pg.touchscreen.tap(at.x, at.y);
      await pg.waitForFunction(route => document.querySelector('#singleApp iframe').contentWindow.location.hash === '#' + route, at.route, { timeout: 5000 });
      if (out) await pg.screenshot({ path: path.join(out, 'wisdom-pinned-tapped.png') });
    }
    assert.deepEqual(errs, [], 'no page errors');
    console.log('qa-wisdom-pinned-orb: ok');
  } finally { await b.close(); fx.kill(); }
})().catch(e => { console.error(e); process.exit(1); });
