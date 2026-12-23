'use strict';
// Desktop Chats Stop as a solid rounded square (wizard-ux issue 3214) in a real browser: AI apps desktop, a running
// chat, wide (1440) and narrow (900) windows plus the chat + app split, a dark (Nebula) and a light (Sepia) skin.
// Expect: the 40 px Stop target keeps its spot and name and shows one filled ~17 px square (~4 px corners) in the skin's
// text colour, with no circle, outline or tile at rest; hover and keyboard focus stay visible; a draft keeps Send
// working next to Stop; a click and Enter both send the stop request; phone Chats keeps its own look.
// Synthetic transport only (no box is reached). QA_EXPECT=broken (with QA_WEB=<main>/web) asserts the old look.
// QA_PLAYWRIGHT=<dir>/node_modules/playwright-core [QA_OUT=dir] node tests/qa-desktop-stop-square.cjs
const assert = require('node:assert/strict');
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const repo = path.resolve(__dirname, '..'), origin = 'https://desktop-stop-square.test', prefix = '/wizard-os-home/';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(os.tmpdir(), 'qa-desktop-stop-square');
const broken = process.env.QA_EXPECT === 'broken', tag = broken ? 'before' : 'after';
const SKINS = (process.env.QA_SKINS || 'nebula,sepia').split(',');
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
    bg: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderTopStyle, shadow: cs.boxShadow, outline: cs.outlineStyle + ' ' + cs.outlineWidth,
    radius: cs.borderTopLeftRadius, color: cs.color, inkRgb, shapes,
    svg: svgShown ? { w: Math.round(rr.width * 10) / 10, h: Math.round(rr.height * 10) / 10, fill: getComputedStyle(rect).fill, stroke: getComputedStyle(rect).stroke, strokeW: getComputedStyle(rect).strokeWidth } : null,
    send: !!send && vis(send) && getComputedStyle(send).display !== 'none', focused: document.activeElement === b,
  };
};

async function desk(browser, skin, width, layout, report) {
  const row = { id: 'qa-run', title: 'Synthetic running chat', runtime: 'direct', status: 'running', wizard_status: 'running',
    wizard_run_id: 'run_live', updated_at: iso(now - 6e4), updatedAt: iso(now - 6e4), last_active: (now - 6e4) / 1000, message_count: 1, messageCount: 1, preview: 'Working…' };
  let stops = 0;
  const dc = await browser.newContext({ viewport: { width, height: width >= 1100 ? 900 : 800 }, serviceWorkers: 'block' });
  await dc.routeWebSocket('**/*', w => w.close());
  await dc.addInitScript(skin => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.desktop-view.v1': 'ai-apps', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) localStorage.setItem(k, v);
  }, skin);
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
  await dp.goto(origin + prefix + 'desktop.html');
  await dp.waitForFunction(() => window.WizLive?.session?.('qa-run')?.runId === 'run_live', null, { timeout: 20000 });
  await dp.evaluate(() => window.__wux.openThread('qa-run'));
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
  await dp.locator('.win .dchats .pane-main .ch-compose textarea').filter({ visible: true }).first().fill('Synthetic draft');
  await nap(300);
  c.draft = await dp.evaluate(look);
  await dp.screenshot({ path: path.join(out, `${id}-draft-${tag}.png`), clip: { x: Math.max(0, box.x - 260), y: Math.max(0, box.y - 50), width: 360, height: 140 } });
  // keyboard: Tab from the draft to Stop, focus cue, Enter stops
  await dp.locator('.win .dchats .pane-main .ch-compose textarea').filter({ visible: true }).first().focus();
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

async function phone(browser, report) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  await pg.route('**/*', r => r.abort());
  // phone Chats paints the same .ch-stop markup; read the phone rule's computed look on a stand-alone copy of the shell CSS
  const css = ['core/chats.css', 'layouts/ai-apps/layout.css', 'layouts/ai-apps/desktop.css'].map(f => fs.readFileSync(path.join(web, f), 'utf8')).join('\n');
  await pg.setContent(`<!doctype html><html data-shell="phone" data-layout="ai-apps"><style>${css.replace(/<\/style/gi, '')}</style><body><div class="win app-chats"><form class="ch-compose"><div class="ch-row2"><button type="button" class="ch-stop" data-chstop aria-label="Stop"><svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg></button></div></form></div></body></html>`);
  report.phone = await pg.evaluate(() => { const b = document.querySelector('.ch-stop'), cs = getComputedStyle(b), rect = b.querySelector('rect'), s = getComputedStyle(b.querySelector('svg')); return { bg: cs.backgroundColor, border: cs.borderTopWidth, fill: getComputedStyle(rect).fill, svg: s.width + 'x' + s.height + ' ' + s.display, before: getComputedStyle(b, '::before').content }; });
  console.log('phone', JSON.stringify(report.phone));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch(), report = { cases: [] };
  try {
    for (const skin of SKINS) for (const [w, layout] of [[1440, 'full'], [1440, 'split'], [900, 'full']]) await desk(browser, skin, w, layout, report);
    await phone(browser, report);
    fs.writeFileSync(path.join(out, `report-${tag}.json`), JSON.stringify(report, null, 2));
    for (const c of report.cases) {
      const r = c.rest;
      assert.ok(r, `${c.id}: Stop shows while the chat runs`);
      assert.equal(r.w, 40, `${c.id}: 40 px target`); assert.equal(r.h, 40, `${c.id}: 40 px target`);
      assert.match(r.name || '', /^Stop /, `${c.id}: accessible name kept`);
      if (c.split !== undefined) assert.ok(c.split, `${c.id}: the chat sits next to an app`);
      if (broken) continue;
      assert.equal(r.svg, null, `${c.id}: the old svg glyph is not drawn`);
      assert.equal(r.shapes.length, 1, `${c.id}: one shape at rest, no circle or tile (${JSON.stringify(r.shapes)})`);
      const s = r.shapes[0];
      assert.ok(Math.abs(s.w - 17) <= 1 && Math.abs(s.h - 17) <= 1, `${c.id}: ~17 px square (${s.w}x${s.h})`);
      assert.ok(Math.abs(parseFloat(s.radius) - 4) <= 1, `${c.id}: ~4 px corners (${s.radius})`);
      assert.equal(s.bg, r.inkRgb, `${c.id}: filled in the skin's text colour`);
      assert.equal(r.bg, 'rgba(0, 0, 0, 0)', `${c.id}: no tile`); assert.match(r.border, /^0px/, `${c.id}: no outline`);
      assert.equal(c.hover.shapes.length, 2, `${c.id}: hover still shows (the soft disc behind the square)`);
      assert.ok(c.draft.send, `${c.id}: a draft keeps Send next to Stop`);
      assert.ok(c.focus?.focused && c.focusRing.visible && !/^none/.test(c.focusRing.outline), `${c.id}: keyboard focus shows a ring (${JSON.stringify(c.focusRing)})`);
      assert.ok(c.stopsSent >= 1, `${c.id}: ${c.activation} on Stop sends the stop`);
    }
    if (!broken) {
      assert.notEqual(report.phone.before, '""', 'phone Stop keeps its own glyph (no desktop square)');
      assert.match(report.phone.svg, /block|inline/, 'phone Stop keeps its svg');
    }
    console.log(broken ? 'baseline recorded on main' : 'ok: desktop Stop is a solid rounded square in every case');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
