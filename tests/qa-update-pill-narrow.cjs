'use strict';
// The desktop top-bar update pills stay readable at every window width (wizard-ux#2614). Real desktop shell on a
// synthetic origin: the "Wizard update ready" pill (#dvWeb, core/web-update.js) comes from a new ux-version.txt, the
// WizardOS pill (#dvOsu, core/os-update-flow.js) from a stood-in App Manager status (by_host: a Mac's VM). Every write
// is refused. Widths 360/480/640/900/1440 (+ 500, the owner's report), both pills alone and together, and #dvWeb's
// armed (Cancel) and checking (Getting ready…) states (their markup is painted with render()'s own words: reaching them
// for real needs a live recorder). For each: the label is either readable (at least 8 characters, ordinary end
// ellipsis) or hidden with only the button showing (the pill's title names the message); the button is fully on
// screen and is what elementFromPoint finds at its centre; nothing in #bar overlaps it; the bar does not scroll.
// Both pills under 420 px have no room for two buttons: there the web pill steps aside and the WizardOS one shows.
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=<web dir>] [QA_SKINS=nebula,grove] [QA_OUT=dir] [QA_REPORT=1]
//        node tests/qa-update-pill-narrow.cjs
// QA_REPORT=1 prints the measurements and never fails (used to show the bug on main).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://update-pill-2614.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || '', REPORT = process.env.QA_REPORT === '1';
const SKINS = (process.env.QA_SKINS || 'nebula,grove').split(',').filter(Boolean);
const WIDTHS = [360, 480, 500, 640, 900, 1440];
if (out) fs.mkdirSync(out, { recursive: true });
const type = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
const osStatus = { mode: 'ask', chosen: true, channel: 'latest', installed: '0.3.242', latest: '0.3.243', stable: '0.3.240', update_available: true, unpinned: false, checked: true,
  installing: false, interrupted: false, failed: false, failure_reason: null, retry_target: null, superseded: null, by_host: true, host_pending: null, host_headsup: null,
  receipt: 'pinned', host_update: null, quick: false, waits_for_work: true, impact: { impact: 'service', interrupts: 'os' }, waiting_for: [], when_idle: null };

async function boot(browser, { skin, w, os }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, serviceWorkers: 'block' });
  await ctx.routeWebSocket('**/*', ws => ws.close());
  await ctx.addInitScript(({ skin }) => {
    if (window !== window.top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.desktop-view.v1': 'classic', 'wos.skin': skin }))
      localStorage.setItem(k, v);
  }, { skin });
  const errors = [], state = { version: 'abc0001' };
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'refused by test' } });
    if (p === prefix + 'store-install/_updates') return os ? r.fulfill({ json: osStatus }) : r.fulfill({ status: 404, json: { error: 'not in this test' } });
    if (p === prefix + 'ux-version.txt') return r.fulfill({ contentType: 'text/plain', body: state.version + '\n' });
    if (p === prefix + 'ux-changes.json') return r.fulfill({ status: 404, body: '' });
    if (p.startsWith(prefix)) { const f = path.resolve(root, p.slice(prefix.length) || 'index.html'); if (f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ contentType: type(f), body: fs.readFileSync(f) }); return r.fulfill({ status: 404, body: '' }); }
    if (p === '/wizard/hermes/api/model/options') return r.fulfill({ status: 404, json: { error: 'not in this test' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { launcher: {}, migrations: { 'launcher-seed-v1': true } } });
    if (p.endsWith('/v1/apps')) return r.fulfill({ json: { apps: [] } });
    return r.fulfill({ json: { sessions: [], agents: [], apps: [], connected: false } });
  });
  const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(e.message));
  await pg.goto(origin + prefix + 'desktop.html');
  await pg.waitForFunction(() => window.__wux && window.WizWebUpdate && window.WosUpdateFlow);
  await pg.evaluate(() => document.getElementById('wosWelcome')?.remove());
  await pg.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { ctx, pg, errors, state };
}

// What the person sees of one pill, and whether its button is really there to click.
const measure = (pg, id) => pg.evaluate(id => {
  const el = document.getElementById(id); if (!el) return null;
  const bar = document.getElementById('bar'), um = el.querySelector('.dv-um');
  const btns = [...el.querySelectorAll('button')].filter(b => b.getClientRects().length && !b.closest('.dv-wl, .wos-reload-detail'));
  const go = btns.filter(b => !b.classList.contains('later')).pop() || btns.pop() || null;
  const r = el.getBoundingClientRect(), g = go?.getBoundingClientRect();
  // Characters of the label actually shown: binary search the longest prefix that fits the label's own box.
  let shown = 0, full = um?.textContent || '';
  const umShown = !!um && um.getClientRects().length > 0 && getComputedStyle(um).visibility !== 'hidden';
  if (umShown) {
    const room = um.clientWidth, probe = document.createElement('span'), cs = getComputedStyle(um);
    probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${cs.font};letter-spacing:${cs.letterSpacing}`;
    document.body.appendChild(probe);
    probe.textContent = full;
    if (probe.getBoundingClientRect().width <= room + 0.5) shown = full.length;
    else { probe.textContent = '…'; const dots = probe.getBoundingClientRect().width;
      let lo = 0, hi = full.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; probe.textContent = full.slice(0, m); if (probe.getBoundingClientRect().width + dots <= room + 0.5) lo = m; else hi = m - 1; }
      shown = lo; }
    probe.remove();
  }
  const hit = g ? document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2) : null;
  const overlaps = g ? [...bar.querySelectorAll('button, a, [role="button"], .status, #clock')].filter(o => o !== go && !el.contains(o) && !o.contains(el) && o.getClientRects().length)
    .filter(o => { const b = o.getBoundingClientRect(); return b.width && b.height && b.left < g.right - 0.5 && b.right > g.left + 0.5 && b.top < g.bottom - 0.5 && b.bottom > g.top + 0.5; })
    .map(o => o.className || o.id || o.tagName) : [];
  const vw = document.documentElement.clientWidth;
  const offscreen = [...bar.querySelectorAll('.bar-l > *, .bar-r > *')].filter(o => o.getClientRects().length).filter(o => { const b = o.getBoundingClientRect(); return b.width && (b.left < -0.5 || b.right > vw + 0.5); }).map(o => o.id || o.className || o.tagName);
  return { fit: el.dataset.fit || '', pill: Math.round(r.width), label: umShown ? um.clientWidth : 0, full, shown, hidden: !umShown, title: [el.getAttribute('title'), el.getAttribute('aria-label'), go?.getAttribute('title'), go?.getAttribute('aria-label')].filter(Boolean).join(' | '),
    button: go?.textContent.trim() || null, buttonIn: !!g && g.left >= -0.5 && g.right <= vw + 0.5 && g.top >= -0.5 && g.width > 0,
    hitOk: !!hit && (hit === go || go.contains(hit)), overlaps, offscreen, barScroll: bar.scrollWidth - bar.clientWidth, barH: Math.round(bar.getBoundingClientRect().height), pillH: Math.round(r.height) };
}, id);

function judge(m, what, { mayStepAside = false } = {}) {
  assert.ok(m, `${what}: the pill is on the page`);
  // Both pills in a window too narrow for even their two buttons: "Wizard update ready" waits for room (data-fit=away).
  if (mayStepAside && m.fit === 'away') { assert.equal(m.pillH, 0, `${what}: stepped aside`); return; }
  assert.notEqual(m.fit, 'away', `${what}: the pill shows`);
  if (m.hidden) assert.ok(m.title.includes(m.full), `${what}: a hidden label is named by the pill or its button (title, aria-label) ${JSON.stringify(m)}`);
  else assert.ok(m.shown >= Math.min(8, m.full.length), `${what}: the label shows at least 8 characters, or is hidden ${JSON.stringify(m)}`);
  assert.ok(m.buttonIn, `${what}: ${m.button} is fully on screen ${JSON.stringify(m)}`);
  assert.ok(m.hitOk, `${what}: ${m.button} is what a click at its centre reaches ${JSON.stringify(m)}`);
  assert.deepEqual(m.overlaps, [], `${what}: nothing in the bar overlaps ${m.button}`);
  assert.deepEqual(m.offscreen, [], `${what}: nothing in the bar is pushed off screen`);
  assert.ok(m.barScroll <= 0, `${what}: the bar does not scroll sideways ${JSON.stringify(m)}`);
  assert.equal(m.pillH, 26, `${what}: one line, 26 px tall`);
}

// #dvWeb's armed and checking states, painted with render()'s own markup (only the button changes).
const paint = (pg, kind) => pg.evaluate(kind => {
  const el = document.getElementById('dvWeb'), top = el.querySelector('.dv-wtop');
  top.querySelector('.dv-um').textContent = kind === 'armed' ? 'Updates after your recording' : 'Wizard update ready';
  top.querySelectorAll('.dv-wt').forEach(b => kind === 'armed' && b.remove());
  top.querySelector('[data-web="go"]').outerHTML = kind === 'armed' ? '<button data-web="go" class="armed" aria-pressed="true" title="Tap to cancel the wait">Cancel</button>'
    : '<button data-web="go" disabled aria-busy="true">Getting ready…</button>';
}, kind);

(async () => {
  const browser = await chromium.launch({ headless: true }); const results = [];
  let failed = 0;
  try {
    for (const skin of SKINS) for (const w of WIDTHS) for (const mode of ['web', 'os', 'both']) {
      const { ctx, pg, errors, state } = await boot(browser, { skin, w, os: mode !== 'web' });
      try {
        if (mode !== 'os') { await pg.evaluate(() => window.WizWebUpdate.check(true)); state.version = 'abc0002'; await pg.evaluate(() => window.WizWebUpdate.check(true)); }
        if (mode !== 'web') await pg.waitForFunction(() => !!document.getElementById('dvOsu'), null, { timeout: 15000 });
        else await pg.waitForFunction(() => !!document.getElementById('dvWeb'), null, { timeout: 15000 });
        if (mode === 'both') await pg.waitForFunction(() => !!document.getElementById('dvWeb'), null, { timeout: 15000 });
        await pg.waitForTimeout(400);
        const ids = mode === 'web' ? ['dvWeb'] : mode === 'os' ? ['dvOsu'] : ['dvWeb', 'dvOsu'];
        const states = mode === 'web' ? ['ready', 'armed', 'checking'] : ['ready'];
        for (const s of states) {
          if (s !== 'ready') { await paint(pg, s); await pg.waitForTimeout(150); }
          for (const id of ids) {
            const m = await measure(pg, id), what = `${skin} ${w}px ${mode} #${id} ${s}`;
            results.push({ what, ...m });
            if (!REPORT) try { judge(m, what, { mayStepAside: mode === 'both' && id === 'dvWeb' && w < 420 }); } catch (e) { failed++; console.error('FAIL', e.message); }
          }
          if (out && (w === 500 || w === 1440 || w === 360)) {
            const b = await pg.locator('#bar').boundingBox();
            await pg.screenshot({ path: path.join(out, `${skin}-${w}-${mode}-${s}.png`), clip: { x: 0, y: 0, width: w, height: Math.ceil(b.height + 4) } });
          }
        }
        if (!REPORT) try { assert.deepEqual(errors, [], `${skin} ${w} ${mode}: page errors`); } catch (e) { failed++; console.error('FAIL', e.message); }
      } finally { await ctx.close(); }
    }
    for (const r of results) console.log(JSON.stringify(r));
    console.log(failed ? `FAILED ${failed}` : `ok ${results.length} measurements`);
    if (failed) process.exitCode = 1;
  } catch (e) { console.error(e.stack || e.message); process.exitCode = 1; }
  finally { await browser.close(); }
})();
