'use strict';
// Messenger always at the bottom of Recent (wizard-ux issue 2325, switch wizard/messenger-recent), in a real browser on a
// disposable synthetic box (every write is refused or answered by the fixture). Phone 412x844 with touch, fresh device
// (nothing in Recent yet). The issue's acceptance:
//  open Messenger, tap its slot again: Messenger is the last Recent row with no ×;
//  pick Notes into the slot, tap the slot again: Messenger is still the last Recent row; tap it: Messenger is back;
//  the Apps menu shows it last in Recent as well and a tap there opens Messenger;
//  QA_SWITCH=off: the menu is as before (no Messenger row on a fresh device).
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_SKIN=nebula] [QA_WEB=<web dir>] [QA_OUT=dir] [QA_WIDTH=412]
//        node tests/qa-messenger-recent.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://messenger-recent-2325.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'messenger-recent-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', WIDTH = +(process.env.QA_WIDTH || 412), ON = (process.env.QA_SWITCH || 'on') !== 'off';
const ID = 'wizard/messenger-recent';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${WIDTH}-${ON ? 'on' : 'off'}`;
const report = { origin, web, skin: SKIN, width: WIDTH, switch: ON, steps: {} };
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page, failed = null;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ mix, skin, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix: { [ID]: ON }, skin: SKIN, apps: APPS });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = APPS.find(([id]) => p.startsWith(`/${id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app[1]) });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', repo: `humanitylabs-org/wizard-${id}` })) } });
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
      if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
      if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: [], tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections && window.WizCore?.appsPanel);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    report.tweakOn = await page.evaluate(id => (document.documentElement.dataset.tweaks || '').split(' ').includes(id), ID);
    assert.equal(report.tweakOn, ON, 'the switch is ' + (ON ? 'on' : 'off'));
    const cdp = await context.newCDPSession(page);
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); const f = path.join(out, `${tag}-${name}.png`); await page.screenshot({ path: f }); return f; };
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const tile = sec => `#dock .sec-tile[data-sec="${sec}"]`;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    const tap = async sel => { const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(900); };
    // The open menu's sections top to bottom: Pinned rows, then Recent rows, each with its marks.
    const menu = () => page.evaluate(() => {
      const ap = document.getElementById('appsPanel'); if (!ap || ap.hidden || !ap.getClientRects().length) return null;
      const out = { target: ap.dataset.target, recent: [], heads: [...ap.querySelectorAll('.ap-ht')].map(h => h.textContent.trim()) };
      let sec = '';
      for (const el of ap.querySelectorAll('.ap-ht, .ap-row')) {
        if (el.classList.contains('ap-ht')) { sec = el.textContent.trim(); continue; }
        if (sec !== 'Recent') continue;
        out.recent.push({ id: el.dataset.aprow, x: !!el.querySelector('[data-apx]'), cur: el.classList.contains('ap-cur'), base: el.classList.contains('ap-home') });
      }
      return out;
    });
    const P = () => page.evaluate(() => ({ slotId: window.WizCore.phoneSections.slotId(), current: window.WizCore.phoneSections.current() }));
    const step = async name => { const m = await menu(), p = await P(); report.steps[name] = { menu: m, ...p }; return { m, p }; };
    const openSlotMenu = async () => { for (let k = 0; k < 3 && (await P()).current !== 'slot'; k++) await tap(tile('slot')); await tap(tile('slot')); if (!(await menu())) await tap(tile('slot')); };
    const last = m => m && m.recent[m.recent.length - 1];

    // Open Messenger, tap its slot again.
    let { m, p } = await (async () => { await openSlotMenu(); return step('1-slot-menu-fresh'); })();
    assert.ok(m, 'the Messenger slot menu opened ' + JSON.stringify(p));
    report.shots = { slotFresh: await shot('1-slot-menu-fresh') };
    if (!ON) {
      assert.ok(!m.recent.some(r => r.id === 'messenger'), 'switch off: no Messenger row added to Recent ' + JSON.stringify(m));
    } else {
      assert.equal(last(m)?.id, 'messenger', '1. Messenger is the last Recent row ' + JSON.stringify(m));
      assert.equal(last(m).x, false, '2. it has no ×');
      assert.equal(last(m).cur, true, '5. it is marked current while Messenger is in the slot');
      assert.equal(m.recent.filter(r => r.id === 'messenger').length, 1, '3. listed once');
    }
    // Pick Notes into the slot (All apps), tap the slot again.
    await page.locator('#appsPanel [data-apall]').click(); await nap(400);
    await page.locator('#appsPanel button[data-apopen]:has(.ap-nm:text-is("Notes"))').click(); await nap(1400);
    p = await P(); assert.equal(p.slotId, 'notes', 'Notes is in the slot ' + JSON.stringify(p));
    await openSlotMenu(); ({ m, p } = await step('2-slot-menu-notes'));
    report.shots.slotNotes = await shot('2-slot-menu-notes');
    const msgRows = m.recent.filter(r => r.id === 'messenger');
    if (ON) {
      assert.equal(last(m)?.id, 'messenger', '1. Messenger is still the last Recent row ' + JSON.stringify(m));
      assert.equal(last(m).x, false, '2. no ×'); assert.equal(last(m).cur, false, '5. not current while Notes holds the slot');
      assert.equal(msgRows.length, 1, '3. listed once ' + JSON.stringify(m));
      assert.ok(m.recent.filter(r => r.id !== 'messenger').every(r => r.x), 'the other Recent rows keep their ×');
    }
    report.messengerRowsAfterPick = msgRows;
    if (msgRows.length) {
      await page.locator('#appsPanel .ap-row[data-aprow="messenger"] button[data-apopen]').last().click(); await nap(1400);
      p = await P(); report.steps['3-tap-messenger'] = p;
      assert.equal(p.slotId, 'messenger', '4. Messenger is back in the slot ' + JSON.stringify(p));
      assert.equal(p.current, 'slot', '4. and shown');
    }
    // The Apps menu: Messenger last in Recent; a tap opens it.
    await tap(tile('apps')); if (!(await menu())) await tap(tile('apps'));
    ({ m, p } = await step('4-apps-menu'));
    report.shots.apps = await shot('4-apps-menu');
    if (ON) {
      assert.equal(m.target, 'apps');
      assert.equal(last(m)?.id, 'messenger', '1. the Apps menu shows Messenger last in Recent ' + JSON.stringify(m));
      assert.equal(m.recent.filter(r => r.id === 'messenger').length, 1, '3. once');
      await page.locator('#appsPanel .ap-row[data-aprow="messenger"] button[data-apopen]').last().click(); await nap(1400);
      p = await P(); report.steps['5-apps-tap-messenger'] = p;
      assert.equal(p.current, 'slot', '4. a tap in the Apps menu opens Messenger (its slot) ' + JSON.stringify(p));
    }
    // Recent keeps four apps at most besides the Messenger row; a Favorite Messenger shows once, under Pinned.
    await page.evaluate(() => { localStorage.setItem('wos.recent', JSON.stringify(['notes', 'music', 'calendar', 'app-x', 'app-y'])); });
    await page.evaluate(() => window.WizCore.appsPanel.close());
    await tap(tile('apps')); if (!(await menu())) await tap(tile('apps'));
    ({ m } = await step('6-apps-menu-full'));
    if (ON) assert.ok(m.recent.filter(r => r.id !== 'messenger').length <= 4 && last(m).id === 'messenger', '2. not counted against the four ' + JSON.stringify(m));
    await page.locator('#appsPanel .ap-row[data-aprow="messenger"] button[data-apopen]').last().click({ button: 'right' }).catch(() => {});
    await nap(500);
    const pinBtn = page.locator('.ctx-menu button, [role="menuitem"]').filter({ hasText: /^Pin$/ });
    if (await pinBtn.count()) { await pinBtn.first().click(); await nap(600); }
    else await page.evaluate(() => { localStorage.setItem('wos.apps.favorites.v1', JSON.stringify(['messenger'])); });
    await page.evaluate(() => window.WizCore.appsPanel.close()); await nap(300);
    await tap(tile('apps')); if (!(await menu())) await tap(tile('apps'));
    ({ m } = await step('7-apps-menu-fav'));
    const favCount = await page.evaluate(() => document.querySelectorAll('#appsPanel [data-apfavs] [data-aprow="messenger"]').length);
    report.steps['7-apps-menu-fav'].favMessenger = favCount;
    if (ON) { assert.equal(favCount, 1, '3. Messenger is under Pinned'); assert.ok(!m.recent.some(r => r.id === 'messenger'), '3. and not in Recent too ' + JSON.stringify(m)); }
    report.errors = entry.errors; report.refused = entry.refused.filter(r => r.reason === 'write');
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { failed = e; report.ok = false; report.error = String(e && e.stack || e); }
  fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify({ tag, ok: report.ok, error: report.error, steps: Object.fromEntries(Object.entries(report.steps).map(([k, v]) => [k, v.menu ? v.menu.recent.map(r => r.id + (r.x ? '×' : '') + (r.cur ? '*' : '')).join(',') : JSON.stringify(v)])) }, null, 1));
  if (failed) process.exit(1);
})();
