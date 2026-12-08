'use strict';
// wizard-ux issue 2631 in a real browser (switch wizard/apps-menu-store, off by default): the Apps menu ends in one
// fixed row, View all apps on the left and an App Store text button on the right. A disposable synthetic box (every
// write is refused or answered by the fixture). The issue's asks, switch on (QA_SWITCH=on, the default):
// 1. the row is the menu's bottom, both on one line, nothing clipped or wrapped (QA_WIDTH 320 and 393, QA_SKIN two skins);
// 2. View all apps lists installed apps only (the App Store a row), no Available and no Get;
// 3. App Store opens the Store through the normal path in the Apps slot (no slide-up panel), the Messenger slot as it was;
//    from the Messenger slot's menu it goes in that slot;
// 4. the App Store can be pinned like any app (Pinned shows it);
// 6. hold the Apps tile, slide onto a row, let go: that app opens; Edit hides the row; Recent keeps its pin and X.
// QA_SWITCH=off: today's menu (View all apps ends Pinned, no row, All apps has Available with Get, App Store → panel).
// QA_MODE=desktop: the desktop's narrow window (800 px, the phone bar): App Store opens in a normal window.
// Usage: QA_PLAYWRIGHT=<module> [QA_SKIN=nebula] [QA_WIDTH=393] [QA_SWITCH=on|off] [QA_MODE=phone|desktop]
//        [QA_WEB=<web dir>] [QA_OUT=dir] node tests/qa-apps-menu-store.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://apps-menu-store-2631.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'apps-menu-store-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', WIDTH = +(process.env.QA_WIDTH || 393), ON = (process.env.QA_SWITCH || 'on') === 'on';
const DESK = process.env.QA_MODE === 'desktop', ID = 'wizard/apps-menu-store';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${DESK ? 'desktop' : 'phone'}-${SKIN}-${WIDTH}-${ON ? 'on' : 'off'}`;
const report = { origin, web, skin: SKIN, width: WIDTH, on: ON, desktop: DESK, steps: {} };
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music'], ['recorder', 'Recorder']];
const INDEX = [...APPS, ['photos', 'Photos'], ['podcasts', 'Podcasts']]
  .map(([id, name]) => ({ id, name, type: 'view', category: 'productivity', repo: `humanitylabs-org/wizard-${id}`, commit: 'a'.repeat(40), source: 'index', version: '1.0.0', summary: name + ' app' }));
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext(DESK ? { viewport: { width: 1440, height: 800 }, serviceWorkers: 'block', reducedMotion: 'reduce' }
    : { viewport: { width: WIDTH, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ mix, skin, apps, desk }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      const shell = desk ? 'desktop' : 'phone';
      for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wos.channel.v1': 'latest',
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.apps.favorites.v1': JSON.stringify(['calendar']),
        'wos.recent': JSON.stringify(['notes', 'music', 'recorder']),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix: ON ? { [ID]: true } : {}, skin: SKIN, apps: APPS, desk: DESK });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      if (p.includes('/v1/runs')) return r.abort();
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
      if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Wizard QA' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', repo: `humanitylabs-org/wizard-${id}` })) } });
      if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
      if (p === prefix + 'store-data/wizard/v1/index/search') return r.fulfill({ json: { apps: INDEX, next_offset: null } });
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
    if (DESK) {
      await page.goto(origin + prefix + 'desktop.html');
      await page.waitForFunction(() => window.__wux && document.documentElement.dataset.aiApps === 'desktop' && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy, null, { timeout: 45000 });
      await page.setViewportSize({ width: WIDTH, height: 760 }); await nap(900);
    } else {
      await page.goto(origin + prefix + 'index.html?phone');
      await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections && window.WizCore?.appsPanel);
    }
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
    report.switchOn = tweaks.split(' ').includes(ID);
    assert.equal(report.switchOn, ON, `the switch is ${ON ? 'on' : 'off'} in data-tweaks`);
    const cdp = DESK ? null : await context.newCDPSession(page);
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(350); await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) }); };
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const tile = sec => DESK ? `.aad-vt .sec-tile[data-sec="${sec}"]` : `#dock .sec-tile[data-sec="${sec}"]`;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    const tap = async sel => { if (DESK) { await page.locator(sel).first().click(); await nap(600); return; } const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(900); };
    const isOpen = () => page.evaluate(() => window.WizCore.appsPanel.isOpen());
    const openMenu = async (sec = 'apps') => { if (await isOpen()) { await page.keyboard.press('Escape'); await nap(400); } for (let k = 0; k < 3 && !(await isOpen()); k++) await tap(tile(sec)); assert.ok(await isOpen(), 'the menu opens'); };
    const state = () => page.evaluate(() => {
      const vis = el => !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
      const ap = document.getElementById('appsPanel'), pr = ap.getBoundingClientRect(), foot = ap.querySelector('.ap-foot');
      const box = el => { if (!vis(el)) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height), clipped: el.scrollWidth > el.clientWidth + 1, text: el.textContent.trim() }; };
      const va = foot && vis(foot) ? foot.querySelector('.ap-viewall') : null, st = foot && vis(foot) ? foot.querySelector('.ap-storeb') : null;
      return { open: vis(ap), panel: { l: Math.round(pr.left), r: Math.round(pr.right), b: Math.round(pr.bottom) }, foot: box(foot), view: box(va), store: box(st),
        footLast: !!foot && ap.lastElementChild === foot, bodyViewAll: !!ap.querySelector('.ap-body .ap-viewall'),
        heads: [...ap.querySelectorAll('.ap-body .ap-ht')].map(x => x.textContent.trim()), names: [...ap.querySelectorAll('.ap-body .ap-nm')].map(x => x.textContent.trim()),
        gets: ap.querySelectorAll('[data-apget-app]').length, pins: ap.querySelectorAll('[data-appin]').length, xs: ap.querySelectorAll('[data-apx]').length,
        favorites: window.WizCore.appsPanel.favorites(), front: window.WizCore.appsPanel.front(), viewName: window.WizCore.appsPanel.view().view,
        slot: window.WizCore.phoneSections?.slotId?.() || '', storePanel: !!document.querySelector('.ls-store') && vis(document.querySelector('.ls-store')) };
    });
    const step = async (name, extra) => { const s = await state(); report.steps[name] = { ...s, ...(extra || {}) }; return s; };
    // Notes in front in the Apps slot first.
    await openMenu(); await page.locator('#appsPanel [data-apopen="notes"]').first().click(); await nap(1200);
    await openMenu();
    let s = await step('menu'); await shot('1-menu');
    if (!ON) {
      assert.ok(s.bodyViewAll && !s.foot, 'off: View all apps ends Pinned, no bottom row ' + JSON.stringify(s.foot));
      await page.locator('#appsPanel .ap-viewall').click(); await nap(1500);
      s = await step('all'); await page.evaluate(() => { const b = document.querySelector('#appsPanel [data-apbody]'); b.scrollTop = b.scrollHeight; }); await shot('2-all');
      assert.ok(s.heads.includes('Available') && s.gets > 0, 'off: Available with Get ' + JSON.stringify(s.heads));
      await page.locator('#appsPanel button[data-apopen="app-store"]').click(); await nap(1500);
      s = await step('store'); await shot('3-store');
      if (!DESK) assert.ok(s.storePanel && s.front === 'notes', 'off: the App Store row opens the slide-up panel, Notes stays ' + JSON.stringify([s.storePanel, s.front]));
    } else {
      // 1. One row at the bottom: View all apps left, App Store right, same line, nothing clipped.
      assert.ok(s.foot && s.footLast && !s.bodyViewAll, '1. the row is the menu\'s bottom ' + JSON.stringify(s.foot));
      assert.ok(s.view && s.store && s.view.text === 'View all apps' && s.store.text === 'App Store', '1. both buttons ' + JSON.stringify([s.view, s.store]));
      assert.ok(s.view.r <= s.store.l && Math.abs(s.view.t - s.store.t) <= 2 && s.view.h <= 48 && s.store.h <= 48, '1. one line, View all apps left of App Store ' + JSON.stringify([s.view, s.store]));
      assert.ok(!s.view.clipped && !s.store.clipped && s.view.l >= s.panel.l && s.store.r <= s.panel.r, '1. nothing clipped ' + JSON.stringify([s.view, s.store, s.panel]));
      assert.ok(s.store.r >= s.panel.r - 16 && s.view.l <= s.panel.l + 16, '1. aligned left and right ' + JSON.stringify([s.view, s.store, s.panel]));
      assert.ok(Math.abs(s.foot.b - s.panel.b) <= 2, '1. at the bottom of the menu ' + JSON.stringify([s.foot, s.panel]));
      // 6. Recent keeps pin and X; Edit hides the row and Done brings it back.
      assert.ok(s.pins >= 1 && s.pins === s.xs, '6. Recent keeps its pin and X');
      await page.locator('#appsPanel [data-apedit]').click(); await nap(300);
      assert.equal((await state()).foot, null, '6. editing Pinned hides the row');
      await page.locator('#appsPanel [data-apdone]').click(); await nap(300);
      assert.ok((await state()).foot, '6. Done brings it back');
      // 2. View all apps: installed apps only.
      await page.locator('#appsPanel .ap-foot .ap-viewall').click(); await nap(1500);
      s = await step('all'); await shot('2-all');
      assert.equal(s.viewName, 'all');
      assert.deepEqual(s.heads.filter(h => h !== 'All apps' && !/All apps$/.test(h)), ['Installed'], '2. Installed only ' + JSON.stringify(s.heads));
      assert.equal(s.gets, 0, '2. no Get'); assert.ok(s.names.includes('App Store') && s.names.includes('Calendar') && !s.names.includes('Photos'), '2. installed apps, App Store a row ' + JSON.stringify(s.names));
      assert.ok(s.foot && s.store, '2. the row stays at the bottom with App Store');
      await page.evaluate(() => { const b = document.querySelector('#appsPanel [data-apbody]'); b.scrollTop = b.scrollHeight; }); await shot('2-all-end');
      // 3. App Store: the normal path, in the Apps slot, no panel; Messenger slot unchanged.
      const slotBefore = s.slot;
      await page.locator('#appsPanel .ap-storeb').click(); await nap(1800);
      s = await step('store'); await shot('3-store');
      assert.equal(s.open, false, '3. the menu closes');
      assert.equal(s.storePanel, false, '3. no slide-up panel');
      if (DESK) {
        const frames = await page.evaluate(() => [...document.querySelectorAll('#stage > .wsp iframe')].filter(f => f.getClientRects().length).map(f => new URL(f.src, location.href).pathname));
        report.steps.store.frames = frames;
        assert.ok(frames.some(f => f.endsWith('/store/index.html')), '5. desktop: a normal app window with the Store ' + JSON.stringify(frames));
      } else {
        assert.equal(s.front, 'app-store', '3. App Store in the Apps slot');
        assert.equal(s.slot, slotBefore, '3. the Messenger slot is as it was');
        const frame = await page.evaluate(() => [...document.querySelectorAll('iframe')].filter(f => f.getClientRects().length && f.closest('.win')).map(f => new URL(f.src, location.href).pathname));
        report.steps.store.frames = frame;
        assert.ok(frame.some(f => f.endsWith('/store/index.html')), '3. the full Store page in the slot ' + JSON.stringify(frame));
      }
      if (!DESK) {
        // 3. From the Messenger slot's menu: the App Store goes in that slot.
        await openMenu('apps'); await page.locator('#appsPanel [data-apopen="notes"]').first().click(); await nap(1200);
        // A real finger: down on the tile, held, slid onto `sel` and lifted there.
        const holdTo = async (sec, sel, look) => {
          const a = await center(tile(sec)); await touch('touchStart', [a]); await nap(700);
          if (look) await look();
          const to = await center(sel);
          for (let k = 1; k <= 8; k++) { await touch('touchMove', [{ x: a.x + (to.x - a.x) * k / 8, y: a.y + (to.y - a.y) * k / 8 }]); await nap(40); }
          await touch('touchEnd', []); await nap(1500);
        };
        await holdTo('slot', '#appsPanel .ap-storeb', async () => {
          assert.ok(await isOpen() && (await page.evaluate(() => window.WizCore.appsPanel.target())) === 'slot', '3. holding the Messenger slot opens its menu');
          await shot('4-slot-menu');
        });
        s = await step('slot-store'); await shot('4-slot-store');
        assert.equal(s.slot, 'app-store', '3. the App Store is in the Messenger slot ' + s.slot);
        assert.equal(s.storePanel, false, '3. no panel');
        // put Messenger back the same way
        await holdTo('slot', '#appsPanel [data-apopen="messenger"]');
        s = await state(); assert.equal(s.slot, 'messenger', 'Messenger back in its slot ' + s.slot);
        // 6. Hold Apps, slide onto Calendar, let go: Calendar opens.
        await holdTo('apps', '#appsPanel [data-apopen="calendar"]');
        s = await step('hold-pick'); assert.equal(s.front, 'calendar', '6. hold, slide and let go picks the row ' + s.front);
        await holdTo('apps', '#appsPanel .ap-storeb');
        s = await step('hold-store'); assert.ok(s.front === 'app-store' && !s.storePanel, '6. hold and let go on App Store opens it in the slot ' + JSON.stringify([s.front, s.storePanel]));
      }
      // 4. Pin the App Store like any app (Pin apps, its pin).
      await openMenu(); await page.locator('#appsPanel [data-apedit]').click(); await nap(300);
      await page.locator('#appsPanel [data-apadd]').click(); await nap(400);
      await page.locator('#appsPanel [data-apstar="app-store"]').click(); await nap(400);
      await page.locator('#appsPanel [data-apdone]').click(); await nap(300); await page.locator('#appsPanel [data-apdone]').click(); await nap(400);
      s = await step('pinned'); await shot('5-pinned');
      assert.ok(s.favorites.includes('app-store') && s.names.slice(0, s.favorites.length).includes('App Store'), '4. App Store pinned and shown under Pinned ' + JSON.stringify([s.favorites, s.names]));
    }
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); try { await page?.screenshot({ path: path.join(out, `${tag}-fail.png`) }); } catch (_) {} }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, tag, error: report.error && report.error.slice(0, 900), out }, null, 0));
    process.exit(report.ok ? 0 : 1);
  }
})();
