'use strict';
// The "Get Wizard on your phone" sheet (core/phone-banner.js) in a real browser, in every built-in skin (Miguel's fresh
// Mac, 8 Dec 2026: the sheet was see-through, the chat's words showed through it, and its two QR codes confused him).
// Synthetic owner origin; the box's Phone Setup answers `serving` (Tailscale is on, no phone yet); every write refused.
// Per skin: the banner shows; its sheet is an opaque panel (the computed background has no transparency, and the pixel
// at the sheet's centre-left is that panel colour, not the chat behind); exactly ONE QR code, the connect code
// (wizard://connect?origin=...), with "Waiting for your device…"; the address + Copy only under More; one small line
// with aiwizards.com/android; the sheet above everything else (elementFromPoint at its centre is inside it).
// Shots and report.json go to QA_OUT. Run: QA_PLAYWRIGHT=<playwright-core dir> node tests/qa-phone-sheet.cjs
const { chromium } = require('../tools/qa-playwright.cjs');
const { ownerRead } = require('../tools/qa-desktop-frame-fixture.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '..'), prefix = '/wizard-os-home/', origin = 'https://phone-sheet.test';
const web = process.env.QA_WEB || path.join(repo, 'web'), out = process.env.QA_OUT || path.join(repo, 'phone-sheet-evidence');
const SKINS = (process.env.QA_SKINS || 'nebula,grove,tide,ember,signal,novairecito,sepia,obsidian,obsidian-light,landscapes,landscapes-light').split(',');
const WIZARD = 'https://wizard.example-tailnet.ts.net:8796'; // synthetic, like TailscaleGuideTest; never an owner's tailnet
fs.mkdirSync(out, { recursive: true });
const report = { web, cases: [] };
const nap = ms => new Promise(r => setTimeout(r, ms));

async function boot(browser, skin) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 760 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const writes = [], errors = [];
  await context.routeWebSocket('**/*', ws => ws.close());
  await context.addInitScript(({ skin }) => {
    if (window !== top) return;
    for (const [k, v] of Object.entries({ 'wos.shell': 'desktop', 'wux.shell': 'desktop', 'wos.coached': 'true', 'wos.tour.v1': 'true', 'wos.welcome.v1': 'done', 'wos.skin': skin })) localStorage.setItem(k, v);
  }, { skin });
  await context.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url());
    if (u.origin !== origin) return r.abort();
    if (u.pathname.includes('/v1/runs')) return r.abort();
    if (!['GET', 'HEAD'].includes(q.method())) { writes.push(q.method() + ' ' + u.pathname); return r.fulfill({ status: 403, json: { error: 'QA refuses all writes' } }); }
    if (u.pathname === '/wizard/v1/setup/phone') return r.fulfill({ json: { step: 'serving', wizard_url: WIZARD, this_device: 'wizard-5', phones: [] } });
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
  await page.waitForFunction(() => window.__wux && window.WizPhoneBanner && !WosWelcome.active, null, { timeout: 45000 });
  // Chat words behind the sheet, as on Miguel's Mac: a long paragraph where the sheet will sit.
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'qa-behind'; d.textContent = ('The chat behind the sheet showed through it. ').repeat(60); d.style.cssText = 'position:fixed;inset:60px 120px;z-index:900;color:#fff;background:#f0f;font:20px/1.3 sans-serif;padding:20px;overflow:hidden'; document.body.appendChild(d); });
  return { context, page, writes, errors };
}

const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return c.startsWith('color(') || c.startsWith('lab') || c.startsWith('oklab') ? 1 : 0; const p = m[1].split(/[\s,\/]+/).map(Number); return p.length < 4 ? 1 : p[3]; };
const probe = page => page.evaluate(() => {
  const sheet = document.querySelector('.pb-sheet'), scrim = document.querySelector('.pb-scrim');
  if (!sheet) return { sheet: null };
  const b = sheet.getBoundingClientRect(), cs = getComputedStyle(sheet);
  const at = document.elementFromPoint(b.left + 24, b.top + b.height / 2);
  const pc = sheet.querySelector('.pb-pc');
  return { sheet: { top: Math.round(b.top), left: Math.round(b.left), w: Math.round(b.width), h: Math.round(b.height) }, bg: cs.backgroundColor, color: cs.color,
    scrimZ: getComputedStyle(scrim).zIndex, atCentreInside: sheet.contains(at), qrs: sheet.querySelectorAll('.pc-qr, .pb-qr').length,
    qr: sheet.querySelector('.pc-qr')?.dataset.qr || '', drawn: !!sheet.querySelector('.pc-qr canvas') && sheet.querySelector('.pc-qr canvas').width > 0,
    waiting: /Waiting for your device…/.test(pc.textContent), words: pc.textContent.replace(/\s+/g, ' ').trim(),
    copyInMore: !!sheet.querySelector('details.pc-more .pc-copy'), copyOutside: !!sheet.querySelector('.pc > .pc-copy, .pc-pair .pc-copy'),
    getLine: sheet.querySelector('.pb-get')?.textContent || '', getHref: sheet.querySelector('.pb-get a')?.href || '', steps: sheet.querySelectorAll('.pb-step').length };
});
// The pixel the sheet paints over the magenta "chat": with a solid panel it is never magenta-ish.
async function pixel(page, x, y) {
  const buf = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
  const { decodePNG } = require('../tools/qa-panel-opacity.cjs'); const d = decodePNG(buf); return [d.data[0], d.data[1], d.data[2]];
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM || undefined });
  let fail = 0;
  try {
    for (const skin of SKINS) {
      const entry = { skin, steps: [] }; report.cases.push(entry);
      const { context, page, writes, errors } = await boot(browser, skin);
      const shot = async n => { await nap(250); await page.screenshot({ path: path.join(out, `${skin}-${n}.png`) }); };
      const step = async (name, fn) => { try { const r = await fn(); entry.steps.push({ name, ok: true, ...(r ? { r } : {}) }); } catch (e) { fail++; entry.steps.push({ name, ok: false, error: String(e.message || e).slice(0, 600) }); await shot('fail-' + name.replace(/\W+/g, '-')); console.log(JSON.stringify({ skin, name, error: String(e.message || e).slice(0, 600) })); } };
      try {
        await step('the banner shows, and opens the sheet', async () => {
          await page.waitForFunction(() => window.WizPhoneBanner.shown, null, { timeout: 15000 });
          await page.evaluate(() => WizPhoneBanner.open());
          await page.waitForFunction(() => document.querySelector('.pb-sheet .pc-qr canvas')?.width > 0, null, { timeout: 15000 });
          await nap(300);
        });
        await step('an opaque panel above everything', async () => {
          const p = await probe(page);
          assert.ok(p.sheet, 'sheet open');
          assert.equal(alpha(p.bg), 1, 'solid background: ' + p.bg);
          assert.equal(p.scrimZ, '1000');
          assert.ok(p.atCentreInside, 'nothing over the sheet');
          const px = await pixel(page, p.sheet.left + 12, p.sheet.top + p.sheet.h / 2);
          assert.ok(!(px[0] > 200 && px[1] < 80 && px[2] > 200), 'the magenta chat behind does not show through: ' + px);
          return { bg: p.bg, px };
        });
        await step('one QR: the connect code, waiting, address only under More, one get-the-app line', async () => {
          const p = await probe(page);
          assert.equal(p.qrs, 1, 'one QR code');
          assert.equal(p.qr, 'wizard://connect?origin=' + encodeURIComponent(WIZARD));
          assert.ok(p.drawn, 'QR drawn');
          assert.ok(p.waiting, 'Waiting for your device…: ' + p.words);
          assert.equal(p.steps, 0, 'no numbered steps');
          assert.ok(p.copyInMore && !p.copyOutside, 'address + Copy only under More');
          assert.match(p.getLine, /Don’t have the app yet\? Get it at aiwizards\.com\/android/);
          assert.equal(p.getHref, 'https://aiwizards.com/android');
          await shot('sheet');
          return { words: p.words, getLine: p.getLine };
        });
        await step('no phone writes, no page errors', async () => { assert.deepEqual(writes.filter(w => /phone|device/.test(w)), []); assert.deepEqual(errors.filter(e => !/ResizeObserver/.test(e)), []); });
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  report.fail = fail;
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ out, fail, skins: report.cases.map(c => c.skin + ':' + c.steps.filter(s => !s.ok).length) }));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
