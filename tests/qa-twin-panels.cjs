'use strict';
// Chats and Messenger side by side (wizard-ux issue 2087, switch wizard/twin-panels) in a real browser, on a synthetic
// box (no owner reads or writes reach a real one) with a synthetic Messenger app that is one column under 700 px.
// Desks and AI apps, 1440x900 and a 1280x800 laptop. Switch on: two edge tabs; Chats slides out on the left at 412 px
// with its list, a row opens the chat in the same panel, Back returns to the list; Messenger slides out on the right at
// 412 px at the same time, the desktop between them; a chat opened elsewhere lands in the left panel; ⤢ fills the
// desktop and puts it back; both come back after a reload. Switch off: no layer, a chat and Messenger open as today.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-twin-panels.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://twin-panels.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'twin-panels-evidence');
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const ROWS = [
  { id: 'qa-1', title: 'Launch checklist', at: now - 5 * 36e5, preview: 'Which date works?' },
  { id: 'qa-2', title: 'Weekend plans', at: now - 60 * 6e4, preview: 'Here is a plan.' },
].map(s => ({ id: s.id, title: s.title, runtime: 'direct', status: 'completed', updated_at: iso(s.at), updatedAt: iso(s.at), last_active: s.at / 1000, message_count: 2, messageCount: 2, archived: false, preview: s.preview, model: 'synthetic-hotkeys', provider: 'openai-codex' }));
const MESSENGER = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Messenger</title><style>
body{margin:0;font:15px system-ui;background:#101018;color:#eee}#list,#thread{position:absolute;inset:0;padding:12px}
.row{padding:12px;border-bottom:1px solid #333;cursor:pointer}#thread{display:none}
@media (min-width:700px){#list{right:auto;width:300px;border-right:1px solid #333}#thread{display:block;left:324px}}
body.open #list{display:none}body.open #thread{display:block}@media (min-width:700px){body.open #list{display:block}}
</style></head><body><div id="list"><h3>Messenger</h3><div class="row" data-t="Anna">Anna</div><div class="row" data-t="Ben">Ben</div></div>
<div id="thread"><button id="back">Back</button><h3 id="who">Pick a chat</h3></div>
<script>for(const r of document.querySelectorAll('.row'))r.onclick=()=>{document.body.classList.add('open');who.textContent=r.dataset.t};back.onclick=()=>document.body.classList.remove('open');</script></body></html>`;
async function boot(browser, { view, on, width = 1440, height = 900 }) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  const entry = { errors: [], refused: [] };
  await context.routeWebSocket('**/*', w => w.close());
  const mix = { 'wizard/desktop-chats': true, ...(on ? { 'wizard/twin-panels': true } : {}) };
  await context.addInitScript(({ view, mix }) => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': view, 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
  }, { view, mix });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
    if (u.origin !== origin) { entry.refused.push(q.url()); return r.abort(); }
    if (!['GET', 'HEAD'].includes(method)) {
      if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
      entry.refused.push(method + ' ' + p); return r.fulfill({ status: 405, json: { error: 'refused' } });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: [{ id: 'messenger', name: 'Messenger', url: '/messenger/', source: 'apps.json', repo: 'humanitylabs-org/wizard-messenger' }] } });
    if (p.startsWith('/messenger/')) return r.fulfill({ body: MESSENGER, contentType: 'text/html' });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: ROWS, has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) { const s = ROWS.find(x => x.id === decodeURIComponent(m[1])); if (!s) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Ask about ' + s.title, timestamp: now / 1000 - 600 }, { role: 'assistant', content: s.preview, timestamp: now / 1000 - 590 }] } : { session: s } }); }
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.waitForFunction(() => window.WizCore?.apps?.('desktop')?.APP?.messenger, null, { timeout: 15000 }).catch(() => {});
  await nap(1500);
  return { context, page, entry };
}
module.exports = { boot, nap, out, origin };
// Each case: one layout (AI apps, Desks), one size (1440x900, a 1280x800 laptop), the switch on or off.
const VIEWS = (process.env.QA_VIEWS || 'ai-apps,classic').split(','), SIZES = [[1440, 900], [1280, 800]];
const box = async (page, sel) => page.locator(sel).first().boundingBox();
async function caseOn(page, view, W, H, report) {
  const r = { view, size: `${W}x${H}` }; report.push(r);
  const stage = await box(page, '#stage');
  await page.locator('#twinLayer > [data-twintab="left"]').waitFor({ timeout: 10000 });
  await page.locator('#twinLayer > [data-twintab="right"]').waitFor({ timeout: 10000 });
  r.tabs = await page.locator('#twinLayer > [data-twintab]').evaluateAll(b => b.map(x => x.dataset.twintab));
  assert.deepEqual(r.tabs, ['left', 'right'], 'both edge tabs with nothing open');
  // 1. Chats slides out on the left at phone width: the list.
  await page.locator('#twinLayer > [data-twintab="left"]').click(); await nap(500);
  const L = '#twinLayer > .win.twin[data-twin="left"]';
  const lb = await box(page, L); r.left = { x: Math.round(lb.x - stage.x), w: Math.round(lb.width), h: Math.round(lb.height) };
  assert.ok(Math.abs(lb.width - 412) <= 1, 'left panel 412 px wide, got ' + lb.width);
  assert.ok(lb.x - stage.x <= 9, 'left panel on the left edge');
  assert.ok(await page.locator(`${L} .pane-list`).isVisible(), 'left panel: the list');
  assert.ok(!(await page.locator(`${L} .pane-main`).isVisible()), 'left panel: no thread yet');
  // 2. A row opens the chat in the same panel; Back returns to the list.
  await page.locator(`${L} .pane-list [data-chopen="qa-1"]`).first().click(); await nap(700);
  assert.ok(await page.locator(`${L} .pane-main`).isVisible(), 'the chat opened in the same panel');
  assert.ok(!(await page.locator(`${L} .pane-list`).isVisible()), 'the list steps aside');
  assert.ok(await page.locator(`${L} .pane-main .ch-msgs`).filter({ hasText: 'Which date works?' }).count(), 'the chat\'s messages');
  assert.ok(Math.abs((await box(page, L)).width - 412) <= 1, 'still phone width with a chat open');
  await page.screenshot({ path: path.join(out, `${view}-${W}-left-thread.png`) });
  await page.locator(`${L} .pane-main .ch-back`).first().click(); await nap(500);
  assert.ok(await page.locator(`${L} .pane-list`).isVisible(), 'Back: the list again');
  // 3. Messenger slides out on the right at phone width, at the same time, the desktop between them.
  await page.locator('#twinLayer > [data-twintab="right"]').click(); await nap(900);
  const R = '#twinLayer > .win.twin[data-twin="right"]';
  const rb = await box(page, R), lb2 = await box(page, L);
  r.right = { x: Math.round(rb.x - stage.x), w: Math.round(rb.width) };
  assert.ok(Math.abs(rb.width - 412) <= 1, 'right panel 412 px wide');
  assert.ok(stage.x + stage.width - (rb.x + rb.width) <= 9, 'right panel on the right edge');
  assert.ok(await page.locator(L).isVisible() && await page.locator(R).isVisible(), 'both panels at once');
  r.between = Math.round(rb.x - (lb2.x + lb2.width));
  assert.ok(r.between >= 300, 'the desktop shows between them: ' + r.between + ' px');
  const fr = page.frameLocator(`${R} iframe`);
  await fr.locator('.row[data-t="Anna"]').click(); await nap(300);
  assert.equal(await fr.locator('#who').innerText(), 'Anna', 'Messenger opened the chat in its panel');
  assert.ok(!(await fr.locator('#list').isVisible()), 'Messenger at phone width: one column');
  await fr.locator('#back').click(); assert.ok(await fr.locator('#list').isVisible(), 'Messenger Back: its list');
  await page.screenshot({ path: path.join(out, `${view}-${W}-both.png`) });
  // 4. Opening a chat from anywhere lands in the left panel, never full screen.
  await page.locator(`${L} > .wbar [data-wact="close"]`).click(); await nap(400);
  assert.ok(!(await page.locator(L).isVisible()), 'Hide: the left panel slides away');
  assert.ok(await page.locator('#twinLayer > [data-twintab="left"]').isVisible(), 'its tab is back');
  if (view === 'ai-apps') { await page.locator('.aad-side [data-chopen="qa-2"]').first().click(); r.openedFrom = 'sidebar row'; }
  else { await page.evaluate(() => window.__wux.openThread('qa-2')); r.openedFrom = 'openThread'; }
  await nap(900);
  assert.ok(await page.locator(L).isVisible(), 'a chat opened elsewhere slides the left panel out');
  assert.ok(await page.locator(`${L} .pane-main .ch-msgs`).filter({ hasText: 'Here is a plan.' }).count(), 'with that chat');
  assert.ok(Math.abs((await box(page, L)).width - 412) <= 1, 'at phone width');
  // Esc in the chat: back to its list.
  await page.locator(`${L} .pane-main textarea`).first().focus(); await page.keyboard.press('Escape'); await nap(500);
  r.escList = await page.locator(`${L} .pane-list`).isVisible();
  // 5. Full screen only on request: ⤢ fills the desktop, again puts it back.
  await page.locator(`${L} > .wbar [data-wact="twin-full"]`).click(); await nap(500);
  const fb = await box(page, L); r.full = Math.round(fb.width);
  assert.ok(fb.width >= stage.width - 20, 'Full screen fills the desktop');
  await page.screenshot({ path: path.join(out, `${view}-${W}-full.png`) });
  await page.locator(`${L} > .wbar [data-wact="twin-full"]`).click(); await nap(500);
  assert.ok(Math.abs((await box(page, L)).width - 412) <= 1, 'Exit full screen: phone width again');
  // Kept across a reload.
  await page.reload(); await page.waitForFunction(() => window.__wux && document.getElementById('twinLayer')?.querySelector('.win.twin:not([hidden])'), null, { timeout: 20000 }); await nap(1200);
  r.reload = await page.evaluate(() => window.__wux.twin.open);
  assert.deepEqual(r.reload, { left: true, right: true }, 'both panels come back after a reload');
  r.pass = true;
}
async function caseOff(page, view, W, H, report) {
  const r = { view, size: `${W}x${H}`, off: true }; report.push(r);
  assert.equal(await page.locator('#twinLayer').count(), 0, 'switch off: no twin layer');
  await page.evaluate(() => window.__wux.openThread('qa-1')); await nap(900);
  await page.evaluate(() => window.__wux.openApp(window.WizCore.apps('desktop').APP.messenger)); await nap(900);
  assert.equal(await page.locator('#twinLayer').count(), 0, 'switch off: a chat and Messenger open as today');
  r.wins = await page.evaluate(() => Object.values(window.__wux.wins).map(w => w.app + ':' + (w.appId || w.thread || '')).sort());
  await page.screenshot({ path: path.join(out, `${view}-${W}-off.png`) });
  r.pass = true;
}
if (require.main === module) (async () => {
  const browser = await chromium.launch(), report = [];
  try {
    for (const view of VIEWS) for (const [W, H] of SIZES) for (const on of [false, true]) {
      const { context, page, entry } = await boot(browser, { view, on, width: W, height: H });
      try { await (on ? caseOn : caseOff)(page, view, W, H, report); }
      finally { report[report.length - 1].errors = entry.errors; report[report.length - 1].refused = entry.refused; await context.close(); }
    }
  } finally { await browser.close(); fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 1)); }
})().catch(e => { console.error(e); process.exit(1); });
