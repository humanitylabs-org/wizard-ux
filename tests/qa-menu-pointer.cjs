'use strict';
// Menu points at its slot (wizard-ux issue 2272, switch wizard/menu-pointer, off by default), in a real browser on a
// disposable synthetic box (the fixture of tests/qa-slot-menus.cjs: every write is refused or answered). Phone with touch.
// For each skin, twice: the switch off (wizard/slot-menus on, today's slot menus) and on (only wizard/menu-pointer in the
// mix: its bundle brings the slot menus). Each of the three slot menus (AI chats, the Messenger slot, Apps), tap and
// long press, the issue's asks:
// 1. a ~12 px triangle on the menu's bottom edge, centred (within 1 px) on the icon of the slot that opened it, in the
//    panel's own fill: the pixels on the panel's bottom border under it and at its tip are the panel's fill (no seam),
//    and the pointer is opaque;
// 2. on all three menus, tap and hold;
// 3. the menu's place is the same with the switch off and on;
// 4. the slot is lit while its menu is open, and the pointer ends above the slot's icon and label.
// Off: no pointer anywhere (the border runs straight, nothing below the panel).
// Usage: QA_PLAYWRIGHT=<module> [QA_SKINS=nebula,grove] [QA_WIDTH=390] [QA_WEB=<web dir>] [QA_OUT=dir] [QA_EXPECT=broken]
//        node tests/qa-menu-pointer.cjs      (QA_EXPECT=broken: main, where the switch does not exist: no pointer at all)
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://menu-pointer-2272.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'menu-pointer-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,grove').split(','), WIDTH = +(process.env.QA_WIDTH || 390), BROKEN = process.env.QA_EXPECT === 'broken';
const ID = 'wizard/menu-pointer', MENUS = 'wizard/slot-menus';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const APPS = [['messenger', 'Messenger'], ['calendar', 'Calendar'], ['notes', 'Notes'], ['music', 'Music']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const iso = t => new Date(t).toISOString(), now = Date.now();
const TAGS = [{ id: 'work', agent: 'hermes', name: 'Work', order: 0, createdAt: iso(now - 8e8), archived: false, pinned: false },
  { id: 'homelife', agent: 'hermes', name: 'Home life', order: 1, createdAt: iso(now - 7e8), archived: false, pinned: false }];
const report = { origin, web, width: WIDTH, expect: BROKEN ? 'broken' : 'fixed', runs: {} };
const CASES = [['chats', 'tap'], ['chats', 'hold'], ['slot', 'tap'], ['slot', 'hold'], ['apps', 'tap'], ['apps', 'hold']];

async function run(browser, skin, SWITCH) {
  const tag = `${SWITCH ? 'on' : 'off'}-${skin}-${WIDTH}`, entry = { errors: [], refused: [], cases: {} };
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  let page;
  try {
    await context.routeWebSocket('**/*', w => w.close());
    // (QA_EXPECT=broken: main has no such switch and so no bundle; the slot menus go in the mix by hand)
    const mix = SWITCH ? { [ID]: true, ...(BROKEN ? { [MENUS]: true } : {}) } : { [MENUS]: true };
    await context.addInitScript(({ mix, skin, apps }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps.map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }))),
        'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
    }, { mix, skin, apps: APPS });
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
      if (p === '/wizard/v1/channels') return r.fulfill({ json: { schema: 'wizard.channels/1', sort: 'az', channels: TAGS, tags: true } });
      if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [], has_more: false } });
      return r.fulfill({ json: ownerRead(p) });
    });
    page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections && window.WizCore?.appsPanel);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    // QA_FONT=Roboto: the shots in an Android phone's font (installed on the host), as the phone renders it.
    if (process.env.QA_FONT) await page.addStyleTag({ content: `:root{--wz-font-ui:${JSON.stringify(process.env.QA_FONT)}} html body, #device *{font-family:${JSON.stringify(process.env.QA_FONT)},sans-serif}` });

    const cdp = await context.newCDPSession(page);
    entry.tweaks = await page.evaluate(() => document.documentElement.dataset.tweaks || '');
    const tile = sec => `#dock .sec-tile[data-sec="${sec}"]`;
    const center = async sel => { const b = await page.locator(sel).first().boundingBox(); assert.ok(b, 'no box for ' + sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
    const tap = async sel => { const c = await center(sel); await Promise.all([touch('touchStart', [c]), touch('touchEnd', [])]); await nap(900); };
    const closeAll = () => page.evaluate(() => { window.WizCore.appsPanel?.close?.(); window.WizCore.chatsSwitcher?.close?.(); });
    // The open menu, its pointer and the slot, measured in the page (the pseudo-elements' used boxes).
    const measure = sec => page.evaluate(sec => {
      const panel = sec === 'chats' ? document.getElementById('chatsSwitch') : document.getElementById('appsPanel');
      const vis = el => !!el && !el.hidden && el.getClientRects().length > 0;
      if (!vis(panel)) return { open: false };
      const t = document.querySelector(`#dock .sec-tile[data-sec="${sec}"]`), ic = t?.querySelector('.dsg'), nm = t?.querySelector('.sec-nm');
      const pr = panel.getBoundingClientRect(), ps = getComputedStyle(panel), bl = parseFloat(ps.borderLeftWidth), bt = parseFloat(ps.borderTopWidth);
      const pseudo = which => { const s = getComputedStyle(panel, which); if (s.content === 'none' || s.display === 'none') return null;
        const left = pr.left + bl + parseFloat(s.left), top = pr.top + bt + parseFloat(s.top) + parseFloat(s.marginTop);
        return { left, top, width: parseFloat(s.width), height: parseFloat(s.height), bottom: top + parseFloat(s.height), cx: left + parseFloat(s.width) / 2, bg: s.backgroundColor, img: s.backgroundImage }; };
      const ir = ic.getBoundingClientRect(), nr = nm ? nm.getBoundingClientRect() : null;
      return { open: true, cls: panel.className, opacity: +ps.opacity, transform: ps.transform, panel: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom, width: pr.width },
        fill: pseudo('::after'), edge: pseudo('::before'), icon: { left: ir.left, top: ir.top, cx: ir.left + ir.width / 2, bottom: ir.bottom }, label: nr && { top: nr.top, bottom: nr.bottom, text: nm.textContent.trim() },
        lit: [...document.querySelectorAll('#dock .sec-tile.on')].map(b => b.dataset.sec), ptrX: panel.style.getPropertyValue('--menu-ptr-x'),
        panelFill: ps.backgroundColor, panelImg: ps.backgroundImage };
    }, sec);
    // Pixels from a real screenshot, read in the page through a canvas (no image library needed).
    const pixels = async pts => {
      const png = (await page.screenshot()).toString('base64');
      return page.evaluate(async ({ png, pts }) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        return pts.map(([x, y]) => [...g.getImageData(Math.floor(x), Math.floor(y), 1, 1).data].slice(0, 3));
      }, { png, pts });
    };
    const dist = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    const open = async (sec, how) => {
      if (how === 'tap') {
        // go to that slot first (a tap from another tab goes there), then the tap that opens its menu
        if (sec !== 'apps') { await tap(tile(sec)); }
        await tap(tile(sec)); await nap(400); return null;
      }
      const a = await center(tile(sec)); await touch('touchStart', [a]); await nap(800);
      return async () => { await touch('touchEnd', []); await nap(700); };
    };
    for (const [sec, how] of CASES) {
      await closeAll(); await page.evaluate(() => window.WizCore.phoneSections.go('home')); await nap(500);
      const lift = await open(sec, how); await nap(300);
      const m = await measure(sec);
      assert.ok(m.open, `${tag} ${sec} ${how}: the menu is open ${JSON.stringify(m)}`);
      assert.equal(m.opacity, 1, `${tag} ${sec} ${how}: the menu is fully shown`);
      assert.ok(m.lit.includes(sec), `4. ${tag} ${sec} ${how}: the slot is lit while its menu is open (${m.lit})`);
      const b = m.panel, x = m.fill ? m.fill.cx : m.icon.cx;
      const px = await pixels([[x, b.bottom - 0.5], [x, b.bottom - 3], [Math.min(b.right - 30, x + 40) , b.bottom - 0.5], [x, b.bottom + 2.5], [x + 14, b.bottom + 2.5], [x - 14, b.bottom + 2.5]]);
      m.px = { seam: px[0], inside: px[1], border: px[2], tip: px[3], beside: px[4], besideL: px[5] };
      await page.screenshot({ path: path.join(out, `${tag}-${sec}-${how}.png`) });
      if (SWITCH && !BROKEN) {
        assert.ok(m.fill && m.edge, `1. ${tag} ${sec} ${how}: a pointer is drawn ${JSON.stringify(m)}`);
        assert.ok(Math.abs(m.fill.width - 12) <= 0.01, '1. about 12 px wide');
        assert.ok(Math.abs(m.fill.cx - m.icon.cx) <= 1, `1. ${tag} ${sec} ${how}: centred on the slot icon (pointer ${m.fill.cx.toFixed(1)}, icon ${m.icon.cx.toFixed(1)})`);
        assert.ok(m.fill.top <= b.bottom - 1 && m.fill.bottom > b.bottom + 4, `1. hangs from the bottom edge, over its border ${JSON.stringify(m.fill)} ${b.bottom}`);
        assert.ok(dist(m.px.seam, m.px.inside) <= 6, `1. ${tag} ${sec} ${how}: no seam: the border row under the pointer is the panel's fill ${JSON.stringify(m.px)}`);
        assert.ok(dist(m.px.tip, m.px.inside) <= 6, `1. ${tag} ${sec} ${how}: the pointer is the panel's fill, opaque ${JSON.stringify(m.px)}`);
        assert.ok(Math.max(m.edge.bottom, m.fill.bottom) < m.icon.top - 2, `4. ${tag} ${sec} ${how}: the pointer ends above the icon ${m.edge.bottom} < ${m.icon.top}`);
        if (m.label) assert.ok(m.edge.bottom < m.label.top, '4. the label is never covered');
      } else {
        assert.equal(m.fill, null, `${tag} ${sec} ${how}: no pointer with the switch off ${JSON.stringify(m.fill)}`);
        assert.equal(m.edge, null, `${tag} ${sec} ${how}: no pointer edge with the switch off`);
        // (the panel's shadow shades a light skin unevenly near its corner: either side will do)
        assert.ok(Math.min(dist(m.px.tip, m.px.beside), dist(m.px.tip, m.px.besideL)) <= 8, `${tag} ${sec} ${how}: nothing drawn below the panel ${JSON.stringify(m.px)}`);
      }
      entry.cases[`${sec}-${how}`] = m;
      if (lift) await lift();
    }
    // A turned phone (a wider window) while a menu is open: the pointer follows its slot.
    if (SWITCH && !BROKEN) for (const sec of ['chats', 'apps']) {
      await closeAll(); await page.evaluate(() => window.WizCore.phoneSections.go('home')); await nap(400);
      await open(sec, 'tap'); await nap(300);
      await page.setViewportSize({ width: WIDTH + 140, height: 844 }); await nap(600);
      const m = await measure(sec);
      assert.ok(m.open && m.fill, `${tag} ${sec} after a resize: still open with its pointer`);
      assert.ok(Math.abs(m.fill.cx - m.icon.cx) <= 1, `${tag} ${sec} after a resize: still centred on the slot icon (pointer ${m.fill.cx.toFixed(1)}, icon ${m.icon.cx.toFixed(1)})`);
      entry.cases[`${sec}-resized`] = { ptr: m.fill.cx, icon: m.icon.cx };
      await page.setViewportSize({ width: WIDTH, height: 844 }); await nap(400);
    }
    entry.ok = true;
  } finally {
    entry.refusedCount = entry.refused.length; delete entry.refused;
    await context.close();
  }
  assert.deepEqual(entry.errors, [], `${tag}: no page errors`);
  return entry;
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const skin of SKINS) {
      const off = await run(browser, skin, false), on = await run(browser, skin, true);
      report.runs[`off-${skin}`] = off; report.runs[`on-${skin}`] = on;
      if (!BROKEN) assert.ok(on.tweaks.split(' ').includes(MENUS), 'the switch alone brings the slot menus it points from (bundle)');
      // 3. The menu's place is the same with the switch off and on.
      for (const k of Object.keys(off.cases)) {
        if (!on.cases[k]?.panel) continue;
        const a = off.cases[k].panel, b = on.cases[k].panel;
        for (const side of ['left', 'right', 'bottom', 'width']) assert.ok(Math.abs(a[side] - b[side]) <= 0.5, `3. ${skin} ${k}: the menu keeps its place (${side} ${a[side]} vs ${b[side]})`);
      }
    }
    report.ok = true;
  } finally {
    fs.writeFileSync(path.join(out, `report-${WIDTH}.json`), JSON.stringify(report, null, 2));
    await browser.close();
  }
  console.log(JSON.stringify({ ok: true, expect: report.expect, width: WIDTH, skins: SKINS, out }));
})().catch(e => { console.error(e); process.exit(1); });
