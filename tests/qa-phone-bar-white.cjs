'use strict';
// White icon for where you are (wizard-ux issue 2773, switch wizard/phone-bar-white, off by default), in a real browser
// on a disposable synthetic box (every write is refused or answered by the fixture), a 412 px phone.
// Pass 1, nothing pinned: Home, AI Chats, Messages and Apps lit in turn. Pass 2: Calendar pinned in the Messages slot
// (a house sigil) and an app with its own picture icon open in Apps (a raster, whitened like the orb's).
// With the switch on (QA_SWITCH=on, the default):
// 1. the lit tile's icon is plain white (a bar shape filled #fff, an app's sigil whitened by WizSigil.orb), no glow;
// 2. the other tiles stay grey and dimmed; the lit name is white;
// 3. the orb shows the same silhouette as the lit tile (the same bar shape, or the same app glyph);
// 4. switching it off at run time brings the old look back at once (accent and glow, no white app glyph in the bar).
// With QA_SWITCH=off: the lit tile looks as before (accent colour and glow, label not forced white).
// Usage: QA_PLAYWRIGHT=<module> [QA_SWITCH=on|off] [QA_SKIN=nebula] [QA_W=412] [QA_OUT=dir] node tests/qa-phone-bar-white.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://phone-bar-white-2773.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-bar-white-evidence');
const ON = process.env.QA_SWITCH !== 'off', SKIN = process.env.QA_SKIN || 'nebula', W = +(process.env.QA_W || 412), H = 844;
const ID = 'wizard/phone-bar-white';
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));
const tag = `white-${ON ? 'on' : 'off'}-${SKIN}-${W}`;
const report = { origin, switch: ON, skin: SKIN, width: W, steps: {} };
const PIC = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path fill="#12121e" d="M0 0h128v128H0z"/><path fill="#ef5080" d="M48 16h32v32h32v32H80v32H48V80H16V48h32z"/></svg>';
const APPS = [['messenger', 'Messenger'], ['wizard-calendar', 'Calendar'], ['qa-picture', 'Picture', '/qa-picture/icon.svg']];
const stub = name => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font:16px system-ui;background:#111;color:#eee"><p style="padding:16px">${name}</p></body>`;
const now = Math.floor(Date.now() / 1000);
const sessions = Array.from({ length: 8 }, (_, i) => ({ id: 'qa-s' + i, title: `Chat number ${i + 1}`, source: 'webui', started_at: now - i * 3600, last_active: now - i * 3600, message_count: 4, preview: `Last words of chat ${i + 1}` }));
const appRow = ([id, name, icon]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard', ...(icon ? { icon } : {}) });

async function run(browser, entry, pin, steps) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  try {
    await context.routeWebSocket('**/*', w => w.close());
    await context.addInitScript(({ mix, skin, apps, pin }) => {
      if (window !== top) return;
      if (sessionStorage.getItem('qaBoot')) return; sessionStorage.setItem('qaBoot', '1');
      for (const [k, v] of Object.entries({ 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
        'wux.apps.v1': JSON.stringify(apps), 'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix }) })) localStorage.setItem(k, v);
      if (pin) localStorage.setItem('wos.phone.slot.v1', pin);
    }, { mix: ON ? { [ID]: true } : {}, skin: SKIN, apps: APPS.map(appRow), pin });
    await context.route('**/*', async r => {
      const q = r.request(), u = new URL(q.url()), method = q.method(), p = u.pathname;
      if (u.origin !== origin) { entry.refused.push({ method, url: q.url(), reason: 'external' }); return r.abort(); }
      if (p === '/qa-picture/icon.svg') return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: PIC });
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
      if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps: APPS.map(appRow) } });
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
    const page = await context.newPage(); page.on('pageerror', e => entry.errors.push(e.message));
    await page.goto(origin + prefix + 'index.html?phone');
    await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy && window.WizCore?.phoneSections);
    await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await steps(page);
  } finally { await context.close(); }
}

// The bar and the orb as drawn: per tile its icon's look, and the silhouette (bar-shape paths, or app glyph) of the lit
// tile and of the orb.
const read = page => page.evaluate(() => {
  const shape = el => {
    if (!el) return '';
    const pbf = el.closest?.('[data-pbf]') || el.querySelector?.('[data-pbf]'); if (pbf) return 'pbf:' + pbf.dataset.pbf + ':' + [...pbf.querySelectorAll('path,rect')].map(n => n.getAttribute('d') || n.getAttribute('x')).join('|');
    const g = el.querySelector?.('.sgi, img'); if (!g) return '';
    if (g.tagName === 'IMG') return 'img:' + g.getAttribute('src');
    return 'sgi:' + [...g.classList].filter(c => /^sg-/.test(c)).sort().join(',');
  };
  const tiles = [...document.querySelectorAll('#dock .sec-tile')].map(b => {
    const ic = b.querySelector(':scope > .dsg'), nm = b.querySelector('.sec-nm'), ics = getComputedStyle(ic), g = ic.querySelector('svg g'), gl = ic.querySelector('.sgi, img');
    return { sec: b.dataset.sec, on: b.classList.contains('on'), label: nm.textContent.trim(), labelColor: getComputedStyle(nm).color, labelOpacity: +getComputedStyle(nm).opacity,
      iconColor: ics.color, iconFilter: ics.filter, iconOpacity: +ics.opacity, fill: g ? getComputedStyle(g).fill : null,
      glyph: gl ? { tag: gl.tagName, white: gl.hasAttribute('data-orb-glyph'), bg: getComputedStyle(gl).backgroundColor, cls: gl.className } : null, shape: shape(ic) };
  });
  const orb = document.querySelector('#orbApp');
  return { tiles, orb: orb ? shape(orb) : '', current: window.WizCore.phoneSections.current(), tweaks: document.documentElement.dataset.tweaks || '' };
});
const WHITE = 'rgb(255, 255, 255)';
function check(b, sec, where, on = ON) {
  const lit = b.tiles.find(t => t.on), off = b.tiles.filter(t => !t.on);
  assert.equal(lit?.sec, sec, `${where}: the tile in front is ${sec} ` + JSON.stringify(b.tiles.map(t => [t.sec, t.on])));
  if (on) {
    // 1. white, no glow
    assert.ok(!/drop-shadow/.test(lit.iconFilter) && lit.iconOpacity === 1, `${where} 1. no glow ` + JSON.stringify(lit));
    if (lit.fill !== null) assert.ok(lit.fill === WHITE && lit.iconColor === WHITE, `${where} 1. bar shape filled plain white ` + JSON.stringify(lit));
    else assert.ok(lit.glyph?.white && (lit.glyph.tag === 'IMG' || lit.glyph.bg === WHITE), `${where} 1. the app's icon whitened like the orb's ` + JSON.stringify(lit));
    // 2. lit name white; the rest grey
    assert.equal(lit.labelColor, WHITE, `${where} 2. the lit name is white`);
    assert.ok(off.every(t => t.labelColor !== WHITE && t.labelOpacity <= .6 && t.iconColor !== WHITE && !(t.glyph?.white) && t.fill !== WHITE), `${where} 2. the other tiles stay grey ` + JSON.stringify(off));
    // 3. the orb's silhouette is the lit tile's
    assert.ok(lit.shape && b.orb === lit.shape, `${where} 3. orb and bar show one silhouette ` + JSON.stringify({ bar: lit.shape, orb: b.orb }));
  } else {
    assert.ok(/drop-shadow/.test(lit.iconFilter), `${where} off: the lit icon keeps its glow ` + JSON.stringify(lit));
    assert.ok(lit.fill === null || lit.fill !== WHITE, `${where} off: the bar shape keeps its accent ` + JSON.stringify(lit));
    assert.ok(!lit.glyph?.white, `${where} off: the app's own icon keeps its colour ` + JSON.stringify(lit));
    assert.notEqual(lit.labelColor, WHITE, `${where} off: the name keeps the skin's text colour`);
  }
}

(async () => {
  const browser = await chromium.launch();
  const entry = { errors: [], refused: [] };
  try {
    const shot = async (page, name) => {
      await page.evaluate(() => document.fonts.ready); await nap(400);
      const d = await page.locator('#dock').boundingBox(), vw = page.viewportSize().width;
      await page.screenshot({ path: path.join(out, `${tag}-${name}.png`), clip: { x: 0, y: Math.max(0, d.y - 40), width: vw, height: d.height + 40 } });
    };
    const tap = async (page, sec) => { await page.locator(`#dock .sec-tile[data-sec="${sec}"]`).click(); await nap(1100); };
    const goHome = async page => { await tap(page, 'home'); const b = await read(page); if (b.current !== 'home') await tap(page, 'home'); };
    // Pass 1: the four bar shapes.
    await run(browser, entry, '', async page => {
      await goHome(page);
      let b = report.steps.home = await read(page); await shot(page, '1-home'); check(b, 'home', 'home');
      await tap(page, 'chats'); b = report.steps.chats = await read(page); await shot(page, '2-chats'); check(b, 'chats', 'chats');
      // the Messages slot (Messenger, not pinned) and Apps: their menus open; the lit tile is the one asked for
      for (const [sec, n] of [['slot', 3], ['apps', 4]]) {
        await tap(page, sec); b = report.steps[sec] = await read(page); await shot(page, `${n}-${sec}`);
        check(b, sec, sec); await page.keyboard.press('Escape'); await nap(500); await goHome(page);
      }
    });
    // Pass 2: an installed app's own icon in each slot.
    await run(browser, entry, 'wizard-calendar', async page => {
      await page.evaluate(() => __wos.openApp(WizCore.apps('mobile').APP['qa-picture'])); await nap(1500);
      let b = report.steps.picture = await read(page); await shot(page, '5-picture-in-apps'); check(b, 'apps', 'picture app in Apps');
      if (ON) assert.ok(/^img:data:image\/png/.test(b.orb), 'picture app: the orb and bar draw the whitened picture ' + b.orb);
      await page.evaluate(() => __wos.openApp(WizCore.apps('mobile').APP['wizard-calendar'])); await nap(1500);
      b = report.steps.calendar = await read(page); await shot(page, '6-calendar-in-slot'); check(b, 'slot', 'Calendar pinned in the slot');
      if (ON) {
        // 4. off at run time: the old look comes back at once; on again: white again
        await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1500);
        b = report.steps.toggledOff = await read(page); assert.ok(!b.tweaks.split(' ').includes(ID), '4. switched off');
        check(b, 'slot', '4. switched off at run time', false);
        await page.evaluate(id => window.WosExperience.toggle(id), ID); await nap(1500);
        b = report.steps.toggledOn = await read(page); check(b, 'slot', '4. switched on again', true);
      }
    });
    assert.deepEqual(entry.errors, [], 'no page errors');
    report.ok = true;
  } catch (e) { report.ok = false; report.error = String(e.stack || e); }
  finally {
    report.entry = entry;
    fs.writeFileSync(path.join(out, `${tag}-report.json`), JSON.stringify(report, null, 2));
    await browser.close();
    console.log(JSON.stringify({ ok: report.ok, switch: ON, skin: SKIN, width: W, error: report.error, out }));
    process.exit(report.ok ? 0 : 1);
  }
})();
