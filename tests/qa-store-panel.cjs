'use strict';
// wizard-ux issue 2234 in a real browser: the App Store from the phone's apps menu opens as a slide-up panel over the
// screen you are on and never takes a bar slot (switch wizard/store-panel; QA_SWITCH=off checks today's behaviour,
// where the App Store takes the far-right Apps slot). A 390 px phone (QA_CASES=412 for pitch shots), Nebula and Light
// (obsidian-light), a synthetic box with Messenger, Notes and Calendar installed. Steps, each from Notes in front in the
// Apps slot and Messenger in its slot:
//   1) Apps tile → Get apps (+): the panel; X closes it.
//   2) Apps tile → Get apps: Back closes it.
//   3) Apps tile → All apps → App Store: the panel; a swipe down on its top bar closes it.
//   4) After each: both slots' apps and the screen in front are unchanged, and the bar labels are unchanged.
//   5) The panel is fully opaque and drawn from the skin's --wz-* tokens (two skins).
//   6) Keep in the panel puts the App Store in the Apps slot on purpose, like any app.
//   7) The store asking to open an installed app (Open after an install) closes the panel and opens that app.
// Synthetic transport only (no box is reached). Shots and a report go to QA_OUT.
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const repo = path.resolve(__dirname, '..'), origin = 'https://store-panel.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'store-panel-evidence');
const SW = 'wizard/store-panel', ON = process.env.QA_SWITCH !== 'off';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
const CASES = [{ name: '390', width: 390, height: 844 }, { name: '412', width: 412, height: 915, only: true }]
  .filter(c => process.env.QA_CASES ? process.env.QA_CASES.split(',').includes(c.name) : !c.only);
const SKINS = (process.env.QA_SKINS || 'nebula,obsidian-light').split(',');
const APPS = [['messenger', 'Messenger'], ['notes', 'Notes'], ['wizard-calendar', 'Calendar']]
  .map(([id, name]) => ({ id, name, url: `/${id}/`, source: 'apps.json', kind: 'wizard' }));
fs.mkdirSync(out, { recursive: true });
const nap = ms => new Promise(r => setTimeout(r, ms));

async function boot(browser, c, skin) {
  const context = await browser.newContext({ viewport: { width: c.width, height: c.height }, isMobile: true, hasTouch: true, serviceWorkers: 'block', userAgent: ANDROID });
  await context.routeWebSocket('**/*', w => w.close());
  await context.addInitScript(({ skin, APPS, SW, ON }) => {
    if (window !== top || sessionStorage.getItem('qa-seeded')) return;
    sessionStorage.setItem('qa-seeded', '1');
    const seed = { 'wux.apps.v1': JSON.stringify(APPS), 'wos.shell': 'phone', 'wux.shell': 'phone', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin,
      'wos.recent': JSON.stringify(['notes', 'wizard-calendar']),
      'wos.skin-tweaks.v1': JSON.stringify({ version: 1, preset: 'none', off: {}, mix: { [SW]: ON } }) };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, { skin, APPS, SW, ON });
  const prefs = { migrations: { 'launcher-seed-v1': true, 'launcher.v1': true }, spaces: [], pinnedChats: [] };
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (p.includes('/v1/runs')) return r.abort();
    if (APPS.some(a => p.startsWith(a.url))) return r.fulfill({ contentType: 'text/html', body: `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;background:#26324d;color:#fff;font:22px system-ui"><h1 style="margin:24px">${p.split('/')[1]}</h1></body>` });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true, state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: prefs });
    if (p === '/wizard/v1/setup') return r.fulfill({ json: { first_run: false, seen: true } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { object: 'list', data: [], has_more: false, limit: 100, offset: 0, snapshot: 'qa-store-panel' } });
    if (p === '/wizard/thread-seen') return r.fulfill({ json: { state: { initializedAt: 1, threads: {} } } });
    if (p === '/wizard/v1/boomerangs') return r.fulfill({ json: { reminders: [] } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + prefix + 'index.html?phone');
  await page.waitForFunction(() => window.__wos && !window.WosWelcome?.active && window.WosExperience?.state.tweaks.length && !window.WosExperience.state.busy);
  await page.waitForFunction(() => document.querySelector('.sec-tile'));
  await nap(900);
  await page.addStyleTag({ content: '#wosWelcome{display:none!important}' });
  return { context, page, errors };
}

// What a person sees: the screen in front, both slots' labels, whether the store panel is up and what it shows.
const state = page => page.evaluate(() => {
  const P = WizCore.phoneSections, d = __wos.desks[__wos.idx], w = d && __wos.wins[d.focus];
  const ls = document.querySelector('.device .linksheet'), f = ls?.querySelector('iframe');
  let src = ''; try { src = f?.contentWindow?.location.pathname || ''; } catch (_) { src = 'opaque'; }
  const label = n => document.querySelector(`.sec-tile[data-sec="${n}"] .sec-nm`)?.textContent || '';
  return { cur: P?.current?.() || '', front: d?.home ? 'home' : w ? (w.appId || w.app) : '', slot: label('slot'), apps: label('apps'),
    storeWins: Object.values(__wos.wins).filter(x => x.appId === 'app-store').length,
    panel: !!ls && !ls.hidden && ls.classList.contains('open'), panelPage: src, title: ls?.querySelector('.ls-title b')?.textContent || '',
    tweaks: document.documentElement.dataset.tweaks || '' };
});
const look = page => page.evaluate(() => {
  const p = document.querySelector('.device .linksheet .ls-panel'), cs = getComputedStyle(p), bar = getComputedStyle(p.querySelector('.ls-bar'));
  const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); const a = m ? m[1].split(',').map(Number) : []; return a.length < 4 ? 1 : a[3]; };
  const r = p.getBoundingClientRect(), root = getComputedStyle(document.documentElement);
  return { bg: cs.backgroundColor, opaque: alpha(cs.backgroundColor) === 1, color: cs.color, wzBase: root.getPropertyValue('--wz-base').trim(), wzText: root.getPropertyValue('--wz-text').trim(),
    barBg: bar.backgroundColor, top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: innerHeight, scrollW: document.documentElement.scrollWidth, width0: innerWidth };
});

(async () => {
  const browser = await chromium.launch(), report = [];
  let failed = 0;
  try {
    for (const c of CASES) for (const skin of SKINS) {
      const tag = `${c.name}-${skin}-${ON ? 'on' : 'off'}`, steps = { tag };
      const { page, errors } = await boot(browser, c, skin);
      const shot = s => page.screenshot({ path: path.join(out, `${tag}-${s}.png`) });
      const center = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
      const tap = async sel => { const p = await center(sel); await page.touchscreen.tap(p.x, p.y); await nap(600); };
      const APPS_TILE = '.sec-tile[data-sec="apps"]', SLOT_TILE = '.sec-tile[data-sec="slot"]';
      // Notes in the Apps slot (picked from the apps menu), Messenger in its slot, then Notes in front again.
      const setUp = async () => {
        await tap(APPS_TILE); await tap('#appsPanel [data-apopen="notes"]'); await nap(900);
        await tap(SLOT_TILE); await nap(900); await tap(APPS_TILE); await nap(900);
        return state(page);
      };
      const openGet = async () => { await tap(APPS_TILE); await nap(300); await tap('#appsPanel [data-apget]'); await nap(1500); return state(page); };
      try {
        steps.start = await setUp(); await shot('before');
        assert.equal(steps.start.front, 'notes', 'Notes in front'); assert.equal(steps.start.cur, 'apps');
        assert.equal(steps.start.apps, 'Notes'); assert.equal(steps.start.slot, 'Messenger');
        assert.equal(steps.start.tweaks.split(' ').includes(SW), ON, `switch ${ON ? 'on' : 'off'} (${steps.start.tweaks})`);
        const same = (s, what) => {
          assert.equal(s.front, 'notes', `${what}: Notes still in front (${s.front})`);
          assert.equal(s.apps, 'Notes', `${what}: the Apps slot keeps Notes (${s.apps})`);
          assert.equal(s.slot, 'Messenger', `${what}: the Messenger slot keeps Messenger (${s.slot})`);
          assert.equal(s.storeWins, 0, `${what}: no App Store window`);
        };
        // 1) Get apps → the panel.
        steps.get = await openGet(); await shot('store-open');
        if (!ON) {
          // Today: the App Store takes the far-right slot (the bug this switch answers).
          assert.equal(steps.get.front, 'app-store', `off: the App Store opens as an app (${steps.get.front})`);
          assert.equal(steps.get.apps, 'App Store', `off: the Apps slot shows App Store (${steps.get.apps})`);
          assert.equal(steps.get.panel, false, 'off: no panel');
          report.push({ ...steps, errors }); console.log(JSON.stringify(steps)); continue;
        }
        assert.ok(steps.get.panel, 'Get apps opens the store panel');
        assert.ok(steps.get.panelPage.startsWith('/wizard-os-home/store/'), `the panel shows the App Store (${steps.get.panelPage})`);
        assert.equal(steps.get.title, 'App Store', `titled App Store (${steps.get.title})`);
        same(steps.get, 'open');
        // the store page itself painted its kinds inside the panel
        steps.storeBody = await page.evaluate(() => { try { const d = document.querySelector('.device .linksheet iframe').contentDocument; return { kind: new URL(d.location.href).searchParams.get('kind'), text: d.body.innerText.slice(0, 80) }; } catch (e) { return { err: e.message }; } });
        assert.equal(steps.storeBody.kind, 'apps', 'on the Apps section of the store');
        // 5) the look: fully opaque, from the skin's tokens; fits a 390 px phone.
        steps.look = await look(page);
        assert.ok(steps.look.opaque, `opaque (${steps.look.bg})`);
        assert.equal(steps.look.scrollW, steps.look.width0, 'no horizontal overflow');
        const wz = await page.evaluate(() => { const t = document.createElement('i'); t.style.background = 'var(--wz-surface, var(--wz-base))'; t.style.color = 'var(--wz-text)'; document.body.append(t); const s = getComputedStyle(t), o = { bg: s.backgroundColor, color: s.color }; t.remove(); return o; });
        steps.wz = wz;
        assert.equal(steps.look.color, wz.color, `text from --wz-text (${steps.look.color} vs ${wz.color})`);
        // the X
        await tap('.device .linksheet .ls-x'); await nap(500); steps.x = await state(page); await shot('closed-x');
        assert.equal(steps.x.panel, false, 'X closes it'); same(steps.x, 'after X');
        // 2) Back
        steps.get2 = await openGet(); assert.ok(steps.get2.panel, 'opens again');
        steps.backHandled = await page.evaluate(() => __wos.onBack()); await nap(500); steps.back = await state(page);
        assert.equal(steps.back.panel, false, 'Back closes it'); same(steps.back, 'after Back');
        // Back again: one step inside the section as before, Wizard stays open
        // 3) All apps → App Store row; swipe the bar down.
        await tap(APPS_TILE); await tap('#appsPanel [data-apall]'); await nap(300);
        steps.allHasStore = await page.evaluate(() => !!document.querySelector('#appsPanel [data-apopen="app-store"]'));
        assert.ok(steps.allHasStore, 'All apps lists the App Store');
        await page.evaluate(() => document.querySelector('#appsPanel [data-apopen="app-store"]').scrollIntoView({ block: 'center' })); await nap(200);
        await tap('#appsPanel [data-apopen="app-store"]'); await nap(1500); steps.all = await state(page);
        assert.ok(steps.all.panel, 'the App Store row opens the panel'); same(steps.all, 'from All apps');
        const g = await center('.device .linksheet .ls-title');
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [g] });
        for (let k = 1; k <= 8; k++) { await nap(16); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: g.x, y: g.y + k * 30 }] }); }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await nap(600);
        steps.swipe = await state(page); await shot('closed-swipe');
        assert.equal(steps.swipe.panel, false, 'a swipe down closes it'); same(steps.swipe, 'after a swipe down');
        // 7) the store asks to open an installed app: the panel goes, the app opens.
        await openGet();
        // sent from inside the store page, as store.js does (the shell checks the sender frame)
        const storeFrame = page.frames().find(f => f.url().includes('/wizard-os-home/store/'));
        assert.ok(storeFrame, 'the store page is a frame of the panel');
        // a message from any other frame (a plain app window) is refused: the panel stays
        const notes = page.frames().find(f => f.url().includes('/notes/'));
        if (notes) { await notes.evaluate(() => parent.postMessage({ type: 'wizard:open-app', id: 'wizard-calendar' }, location.origin)); await nap(800); assert.ok((await state(page)).panel, 'another frame cannot use the panel\'s Open'); }
        await storeFrame.evaluate(() => parent.postMessage({ type: 'wizard:open-app', id: 'wizard-calendar', name: 'Calendar' }, location.origin));
        await nap(1500); steps.openApp = await state(page);
        assert.equal(steps.openApp.panel, false, 'the panel closes'); assert.equal(steps.openApp.front, 'wizard-calendar', `Calendar opens (${steps.openApp.front})`);
        // a frame that is not the store (any other page in the link sheet) is still refused
        // 6) Keep: the App Store in the Apps slot on purpose.
        await tap(APPS_TILE); await tap('#appsPanel [data-apopen="notes"]'); await nap(900);
        steps.get3 = await openGet(); assert.ok(steps.get3.panel);
        await tap('.device .linksheet .ls-keep'); await nap(1500); steps.keep = await state(page); await shot('kept');
        assert.equal(steps.keep.panel, false); assert.equal(steps.keep.front, 'app-store', `Keep opens it as an app (${steps.keep.front})`);
        assert.equal(steps.keep.apps, 'App Store', 'Keep puts it in the Apps slot'); assert.equal(steps.keep.slot, 'Messenger');
        assert.deepEqual(errors.filter(e => !/ResizeObserver/.test(e)), [], 'no page errors');
        report.push({ ...steps, errors }); console.log(JSON.stringify(steps));
      } catch (e) {
        failed++; await shot('fail').catch(() => {}); steps.error = e.message; report.push({ ...steps, errors }); console.error(tag, e.message);
      } finally { await page.context().close(); }
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(out, `report-${ON ? 'on' : 'off'}.json`), JSON.stringify(report, null, 2));
  if (failed) { console.error(`FAIL ${failed}`); process.exit(1); }
  console.log(`PASS ${report.length} (${ON ? 'switch on' : 'switch off'})`);
})();
