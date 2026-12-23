'use strict';
// The WizardOS update notice stays in the global title bar when Split View focus changes (wizard-ux#3227), in a real
// browser on the AI apps desktop with a synthetic box (no owner data, every write answered locally): a Mac's
// "WizardOS updated to …" notice (#dvOsu, core/os-update-flow.js) shows while a chat is on the left and Importer on
// the right. With Importer active, then the chat, then Importer again (clicks only, no resize), at several window
// widths: the notice stays in the title bar's row (never dropped under it, over a pane's controls), it covers none
// of the bar's or the panes' header controls, and its × still dismisses it. The "forced" run also puts something in
// the bar that sticks out of it (what made the bar look full on the Mac, where WebKit lays it out differently): the
// notice still stays in the row (on main it dropped under the bar, over Importer's lock and hide buttons).
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_OUT=dir] [QA_WEB=<web dir>] [QA_WIDTHS=1440,1280] node tests/qa-gbar-update-notice-focus.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://gbar-update-notice.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-gbar-update-notice-focus');
const MAC = process.env.QA_MAC !== '0';
const WIDTHS = (process.env.QA_WIDTHS || '1440,1280,1180').split(',').map(Number);
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const apps = [{ id: 'wizard-importer', name: 'Importer', type: 'service', url: '/fixture-app/wizard-importer', colors: ['#cc8f4c', '#f0c062'] }];
const now = Date.now();
const osStatus = { mode: 'ask', chosen: true, channel: 'latest', installed: '0.3.919', latest: '0.3.919', stable: '0.3.910', update_available: false, unpinned: false, checked: true,
  installing: false, interrupted: false, failed: false, failure_reason: null, retry_target: null, superseded: null, by_host: true, host_pending: null, host_headsup: null,
  receipt: 'pinned', quick: false, waits_for_work: true, impact: { impact: 'service', interrupts: 'os' }, waiting_for: [], when_idle: null,
  host_update: { id: 'qa-3227', phase: 'done', target: '0.3.919', result: 'ok', at: now / 1000 - 120 } };

async function open(browser, width) {
  const iso = t => new Date(t).toISOString();
  const row = { id: 'qa-note', title: 'Synthetic intro call', runtime: 'direct', status: 'idle', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 2, messageCount: 2, preview: 'A synthetic reply' };
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await ctx.routeWebSocket('**/*', w => w.close());
  await ctx.addInitScript(mac => {
    if (window !== top) return;
    // Wizard for Mac: the native bridge the shell looks for (core/shell.js), so the window-button corner is reserved
    if (mac) window.webkit = { messageHandlers: { wizardNative: { postMessage() {} } } };
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: {}, views: { desktop: 'miguel/ai-apps' } }) })) localStorage.setItem(k, v);
  }, MAC);
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'store-install/_updates') return r.fulfill({ json: osStatus });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p === prefix + 'ux-changes.json') return r.fulfill({ status: 404, body: '' });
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
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.WosExperience?.state && !window.WosExperience.state.busy && (window.__wux || window.__wos), null, { timeout: 20000 });
  await nap(2500);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { ctx, page, errors };
}

// where the notice is, and what it covers
const read = () => {
  const box = n => n.getBoundingClientRect(), shows = n => !!n && n.getClientRects().length > 0 && box(n).width > 0;
  const el = document.getElementById('dvOsu'), gbar = document.querySelector('.aad-gbar');
  if (!shows(el)) return { shown: false };
  const p = box(el), g = gbar && !gbar.hidden ? box(gbar) : null;
  const over = n => { const r = box(n); return r.width > 0 && p.left < r.right && p.right > r.left && p.top < r.bottom && p.bottom > r.top; };
  const ctl = [...document.querySelectorAll('.aad-gbar button, .aad-gbar .aad-gapp, .aad-ptop button, .aad-ctop button, .aad-ptop .aad-ptn')]
    .filter(n => shows(n) && !el.contains(n) && getComputedStyle(n).visibility === 'visible');
  const x = el.querySelector('.x, [data-act="x"], button[aria-label*="ismiss"], button:last-of-type');
  const xr = x ? box(x) : null, hit = xr ? document.elementFromPoint(xr.x + xr.width / 2, xr.y + xr.height / 2) : null;
  return { shown: true, text: el.querySelector('.dv-um')?.textContent || el.textContent, fit: el.dataset.fit || '', rect: { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.width), h: Math.round(p.height) },
    gbar: g ? { y: Math.round(g.y), h: Math.round(g.height) } : null, inBar: !!g && p.top >= g.top - 0.5 && p.bottom <= g.bottom + 0.5,
    app: gbar?.querySelector('.aad-gapp')?.textContent || '', covers: ctl.filter(over).map(n => (n.className || n.tagName) + ':' + (n.getAttribute('aria-label') || n.textContent || '').trim().slice(0, 30)),
    xReachable: !!x && !!hit && x.contains(hit),
    bar: (() => { const b = document.getElementById('bar'); return b ? { w: b.clientWidth, sw: b.scrollWidth, stay: b.hasAttribute('data-pills-stay') } : null; })(),
  };
};

(async () => {
  const browser = await chromium.launch(), report = {};
  try {
    for (const run of [...WIDTHS, `${WIDTHS.at(-1)}-forced`]) {
      const w = parseInt(run), forced = String(run).endsWith('forced');
      const { ctx, page, errors } = await open(browser, w);
      const c = report[run] = { errors, steps: [] };
      await page.waitForFunction(() => !!document.getElementById('dvOsu'), null, { timeout: 15000 });
      await page.evaluate(() => window.__wux.openThread('qa-note')); await nap(1200);
      await page.evaluate(() => window.WosAppRail.openSplit('wizard-importer')); await nap(1800);
      await page.evaluate(() => window.__wux.openThread('qa-note')); await nap(1200);
      if (forced) await page.evaluate(() => { const s = document.createElement('span'); s.className = 'qa-stick-out'; s.style.cssText = 'position:absolute;left:100%;top:4px;width:40px;height:20px;pointer-events:none'; document.getElementById('bar').append(s); });
      const frame = () => page.frames().find(f => f.url().includes('/fixture-app/wizard-importer'));
      const chat = () => page.locator('.ch-msgs').filter({ visible: true }).first().click({ position: { x: 40, y: 40 } });
      for (const [name, act] of [['importer', () => frame().click('button')], ['chat', chat], ['importer again', () => frame().click('button')], ['chat again', chat]]) {
        await act(); await nap(900);
        const s = { step: name, ...(await page.evaluate(read)) }; c.steps.push(s);
        await page.screenshot({ path: path.join(out, `desktop-${run}-${name.replace(/ /g, '-')}.png`) });
      }
      // the notice can still be dismissed
      const x = page.locator('#dvOsu button').last(); await x.click(); await nap(600);
      c.dismissed = await page.evaluate(() => !document.getElementById('dvOsu'));
      await ctx.close();
    }
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 1));
    for (const [w, c] of Object.entries(report)) {
      assert.deepEqual(c.errors, [], `${w}: no page errors`);
      for (const s of c.steps) {
        assert.ok(s.shown, `${w} ${s.step}: the notice shows`);
        assert.ok(s.inBar && !/\bbelow\b/.test(s.fit), `${w} ${s.step}: the notice stays in the title bar (${JSON.stringify(s)})`);
        assert.deepEqual(s.covers, [], `${w} ${s.step}: the notice covers no control`);
        assert.ok(s.xReachable, `${w} ${s.step}: its × is clickable`);
      }
      assert.equal(c.steps[0].app, 'Importer'); assert.equal(c.steps[1].app, 'Chats');
      assert.ok(c.dismissed, `${w}: × dismisses the notice`);
    }
    console.log('PASS qa-gbar-update-notice-focus');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
