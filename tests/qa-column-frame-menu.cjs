'use strict';
// A menu inside an app in a Chats + Messenger column keeps its taps (wizard-messenger issue 645). Desktop, dials pinned
// both: Messenger sits in the right column. Its paperclip opens Wizard's own menu (core/context-menu.js), which closes
// when its frame's window loses focus. Pressing an item used to make the shell focus the column (twinFocus ignored
// { scroll: false }), which blurred the frame, closed the menu and dropped the tap: the file picker never opened.
// A synthetic box (no owner reads or writes reach a real one) with a synthetic Messenger, 1600x950.
// Run: QA_PLAYWRIGHT=<playwright> QA_OUT=<dir> node tests/qa-column-frame-menu.cjs   (QA_WEB=<web> to run another build,
// QA_EXPECT=broken to assert the old fault on a baseline)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://column-frame-menu.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'column-frame-menu-evidence');
const broken = process.env.QA_EXPECT === 'broken';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
// Messenger's own attach path, cut down: + loads the shell's menu, its items aim a hidden file input and click it.
const APP = name => `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>${name}</title><style>
body{margin:0;font:15px system-ui;background:#101018;color:#eee}#row{padding:14px;border-bottom:1px solid #333}#clip{margin:40px 14px;font-size:20px}
</style></head><body><div id="row" onclick="window.rowTaps=(window.rowTaps||0)+1">Pari</div><button id="clip" aria-label="Attach">+</button>
<input id="pick" type="file" hidden><script>
window.picks = []; const input = document.getElementById('pick'); input.click = function () { window.picks.push(input.accept); };
const s = document.createElement('script'); s.src = '/wizard-os-home/core/context-menu.js'; document.head.append(s);
const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/wizard-os-home/core/context-menu.css'; document.head.append(l);
clip.onclick = () => window.WosContextMenu.open({ anchor: clip, label: 'Attach', stay: true, items: [
  { label: 'Photo or video', icon: 'picture', action: () => { input.accept = 'image/*,video/*'; input.click(); } },
  { label: 'File', icon: 'file', action: () => { input.accept = ''; input.click(); } }] });
</script></body></html>`;
async function boot(browser, { width = 1600, height = 950 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  const entry = { errors: [], refused: [] };
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(() => {
    if (window !== top) return;
    if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
    const mix = { 'wizard/desktop-chats': true, 'wizard/desktop-dials': true };
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'classic', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': 'nebula',
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix, views: { desktop: '' } }), 'wos.desktop-dials.v1': JSON.stringify({ dock: 'top', pinned: 'both' }) })) localStorage.setItem(k, v);
  });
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
    if (p.startsWith('/messenger/')) return r.fulfill({ body: APP('Messenger'), contentType: 'text/html' });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith(prefix)) {
      const f = decodeURIComponent(p.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
      return r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.__wux && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await nap(1500);
  return { context, page, entry };
}
const R = '#twinLayer > .win.twin[data-twin="right"]';
async function tryPick(page, r, label) {
  const frame = page.frameLocator(R + ' iframe');
  await frame.locator('#clip').click(); await nap(300);
  r[label + 'MenuOpen'] = await frame.locator('[role="menu"]').count() > 0;
  const item = frame.getByRole('menuitem', { name: label });
  const b = await item.boundingBox();
  // A real mouse press, as a person does it: pointerdown, then the release on the same spot.
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await nap(120); await page.mouse.up(); await nap(400);
  const f = page.frames().find(x => x.url().includes('/messenger/'));
  r[label + 'Picks'] = await f.evaluate(() => window.picks.slice());
  r[label + 'MenuAfter'] = await frame.locator('[role="menu"]').count();
  await f.evaluate(() => { window.picks.length = 0; });
}
(async () => {
  const browser = await chromium.launch(), r = {};
  let entry;
  try {
    const b = await boot(browser); entry = b.entry; const page = b.page;
    await page.waitForSelector(R + ' iframe', { timeout: 15000 });
    await page.frameLocator(R + ' iframe').locator('#clip').waitFor({ timeout: 15000 });
    await page.waitForFunction(s => !!document.querySelector(s + ' iframe')?.contentWindow?.WosContextMenu, R, { timeout: 15000 });
    r.pinned = await page.evaluate(() => document.documentElement.dataset.pinned || '');
    await tryPick(page, r, 'File');
    await tryPick(page, r, 'Photo or video');
    await page.frameLocator(R + ' iframe').locator('#clip').click(); await nap(300);
    await page.screenshot({ path: path.join(out, 'column-attach-menu.png') });
    // The shell still knows the column is the focused window (⌥ keys, Esc go to it).
    r.focusedCol = await page.evaluate(s => !!document.activeElement?.closest?.(s), R);
    // A press on the shell's own left column (empty list space, nothing focusable) still takes the keyboard there.
    const L = '#twinLayer > .win.twin[data-twin="left"]', lb = await page.locator(L).boundingBox();
    await page.mouse.click(lb.x + lb.width / 2, lb.y + lb.height - 160); await nap(300);
    r.leftFocused = await page.evaluate(s => !!document.activeElement?.closest?.(s), L);
  } finally { await browser.close(); r.errors = entry?.errors; r.refused = entry?.refused; fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(r, null, 2)); console.log(JSON.stringify(r, null, 1)); }
  assert.equal(r.FileMenuOpen, true, 'the paperclip opens the Attach menu in the right column');
  if (broken) { assert.deepEqual(r.FilePicks, [], 'baseline: File never opens the picker'); return; }
  assert.deepEqual(r.FilePicks, [''], 'File opens the file picker once');
  assert.deepEqual(r['Photo or videoPicks'], ['image/*,video/*'], 'Photo or video opens the photo picker once');
  assert.equal(r.FileMenuAfter, 0, 'the menu closes after the pick');
  assert.equal(r.focusedCol, true, 'the column stays the focused window');
  assert.equal(r.leftFocused, true, 'a press on the left Chats column still moves the keyboard there');
  assert.deepEqual(r.errors, [], 'no page errors');
})().catch(e => { console.error(e); process.exit(1); });
