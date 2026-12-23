'use strict';
// Desktop Chats Stop matches the phone's Stop (wizard-ux issue 3214, the filer's direction change: "match the existing
// mobile Stop button instead") in a real browser: a running chat on the phone (412) and on the AI apps desktop, wide
// (1440), the chat beside an app (split) and narrow (900), a dark (Nebula) and a light (Sepia) skin.
// Expect on desktop: the 40 px Stop keeps its spot and name and looks like the phone's (the shared core/chats.css look:
// a solid red rounded square in a softly red-tinted circle with a red outline); hover and keyboard focus stay visible;
// a draft keeps Send working next to Stop; a click and Enter both send the stop request. The phone's own Stop is the
// reference and keeps its look.
// Synthetic transport only (no box is reached). QA_EXPECT=broken (with QA_WEB=<main>/web) records main's look.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_OUT=dir] [QA_CASES='[[1440,"full"]]'] node tests/qa-desktop-stop-square.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://desktop-stop-square.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-desktop-stop-square');
const broken = process.env.QA_EXPECT === 'broken', tag = broken ? 'before' : 'after';
const SKINS = (process.env.QA_SKINS || 'nebula,sepia').split(','), PHONE_LOOK = { nebula: { bg: 'rgba(255, 107, 134, 0.18)', fill: 'rgb(255, 107, 134)' } };
fs.mkdirSync(out, { recursive: true });
const now = Date.now(), iso = t => new Date(t).toISOString(), nap = ms => new Promise(r => setTimeout(r, ms));
const apps = [{ id: 'wizard-calendar', name: 'Calendar', type: 'service', url: '/fixture-app/wizard-calendar', colors: ['#4ccca3', '#62baf0'] }];

// What the visible Stop looks like, read from the page.
const look = () => {
  const vis = e => e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const b = [...document.querySelectorAll('.ch-compose [data-chstop]')].find(vis);
  if (!b) return null;
  const r = b.getBoundingClientRect(), cs = getComputedStyle(b), ink = getComputedStyle(b.closest('.ch-compose')).getPropertyValue('--aad-ink');
  const probe = document.createElement('i'); probe.style.color = ink || 'currentColor'; b.parentNode.appendChild(probe);
  const inkRgb = getComputedStyle(probe).color; probe.remove();
  const shapes = [];
  for (const pseudo of ['::before', '::after']) {
    const p = getComputedStyle(b, pseudo);
    if (p.content === 'none' || p.display === 'none') continue;
    const bg = p.backgroundColor, bc = p.borderTopWidth;
    if (bg === 'rgba(0, 0, 0, 0)' && (parseFloat(bc) || 0) === 0 && p.boxShadow === 'none') continue;
    shapes.push({ pseudo, w: parseFloat(p.width), h: parseFloat(p.height), radius: p.borderTopLeftRadius, bg, inset: p.inset });
  }
  const svg = b.querySelector('svg'), sr = svg?.getBoundingClientRect(), rect = svg?.querySelector('rect');
  const svgShown = !!svg && getComputedStyle(svg).display !== 'none' && sr.width > 0;
  const rr = svgShown && rect ? rect.getBoundingClientRect() : null;
  const send = b.parentNode.querySelector('.ch-send');
  return {
    w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top), name: b.getAttribute('aria-label'),
    bg: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor, shadow: cs.boxShadow, outline: cs.outlineStyle + ' ' + cs.outlineWidth,
    radius: cs.borderTopLeftRadius, color: cs.color, inkRgb, shapes,
    svg: svgShown ? { w: Math.round(rr.width * 10) / 10, h: Math.round(rr.height * 10) / 10, fill: getComputedStyle(rect).fill, stroke: getComputedStyle(rect).stroke, strokeW: getComputedStyle(rect).strokeWidth } : null,
    send: !!send && vis(send) && getComputedStyle(send).display !== 'none', focused: document.activeElement === b,
  };
};

async function desk(browser, skin, width, layout, report) {
  const phone = layout === 'phone';
  const row = { id: 'qa-run', title: 'Synthetic running chat', runtime: 'direct', status: 'running', wizard_status: 'running',
    wizard_run_id: 'run_live', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 1, messageCount: 1, preview: 'Working…' };
  let stops = 0;
  const dc = await browser.newContext({ viewport: { width, height: phone ? 892 : width >= 1100 ? 900 : 800 }, serviceWorkers: 'block', ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}) });
  await dc.routeWebSocket('**/*', w => w.close());
  await dc.addInitScript(({ skin, phone }) => {
    if (window !== top) return;
    const shell = phone ? 'phone' : 'desktop';
    for (const [k, v] of Object.entries({ 'wos.shell': shell, 'wux.shell': shell, 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.tour.done': '1', 'wos.welcome.v1': 'done', 'wos.voiceTipSeen': 'true', 'wos.skin': skin })) localStorage.setItem(k, v);
  }, { skin, phone });
  await dc.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, method = q.method();
    if (u.origin !== origin) return r.abort();
    if (method === 'POST' && /\/runs\/run_live\/stop$/.test(p)) { stops++; return r.fulfill({ json: { run_id: 'run_live', status: 'stopping' } }); }
    if (p === '/wizard/hermes/v1/runs/run_live') return r.fulfill({ json: { run_id: 'run_live', session_id: 'qa-run', status: 'running' } });
    if (!['GET', 'HEAD'].includes(method)) return r.fulfill({ json: { ok: true } });
    if (p === prefix + 'installed-apps.json') return r.fulfill({ json: { apps: [] } });
    if (p.startsWith('/fixture-app/')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Synthetic app</title><body style="margin:0;background:#14141b;color:white;font:16px system-ui"><main style="padding:12px">Synthetic calendar · no owner data</main></body>' });
    if (p.startsWith(prefix)) {
      const abs = path.resolve(web, decodeURIComponent(p.slice(prefix.length) || 'index.html'));
      if (!abs.startsWith(path.resolve(web) + path.sep)) return r.abort();
      return fs.existsSync(abs) && fs.statSync(abs).isFile() ? r.fulfill({ path: abs }) : r.fulfill({ status: 404, body: 'none' });
    }
    if (p === '/wizard/v1/bootstrap') return r.fulfill({ json: { bootstrap: 1, settings: { agent: { name: 'Stop square' } }, capabilities: {}, endpoints: { apps: '/wizard/v1/apps' } } });
    if (p === '/wizard/v1/apps') return r.fulfill({ json: { apps } });
    if (p === '/wizard/v1/pages/wizard-look/look.json') return r.fulfill({ status: 404, json: { error: 'not_here' } });
    if (p === '/wizard/v1/ui-preferences') return r.fulfill({ json: { migrations: { 'launcher-seed-v1': true } } });
    if (p === '/wizard/hermes/api/sessions') return r.fulfill({ json: { data: [row], has_more: false } });
    const m = /^\/wizard\/hermes\/api\/sessions\/([^/]+)(\/messages)?$/.exec(p);
    if (m) return r.fulfill({ json: m[2] ? { messages: [{ role: 'user', content: 'Write a long synthetic report', timestamp: now / 1000 - 60 }] } : { session: row } });
    return r.fulfill({ json: ownerRead(p) });
  });
  const dp = await dc.newPage();
  await dp.goto(origin + prefix + (phone ? 'index.html' : 'desktop.html'));
  await dp.waitForFunction(() => window.WizLive?.session?.('qa-run')?.runId === 'run_live', null, { timeout: 20000 });
  if (phone) {
    await dp.addStyleTag({ content: '#wosWelcome{display:none!important}' });
    await dp.evaluate(() => __wos.openApp(WizCore.apps('mobile').APPS.find(app => app.id === 'wizard')));
    await dp.waitForFunction(() => Object.values(__wos.wins).some(win => win.app === 'chats'));
    await dp.evaluate(() => { const w = Object.values(__wos.wins).find(x => x.app === 'chats'); __wos.chats.openChat(w.id, 'qa-run'); });
  } else await dp.evaluate(() => window.__wux.openThread('qa-run'));
  const stop = dp.locator('.ch-compose [data-chstop]').filter({ visible: true }).first();
  await stop.waitFor({ timeout: 15000 });
  if (layout === 'split') {
    // an app beside the chat (the wide window's split): the chat keeps its composer next to the app
    await dp.evaluate(() => window.WosAppRail.openSplit('wizard-calendar'));
    await dp.waitForFunction(() => ['left', 'right'].includes(document.documentElement.dataset.appRailChats) && [...document.querySelectorAll('iframe')].some(f => f.src.includes('wizard-calendar') && f.getBoundingClientRect().width > 100), null, { timeout: 10000 });
    await nap(800);
    await dp.evaluate(() => window.__wux.openThread('qa-run')); await nap(600);
  }
  if (process.env.QA_DEBUG) { await dp.screenshot({ path: path.join(out, `${skin}-${width}-${layout}-full-${tag}.png`) }); console.log(await dp.evaluate(() => JSON.stringify({ panes: window.WizCore.panes.get(), stops: [...document.querySelectorAll('[data-chstop]')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), b.closest('[data-ws]')?.dataset.ws, b.closest('[data-ws]')?.hidden]; }) }))); }
  await dp.evaluate(() => document.querySelector('#wosWelcome, .wos-welcome')?.remove?.());
  await dp.mouse.move(2, 2); await nap(500);
  const id = `${skin}-${width}-${layout}`, c = { id, split: layout === 'split' ? await dp.evaluate(() => !!document.documentElement.dataset.appRailChats) : undefined };
  c.rest = await dp.evaluate(look);
  const box = await stop.boundingBox();
  await dp.screenshot({ path: path.join(out, `${id}-rest-${tag}.png`), clip: { x: Math.max(0, box.x - 260), y: Math.max(0, box.y - 50), width: 360, height: 140 } });
  await stop.hover(); await nap(300);
  c.hover = await dp.evaluate(look);
  await dp.mouse.move(2, 2); await nap(200);
  await dp.locator('.ch-compose textarea').filter({ visible: true }).first().fill('Synthetic draft');
  await nap(300);
  c.draft = await dp.evaluate(look);
  await dp.screenshot({ path: path.join(out, `${id}-draft-${tag}.png`), clip: { x: Math.max(0, box.x - 260), y: Math.max(0, box.y - 50), width: 360, height: 140 } });
  // keyboard: Tab from the draft to Stop, focus cue, Enter stops
  await dp.locator('.ch-compose textarea').filter({ visible: true }).first().focus();
  for (let i = 0; i < 6 && !(await dp.evaluate(() => document.activeElement?.matches?.('[data-chstop]'))); i++) await dp.keyboard.press('Tab');
  await nap(200);
  c.focus = await dp.evaluate(look);
  c.focusRing = await stop.evaluate(b => { const cs = getComputedStyle(b); return { outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, shadow: cs.boxShadow, visible: b.matches(':focus-visible') }; });
  await dp.screenshot({ path: path.join(out, `${id}-focus-${tag}.png`), clip: { x: Math.max(0, box.x - 260), y: Math.max(0, box.y - 50), width: 360, height: 140 } });
  // the narrow window stops with a click, the others with Enter on the focused Stop
  c.activation = width < 1100 ? 'click' : 'Enter';
  if (c.activation === 'click') await stop.click(); else if (c.focus?.focused) await dp.keyboard.press('Enter');
  await nap(600);
  c.stopsSent = stops;
  report.cases.push(c);
  console.log(JSON.stringify({ id, rest: c.rest && { w: c.rest.w, h: c.rest.h, shapes: c.rest.shapes, svg: c.rest.svg, bg: c.rest.bg, border: c.rest.border, color: c.rest.color, ink: c.rest.inkRgb }, hoverShapes: c.hover?.shapes?.length, draftSend: c.draft?.send, focus: c.focusRing, stopsSent: c.stopsSent, by: c.activation, split: c.split }));
  await dc.close();
}

(async () => {
  const browser = await chromium.launch(), report = { cases: [] };
  try {
    for (const skin of SKINS) for (const [w, layout] of (process.env.QA_CASES ? JSON.parse(process.env.QA_CASES) : [[412, 'phone'], [1440, 'full'], [1440, 'split'], [900, 'full']])) await desk(browser, skin, w, layout, report);
    fs.writeFileSync(path.join(out, `report-${tag}.json`), JSON.stringify(report, null, 2));
    for (const c of report.cases) {
      const r = c.rest, skin = c.id.split('-')[0], ph = report.cases.find(x => x.id === `${skin}-412-phone`)?.rest;
      assert.ok(r, `${c.id}: Stop shows while the chat runs`);
      assert.match(r.name || '', /^Stop /, `${c.id}: accessible name kept`);
      if (c.split !== undefined) assert.ok(c.split, `${c.id}: the chat sits next to an app`);
      assert.ok(c.draft.send, `${c.id}: a draft keeps Send next to Stop`);
      assert.ok(c.stopsSent >= 1, `${c.id}: ${c.activation} on Stop sends the stop`);
      if (c.id.endsWith('phone')) {
        // the phone is the reference and keeps the shared look (the red square in the tinted, outlined circle)
        assert.match(r.border, /^1px solid/, `${c.id}: phone keeps its red outline`);
        assert.match(r.bg, /^rgba\(255, 107, 134, 0\.18\)$/, `${c.id}: phone keeps its tinted circle`);
        assert.equal(r.svg?.stroke, 'none', `${c.id}: phone square is solid`);
        if (PHONE_LOOK[skin]) assert.equal(r.svg.fill, PHONE_LOOK[skin].fill, `${c.id}: phone square is the skin's red`);
        continue;
      }
      assert.equal(r.w, 40, `${c.id}: 40 px target`); assert.equal(r.h, 40, `${c.id}: 40 px target`);
      if (broken) continue;
      assert.ok(ph, `${c.id}: phone reference recorded`);
      assert.equal(r.bg, ph.bg, `${c.id}: the phone's tinted circle (${r.bg} vs ${ph.bg})`);
      assert.equal(r.border, ph.border, `${c.id}: the phone's outline`);
      assert.equal(r.radius, '50%', `${c.id}: round`);
      assert.deepEqual(r.svg && { w: r.svg.w, fill: r.svg.fill, stroke: r.svg.stroke }, { w: ph.svg.w, fill: ph.svg.fill, stroke: ph.svg.stroke }, `${c.id}: the phone's solid red square`);
      assert.ok(c.hover.shapes.length >= 1, `${c.id}: hover still shows (the soft disc)`);
      assert.ok(c.focus?.focused && c.focusRing.visible && /^solid 2px/.test(c.focusRing.outline), `${c.id}: keyboard focus shows a 2 px ring (${JSON.stringify(c.focusRing)})`);
    }
    console.log(broken ? 'baseline recorded on main' : 'ok: desktop Stop looks like the phone Stop in every case');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
