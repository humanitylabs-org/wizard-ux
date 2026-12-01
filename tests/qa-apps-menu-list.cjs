'use strict';
// The phone apps menu's contents (wizard-ux issue 2271, switch wizard/apps-menu-list, off by default), in a real browser
// on a disposable synthetic box (every write is refused or answered by the fixture). Phone 390x844 with touch.
// QA_SWITCH=on, the issue's numbered asks:
// 1. the header is the search field only, full width (no + and no four-squares button);
// 2. Pinned replaces Favorites (pin icon), Edit on the right;
// 3. View all apps is the last row under Pinned, text only; it opens All apps inside the card with Back;
// 4. each Recent row has a pin beside its X: pin moves the app to Pinned, X takes it off Recent;
// 5. All apps is one list: Installed (App Store is a row) then Available with Get (ring while installing, then Open);
// 6. the menu is about three quarters of the screen wide, still at its slot;
// 7. a long press on an app row lists Add to home screen first, then Pin / Unpin.
// Flipped off live, the menu is today's again.
// QA_SWITCH=off: today's menu (Favorites, the + and grid buttons), for the Before.
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_SKIN=nebula] [QA_WEB=<web dir>] [QA_OUT=dir] [QA_WIDTH=390]
//        [QA_FONT=Roboto] [QA_SLOT_MENUS=1] node tests/qa-apps-menu-list.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://apps-menu-2271.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'apps-menu-evidence');
const SWITCH = process.env.QA_SWITCH !== 'off', SKIN = process.env.QA_SKIN || 'nebula', WIDTH = +(process.env.QA_WIDTH || 390);
const SLOT_MENUS = process.env.QA_SLOT_MENUS === '1';
const ID = 'wizard/apps-menu-list';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SWITCH ? 'on' : 'off'}-${SKIN}-${WIDTH}${SLOT_MENUS ? '-slot' : ''}`;
const report = { origin, web, switch: SWITCH, skin: SKIN, width: WIDTH, steps: {} };
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music'], ['recorder', 'Recorder'],
  ['morning-report', 'Morning Report'], ['troubleshooter', 'Troubleshooter'], ['search', 'Search']];
// The App Store's listing: installed apps and three that are not (Photos installs; Podcasts and Health stay).
const INDEX = [...APPS.map(([id, name]) => [id, name]), ['photos', 'Photos'], ['podcasts', 'Podcasts'], ['health', 'Health']]
  .map(([id, name]) => ({ id, name, type: 'view', category: 'productivity', repo: `humanitylabs-org/wizard-${id}`, commit: 'a'.repeat(40), source: 'index', version: '1.0.0', summary: name + ' app' }));
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [], installs: [] };
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  const installed = APPS.map(x => x.slice());
  const jobs = {};
  try {
    await context.routeWebSocket('**/*', w => w.close());
    const mix = { ...(SWITCH ? { [ID]: true } : {}), ...(SLOT_MENUS ? { 'wizard/slot-menus': true } : {}) };
    await context.addInitScript(({ mix, skin, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.apps.favorites.v1': JSON.stringify(['calendar', 'notes', 'search']),
        'wos.recent': JSON.stringify(['music', 'morning-report', 'troubleshooter', 'recorder']),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix, skin: SKIN, apps: APPS });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (/store-install|\/wizard\/v1\/apps$/.test(p)) (entry.reqs ||= []).push(method + ' ' + p);
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      const app = installed.find(([id]) => p.startsWith(`/${id}/`));
      if (app) {
        if (p.includes('/api/')) return r.fulfill({ json: p.endsWith('switches') ? { contract: 'wizard.app-switches/1', switches: [] } : { ok: true, result: {} } });
        return r.fulfill({ status: 200, contentType: 'text/html', body: stub(app[1]) });
      }
      // The App Manager's install job (the Store's own Get): 202 installing, then installed after a few reads.
      const inst = p.match(/^\/wizard-os-home\/store-install\/([a-z0-9-]+)$/);
      if (inst && method === 'POST') {
        const b = q.postDataJSON(); entry.installs.push({ id: inst[1], body: b });
        jobs[inst[1]] = { reads: 0, selection: { source: b.source, repo: b.repo, commit: b.commit, operation: b.operation } };
        return r.fulfill({ status: 202, json: { state: 'installing', started: Date.now() / 1000 } });
      }
      if (inst && method === 'GET' && jobs[inst[1]]) {
        const j = jobs[inst[1]];
        if (++j.reads < 2) return r.fulfill({ json: { state: 'installing', selection: j.selection } });
        const row = INDEX.find(x => x.id === inst[1]); if (!installed.some(([id]) => id === row.id)) installed.push([row.id, row.name]);
        return r.fulfill({ json: { state: 'installed', selection: j.selection } });
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (method === 'PUT' && p === '/wizard/thread-seen') return r.fulfill({ json: { ok: true, state: q.postDataJSON() } });
        if (['PATCH', 'PUT'].includes(method) && p === '/wizard/v1/ui-preferences') return r.fulfill({ json: {} });
        entry.refused.push({ method, path: p, reason: 'write' }); return r.fulfill({ status: 405, json: { error: 'Synthetic fixture refuses this write' } });
      }
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: installed.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', repo: `humanitylabs-org/wizard-${id}` })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p === prefix + 'store-data/wizard/v1/index/search') {
        const off = +(u.searchParams.get('offset') || 0);
        return r.fulfill({ json: { apps: INDEX.slice(off, off + 100), next_offset: null } });
      }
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
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') (entry.console ||= []).push(m.text().slice(0, 300)); });
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections && window.WizCore?.appsPanel);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    if (process.env.QA_FONT) await page.addStyleTag({ content: `:root{--wz-font-ui:${JSON.stringify(process.env.QA_FONT)}} html body, #device *{font-family:${JSON.stringify(process.env.QA_FONT)},sans-serif}` });
    const cdp = await context.newCDPSession(page);
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) }); };
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const tile = sec => `#dock .sec-tile[data-sec="${sec}"]`;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    const tap = async sel => { const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(900); };
    const openMenu = async () => { for (let k = 0; k < 3 && !(await page.evaluate(() => window.WizCore.appsPanel.isOpen())); k++) await tap(tile('apps')); assert.ok(await page.evaluate(() => window.WizCore.appsPanel.isOpen()), 'the apps menu opens'); };
    const state = () => page.evaluate(() => {
      const vis = el => !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
      const ap = document.getElementById('appsPanel'), r = ap.getBoundingClientRect(), dv = document.getElementById('device').getBoundingClientRect();
      const q = ap.querySelector('.ap-q').getBoundingClientRect(), top = ap.querySelector('.ap-top').getBoundingClientRect();
      const heads = [...ap.querySelectorAll('.ap-body .ap-ht')].map(x => x.textContent.trim());
      const names = [...ap.querySelectorAll('.ap-body .ap-nm')].map(x => x.textContent.trim());
      const s = getComputedStyle(ap);
      return { open: vis(ap), width: Math.round(r.width), screen: Math.round(dv.width), right: Math.round(dv.right - r.right), qWidth: Math.round(q.width), topWidth: Math.round(top.width),
        headerButtons: [...ap.querySelectorAll('.ap-top button')].filter(vis).map(b => b.getAttribute('aria-label')), heads, names, bg: s.backgroundColor, opacity: +s.opacity,
        lastFavRow: (() => { const all = ap.querySelector('.ap-viewall'); return all && vis(all) ? { text: all.textContent.trim(), svg: !!all.querySelector('svg, .ap-ic') } : null; })(),
        recentPins: ap.querySelectorAll('[data-appin]').length, recentX: ap.querySelectorAll('[data-apx]').length,
        gets: [...ap.querySelectorAll('[data-apget-app]')].map(b => [b.dataset.apgetApp, b.dataset.state || '', b.textContent.trim()]),
        pinIcon: !!ap.querySelector('.ap-h .ap-pinmark'), view: window.WizCore.appsPanel.view().view, favorites: window.WizCore.appsPanel.favorites(), recent: window.WizCore.appsPanel.recent(),
        overflowNames: [...ap.querySelectorAll('.ap-body .ap-nm')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent.trim()) };
    });
    const step = async (name, extra) => { const s = await state(); report.steps[name] = { ...s, ...(extra || {}) }; return s; };
    await openMenu();
    let s = await step('menu');
    await shot('1-menu');
    if (!SWITCH) {
      assert.ok(s.headerButtons.includes('All apps') && s.headerButtons.includes('Get apps'), 'off: the + and grid buttons are there ' + JSON.stringify(s.headerButtons));
      assert.equal(s.heads[0], 'Favorites', 'off: Favorites');
      await page.locator('#appsPanel [data-apall]').click(); await nap(500); s = await step('all'); await shot('2-all');
      assert.deepEqual(entry.errors, [], 'no page errors');
      report.ok = true; return;
    }
    // 1. Header: search only, full width.
    assert.deepEqual(s.headerButtons, [], '1. no header buttons ' + JSON.stringify(s.headerButtons));
    assert.ok(s.qWidth >= s.topWidth - 16, `1. search takes the header's width (${s.qWidth} of ${s.topWidth})`);
    // 2. Pinned with a pin icon, Edit on the right.
    assert.equal(s.heads[0], 'Pinned', '2. the first heading is Pinned ' + JSON.stringify(s.heads));
    assert.ok(s.pinIcon, '2. a pin icon on the Pinned heading');
    assert.ok(await page.locator('#appsPanel [data-apedit]').count(), '2. Edit is there');
    // 3. View all apps: the last row under Pinned, text only.
    assert.ok(s.lastFavRow && s.lastFavRow.text === 'View all apps' && !s.lastFavRow.svg, '3. View all apps row, text only ' + JSON.stringify(s.lastFavRow));
    const order = await page.evaluate(() => { const b = document.querySelector('#appsPanel .ap-viewall'), favs = document.querySelector('#appsPanel [data-apfavs]'); return !!(favs && b && (favs.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) && b.nextElementSibling?.classList.contains('ap-h')); });
    assert.ok(order, '3. View all apps sits right after the Pinned rows, before Recent');
    // 6. Wider: about three quarters of the screen, at the right (its slot).
    assert.ok(s.width >= s.screen * 0.7 && s.width <= s.screen * 0.8, `6. about 3/4 wide (${s.width} of ${s.screen})`);
    assert.ok(s.right <= 12, '6. still anchored at its side ' + s.right);
    assert.equal(s.opacity, 1, 'opaque');
    // 4. Recent: pin and X on every row.
    assert.ok(s.recentPins >= 3 && s.recentPins === s.recentX, `4. a pin beside each X (${s.recentPins} pins, ${s.recentX} X)`);
    await shot('1-menu-checked');
    const firstRecent = s.recent[0];
    await page.locator(`#appsPanel [data-appin="${firstRecent}"]`).click(); await nap(500);
    s = await step('pinned-from-recent');
    assert.ok(s.favorites.includes(firstRecent) && !s.recent.includes(firstRecent), '4. pin moves it to Pinned in one tap ' + JSON.stringify({ favs: s.favorites, rec: s.recent }));
    const xid = s.recent[0];
    await page.locator(`#appsPanel [data-apx="${xid}"]`).click(); await nap(500);
    s = await step('x-recent'); assert.ok(!s.recent.includes(xid) && !s.favorites.includes(xid), '4. X still takes it off Recent');
    await shot('3-after-pin');
    // 7. Long press: Add to home screen first, then Unpin (a pinned app) / Pin.
    const lp = async name => {
      const c = await center(`#appsPanel button[data-apopen]:has(.ap-nm:text-is("${name}"))`);
      await touch('touchStart', [c]); await nap(800); await touch('touchEnd', []); await nap(400);
      const items = await page.evaluate(() => [...document.querySelectorAll('.wcm-item, [role="menuitem"]')].filter(x => x.getClientRects().length).map(x => x.textContent.trim()));
      return items;
    };
    const items = await lp('Calendar');
    report.steps.longPress = items; await shot('4-long-press');
    assert.equal(items[0], 'Add to home screen', '7. Add to home screen first ' + JSON.stringify(items));
    assert.ok(items.includes('Unpin'), '7. then Unpin for a pinned app ' + JSON.stringify(items));
    await page.keyboard.press('Escape'); await nap(400);
    if (!(await page.evaluate(() => window.WizCore.appsPanel.isOpen()))) await openMenu();
    // 3. View all apps opens All apps in the card, with Back. 5. Installed, then Available with Get.
    await page.locator('#appsPanel .ap-viewall').click(); await nap(900);
    s = await step('all');
    assert.equal(s.view, 'all', '3. All apps inside the card');
    assert.ok(await page.locator('#appsPanel [data-apback]').count(), '3. with Back');
    const iI = s.heads.indexOf('Installed'), iA = s.heads.indexOf('Available');
    assert.ok(iI >= 0 && iA > iI, '5. Installed, then Available ' + JSON.stringify(s.heads));
    assert.ok(s.names.includes('App Store'), '5. App Store is a row ' + JSON.stringify(s.names));
    assert.deepEqual(s.gets.map(g => g[0]).sort(), ['health', 'photos', 'podcasts'], '5. the apps not installed, each with Get ' + JSON.stringify(s.gets));
    assert.ok(s.gets.every(g => g[2] === 'Get'), '5. each says Get');
    assert.deepEqual(s.overflowNames, [], '6. long names fit on one line');
    const toEnd = () => page.evaluate(() => { const b = document.querySelector('#appsPanel [data-apbody]'); b.scrollTop = b.scrollHeight; });
    await toEnd(); await shot('5-all-apps');
    // Get: the ring while installing, then Open.
    await page.locator('#appsPanel [data-apget-app="photos"]').click(); await nap(300);
    s = await step('installing'); const ph = s.gets.find(g => g[0] === 'photos');
    assert.equal(ph && ph[1], 'busy', '5. the ring while installing ' + JSON.stringify(s.gets));
    s = await state(); assert.ok(!s.names.slice(0, s.names.indexOf('Photos')).includes('Photos'), '5. a Get in progress stays in Available');
    await toEnd(); await shot('6-installing');
    await page.waitForFunction(() => document.querySelector('#appsPanel [data-apget-app="photos"]')?.dataset.state === 'open', null, { timeout: 30000 });
    s = await step('installed'); assert.equal(s.gets.find(g => g[0] === 'photos')[2], 'Open', '5. then Open');
    assert.equal(s.names.filter(n => n === 'Photos').length, 1, '5. it does not jump or show twice while the card is open ' + JSON.stringify(s.names));
    assert.equal(entry.installs.length, 1, 'one install job'); assert.equal(entry.installs[0].body.repo, 'humanitylabs-org/wizard-photos');
    await toEnd(); await shot('7-installed');
    await page.locator('#appsPanel [data-apget-app="photos"]').click(); await nap(1400);
    const front = await page.evaluate(() => window.WizCore.appsPanel.front());
    assert.equal(front, 'photos', '5. Open opens the new app ' + front);
    // App Store row opens the store.
    await openMenu(); await page.locator('#appsPanel .ap-viewall').click(); await nap(600);
    s = await step('all-again'); assert.ok(s.names.indexOf('Photos') >= 0 && !s.gets.some(g => g[0] === 'photos'), '5. next time, Photos is under Installed ' + JSON.stringify(s.gets));
    await page.locator('#appsPanel button[data-apopen="app-store"]').click(); await nap(1400);
    const storeUp = await page.evaluate(() => window.WizCore.appsPanel.front() === 'app-store' || !!window.WizCore.storePanel?.frame && !!document.querySelector('.ls-store'));
    assert.ok(storeUp, '5. App Store opens the store');
    // Back from All apps.
    await openMenu(); await page.locator('#appsPanel .ap-viewall').click(); await nap(500);
    await page.locator('#appsPanel [data-apback]').click(); await nap(400);
    s = await state(); assert.equal(s.view, 'home', '3. Back returns to Pinned and Recent');
    // Flipped off live: today's menu again.
    await page.evaluate(() => window.WizCore.appsPanel.close());
    await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1200);
    await openMenu(); s = await step('flipped-off');
    assert.ok(s.headerButtons.includes('All apps') && s.headerButtons.includes('Get apps') && s.heads[0] === 'Favorites', 'flipped off: today\'s menu ' + JSON.stringify(s));
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); try { await page?.screenshot({ path: path.join(out, `${tag}-fail.png`) }); } catch (_) {} }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, switch: SWITCH, skin: SKIN, error: report.error, out }, null, 0));
    process.exit(report.ok ? 0 : 1);
  }
})();
