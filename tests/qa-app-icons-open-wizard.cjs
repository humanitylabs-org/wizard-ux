// wizard-ux#2713 (switch wizard/app-icons-open-wizard): an app's own icon opens the main Wizard with that app open in
// the app slot (phone) / app panel (desktop), with the shell's own bar, orb and Chats, instead of a separate one-app
// page. Real phone and desktop shells on synthetic routes (never a live API); four made-up apps named like Messages,
// Mail, Calendar and Music. The Android app is a fake WizardOSNative.
// Checks, switch on, at 360 and 412 px phones and a 1280 px desktop, in Nebula and Grove:
//  1. index.html?app-session=<app> (an old icon, as every icon and installed web app opens today) lands in the shell
//     with that app open, no one-app page (#singleApp, its own orb), the address bar clean; the shell's chrome around
//     the app is exactly what opening the same app from Apps shows;
//  2. the app's chats button is in its header (phone) and opens that app's chats list; the orb wears the app in front;
//  3. Android: the icon's window hands the app to the main Wizard (openAppInWizard) and mounts nothing; an Android app
//     without that call keeps today's window; the shell opened with ?open= never opens an app's own window;
//  4. the open Wizard switching apps through its link router (what the Android app does when Wizard is already showing)
//     keeps the other app's frame as it was (no reload); Back steps inside Wizard and never leaves it;
//  5. switching skin with the app open restyles it with no duplicate controls.
// QA_SWITCH=off: the switch stays off and the script checks today's behaviour (the one-app page; ?open= on Android
// asks for the app's own window). QA_OUT=<dir> saves screenshots (before/after at 412 px).
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead, seedOwner } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const web = path.resolve(process.env.QA_WEB || path.join(__dirname, '..', 'web')), out = process.env.QA_OUT || '';
const ON = process.env.QA_SWITCH !== 'off', ID = 'wizard/app-icons-open-wizard';
const ORIGIN = 'http://app-icons.test';
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const APPS = [['messenger', 'Messages'], ['wizard-mail', 'Mail'], ['wizard-calendar', 'Calendar'], ['wizard-music', 'Music']]
  .map(([id, name]) => ({ id, name, url: `/${id}/`, kind: 'app', source: 'apps.json' }));
const page = name => `<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>${name}</title>
<link rel=stylesheet href="/wizard-os-home/kit/wizard-tokens.css"><link rel=stylesheet href="/wizard-os-home/kit/wizard-ui.css">
<script src="/wizard-os-home/core/app-client.js"></script></head><body><main class="wz-app"><div class="wz-scroll"><ul class="wz-list">
<li><button class="wz-row"><span class="wz-main"><b>First row of ${name}</b><small>Made-up data</small></span></button></li></ul>
<label>Draft <input id="draft"></label></div></main>
<script>window.__loadedAt = Date.now() + Math.random(); setTimeout(() => WizardApp.titlebar?.set?.([{ id: 'search', kind: 'button', icon: 'search', label: 'Search' }], () => {}), 300);</script></body></html>`;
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
// native: null (a browser), 'new' (an Android app with openAppInWizard) or 'old' (one without it).
async function context(b, { skin = 'nebula', shell = 'phone', width = 412, on = ON, native = null }) {
  const phone = shell === 'phone';
  const ctx = await b.newContext(phone ? { viewport: { width, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await transport(ctx);
  await ctx.addInitScript(seedOwner, { phone });
  await ctx.addInitScript(([skin, shell, on, ID, native]) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wux.shell': shell, 'wos.shell': shell, 'wos.skin': skin, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: on ? { [ID]: true } : {} }), 'wos.tweaks.expect': JSON.stringify(on ? [ID] : []) })) localStorage.setItem(k, v);
    if (!native) return;
    window.__native = { inWizard: [], appWindow: [] };
    window.WizardOSNative = { insetTop: () => 0, cutoutTop: () => 0, platform: () => 'android:qa', knownWizards: () => '[]', immersive() {}, pinRelease() {}, pinShown() {},
      openAppWindow: (id, p, n) => { window.__native.appWindow.push(id); return true; },
      ...(native === 'new' ? { openAppInWizard: id => { window.__native.inWizard.push(id); return true; } } : {}) };
  }, [skin, shell, on, ID, native]);
  return ctx;
}
const shot = async (p, name) => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }); };
// What surrounds the app: the shell's own visible chrome (outside the app windows), the app's window and its header.
const chrome = (p, url) => p.evaluate(url => {
  const vis = e => !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length > 0;
  const f = [...document.querySelectorAll('iframe')].find(f => (f.getAttribute('src') || '').startsWith(url) || f.src.includes(url));
  const win = f?.closest('.win'), bar = win?.querySelector(':scope > .wbar');
  const name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/)[0] : '');
  const top = [...document.body.children, ...(document.getElementById('device')?.children || [])].filter(e => vis(e) && !e.contains(win) && !['SCRIPT', 'STYLE', 'LINK'].includes(e.tagName) && !/toast/.test(e.id)).map(name).sort();
  return { url: location.pathname + location.search, shell: document.documentElement.dataset.shell || '', appSession: document.documentElement.getAttribute('data-app-session'),
    single: !!document.getElementById('singleApp'), appOrbs: document.querySelectorAll('.wapp-orb').length, frame: !!f, frameShown: vis(f), win: !!win,
    bars: win ? win.querySelectorAll(':scope > .wbar').length : 0, chatsBtns: bar ? bar.querySelectorAll('[data-wact="appchats"]').length : 0,
    orbApp: document.getElementById('orbApp')?.getAttribute('data-orb-app') || '', immersive: !!document.getElementById('device')?.classList.contains('immersive'), top };
}, url);
async function iconOpen(ctx, app) {
  const p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${ORIGIN}/wizard-os-home/index.html?app-session=${app.id}`, { waitUntil: 'commit' });
  return { p, errors };
}
async function landed(p, app) {
  await p.waitForFunction(url => !!(window.__wos || window.__wux) && [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)) && !/[?&](app-session|open)=/.test(location.search), app.url, { timeout: 60000 });
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' }).catch(() => {});
  await sleep(1800);
}
async function fromApps(b, opts, app) {
  const ctx = await context(b, opts), p = await ctx.newPage();
  await p.goto(`${ORIGIN}/wizard-os-home/${opts.shell === 'desktop' ? 'desktop.html' : 'index.html'}`);
  await p.waitForFunction(() => (window.__wos || window.__wux) && window.WizConfig?.endpoint('apps'), null, { timeout: 60000 });
  await p.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  await sleep(1200);
  await p.evaluate(id => document.documentElement.dataset.shell === 'phone' ? __wos.openApp(WizCore.apps('mobile').APP[id]) : __wux.openApp(WizCore.apps('desktop').APP[id]), app.id);
  await p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), app.url, { timeout: 15000 });
  await sleep(1800);
  const c = await chrome(p, app.url); await ctx.close(); return c;
}
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ headless: true });
  const report = {};
  try {
    if (!ON) {
      // Today: the icon opens the one-app page; ?open= in the Android app asks for the app's own window.
      const ctx = await context(b, { on: false }), { p, errors } = await iconOpen(ctx, APPS[3]);
      await p.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 }); await sleep(2500);
      const c = report.offIcon = await chrome(p, APPS[3].url);
      assert.equal(c.single, true, 'switch off: the icon still opens the one-app page'); assert.equal(c.appSession, APPS[3].id);
      await shot(p, 'before-412-music'); assert.deepEqual(errors, []); await ctx.close();
      const a = await context(b, { on: false, native: 'new' }), q = await a.newPage();
      await q.goto(`${ORIGIN}/wizard-os-home/index.html?app-session=${APPS[0].id}`, { waitUntil: 'commit' });
      await q.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
      assert.deepEqual(await q.evaluate(() => window.__native.inWizard), [], 'switch off: Android keeps the app window');
      await a.close();
      const d = await context(b, { on: false, native: 'new' }), r = await d.newPage();
      await r.goto(`${ORIGIN}/wizard-os-home/index.html?open=${APPS[1].id}`);
      await r.waitForFunction(() => window.__native.appWindow.length > 0, null, { timeout: 30000 });
      report.offOpen = await r.evaluate(() => window.__native.appWindow);
      await d.close();
      console.log(JSON.stringify(report, null, 1)); console.log('qa-app-icons-open-wizard (off): ok'); return;
    }
    // 1, 2, 5: every app, every size, both skins.
    const sizes = [['phone', 360], ['phone', 412], ['desktop', 1280]];
    for (const skin of (process.env.QA_SKINS || 'nebula,grove').split(',')) for (const [shell, width] of sizes) for (const app of APPS) {
      const tag = `${skin}-${shell === 'phone' ? width : 'desktop'}-${app.id}`;
      const ctx = await context(b, { skin, shell, width }), { p, errors } = await iconOpen(ctx, app);
      await landed(p, app);
      const c = await chrome(p, app.url), want = await fromApps(b, { skin, shell, width }, app);
      report[tag] = { icon: c, apps: { top: want.top, bars: want.bars, chatsBtns: want.chatsBtns, orbApp: want.orbApp } };
      assert.equal(c.shell, shell, `${tag}: the ${shell} shell`); assert.equal(c.single, false, `${tag}: no one-app page`);
      assert.equal(c.appSession, null, `${tag}: not an app-session page`); assert.equal(c.appOrbs, 0, `${tag}: no second orb`);
      assert.equal(c.frameShown, true, `${tag}: the app shows`); assert.equal(c.immersive, false, `${tag}: the shell's bar is not hidden`);
      assert.ok(!/app-session|open=/.test(c.url), `${tag}: a clean address (${c.url})`);
      assert.deepEqual(c.top, want.top, `${tag}: the same chrome as opening it from Apps`);
      assert.equal(c.bars, want.bars, `${tag}: the same header`); assert.equal(c.chatsBtns, want.chatsBtns, `${tag}: the same chats button`);
      assert.equal(c.orbApp, want.orbApp, `${tag}: the orb talks to the same app`);
      if (shell === 'phone') {
        assert.equal(c.chatsBtns, 1, `${tag}: the app's chats button is in its header`); assert.equal(c.orbApp, app.id, `${tag}: the orb talks to the app in front`);
        if (skin === 'nebula' && width === 412 && app.id === 'wizard-music') await shot(p, 'after-412-music');
        if (app === APPS[0]) {
          // The chats button opens this app's chats list (its folder).
          await p.locator(`.win:has(iframe[src^="${app.url}"]) > .wbar [data-wact="appchats"]`).first().tap();
          await p.waitForFunction(() => !!document.querySelector('.hosted-thread.app-chats-list, .app-chats-list'), null, { timeout: 8000 });
          report[tag].chatsList = true;
          await p.evaluate(() => window.__wosNativeBack()); await sleep(600);
        }
      }
      // 5. Another skin while the app is open: one header, one chats button, no one-app parts.
      await p.evaluate(s => window.WosSkin.set(s), skin === 'nebula' ? 'grove' : 'nebula'); await sleep(900);
      const s2 = await chrome(p, app.url);
      assert.equal(s2.bars, c.bars, `${tag}: skin change keeps one header`); assert.equal(s2.chatsBtns, c.chatsBtns, `${tag}: no duplicate chats button`);
      assert.equal(s2.appOrbs, 0); assert.equal(s2.single, false); assert.deepEqual(s2.top, c.top, `${tag}: skin change adds no controls`);
      assert.deepEqual(errors, [], `${tag}: no page errors`);
      await ctx.close();
    }
    // 4. Back from the app follows the shell's rules and never leaves Wizard (phone, browser Back and Android Back).
    {
      const ctx = await context(b, {}), { p, errors } = await iconOpen(ctx, APPS[2]); await landed(p, APPS[2]);
      const steps = [];
      for (let i = 0; i < 3; i++) { steps.push(await p.evaluate(() => window.__wosNativeBack())); await sleep(500); }
      await p.goBack().catch(() => {}); await sleep(800); await p.goBack().catch(() => {}); await sleep(800);
      const at = await p.evaluate(() => ({ url: location.pathname, wos: !!window.__wos }));
      report.back = { steps, at };
      assert.equal(at.wos, true, 'Back never leaves Wizard');
      assert.ok(at.url.startsWith('/wizard-os-home/'), 'still on the shell');
      assert.deepEqual(errors, []); await ctx.close();
    }
    // 4. The open Wizard switches apps through its own link router (what the Android app asks of a Wizard page that is
    //    already showing): the first app is not reloaded, its draft stays.
    {
      const ctx = await context(b, {}), { p, errors } = await iconOpen(ctx, APPS[0]); await landed(p, APPS[0]);
      const mark = await p.evaluate(url => { const f = [...document.querySelectorAll('iframe')].find(f => f.src.includes(url)); f.contentDocument.getElementById('draft').value = 'unsaved words'; return f.contentWindow.__loadedAt; }, APPS[0].url);
      const routed = await p.evaluate(u => window.WizCore.deeplink.route(u), `${ORIGIN}/wizard-os-home/?open=${APPS[3].id}`);
      await p.waitForFunction(url => [...document.querySelectorAll('iframe')].some(f => f.src.includes(url)), APPS[3].url, { timeout: 15000 }); await sleep(1200);
      const kept = await p.evaluate(url => { const f = [...document.querySelectorAll('iframe')].find(f => f.src.includes(url)); return f ? { at: f.contentWindow.__loadedAt, draft: f.contentDocument.getElementById('draft').value } : null; }, APPS[0].url);
      const c = await chrome(p, APPS[3].url);
      report.switchOpen = { routed, kept, orbApp: c.orbApp };
      assert.equal(routed, true, 'the link router took it'); assert.equal(kept?.at, mark, 'the first app was not reloaded'); assert.equal(kept?.draft, 'unsaved words', 'its draft stays');
      assert.equal(c.orbApp, APPS[3].id, 'the new app is in front');
      assert.deepEqual(errors, []); await ctx.close();
    }
    // 3. Android: the icon's window hands the app over; an older app keeps its window; ?open= never opens an app window.
    {
      const ctx = await context(b, { native: 'new' }), p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(String(e)));
      await p.goto(`${ORIGIN}/wizard-os-home/index.html?app-session=${APPS[3].id}`, { waitUntil: 'commit' });
      await p.waitForFunction(() => window.__native?.inWizard.length > 0, null, { timeout: 30000 }); await sleep(2500);
      const r = report.androidNew = await p.evaluate(() => ({ calls: window.__native.inWizard, frames: document.querySelectorAll('#singleApp iframe').length, url: location.search }));
      assert.deepEqual(r.calls, [APPS[3].id], 'Android: handed to the main Wizard once'); assert.equal(r.frames, 0, 'Android: the icon window mounts nothing');
      assert.deepEqual(errors, []); await ctx.close();
    }
    {
      const ctx = await context(b, { native: 'old' }), p = await ctx.newPage();
      await p.goto(`${ORIGIN}/wizard-os-home/index.html?app-session=${APPS[3].id}`, { waitUntil: 'commit' });
      await p.locator('#singleApp iframe.appframe').first().waitFor({ timeout: 30000 });
      report.androidOld = 'keeps the app window';
      await ctx.close();
    }
    {
      const ctx = await context(b, { native: 'new' }), p = await ctx.newPage();
      await p.goto(`${ORIGIN}/wizard-os-home/index.html?open=${APPS[1].id}`);
      await landed(p, APPS[1]);
      const r = report.androidOpen = await p.evaluate(() => window.__native.appWindow);
      assert.deepEqual(r, [], 'Android: ?open= opens the app inside Wizard, never its own window');
      await ctx.close();
    }
    console.log(JSON.stringify(report, null, 1));
    console.log('qa-app-icons-open-wizard: ok');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });
