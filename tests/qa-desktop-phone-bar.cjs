'use strict';
// wizard-ux issue 2238 in a real browser: the desktop's narrower window (AI apps view, under ONE.from = 1100 px) with the
// (on for everyone since its switch wizard/desktop-phone-bar went) draws the phone's bar (core/phone-bar.js): Home · Chats · orb · Messenger · Apps,
// labelled, and no row of open or pinned apps. Synthetic origin with Messenger, Notes and Music installed; every write
// is refused (the slot pin's ui-preferences PUT is counted). Per skin (QA_SKINS, default nebula,grove):
//   1440 px: the wide layout (no phone tiles); 800 px: the five positions in bar order, each label on screen, no app
//   rows, All apps or Chats row; Messenger opens Messenger (lit); Apps with no app yet opens the phone's app menu
//   (opaque, above the bar); a pick opens that app in the Apps slot, named on the tile; Apps again opens the menu, again
//   closes it; Messenger and Apps swap with one tap each, the app keeping its unsent words; Chats from an app goes to
//   Chats, again opens the Chats views menu over the tile, again closes it; holding the Messenger slot opens the same
//   menu and letting go on a row puts that app in the slot (wos.phone.slot.v1, PUT ui-preferences phoneSlot); 1440
//   again: the wide layout with that same app open; 800 again: the phone bar with it lit; another desktop view and back:
//   the menus' layer goes with the view and comes back once.
// Shots and report.json go to QA_OUT.
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/', origin = 'https://phone-bar-2238.test';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'desktop-phone-bar-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,grove').split(',');
// QA_ORDER=1: the switch wizard/phone-bar-order (wizard-ux issue 2641) on: Home · Apps · orb · Messages · AI chats, the
// Apps menu left-aligned with the bar's first tile
const ORDER = process.env.QA_ORDER === '1';
const SECS = ORDER ? ['home', 'apps', 'slot', 'chats'] : ['home', 'chats', 'slot', 'apps'];
const NAMES = ORDER ? ['Home', 'Apps', 'Messages', 'AI Chats'] : ['Home', 'AI Chats', 'Messages', 'Apps'];
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes'], ['wizard-music', 'Music']].map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
fs.mkdirSync(out, { recursive: true });
const report = { web, cases: [] };
const nap = ms => new Promise(r => setTimeout(r, ms));

async function boot(browser, skin) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 760 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const writes = [], errors = [];
  await context.routeWebSocket('**/*', ws => ws.close());
  await context.addInitScript(({ skin, mix, apps }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wux.apps.v1': apps, 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin,
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
  }, { skin, mix: ORDER ? { 'wizard/phone-bar-order': true } : {}, apps: JSON.stringify(APPS) });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url());
    if (u.origin !== origin) return r.abort();
    if (u.pathname.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) { writes.push(q.method() + ' ' + u.pathname + ' ' + (q.postData() || '')); return r.fulfill({ status: 403, json: { error: 'QA refuses all writes' } }); }
    const app = APPS.find(a => u.pathname.startsWith(a.url));
    if (app) return r.fulfill({ contentType: 'text/html', body: `<!doctype html><style>body{background:#fff;color:#111;font:16px sans-serif}</style><h1>${app.name}</h1><input aria-label="field">` });
    if (u.pathname === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS } });
    if (u.pathname === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (u.pathname === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
    if (u.pathname.startsWith('/wizard/')) return r.fulfill({ json: ownerRead(u.pathname) });
    if (u.pathname.startsWith(prefix)) {
      const f = decodeURIComponent(u.pathname.slice(prefix.length) || 'index.html'), abs = path.resolve(web, f);
      if (abs.startsWith(web + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) return r.fulfill({ path: abs });
    }
    return r.fulfill({ json: { apps: [], agents: [], sessions: [], connected: false } });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + 'desktop.html');
  await page.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !WosWelcome.active && document.querySelector('.ch-compose'), null, { timeout: 45000 });
  await nap(600);
  return { context, page, writes, errors };
}

const bar = page => page.evaluate(() => {
  const vis = n => { if (!n || !n.getClientRects().length) return null; const b = n.getBoundingClientRect(), cs = getComputedStyle(n); return cs.visibility === 'hidden' || cs.display === 'none' || !b.width ? null : b; };
  const tiles = [...document.querySelectorAll('.aad-vt .sec-tile')].filter(vis).map(t => { const b = t.getBoundingClientRect(), nm = t.querySelector('.sec-nm'), nb = nm && vis(nm) ? nm.getBoundingClientRect() : null;
    return { sec: t.dataset.sec, on: t.classList.contains('on'), label: nm ? nm.textContent : '', labelShown: !!nb && nb.width > 4 && nb.right <= b.right + 1 && nb.left >= b.left - 1, x: Math.round(b.x + b.width / 2), x0: Math.round(b.left), w: Math.round(b.width), h: Math.round(b.height) }; });
  const orb = vis(document.querySelector('.aad-orb')), vt = vis(document.querySelector('.aad-vt'));
  return { pb: document.documentElement.dataset.aadPhoneBar !== undefined, tabs: document.documentElement.dataset.aadTabs || '', one: document.documentElement.dataset.aadOne || '', tiles,
    orbX: orb ? Math.round(orb.x + orb.width / 2) : null, bar: vt ? { top: Math.round(vt.top), h: Math.round(vt.height), w: Math.round(vt.width) } : null,
    rows: [...document.querySelectorAll('.aad-vt .aad-vtab, .aad-vt .aad-vall, .aad-vt .aad-vchats')].filter(vis).length,
    frames: [...document.querySelectorAll('#stage > .wsp[data-aad-role="app"] iframe')].filter(f => vis(f.closest('.wsp'))).map(f => new URL(f.src, location.href).pathname) };
});
const panel = page => page.evaluate(() => { const p = document.querySelector('#appsPanel'); const v = p && !p.hidden ? p.getBoundingClientRect() : null; const bg = p ? getComputedStyle(p).backgroundColor : '';
  return { open: !!WizCore.appsPanel?.isOpen?.(), target: WizCore.appsPanel?.target?.() || '', box: v && { top: Math.round(v.top), bottom: Math.round(v.bottom), left: Math.round(v.left), right: Math.round(v.right) }, bg }; });
const tile = (page, s) => page.locator(`.aad-vt .sec-tile[data-sec="${s}"]`);
// every point of every tile takes its own clicks (nothing over the bar, e.g. the chats list's resize grip: ux#2238)
const covered = page => page.evaluate(() => [...document.querySelectorAll('.aad-vt .sec-tile')].filter(t => t.getClientRects().length).flatMap(t => {
  const b = t.getBoundingClientRect(), out = [];
  for (let x = Math.ceil(b.left) + 1; x < b.right - 1; x += 3) { const n = document.elementFromPoint(x, b.top + b.height / 2); if (!t.contains(n)) out.push(t.dataset.sec + '@' + x + ':' + (n ? n.className || n.tagName : 'none')); }
  return out.slice(0, 3);
}));
const lit = b => b.tiles.filter(t => t.on).map(t => t.sec).join(',');
const opaque = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return false; const p = m[1].split(',').map(Number); return p.length < 4 || p[3] === 1; };

(async () => {
  const browser = await chromium.launch();
  let fail = 0;
  try {
    for (const skin of SKINS) {
      const entry = { skin, steps: [] }; report.cases.push(entry);
      const { context, page, writes, errors } = await boot(browser, skin);
      const shot = async n => { await nap(250); await page.screenshot({ path: path.join(out, `${skin}-${n}.png`) }); };
      const step = async (name, fn) => { try { const r = await fn(); entry.steps.push({ name, ok: true, ...(r ? { r } : {}) }); } catch (e) { fail++; entry.steps.push({ name, ok: false, error: String(e.message || e).slice(0, 600) }); await shot('fail-' + name.replace(/\W+/g, '-')); console.log(JSON.stringify({ skin, name, error: String(e.message || e).slice(0, 600) })); } };
      try {
        await step('1440: the wide layout', async () => {
          const b = await bar(page); assert.equal(b.pb, false); assert.equal(b.tiles.length, 0, 'no phone tiles wide'); assert.notEqual(b.tabs, 'bar'); await shot('1-1440'); return b;
        });
        await page.setViewportSize({ width: 800, height: 760 }); await nap(800);
        await step('800: the phone\'s five positions, labelled, no app rows', async () => {
          const b = await bar(page);
          assert.equal(b.tabs, 'bar'); assert.equal(b.pb, true);
          assert.deepEqual(b.tiles.map(t => t.sec), SECS);
          assert.deepEqual(b.tiles.map(t => t.label), NAMES);
          assert.ok(b.tiles.every(t => t.labelShown && t.w >= 44 && t.h >= 44), 'labels on screen, 44 px targets ' + JSON.stringify(b.tiles));
          assert.ok(b.tiles[1].x < b.orbX && b.orbX < b.tiles[2].x, 'the orb between the second tile and Messages');
          const pitch = b.tiles.map((t, i, a) => i ? t.x - a[i - 1].x : null).slice(1); assert.ok(Math.abs(pitch[0] - pitch[2]) <= 1, 'even pitch ' + pitch);
          assert.ok(Math.abs((b.tiles[1].x + b.tiles[2].x) / 2 - b.orbX) <= 2, 'mirrored around the orb');
          assert.equal(b.rows, 0, 'no app rows, Chats row or All apps'); assert.equal(lit(b), 'home');
          assert.deepEqual(await covered(page), [], 'nothing over the tiles');
          await shot('2-800-home'); return b;
        });
        await step('Messenger opens Messenger', async () => {
          await tile(page, 'slot').click(); await page.waitForFunction(() => document.documentElement.dataset.aadOne === 'app'); await nap(500);
          const b = await bar(page); assert.deepEqual(b.frames, ['/messenger/']); assert.equal(lit(b), 'slot');
          await page.frameLocator('iframe[src*="/messenger/"]').locator('input').fill('unsent in messenger');
          await shot('3-messenger'); return b;
        });
        await step('Apps with no app yet: the phone\'s app menu, opaque, above the bar', async () => {
          await tile(page, 'apps').click(); await nap(400);
          const p = await panel(page), b = await bar(page);
          assert.equal(p.open, true); assert.equal(p.target, 'apps'); assert.ok(p.box && p.box.bottom <= b.bar.top + 1, 'above the bar ' + JSON.stringify(p.box) + ' ' + b.bar.top);
          assert.ok(opaque(p.bg), 'opaque panel ' + p.bg); assert.equal(lit(b), 'apps', 'the tile whose menu is open is lit');
          if (ORDER) assert.ok(Math.abs(p.box.left - b.tiles[0].x0) <= 2, 'the Apps menu left-aligned with Home ' + JSON.stringify({ box: p.box, home: b.tiles[0] }));
          await shot('4-apps-menu'); return p;
        });
        await step('a pick opens it in the Apps slot, named on the tile', async () => {
          await page.locator('#appsPanel [data-apall]').click(); await page.locator('#appsPanel [data-apopen="notes"]').click();
          await page.waitForFunction(() => [...document.querySelectorAll('#stage > .wsp[data-aad-role="app"] iframe')].some(f => f.src.includes('/notes/'))); await nap(500);
          const b = await bar(page), p = await panel(page); assert.equal(p.open, false); assert.equal(lit(b), 'apps'); assert.equal(b.tiles.find(t => t.sec === 'apps').label, 'Notes');
          await page.frameLocator('iframe[src*="/notes/"]').locator('input').fill('unsent in notes');
          await shot('5-notes'); return b;
        });
        await step('Apps again: the menu; again: it closes', async () => {
          await tile(page, 'apps').click(); await nap(300); assert.equal((await panel(page)).open, true);
          await tile(page, 'apps').click(); await nap(300); assert.equal((await panel(page)).open, false);
        });
        await step('Messenger and Apps swap with one tap each, the apps keep their words', async () => {
          await tile(page, 'slot').click(); await nap(600); assert.equal(lit(await bar(page)), 'slot');
          assert.equal(await page.frameLocator('iframe[src*="/messenger/"]').locator('input').inputValue(), 'unsent in messenger');
          await tile(page, 'apps').click(); await nap(600); assert.equal(lit(await bar(page)), 'apps');
          assert.equal(await page.frameLocator('iframe[src*="/notes/"]').locator('input').inputValue(), 'unsent in notes');
        });
        await step('Chats from an app, then its views menu over the tile, then closed', async () => {
          await tile(page, 'chats').click(); await nap(600);
          let b = await bar(page); assert.equal(b.one, 'chats'); assert.equal(lit(b), 'chats');
          await tile(page, 'chats').click(); await nap(400);
          const m = await page.evaluate(() => { const p = document.querySelector('#chatsSwitch'); const r = p && !p.hidden ? p.getBoundingClientRect() : null; return { open: WizCore.chatsSwitcher.isOpen(), box: r && { bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) }, views: [...document.querySelectorAll('#chatsSwitch [data-csview]')].map(x => x.dataset.csview), bg: p ? getComputedStyle(p).backgroundColor : '' }; });
          b = await bar(page); const t = b.tiles.find(x => x.sec === 'chats');
          assert.equal(m.open, true); assert.ok(m.views.includes('inbox') && m.views.includes('sent') && m.views.includes('archived'), JSON.stringify(m.views));
          assert.ok(m.box.bottom <= b.bar.top + 8 && m.box.left <= t.x && t.x <= m.box.right, 'over the Chats tile ' + JSON.stringify(m.box) + ' tile ' + t.x);
          assert.ok(opaque(m.bg), 'opaque menu ' + m.bg);
          await shot('6-chats-menu');
          await tile(page, 'chats').click(); await nap(400); assert.equal(await page.evaluate(() => WizCore.chatsSwitcher.isOpen()), false);
          return m;
        });
        await step('hold the Messenger slot, let go on Music: Music is in the slot (synced)', async () => {
          // (Music on the menu's Recent: opened once from the menu's search)
          await tile(page, 'apps').click(); await nap(500); assert.equal(lit(await bar(page)), 'apps'); // (Notes, in the Apps slot)
          await tile(page, 'apps').click(); await nap(300); await page.locator('#appsPanel [data-apq]').fill('Music'); await page.keyboard.press('Enter'); await nap(700);
          assert.equal(lit(await bar(page)), 'apps'); assert.equal((await bar(page)).tiles.find(t => t.sec === 'apps').label, 'Music');
          const t = await tile(page, 'slot').boundingBox();
          await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2); await page.mouse.down(); await nap(600);
          const p = await panel(page); assert.equal(p.open, true); assert.equal(p.target, 'slot');
          await shot('7-slot-held');
          const row = await page.locator('#appsPanel [data-apopen="wizard-music"]').boundingBox();
          await page.mouse.move(row.x + 40, row.y + row.height / 2, { steps: 6 }); await page.mouse.up(); await nap(800);
          const b = await bar(page);
          assert.equal(b.tiles.find(t => t.sec === 'slot').label, 'Music'); assert.equal(lit(b), 'slot'); assert.deepEqual(b.frames, ['/wizard-music/']);
          assert.equal(await page.evaluate(() => localStorage.getItem('wos.phone.slot.v1')), 'wizard-music');
          assert.ok(writes.some(w => w.includes('/wizard/v1/ui-preferences') && w.includes('"phoneSlot":"wizard-music"')), 'the pin is synced: ' + JSON.stringify(writes));
          await shot('8-music-in-slot'); return b;
        });
        await step('1440 again: the wide layout with the same app open; 800 again: the phone bar, it lit', async () => {
          await page.setViewportSize({ width: 1440, height: 760 }); await nap(900);
          let b = await bar(page); assert.equal(b.pb, false); assert.equal(b.tiles.length, 0); assert.notEqual(b.tabs, 'bar'); assert.deepEqual(b.frames, ['/wizard-music/']);
          await shot('9-1440-again');
          await page.setViewportSize({ width: 800, height: 760 }); await nap(900);
          b = await bar(page); assert.equal(b.pb, true); assert.deepEqual(b.frames, ['/wizard-music/']); assert.equal(lit(b), 'slot');
          await shot('10-800-again'); return b;
        });
        await step('Home', async () => { await tile(page, 'home').click(); await nap(600); const b = await bar(page); assert.equal(lit(b), 'home'); assert.deepEqual(b.frames, []); });
        await step('another view and back: the bar\'s menu layer goes with the view and comes back once', async () => {
          await page.evaluate(() => WosExperience.chooseDesktopView('classic')); await page.waitForFunction(() => document.documentElement.dataset.aiApps !== 'desktop'); await nap(800);
          assert.equal(await page.locator('.pb-layer').count(), 0, 'disposed with the view');
          await page.evaluate(() => WosExperience.chooseDesktopView('ai-apps')); await page.waitForFunction(() => document.documentElement.dataset.aiApps === 'desktop'); await nap(1200);
          const b = await bar(page); assert.deepEqual(b.tiles.map(t => t.sec), SECS);
          assert.equal(await page.locator('.pb-layer').count(), 1, 'one layer, not two');
          await tile(page, 'apps').click(); await nap(400); assert.equal((await panel(page)).open, true); await tile(page, 'apps').click(); await nap(300);
        });
        await step('no page errors', async () => { assert.deepEqual(errors, []); });
      } finally { await context.close(); }
    }
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    await browser.close();
  }
  for (const c of report.cases) for (const s of c.steps) console.log(`${s.ok ? 'PASS' : 'FAIL'} ${c.skin} ${s.name}`);
  console.log(fail ? `FAIL ${fail}` : 'PASS desktop phone bar');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
