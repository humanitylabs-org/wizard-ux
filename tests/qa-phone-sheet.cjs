'use strict';
// The "Talk to your Wizard from your phone" sheet (core/phone-banner.js) in a real browser, in every built-in skin
// (Miguel's fresh Mac, 8 Dec 2026: the sheet was see-through, the chat's words showed through it, and its two QR codes
// confused him; 9 Dec: three collapsing steps). Synthetic owner origin; the box's Phone Setup answers `off` first
// (Tailscale not signed in), then `serving` (signed in, no phone yet); every write refused.
// Per skin: the banner shows; its sheet is an opaque panel (the computed background has no transparency, and the pixel
// at the sheet's centre-left is that panel colour, not the chat behind), above everything else (elementFromPoint at its
// centre is inside it). Step 1 open with the Sign in button; once the box says serving, step 1 is a checked line and
// step 2 (Android QR to aiwizards.com/android, iPhone coming soon) opens; "I already have it" reveals step 3 with
// exactly ONE connect QR (wizard://connect?origin=...), "Waiting for your device…", the address + Copy only under More.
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
  const box = { step: 'off' };   // what the box's Phone Setup answers; the case moves it on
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
    if (u.pathname === '/wizard/v1/setup/phone') return r.fulfill({ json: box.step === 'serving' ? { step: 'serving', wizard_url: WIZARD, this_device: 'wizard-5', phones: [] } : { step: 'off', this_device: 'wizard-5', phones: [] } });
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
  return { context, page, writes, errors, box };
}

const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return c.startsWith('color(') || c.startsWith('lab') || c.startsWith('oklab') ? 1 : 0; const p = m[1].split(/[\s,\/]+/).map(Number); return p.length < 4 ? 1 : p[3]; };
const probe = page => page.evaluate(() => {
  const sheet = document.querySelector('.pb-sheet'), scrim = document.querySelector('.pb-scrim');
  if (!sheet) return { sheet: null };
  const b = sheet.getBoundingClientRect(), cs = getComputedStyle(sheet);
  const at = document.elementFromPoint(b.left + 24, b.top + b.height / 2);
  const pc = sheet.querySelector('.pb-pc');
  const visible = e => !!e && e.getClientRects().length > 0;
  const steps = [...sheet.querySelectorAll('.pb-step')].map(li => ({ state: li.dataset.state, title: li.querySelector('.pb-step-t')?.textContent || '',
    check: /✓/.test(li.querySelector('.pb-step-n')?.textContent || ''), bodyShown: visible(li.querySelector('.pb-step-body')), canToggle: !li.querySelector('.pb-step-head').disabled,
    words: (li.querySelector('.pb-step-body')?.textContent || '').replace(/\s+/g, ' ').trim() }));
  const pbQr = sheet.querySelector('.pb-qr');
  return { sheet: { top: Math.round(b.top), left: Math.round(b.left), w: Math.round(b.width), h: Math.round(b.height) }, bg: cs.backgroundColor, color: cs.color,
    title: sheet.querySelector('#pb-title')?.textContent || '', text: sheet.textContent.replace(/\s+/g, ' ').trim(),
    scrimZ: getComputedStyle(scrim).zIndex, atCentreInside: sheet.contains(at),
    // QR codes the owner can see right now: connect codes (.pc-qr) and the Android download code (.pb-qr).
    qrsShown: [...sheet.querySelectorAll('.pc-qr, .pb-qr')].filter(visible).length,
    qr: sheet.querySelector('.pc-qr')?.dataset.qr || '', drawn: !!sheet.querySelector('.pc-qr canvas') && sheet.querySelector('.pc-qr canvas').width > 0,
    androidQr: pbQr?.dataset.qr || '', androidDrawn: !!pbQr && pbQr.querySelector('canvas').width > 0 && visible(pbQr), androidHref: sheet.querySelector('.pb-app-android a')?.href || '',
    pcIn: pc.closest('.pb-step')?.dataset.step || '', pcShown: visible(pc),
    waiting: /Waiting for your device…/.test(pc.textContent), words: pc.textContent.replace(/\s+/g, ' ').trim(),
    signin: !!sheet.querySelector('.pb-pc [data-pc="start"]') && (sheet.querySelector('.pb-pc [data-pc="start"]').textContent || ''),
    copyInMore: !!sheet.querySelector('details.pc-more .pc-copy'), copyOutside: !!sheet.querySelector('.pc > .pc-copy, .pc-pair .pc-copy'),
    steps };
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
      const { context, page, writes, errors, box } = await boot(browser, skin);
      const shot = async n => { await nap(250); await page.screenshot({ path: path.join(out, `${skin}-${n}.png`) }); };
      const step = async (name, fn) => { try { const r = await fn(); entry.steps.push({ name, ok: true, ...(r ? { r } : {}) }); } catch (e) { fail++; entry.steps.push({ name, ok: false, error: String(e.message || e).slice(0, 600) }); await shot('fail-' + name.replace(/\W+/g, '-')); console.log(JSON.stringify({ skin, name, error: String(e.message || e).slice(0, 600) })); } };
      try {
        await step('the banner shows, and opens the sheet at step 1 (Sign in to Tailscale)', async () => {
          await page.waitForFunction(() => window.WizPhoneBanner.shown, null, { timeout: 15000 });
          const bar = await page.evaluate(() => document.querySelector('.pb-banner')?.textContent || '');
          assert.match(bar, /Talk to your Wizard from your phone/);
          await page.evaluate(() => WizPhoneBanner.open());
          await page.waitForFunction(() => document.querySelector('.pb-sheet .pb-pc [data-pc="start"]'), null, { timeout: 15000 });
          await nap(300);
          const p = await probe(page);
          assert.equal(p.title, 'Talk to your Wizard from your phone');
          assert.ok(!/Get Wizard on your phone/.test(p.text), 'old words gone');
          assert.deepEqual(p.steps.map(x => x.state), ['open', 'todo', 'todo']);
          assert.deepEqual(p.steps.map(x => x.title), ['Sign in to Tailscale', 'Get the companion app', 'Pair your phone']);
          assert.deepEqual(p.steps.map(x => x.bodyShown), [true, false, false], 'only step 1 open');
          assert.match(p.steps[0].words, /This is how your phone reaches your Wizard, privately\./);
          assert.equal(p.signin, 'Sign in to Tailscale', 'the first button is the sign-in');
          assert.equal(p.pcIn, '1'); assert.equal(p.qrsShown, 0, 'no QR before the sign-in');
          await shot('step1');
          return { steps: p.steps.map(x => x.state) };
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
        await step('Tailscale signed in: step 1 ticks and collapses, step 2 opens (Android QR, iPhone coming soon)', async () => {
          box.step = 'serving';
          await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   // the component asks again now
          await page.waitForFunction(() => document.querySelector('.pb-step[data-step="1"]')?.dataset.state === 'done', null, { timeout: 20000 });
          await page.waitForFunction(() => document.querySelector('.pb-qr canvas')?.width > 0, null, { timeout: 15000 });
          await nap(300);
          const p = await probe(page);
          assert.deepEqual(p.steps.map(x => x.state), ['done', 'open', 'todo']);
          assert.deepEqual(p.steps.map(x => x.bodyShown), [false, true, false]);
          assert.ok(p.steps[0].check && p.steps[0].canToggle, 'step 1 is a checked line that can be reopened');
          assert.ok(!p.steps[2].canToggle, 'step 3 is not reachable yet');
          assert.equal(p.androidQr, 'https://aiwizards.com/android'); assert.ok(p.androidDrawn, 'Android QR drawn');
          assert.equal(p.androidHref, 'https://aiwizards.com/android');
          assert.match(p.steps[1].words, /Android\s*Available[\s\S]*aiwizards\.com\/android[\s\S]*iPhone\s*Coming soon\s*For now, open your Wizard in Safari and tap Add to Home Screen\./);
          assert.match(p.steps[1].words, /I already have it/);
          assert.equal(p.qrsShown, 1, 'one QR on screen: the Android download');
          assert.equal(p.pcIn, '3', 'phone-connect moved to Pair your phone'); assert.equal(p.pcShown, false, 'but hidden until step 2 is done');
          await shot('step2');
          // Reopen the done step 1 next to step 2, then close it again.
          await page.click('.pb-step[data-step="1"] .pb-step-head'); await nap(150);
          assert.deepEqual((await probe(page)).steps.map(x => x.bodyShown), [true, true, false], 'a done step reopens');
          await shot('step1-reopened');
          await page.click('.pb-step[data-step="1"] .pb-step-head'); await nap(150);
          assert.deepEqual((await probe(page)).steps.map(x => x.bodyShown), [false, true, false]);
          return { words: p.steps[1].words };
        });
        await step('I already have it: step 3 shows the one connect QR, waiting, address only under More', async () => {
          await page.click('.pb-step[data-step="2"] [data-pb="have-app"]');
          await page.waitForFunction(() => document.querySelector('.pb-step[data-step="3"] .pc-qr canvas')?.width > 0, null, { timeout: 15000 });
          await nap(300);
          const p = await probe(page);
          assert.deepEqual(p.steps.map(x => x.state), ['done', 'done', 'open']);
          assert.deepEqual(p.steps.map(x => x.bodyShown), [false, false, true]);
          assert.equal(p.qrsShown, 1, 'one QR code on screen');
          assert.equal(p.qr, 'wizard://connect?origin=' + encodeURIComponent(WIZARD));
          assert.ok(p.drawn, 'QR drawn');
          assert.ok(p.waiting, 'Waiting for your device…: ' + p.words);
          assert.ok(p.copyInMore && !p.copyOutside, 'address + Copy only under More');
          assert.ok(p.atCentreInside, 'still nothing over the sheet');
          await shot('step3');
          return { words: p.words };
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
