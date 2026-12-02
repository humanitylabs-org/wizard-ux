'use strict';
// Zoom in on pictures (wizard-os issue 1222, switch wizard/image-zoom) in the real phone shell (index.html?phone) on a
// disposable synthetic box (every write refused, the fixture of tests/qa-menu-pointer.cjs). The switch is turned on the
// way Try new features does (the tweak mix), a picture opens in the shared media viewer, and zoom is used the way a
// person would: + button, pinch, % button. Switch off: no zoom buttons. Screenshots for the issue's Before/After.
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-image-zoom-shell.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://image-zoom-1222.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || '';
const ID = 'wizard/image-zoom';
const cells = Array.from({ length: 48 }, (_, i) => `<rect x="${(i % 8) * 300 + 20}" y="${Math.floor(i / 8) * 266 + 30}" width="260" height="210" rx="18" fill="hsl(${i * 37 % 360} 55% 42%)"/><text x="${(i % 8) * 300 + 40}" y="${Math.floor(i / 8) * 266 + 140}" font-size="13" font-family="sans-serif" fill="white">detail ${i}: tiny print</text>`).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><rect width="2400" height="1600" fill="#1d3557"/>${cells}</svg>`;
const fails = [], ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };

async function run(browser, on) {
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const errors = [];
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ mix }) => {
      if (window !== top || sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix: on ? { [ID]: true } : {} });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) return r.abort();
      if (p === '/plan.svg') return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svg });
      if (!['GET', 'HEAD'].includes(method)) {
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
        return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p.startsWith(prefix)) {
        const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
        if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
        return r.fulfill({ status: 404, body: 'No synthetic static asset' });
      }
      if (p === '/wizard/v1/sent') return r.fulfill({ json: { rows: [], next: null, check: null } });
      if (p === '/wizard/v1/agent-inbox') return r.fulfill({ json: { records: [], check: null } });
      if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && window.WosChat?.viewer && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 60000 });
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
    ok(tweaks.split(' ').includes(ID) === on, `${on ? 'on' : 'off'}: the shell ${on ? 'has' : 'does not have'} the switch on (data-tweaks has ${ID}: ${tweaks.split(' ').includes(ID)})`);
    await page.evaluate(() => WosChat.viewer.open([{ url: '/plan.svg', kind: 'image', name: 'Floor plan.png' }], 0));
    await page.waitForFunction(() => document.querySelector('.mviewer.open .mv-stage img')?.naturalWidth > 0); await page.waitForTimeout(400);
    const btns = () => page.evaluate(() => { const z = document.querySelector('.mv-zoom'); return !!z && !z.hidden && z.getBoundingClientRect().width > 0; });
    if (!on) {
      ok(!(await btns()), 'off: the viewer shows no zoom buttons (as today)');
      if (out) await page.screenshot({ path: path.join(out, 'before.png') });
      return;
    }
    ok(await btns(), 'on: the viewer shows − / 100% / + at the top');
    await page.tap('.mv-zoom [data-mv="zin"]'); await page.tap('.mv-zoom [data-mv="zin"]'); await page.waitForTimeout(350);
    let s = await page.evaluate(() => ({ s: WosChat.viewer.state.scale, label: document.querySelector('[data-mv="zfit"]').textContent }));
    ok(Math.abs(s.s - 2.25) < .001 && s.label === '225%', `on: two taps on + zoom to 225% (${s.s}, ${s.label})`);
    const cdp = await context.newCDPSession(page), tp = pts => pts.map((q, i) => ({ x: q[0], y: q[1], id: i }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp([[180, 430], [240, 430]]) });
    for (let k = 1; k <= 6; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp([[180 - k * 10, 430], [240 + k * 10, 430]]) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(350);
    s = await page.evaluate(() => ({ s: WosChat.viewer.state.scale, label: document.querySelector('[data-mv="zfit"]').textContent }));
    ok(s.s > 4, `on: a pinch zooms further in (${s.s.toFixed(2)}, ${s.label})`);
    if (out) await page.screenshot({ path: path.join(out, 'after.png') });
    await page.tap('.mv-zoom [data-mv="zfit"]'); await page.waitForTimeout(350);
    ok(await page.evaluate(() => WosChat.viewer.state.scale === 1), 'on: tapping the % fits the whole picture again');
    await page.evaluate(() => WosChat.viewer.close()); await page.waitForTimeout(200);
    ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  } finally { await context.close(); }
}
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try { await run(browser, false); await run(browser, true); } finally { await browser.close(); }
  console.log(fails.length ? `${fails.length} failed` : 'all passed');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
