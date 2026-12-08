'use strict';
// Chats right of the orb (wizard-ux issue 2641, switch wizard/phone-bar-order), in a real browser on a disposable
// synthetic box (every write is refused or answered by the fixture). A phone with 14 chats, 3 waiting on the main agent
// and 2 on Messenger (the Messages slot's default), the AI chats list in front. Measured, with the switch on:
// 1. the bar reads, left to right by position: Home, Apps, orb, Messages, AI chats (AI chats the far-right tile,
//    Messages right beside it and right of the orb, Apps right after Home and left of the orb);
// 2. labels whole and inside their tiles, every tile at least 44 x 44 px, badges on AI chats and Messages inside the
//    screen and clear of the orb, the selected place the only lit one (a tap on each tile in turn);
// 3. the Apps menu opens from the left above its tile with its pointer at the Apps icon; the Messages hold menu and the
//    AI chats hold menu open on the right with their pointer at their own icon; a held Apps tile opens its menu too;
// 4. an app opened from the Apps menu keeps the same order (the app's own icon and name in the Apps slot);
// 5. a sideways drag of the orb steps through the places in the bar's order;
// 6. QA_SWITCH=off: the old order Home, AI chats, orb, Messages, Apps, the Apps menu at the right (nothing changes).
// Usage: QA_PLAYWRIGHT=<module> [QA_W=412] [QA_H=915] [QA_SWITCH=on|off] [QA_EXTRA=<ids>] [QA_SKIN=nebula] [QA_WEB=<web dir>]
//        [QA_OUT=dir] node tests/qa-phone-bar-order.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-order-2641.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-order-evidence');
const SKIN = process.env.QA_SKIN || 'nebula', ON = process.env.QA_SWITCH !== 'off', ID = 'wizard/phone-bar-order';
const W = +(process.env.QA_W || 412), H = +(process.env.QA_H || 915);
// QA_EXTRA: other switches on as well, comma separated (e.g. wizard/hold-cards-thumb,wizard/phone-bar-bubbles-small)
const EXTRA = (process.env.QA_EXTRA || '').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `${SKIN}-${W}-${ON ? 'on' : 'off'}`;
const report = { origin, web, skin: SKIN, width: W, switch: ON, steps: {} };
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['notes', 'Notes']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 14 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1} about the plan`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 4, preview: `Last words of chat ${i + 1}` }));
(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ skin, apps, mix }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin, 'wos.channel.v1': 'latest',
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))), 'wos.phone.slot.v1': '',
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { skin: SKIN, apps: APPS, mix: { [ID]: ON, ...Object.fromEntries(EXTRA.map(x => [x, true])) } });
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
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json' })) } });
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
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: sessions, has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    const tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
    assert.equal(tweaks.split(' ').includes(ID), ON, `the switch is ${ON ? 'on' : 'off'}: ${tweaks}`);
    const cdp = await context.newCDPSession(page);
    const tile = sec => `#dock .sec-tile[data-sec="${sec}"]`;
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    const tap = async sel => { const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(1000); };
    // a tap outside the menu: on the scrim near the screen's top corner, away from any menu
    const outside = async () => { await Promise.all([touch('touchStart', [{ x: W / 2, y: 80 }]), touch('touchEnd', [])]); await nap(1000); };
    const hold = async (sec, ms = 700) => { const a = await center(tile(sec)); await touch('touchStart', [a]); await nap(ms); return async () => { await touch('touchEnd', []); await nap(900); }; };
    const setCounts = () => page.evaluate(() => { const A = window.WizCore.apps('mobile').APP; const N = window.WizCore.workspaceNav; N.setCount((A.wizard || { id: 'wizard' }).id, 3); N.setCount('messenger', 2); });
    const shot = async name => { await page.evaluate(() => document.fonts.ready); await nap(400); await page.screenshot({ path: path.join(out, `${tag}-${name}.png`) }); };
    await tap(tile('chats')); await setCounts(); await nap(700);
    const bar = () => page.evaluate(() => {
      const q = el => { if (!el) return null; const x = el.getBoundingClientRect(); return { l: +x.left.toFixed(1), r: +x.right.toFixed(1), t: +x.top.toFixed(1), b: +x.bottom.toFixed(1), w: +x.width.toFixed(1), h: +x.height.toFixed(1) }; };
      const tiles = [...document.querySelectorAll('#dock .sec-tile')].map(b => {
        const nm = b.querySelector('.sec-nm'), bg = b.querySelector('.sec-bg'), ic = b.querySelector('.dsg');
        return { sec: b.dataset.sec, on: b.classList.contains('on'), label: nm.textContent.trim(), tile: q(b), icon: q(ic), name: q(nm),
          whole: nm.scrollWidth <= nm.clientWidth + .5 && nm.scrollHeight <= nm.clientHeight + .5, badge: bg ? { ...q(bg), text: bg.textContent } : null };
      }).sort((a, b) => a.tile.l - b.tile.l);
      return { tiles, orb: q(document.querySelector('#orbWrap')), vw: innerWidth };
    });
    const WANT = ON ? ['home', 'apps', 'ORB', 'slot', 'chats'] : ['home', 'chats', 'ORB', 'slot', 'apps'];
    const check = (b, where, here) => {
      const orbX = (b.orb.l + b.orb.r) / 2;
      const order = [...b.tiles.map(t => ({ k: t.sec, x: (t.tile.l + t.tile.r) / 2 })), { k: 'ORB', x: orbX }].sort((a, c) => a.x - c.x).map(t => t.k);
      assert.deepEqual(order, WANT, `${where} 1. the order left to right`);
      for (const t of b.tiles) {
        assert.ok(t.whole, `${where} 2. ${t.label} shown whole`);
        assert.ok(t.name.l >= t.tile.l - .5 && t.name.r <= t.tile.r + .5, `${where} 2. ${t.label} inside its tile`);
        assert.ok(t.tile.w >= 44 && t.tile.h >= 44, `${where} 2. ${t.label} tile at least 44 x 44: ${t.tile.w} x ${t.tile.h}`);
        assert.ok(t.tile.l >= -.5 && t.tile.r <= b.vw + .5, `${where} 2. ${t.label} on screen`);
        if (t.badge) {
          assert.ok(t.badge.l >= 0 && t.badge.r <= b.vw, `${where} 2. ${t.label}'s badge on screen ` + JSON.stringify(t.badge));
          assert.ok(t.badge.r <= b.orb.l - 1 || t.badge.l >= b.orb.r + 1, `${where} 2. ${t.label}'s badge clear of the orb ` + JSON.stringify({ badge: t.badge, orb: b.orb }));
          assert.ok(t.badge.b <= t.name.t, `${where} 2. ${t.label}'s badge clear of its label`);
        }
      }
      // (the counts: set by the test; the box's own unread count may repaint the AI chats one meanwhile)
      for (const sec of ['chats', 'slot']) assert.match(b.tiles.find(t => t.sec === sec).badge?.text || '', /^\d+$/, `${where} 2. ${sec}'s count`);
      if (here) assert.deepEqual(b.tiles.filter(t => t.on).map(t => t.sec), [here], `${where} 2. the one lit place`);
    };
    let b = report.steps.list = await bar(); check(b, 'AI chats list', 'chats'); await shot('1-bar');
    // the menus: where they open and where their pointer points
    const menu = sel => page.evaluate(sel => {
      const el = document.querySelector(sel); if (!el || el.hidden || !el.getClientRects().length) return null;
      // (its resting box: offsetLeft, not the scaled box it opens from)
      const h = el.offsetParent.getBoundingClientRect(), l = h.left + (el.offsetParent.clientLeft || 0) + el.offsetLeft, x = parseFloat(el.style.getPropertyValue('--menu-ptr-x'));
      return { l: Math.round(l), r: Math.round(l + el.offsetWidth), ptr: el.hasAttribute('data-ptr') ? Math.round(l + (el.clientLeft || 0) + x) : null, target: el.dataset.target || '' };
    }, sel);
    const iconX = sec => b.tiles.find(t => t.sec === sec).icon; const mid = i => (i.l + i.r) / 2;
    const pointsAt = (m, sec, where) => { const i = iconX(sec); assert.ok(m.ptr != null && Math.abs(m.ptr - mid(i)) <= 2, `${where}: the pointer at ${sec}'s icon ` + JSON.stringify({ m, icon: i })); };
    await tap(tile('apps')); let m = report.steps.appsMenu = await menu('#appsPanel');
    assert.ok(m, '3. a tap on Apps opens the Apps menu');
    if (ON) assert.ok(m.l <= 12 && m.l >= 0, '3. the Apps menu opens from the left edge ' + JSON.stringify(m));
    else assert.ok(m.r >= W - 12, 'off: the Apps menu at the right edge ' + JSON.stringify(m));
    pointsAt(m, 'apps', '3. Apps menu');
    assert.deepEqual((await bar()).tiles.filter(t => t.on).map(t => t.sec), ['apps'], '3. Apps lit while its menu is open');
    await shot('2-apps-menu');
    await outside(); assert.equal(await menu('#appsPanel'), null, '3. a tap outside closes it');
    // held Messages: its app menu, on the right
    let up = await hold('slot'); m = report.steps.slotMenu = await menu('#appsPanel');
    assert.ok(m && m.target === 'slot', '3. a held Messages opens its menu ' + JSON.stringify(m));
    assert.ok(m.r >= W - 12, '3. the Messages menu on the right ' + JSON.stringify(m)); pointsAt(m, 'slot', '3. Messages menu');
    await shot('3-slot-hold'); await up(); await page.keyboard.press('Escape').catch(() => {}); await nap(300);
    if (await menu('#appsPanel')) { await outside(); }
    // held AI chats: the Chats menu, on the right
    await tap(tile('chats')); up = await hold('chats'); m = report.steps.chatsMenu = await menu('#chatsSwitch');
    assert.ok(m, '3. a held AI chats opens the Chats menu');
    if (ON) { assert.ok(m.r >= W - 12, '3. the Chats menu on the right ' + JSON.stringify(m)); pointsAt(m, 'chats', '3. Chats menu'); }
    await shot('4-chats-hold'); await up();
    if (await menu('#chatsSwitch')) { await page.evaluate(() => window.WizCore.chatsSwitcher?.close?.()); await nap(300); }
    // held Apps: its menu
    up = await hold('apps'); m = await menu('#appsPanel'); assert.ok(m && m.target === 'apps', '3. a held Apps opens its menu ' + JSON.stringify(m));
    if (ON) assert.ok(m.l <= 12, '3. held: on the left'); await up();
    if (await menu('#appsPanel')) await outside();
    // each place in turn: the order never moves and the lit one follows
    for (const sec of ['home', 'slot', 'chats']) {
      await tap(tile(sec)); if (await menu('#appsPanel')) await outside();
      await setCounts(); await nap(300);
      b = report.steps[sec] = await bar(); check(b, sec + ' tapped', sec);
    }
    // 4. an app opened from the Apps menu: the same order, the app's own name in the Apps slot
    await tap(tile('apps')); await page.locator('#appsPanel [data-apall]').click(); await nap(400);
    await page.locator('#appsPanel button[data-apopen]:has(.ap-nm:text-is("Notes"))').click(); await nap(1400);
    await setCounts(); await nap(300);
    b = report.steps.app = await bar(); check(b, 'an app open', 'apps');
    assert.equal(b.tiles.find(t => t.sec === 'apps').label, 'Notes', '4. the Apps slot shows the open app');
    await shot('5-app-open');
    // 5. a sideways drag of the orb steps rightwards along the bar, in the bar's order
    // (the orb's sideways drag: a finger on the orb pulled 70 px left steps one place right)
    const swipe = async dir => { const o = await center('#orbWrap'), z = o.x - dir * 70;
      await touch('touchStart', [o]); for (let k = 1; k <= 8; k++) { await touch('touchMove', [{ x: o.x + (z - o.x) * k / 8, y: o.y }]); await nap(16); } await touch('touchEnd', []); await nap(1200); };
    const here = () => page.evaluate(() => window.WizCore.phoneSections.current());
    await tap(tile('home')); if (await menu('#appsPanel')) await outside();
    const walk = report.steps.swipes = [await here()];
    for (let i = 0; i < 4; i++) { await swipe(1); walk.push(await here()); }
    // (the drag scrubs, so a step may pass a place; it only ever moves rightwards along the bar and ends at its right end)
    const along = WANT.filter(k => k !== 'ORB'), at = walk.map(k => along.indexOf(k));
    assert.ok(at.every((v, i) => v >= 0 && (!i || v >= at[i - 1])) && at[at.length - 1] === 3, '5. drags walk the bar left to right ' + JSON.stringify(walk));
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); if (page) await page.screenshot({ path: path.join(out, `${tag}-fail.png`) }).catch(() => {}); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, tag, error: report.error, out }));
    process.exit(report.ok ? 0 : 1);
  }
})();
