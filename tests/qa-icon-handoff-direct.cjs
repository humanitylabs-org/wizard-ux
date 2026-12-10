// wizard-ux#2791: an app's icon hand-off is a jump, not a navigation. With Chats in front and another app (Mail) last
// in the Apps slot, handing Music to the open Wizard the way an icon does (the Android app's WizCore.deeplink.route of
// "?open=<id>&iw=1", or a cold boot at that link) shows Music straight away: no frame of Chats sliding, the Apps desk
// sliding in, or Mail. Real phone and desktop shells on synthetic routes (never a live API), made-up apps.
// Every animation frame is sampled inside the page (rAF): which windows cover the screen and where.
// Checks, at 360 and 412 px phones and a 1280 px desktop, in Nebula and Grove:
//  1. warm, Chats in front, Mail last in Apps: frames go from Chats straight to Music (no slide, Mail never shown);
//  2. warm, the Apps desk already showing Mail: straight from Mail to Music, no swipe;
//  3. warm, Music already in front: nothing moves at all;
//  4. cold boot at ?open=music&iw=1 with Chats in front and Mail in Apps saved from before, and with Mail the app in
//     front when Wizard closed: every shown frame is Music (or, on the
//     desktop's ai-apps layout, its own "Opening Music…" card), never Mail, Home, or on the phone Chats first;
//  5. phone: a normal open from Chats still slides as before (the track animates).
// QA_OUT=<dir> saves before/after screenshots at 412 px.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead, seedOwner } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
const ORIGIN = 'http://icon-direct.test';
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const APPS = [['messenger', 'Messages'], ['wizard-mail', 'Mail'], ['wizard-music', 'Music']]
  .map(([id, name]) => ({ id, name, url: `/${id}/`, kind: 'app', source: 'apps.json' }));
const MAIL = APPS[1], MUSIC = APPS[2];
const page = name => `<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>${name}</title>
<link rel=stylesheet href="/wizard-os-home/kit/wizard-tokens.css"><link rel=stylesheet href="/wizard-os-home/kit/wizard-ui.css">
<script src="/wizard-os-home/core/app-client.js"></script></head><body><main class="wz-app"><div class="wz-scroll"><h1>${name}</h1>
<label>Draft <input id="draft"></label></div></main></body></html>`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function transport(ctx) {
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.route('**/*', async r => {
    const req = r.request(), u = new URL(req.url()), p = u.pathname;
    if (u.origin !== ORIGIN) return r.abort();
    const json = body => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    const app = APPS.find(a => p.startsWith(a.url));
    if (app) return p.slice(app.url.length).startsWith('api/') ? json({}) : r.fulfill({ status: 200, contentType: 'text/html', body: page(app.name) });
    if (req.method() !== 'GET') return json({});
    if (/\/v1\/setup$/.test(p)) return json({ first_run: false });
    if (p === '/wizard/v1/bootstrap') return json({ bootstrap: 1, settings: {}, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } });
    if (p === '/wizard/v1/apps') return json({ apps: APPS });
    if (p.includes('/store-data/')) return json({ results: [], installed: [], wam: [], shell: [], complete: true });
    const rel = decodeURIComponent(p.replace(/^\/wizard-os-home\//, '')) || 'index.html', f = path.resolve(web, rel);
    if (f.startsWith(web + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    return json(ownerRead(p));
  });
}
async function context(b, { skin, shell, width }) {
  const phone = shell === 'phone';
  const ctx = await b.newContext(phone ? { viewport: { width, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await transport(ctx);
  await ctx.addInitScript(seedOwner, { phone });
  await ctx.addInitScript(([skin, shell]) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wux.shell': shell, 'wos.shell': shell, 'wos.skin': skin, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done' })) localStorage.setItem(k, v);
  }, [skin, shell]);
  // The frame sampler: from the very first frame of every page, what covers the screen (window label + its x).
  await ctx.addInitScript(() => {
    if (window !== top) return;
    window.__frames = [];
    const label = win => {
      const f = win.querySelector('iframe'); if (f) { const m = (f.getAttribute('src') || '').match(/^\/([^/?#]+)\//); return m ? m[1] : 'frame'; }
      if (win.querySelector('.ch-scroll, .pane-list, .ch-list')) return 'chats';
      return 'win';
    };
    // What is on top at a grid of points over the screen: each window (or Home) the owner can see, with its x.
    const sample = () => {
      const W = innerWidth, H = innerHeight, seen = new Set();
      for (const fx of [.08, .2, .35, .5, .65, .8, .92]) for (const fy of [.3, .5, .7]) {
        const e = document.elementFromPoint(W * fx, H * fy); if (!e) continue;
        const win = e.closest('.win'), home = !win && e.closest('.desk.home, #desktopHome');
        const opening = !win && !home && e.closest('.aad-pload'), chats = !win && !home && !opening && e.closest('.ch-scroll');
        if (win) seen.add(label(win) + '@' + Math.round(win.getBoundingClientRect().left));
        else if (home) seen.add('home@' + Math.round(home.getBoundingClientRect().left));
        else if (opening) seen.add('opening@0'); // ai-apps' "Opening <app>…" card while the app's page loads
        else if (chats) seen.add('chats@' + Math.round(chats.getBoundingClientRect().left));
      }
      // A cold boot at the icon link keeps the whole page transparent until the app is in front (core/base.css).
      if (document.documentElement.dataset.iconJump === 'cold' && document.body && getComputedStyle(document.body).opacity === '0') seen.clear();
      seen.delete(undefined); const list = [...seen];
      window.__frames.push({ t: Math.round(performance.now()), seen: list.sort().join(' ') });
      if (window.__frames.length > 4000) window.__frames.splice(0, 2000);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  return ctx;
}
async function ready(p) {
  await p.waitForFunction(() => (window.__wos || window.__wux) && window.WizConfig?.endpoint('apps') && window.WizCore?.deeplink?.ready, null, { timeout: 60000 });
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' }).catch(() => {});
  await sleep(1200);
}
const openApp = (p, id) => p.evaluate(id => document.documentElement.dataset.shell === 'phone' ? __wos.openApp(WizCore.apps('mobile').APP[id]) : __wux.openApp(WizCore.apps('desktop').APP[id]), id);
const shows = (p, url) => p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), url, { timeout: 15000 });
const goChats = p => p.evaluate(() => window.WizCore.deeplink.route(location.origin + location.pathname + '?view=chats'));
// Frames sampled during fn(), reduced to the distinct screens in order.
const fronts = (p, id, timeout = 15000) => p.waitForFunction(id => (window.__frames[window.__frames.length - 1]?.seen || '').split(' ').some(t => t.startsWith(id + '@')), id, { timeout }).catch(() => {});
// The screen before a hand-off has settled: the last 20 frames (about 1/3 s) show the same thing (10 s at most).
const steady = p => p.waitForFunction(() => { const f = window.__frames.slice(-20); return f.length === 20 && f.every(x => x.seen === f[0].seen); }, null, { timeout: 10000, polling: 100 }).catch(() => {});
async function film(p, fn, id = MUSIC.id, ms = 1200) {
  await steady(p);
  await p.evaluate(() => { window.__frames = []; });
  await fn(); if (id) await fronts(p, id); await sleep(ms);
  const frames = await p.evaluate(() => window.__frames);
  const seq = []; for (const f of frames) if (!seq.length || seq[seq.length - 1] !== f.seen) seq.push(f.seen);
  return seq;
}
const now = async p => { await sleep(100); return p.evaluate(() => window.__frames[window.__frames.length - 1]?.seen || ''); };
const ids = s => s.split(' ').filter(Boolean).map(x => x.split('@')[0]);
const iconRoute = (p, id) => () => p.evaluate(id => { window.__routed = window.WizCore.deeplink.route(location.origin + '/wizard-os-home/?open=' + id + '&iw=1'); }, id);
// Straight to Music: every frame after the first shows only what the last one shows, where it shows it (nothing
// slides or moves), or the app's own loading card; never Mail unless it was the starting screen.
function assertJump(seq, tag) {
  assert.ok(seq.length >= 1, `${tag}: frames sampled`);
  const last = seq[seq.length - 1], end = new Set(last.split(' ').filter(Boolean));
  assert.ok(ids(last).includes(MUSIC.id), `${tag}: ends on Music (${last})`);
  for (const s of seq.slice(1, -1)) for (const tok of s.split(' ').filter(Boolean))
    assert.ok(end.has(tok) || tok.startsWith('opening@'), `${tag}: no in-between screen or slide, '${tok}' (${seq.join(' | ')})`);
}
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true });
  const report = {};
  try {
    const sizes = [['phone', 360], ['phone', 412], ['desktop', 1280]].filter(([s, w]) => !process.env.QA_SIZES || process.env.QA_SIZES.split(',').includes(s === 'phone' ? String(w) : s));
    for (const skin of (process.env.QA_SKINS || 'nebula,grove').split(',')) for (const [shell, width] of sizes) {
      const tag = `${skin}-${shell === 'phone' ? width : 'desktop'}`, r = report[tag] = {}, errors = [];
      const shellPage = `${ORIGIN}/wizard-os-home/${shell === 'desktop' ? 'desktop.html' : 'index.html'}`;
      // A fresh Wizard with Mail opened, then Chats in front: the state James had.
      const start = async () => {
        const ctx = await context(b, { skin, shell, width }), p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e)));
        await p.goto(shellPage); await ready(p);
        await openApp(p, MAIL.id); await shows(p, MAIL.url); await fronts(p, MAIL.id); await sleep(900);
        await goChats(p); await sleep(1200);
        r.chatsShown = await now(p);
        return { ctx, p };
      };
      // Close the page and start Wizard at the icon's link: every frame the owner sees is Music (or its loading card),
      // never Mail or Home; on the phone never Chats (the desktop's Chats column stays beside the app).
      const coldBoot = async (ctx, p, label) => {
        const p2 = await ctx.newPage(); p2.on('pageerror', e => errors.push(String(e))); await p.close();
        await p2.goto(`${shellPage}?open=${MUSIC.id}&iw=1`);
        await shows(p2, MUSIC.url); await fronts(p2, MUSIC.id); await sleep(1200);
        const frames = await p2.evaluate(() => window.__frames);
        const seq = []; for (const f of frames) if (f.seen && (!seq.length || seq[seq.length - 1] !== f.seen)) seq.push(f.seen);
        for (const s of seq) {
          assert.ok(ids(s).includes(MUSIC.id) || ids(s).includes('opening'), `${label}: every shown frame is Music or its loading card (${seq.join(' | ')})`);
          assert.ok(!ids(s).includes(MAIL.id) && !ids(s).includes('home') && (shell === 'desktop' || !ids(s).includes('chats')), `${label}: never Mail, Home or Chats first (${seq.join(' | ')})`);
        }
        if (out && tag === 'nebula-412' && label.endsWith('cold')) await p2.screenshot({ path: path.join(out, 'cold-412.png') });
        return seq;
      };
      { // 1. Chats in front, Mail last in Apps. 3. Then Music already in front: nothing moves. 5.
        const { ctx, p } = await start();
        assert.ok(ids(r.chatsShown).includes('chats') && !ids(r.chatsShown).includes(MUSIC.id), `${tag}: Chats in front before the hand-off (${r.chatsShown})`);
        if (out && tag === 'nebula-412') await p.screenshot({ path: path.join(out, 'before-412.png') });
        r.fromChats = await film(p, iconRoute(p, MUSIC.id));
        assert.equal(await p.evaluate(() => window.__routed), true, `${tag}: the link router took it`);
        if (out && tag === 'nebula-412') await p.screenshot({ path: path.join(out, 'after-412.png') });
        assertJump(r.fromChats, `${tag} from Chats`);
        r.same = await film(p, iconRoute(p, MUSIC.id));
        assert.equal(r.same.length, 1, `${tag}: Music already open, nothing moves (${r.same.join(' | ')})`);
        // 5. A normal Apps-tab move still slides (phone): Chats, then Mail opened the normal way.
        if (shell === 'phone') {
          await goChats(p); await sleep(1200);
          r.normal = await film(p, () => openApp(p, MAIL.id), MAIL.id);
          assert.ok(r.normal.length > 2, `${tag}: a normal open still animates (${r.normal.join(' | ')})`);
        }
        await ctx.close();
      }
      { // 2. The Apps slot already showing Mail (opened by a plain link from Chats on a fresh Wizard).
        const ctx = await context(b, { skin, shell, width }), p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e)));
        await p.goto(shellPage); await ready(p); await goChats(p); await sleep(1200);
        await p.evaluate(id => window.WizCore.deeplink.route(location.origin + '/wizard-os-home/?open=' + id), MAIL.id);
        await fronts(p, MAIL.id); await sleep(900);
        r.mailShown = await now(p);
        assert.ok(ids(r.mailShown).includes(MAIL.id) && !ids(r.mailShown).includes(MUSIC.id), `${tag}: Mail in front before the hand-off (${r.mailShown})`);
        r.fromMail = await film(p, iconRoute(p, MUSIC.id));
        assertJump(r.fromMail, `${tag} from Mail`);
        await ctx.close();
      }
      { // 4b. Cold with Mail the app in front when Wizard was closed (the tester's case, wizard-ux#2791).
        const ctx = await context(b, { skin, shell, width }), p = await ctx.newPage(); p.on('pageerror', e => errors.push(String(e)));
        await p.goto(shellPage); await ready(p); await goChats(p); await sleep(1200);
        await p.evaluate(id => window.WizCore.deeplink.route(location.origin + '/wizard-os-home/?open=' + id), MAIL.id);
        await fronts(p, MAIL.id); await sleep(1500);
        r.coldMailBefore = await now(p);
        assert.ok(ids(r.coldMailBefore).includes(MAIL.id), `${tag}: Mail in front when Wizard closes (${r.coldMailBefore})`);
        r.coldFromMail = await coldBoot(ctx, p, `${tag} cold from Mail`);
        await ctx.close();
      }
      { // 4. Cold: Wizard closed with Chats in front and Mail in Apps, then started at the icon's link.
        const { ctx, p } = await start();
        r.cold = await coldBoot(ctx, p, `${tag} cold`);
        await ctx.close();
      }
      assert.deepEqual(errors, [], `${tag}: no page errors`);
    }
    console.log(JSON.stringify(report, null, 1));
    console.log('qa-icon-handoff-direct: ok');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
