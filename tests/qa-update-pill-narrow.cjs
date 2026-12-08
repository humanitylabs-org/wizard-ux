'use strict';
// The desktop top-bar update pills stay readable at every window width (wizard-ux#2614). Real desktop shell on a
// synthetic origin: the "Wizard update ready" pill (#dvWeb, core/web-update.js) comes from a new ux-version.txt, the
// WizardOS pill (#dvOsu, core/os-update-flow.js) from a stood-in App Manager status (by_host: a Mac's VM). Every write
// is refused. Widths 360/480/640/900/1440 (+ 500, the owner's report), both pills alone and together, and #dvWeb's
// armed (Cancel) and checking (Getting ready…) states, reached by tapping Update while the reload plan is held (a
// recording; a draft being kept), with the reason line render() adds. For each: the label is either readable (at least 8 characters, ordinary end
// ellipsis) or hidden with only the button showing (the pill's title names the message); the button is fully on
// screen and is what elementFromPoint finds at its centre; nothing in #bar overlaps it; the bar does not scroll.
// Both pills under 420 px have no room for two buttons: there the web pill steps aside and the WizardOS one shows.
// Both desktop views: Classic (search, mic, settings in the bar) and AI apps (the default) with an app open, whose name
// in the top row (under the see-through bar) the pills must leave in view.
// Usage: QA_PLAYWRIGHT=<module> [QA_WEB=<web dir>] [QA_SKINS=nebula,grove] [QA_VIEWS=classic,ai-apps] [QA_OUT=dir] [QA_REPORT=1]
//        node tests/qa-update-pill-narrow.cjs
// QA_REPORT=1 prints the measurements and never fails (used to show the bug on main).
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(process.env.QA_WEB || path.join(__dirname, '../web')), origin = 'https://update-pill-2614.test', prefix = '/wizard-os-home/';
const out = process.env.QA_OUT || '', REPORT = process.env.QA_REPORT === '1';
const SKINS = (process.env.QA_SKINS || 'nebula,grove').split(',').filter(Boolean);
const VIEWS = (process.env.QA_VIEWS || 'classic,ai-apps').split(',').filter(Boolean);
const WIDTHS = (process.env.QA_WIDTHS || "360,480,500,640,900,1200,1440").split(",").map(Number);
if (out) fs.mkdirSync(out, { recursive: true });
const type = f => f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
const osStatus = { mode: 'ask', chosen: true, channel: 'latest', installed: '0.3.242', latest: '0.3.243', stable: '0.3.240', update_available: true, unpinned: false, checked: true,
  installing: false, interrupted: false, failed: false, failure_reason: null, retry_target: null, superseded: null, by_host: true, host_pending: null, host_headsup: null,
  receipt: 'pinned', host_update: null, quick: false, waits_for_work: true, impact: { impact: 'service', interrupts: 'os' }, waiting_for: [], when_idle: null };

async function boot(browser, { skin, w, os, view, crowd }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, serviceWorkers: 'block' });
  await ctx.routeWebSocket('**/*', ws => ws.close());
  await ctx.addInitScript(({ skin, view }) => {
    if (window !== window.top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.desktop-view.v1': view, 'wos.skin': skin }))
      localStorage.setItem(k, v);
  }, { skin, view });
  const errors = [], state = { version: 'abc0001' };
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname;
    if (u.origin !== origin) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) return r.fulfill({ status: 405, json: { error: 'refused by test' } });
    if (p === prefix + 'store-install/_updates') return os ? r.fulfill({ json: osStatus }) : r.fulfill({ status: 404, json: { error: 'not in this test' } });
    if (p === prefix + 'ux-version.txt') return r.fulfill({ contentType: 'text/plain', body: state.version + '\n' });
    if (p === prefix + 'ux-changes.json') return r.fulfill({ status: 404, body: '' });
    if (p === prefix + 'store/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>app</title><p>Synthetic app</p>' });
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
  // A fuller Classic bar (more desks or voice buttons, a busy status): 64 px more on the right than this synthetic box.
  if (crowd) await pg.addStyleTag({ content: '#status::after{content:"";display:inline-block;width:64px}' });
  // The AI apps view (the desktop's default) with an app open: its name is drawn in the top row, under the bar.
  if (view === 'ai-apps') {
    await pg.waitForFunction(() => document.documentElement.dataset.aiApps === 'desktop' && !window.WosWelcome?.active, null, { timeout: 15000 });
    await pg.evaluate(() => __wux.openApp(WizCore.apps('desktop').APP['app-store']));
    await pg.waitForFunction(() => { const n = document.querySelector('.aad-ptop:not([hidden]) .aad-ptn'); return n && n.textContent.trim() && n.getClientRects().length; }, null, { timeout: 15000 });
  }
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
  // (the shell's passing toast, e.g. "◌ Getting ready" right after the tap, is not part of the bar: look past it)
  const toasts = [...document.querySelectorAll('.toast')].filter(t => t.style.visibility !== 'hidden');
  toasts.forEach(t => { t.style.visibility = 'hidden'; });
  const hit = g ? document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2) : null;
  toasts.forEach(t => { t.style.visibility = ''; });
  const overlaps = g ? [...bar.querySelectorAll('button, a, [role="button"], .status, #clock')].filter(o => o !== go && !el.contains(o) && !o.contains(el) && o.getClientRects().length)
    // (the whole pill, not only its button: a pill over the desk switcher's + would take that click)
    .filter(o => { const b = o.getBoundingClientRect(); return b.width && b.height && b.left < r.right - 0.5 && b.right > r.left + 0.5 && b.top < r.bottom - 0.5 && b.bottom > r.top + 0.5; })
    .map(o => o.className || o.id || o.tagName) : [];
  const vw = document.documentElement.clientWidth;
  const offscreen = [...bar.querySelectorAll('.bar-l > *, .bar-r > *')].filter(o => o.getClientRects().length).filter(o => { const b = o.getBoundingClientRect(); return b.width && (b.left < -0.5 || b.right > vw + 0.5); }).map(o => o.id || o.className || o.tagName);
  // The open app's name in the AI apps view's top row: where its words end, and whether this pill starts left of that.
  let nameCovered = false, appName = null;
  for (const n of document.querySelectorAll('.aad-ptop:not([hidden]) .aad-ptn, .aad-ctop .aad-tt')) {
    if (!n.getClientRects().length || getComputedStyle(n).visibility !== 'visible' || !n.textContent.trim()) continue;
    const rg = document.createRange(); rg.selectNodeContents(n); const ink = rg.getBoundingClientRect(), box = n.getBoundingClientRect();
    const end = Math.min(ink.right, box.right), icon = n.parentElement.querySelector('.aad-pti')?.getBoundingClientRect();
    const startX = icon && icon.width ? icon.left : box.left;
    appName = n.textContent.trim();
    if (r.width && r.height && r.left < end - 0.5 && r.right > startX + 0.5 && r.top < box.bottom && r.bottom > box.top) nameCovered = true;
  }
  return { fit: el.dataset.fit || '', pill: Math.round(r.width), appName, nameCovered, label: umShown ? um.clientWidth : 0, full, shown, hidden: !umShown, title: [el.getAttribute('title'), el.getAttribute('aria-label'), go?.getAttribute('title'), go?.getAttribute('aria-label')].filter(Boolean).join(' | '),
    button: go?.textContent.trim() || null, buttonIn: !!g && g.left >= -0.5 && g.right <= vw + 0.5 && g.top >= -0.5 && g.width > 0,
    hitOk: !!hit && (hit === go || go.contains(hit)), hitWhat: hit && !(hit === go || go.contains(hit)) ? hit.outerHTML.slice(0, 80) : null, overlaps, offscreen, barScroll: bar.scrollWidth - bar.clientWidth, barH: Math.round(bar.getBoundingClientRect().height), pillH: Math.round(r.height) };
}, id);

function judge(m, what, { mayStepAside = false } = {}) {
  assert.ok(m, `${what}: the pill is on the page`);
  // Both pills in a window too narrow for even their two buttons: "Wizard update ready" waits for room (data-fit=away).
  if (mayStepAside && m.fit.split(' ').includes('away')) { assert.equal(m.pillH, 0, `${what}: stepped aside`); return; }
  assert.ok(!m.fit.split(' ').includes('away'), `${what}: the pill shows`);
  if (m.hidden) assert.ok(m.title.includes(m.full), `${what}: a hidden label is named by the pill or its button (title, aria-label) ${JSON.stringify(m)}`);
  else assert.ok(m.shown >= Math.min(8, m.full.length), `${what}: the label shows at least 8 characters, or is hidden ${JSON.stringify(m)}`);
  assert.ok(m.buttonIn, `${what}: ${m.button} is fully on screen ${JSON.stringify(m)}`);
  assert.ok(m.hitOk, `${what}: ${m.button} is what a click at its centre reaches ${JSON.stringify(m)}`);
  assert.deepEqual(m.overlaps, [], `${what}: nothing in the bar overlaps the pill or ${m.button}`);
  assert.deepEqual(m.offscreen, [], `${what}: nothing in the bar is pushed off screen`);
  assert.ok(m.barScroll <= 0, `${what}: the bar does not scroll sideways ${JSON.stringify(m)}`);
  assert.ok(!m.nameCovered, `${what}: the pill leaves the open app's name (${m.appName}) in view ${JSON.stringify(m)}`);
  if (m.hidden) assert.equal(m.pillH, 26, `${what}: only its button: one line, 26 px tall`);
}

// #dvWeb's armed and checking states, reached the real way: the reload plan says a recording holds it (tap Update ->
// armed, "Cancel"), or an app holds a draft it can keep (tap Update -> "Getting ready…" while the draft is kept).
const paint = async (pg, kind) => {
  await pg.evaluate(kind => {
    const S = window.WizAppServices, u = S.update;
    const plan = kind === 'armed'
      ? { ok: false, keeps: null, recording: true, capture: { waitForEnd: true, appId: 'recorder' }, blocking: [{ kind: 'capture', source: 'capture', appId: 'recorder', reason: 'recording' }] }
      : { ok: false, keeps: null, recording: false, blocking: [{ kind: 'work', source: 'frame', appId: 'notes', reason: 'Draft', keepable: true }] };
    const update = Object.assign(Object.create(Object.getPrototypeOf(u)), u, { reloadPlan: () => plan, busy: () => true, keepDrafts: () => new Promise(() => {}) });
    Object.defineProperty(window, 'WizAppServices', { configurable: true, value: Object.assign(Object.create(Object.getPrototypeOf(S)), S, { update }) });
  }, kind);
  // (a DOM click: with both pills in a very narrow window the ready web pill may have stepped aside)
  const go = pg.locator('#dvWeb [data-web="go"]');
  const tap = async () => { if (await go.isVisible()) await go.click(); else await go.evaluate(b => b.click()); };
  if (await pg.evaluate(() => window.WizWebUpdate.armed)) await tap();   // Cancel first
  await tap();
  // The arming toast says it for 2 s; let it go so it is not what the checks find over the button.
  if (kind === 'armed') { await pg.waitForFunction(() => window.WizWebUpdate.armed, null, { timeout: 3000 }); await pg.waitForTimeout(2300); }
  else await pg.waitForFunction(() => /Getting ready/.test(document.querySelector('#dvWeb [data-web="go"]')?.textContent || ''), null, { timeout: 1500 });
};
// The reason under a waiting pill: readable (one card, inside the window) and never on top of a bar button.
const reason = pg => pg.evaluate(() => {
  const d = document.querySelector('#dvWeb .wos-reload-detail'); if (!d) return null;
  const r = d.getBoundingClientRect(), vw = document.documentElement.clientWidth, bar = document.getElementById('bar').getBoundingClientRect();
  const p = d.querySelector('.wos-reload-reason');
  return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: Math.round(r.width), inWindow: r.left >= -0.5 && r.right <= vw + 0.5,
    belowBar: r.top >= bar.bottom - 0.5 || r.bottom <= bar.bottom + 0.5 && r.width >= 0, lines: Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight || 16)), text: p.textContent };
});

(async () => {
  const browser = await chromium.launch({ headless: true }); const results = [];
  let failed = 0;
  try {
    const runs = [];
    for (const view of VIEWS) for (const skin of SKINS) for (const w of WIDTHS) runs.push({ view, skin, w, crowd: false });
    // (a Classic bar with more on it: the pill has no room left in the bar's row at all)
    if (VIEWS.includes('classic')) for (const skin of SKINS) for (const w of WIDTHS.filter(n => n <= 480)) runs.push({ view: 'classic', skin, w, crowd: true });
    for (const { view, skin, w, crowd } of runs) for (const mode of ['web', 'os', 'both']) {
      const { ctx, pg, errors, state } = await boot(browser, { skin, w, os: mode !== 'web', view, crowd });
      try {
        if (mode !== 'os') { await pg.evaluate(() => window.WizWebUpdate.check(true)); state.version = 'abc0002'; await pg.evaluate(() => window.WizWebUpdate.check(true)); }
        if (mode !== 'web') await pg.waitForFunction(() => !!document.getElementById('dvOsu'), null, { timeout: 15000 });
        else await pg.waitForFunction(() => !!document.getElementById('dvWeb'), null, { timeout: 15000 });
        if (mode === 'both') await pg.waitForFunction(() => !!document.getElementById('dvWeb'), null, { timeout: 15000 });
        await pg.waitForTimeout(400);
        const ids = mode === 'web' ? ['dvWeb'] : mode === 'os' ? ['dvOsu'] : ['dvWeb', 'dvOsu'];
        // (#dvWeb's waiting states alone and beside the WizardOS pill: a pending reload's Cancel must stay in reach)
        const states = mode === 'os' ? ['ready'] : ['ready', 'armed', 'checking'];
        for (const s of states) {
          if (s !== 'ready') { await paint(pg, s); await pg.waitForTimeout(400); }   // (the bar re-fits a frame after the button's words change)
          for (const id of ids) {
            const m = await measure(pg, id), what = `${view}${crowd ? ' crowded' : ''} ${skin} ${w}px ${mode} #${id} ${s}`;
            if (s !== 'ready') m.reason = await reason(pg);
            results.push({ what, ...m });
            if (!REPORT) try {
              // Both pills under 420 px: one steps aside, "Wizard update ready" unless Update waits on it (then the other).
              judge(m, what, { mayStepAside: mode === 'both' && w < 420 && (id === 'dvWeb') === (s === 'ready') });
              if (s !== 'ready') {
                assert.ok(m.reason && m.reason.inWindow, `${what}: the reason why it waits is inside the window ${JSON.stringify(m.reason)}`);
                assert.ok(m.reason.lines <= 2, `${what}: the reason reads on one or two lines ${JSON.stringify(m.reason)}`);
              }
            } catch (e) { failed++; console.error('FAIL', e.message); }
          }
          if (out && [360, 500, 1200, 1440].includes(w)) {
            const b = await pg.locator('#bar').boundingBox();
            await pg.screenshot({ path: path.join(out, `${view}${crowd ? '-crowded' : ''}-${skin}-${w}-${mode}-${s}.png`), clip: { x: 0, y: 0, width: w, height: s === 'ready' ? Math.ceil(b.height + 4) : 96 } });
          }
        }
        if (!REPORT) try { assert.deepEqual(errors, [], `${view} ${skin} ${w} ${mode}: page errors`); } catch (e) { failed++; console.error('FAIL', e.message); }
      } finally { await ctx.close(); }
    }
    for (const r of results) console.log(JSON.stringify(r));
    console.log(failed ? `FAILED ${failed}` : `ok ${results.length} measurements`);
    if (failed) process.exitCode = 1;
  } catch (e) { console.error(e.stack || e.message); process.exitCode = 1; }
  finally { await browser.close(); }
})();
