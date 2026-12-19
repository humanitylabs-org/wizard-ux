// Resources looks like the folder menu, on for everyone (humanitylabs-org/wizard-ux#2863; Robert approved, James's
// delegation via wizardos-tracker#183; switch wizard/resources-menu-look removed 13 Dec 2026). The real
// core/usage.js + core/resources.js + core/features.js run in node:vm on the mini-dom, and the real stylesheets
// (core/resources.css, core/chat-power.css) cascade over what they drew: the sheet draws centred SVG icons on the
// back/refresh buttons (same data-res-close / data-res-refresh, same labels), each tab label sits in its own span
// with the exact words, the sheet carries rs-menu and resources.css gives it the menu's panel, borderless header
// buttons, accent tabs and unboxed usage rows with hairlines between rows only; the shared usage rows outside
// Resources (Settings › AI usage) keep their own boxed look; tabs and both refreshes still work.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { parseCss, styleOf } from './fixtures/mini-css.mjs';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SHEETS = ['web/core/chat-power.css', 'web/core/resources.css'].map(p => parseCss(read(p)));
const iso = t => new Date(t).toISOString();
const USAGE = { fetchedAt: iso(Date.now()), providers: [
  { id: 'claude', name: 'Claude', status: 'ok', fetchedAt: iso(Date.now()), limits: [{ id: 'session', label: 'Session', remainingPercent: 88, resetsAt: iso(Date.now() + 3e6) }, { id: 'weekly', label: 'Weekly · All models', remainingPercent: 9, resetsAt: iso(Date.now() + 864e5) }] },
  { id: 'chatgpt', name: 'ChatGPT', status: 'unavailable', fetchedAt: iso(Date.now()), limits: [], error: { code: 'signed_out', message: "ChatGPT isn't signed in." } }] };

function boot() {
  const doc = createDocument(), proto = Object.getPrototypeOf(doc.body);
  proto.getClientRects ||= function () { return this.isConnected ? [{}] : []; };
  proto.before ||= function (...n) { for (const x of n) this.parentNode.insertBefore(x, this); };
  proto.focus ||= function () {};
  const fetches = [], listeners = {};
  const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const ctx = { document: doc, localStorage: { getItem: () => null, setItem() {} }, queueMicrotask, AbortController, Event, console, Date, URL,
    setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: f => f(), getComputedStyle: () => ({ visibility: 'visible' }), location: { href: 'https://box.example.ts.net/wizard-os-home/' },
    fetch: async url => {
      url = String(url); fetches.push(url);
      if (url.includes('/load')) return answer(200, { cpuLoad: 10, percentUsedMemory: 40, percentUsed: 50 });
      if (url.includes('devices')) return answer(200, { devices: [] });
      if (url.includes('/ai-usage')) return answer(200, USAGE);
      return answer(404, { error: 'not_found' });
    } };
  ctx.window = ctx; ctx.addEventListener = (t, f) => (listeners[t] ||= []).push(f); ctx.dispatchEvent = () => {};
  vm.createContext(ctx);
  vm.runInContext(`document.currentScript = { src: 'https://box.example.ts.net/wizard-os-home/core/resources.js' };`, ctx);
  vm.runInContext(read('web/core/usage.js'), ctx);
  vm.runInContext(read('web/core/resources.js'), ctx);
  vm.runInContext(read('web/core/features.js'), ctx);
  doc.body.innerHTML = '<div class="device"><div data-home-resources></div></div>';
  ctx.WosFeatures.install({ openFeature() {} });
  const settle = async () => { for (let i = 0; i < 40; i++) await null; };
  return { doc, ctx, R: ctx.WosResources, F: ctx.WosFeatures, fetches, settle };
}
// Open Resources (the ?view link opens Health), then pick AI accounts the way a tap does.
async function openAi(b) {
  assert.ok(b.F.open('backup-health')); await b.settle();
  const sheet = b.doc.querySelector('.rs-sheet'); assert.ok(sheet, 'Resources opened');
  b.doc.querySelector('[data-res-tab="ai"]').click(); await b.settle();
  return sheet;
}

test('the Resources sheet draws icons and span-tab labels, carries rs-menu; tabs and refreshes work', async () => {
  const b = boot(), sheet = await openAi(b);
  assert.ok(sheet.classList.contains('rs-menu'));
  const back = sheet.querySelector('.rs-detail-head [data-res-close]'), refresh = sheet.querySelector('.rs-detail-head [data-res-refresh]');
  assert.equal(back.getAttribute('aria-label'), 'Back to Home'); assert.equal(refresh.getAttribute('aria-label'), 'Refresh resource readings');
  for (const btn of [back, refresh]) {
    const svg = btn.querySelector('svg'); assert.ok(svg, 'an SVG icon'); assert.equal(svg.getAttribute('aria-hidden'), 'true'); assert.equal(btn.textContent.trim(), '', 'no text glyph left');
  }
  assert.deepEqual(sheet.querySelectorAll('[data-res-tab]').map(t => [t.dataset.resTab, t.querySelector('span')?.textContent]), [['server', 'Devices'], ['health', 'Health'], ['ai', 'AI accounts']]);
  assert.ok(sheet.querySelector('[data-res-tab="ai"]').classList.contains('selected'));
  // A tap on a label's span still picks its tab.
  sheet.querySelector('[data-res-tab="server"] span').click(); await b.settle();
  assert.ok(sheet.querySelector('[data-res-tab="server"]').classList.contains('selected'), 'Devices picked through its label');
  sheet.querySelector('[data-res-tab="ai"]').click(); await b.settle();
  let n = b.fetches.filter(u => u.includes('/ai-usage')).length;
  refresh.querySelector('svg').click(); await b.settle();
  assert.ok(b.fetches.filter(u => u.includes('/ai-usage')).length > n, 'the header refresh (tapped on its icon) reads again');
  n = b.fetches.filter(u => u.includes('/ai-usage')).length;
  sheet.querySelector('[data-usage-refresh]').click(); await b.settle();
  assert.ok(b.fetches.filter(u => u.includes('/ai-usage')).length > n, 'the AI usage refresh reads again');
  assert.ok(/Reconnect ChatGPT/.test(sheet.textContent) && /91% used/.test(sheet.textContent) && /12% used/.test(sheet.textContent), 'values, the low window and Reconnect all stay');
  back.querySelector('svg').click(); await b.settle();
  assert.equal(b.doc.querySelector('.rs-sheet'), null, 'Back (tapped on its icon) closes');
});

test('the menu\'s panel, header, tabs and unboxed rows; Settings › AI usage rows keep their look', async () => {
  const b = boot(), sheet = await openAi(b);
  assert.equal(styleOf(sheet, SHEETS, 'border-radius'), '18px');
  assert.match(styleOf(sheet, SHEETS, 'background-image'), /linear-gradient\(var\(--wz-panel/, 'opaque panel fill from the skin');
  const back = sheet.querySelector('[data-res-close]');
  assert.equal(styleOf(back, SHEETS, 'border'), '0'); assert.equal(styleOf(back, SHEETS, 'width'), '44px'); assert.equal(styleOf(back, SHEETS, 'height'), '44px');
  assert.equal(styleOf(sheet.querySelector('.rs-detail-head h2'), SHEETS, 'text-box'), 'trim-both cap alphabetic', 'title trimmed to its ink');
  const tabs = sheet.querySelectorAll('[data-res-tab]');
  assert.equal(styleOf(tabs[0].querySelector('span'), SHEETS, 'text-box'), 'trim-both cap alphabetic');
  assert.equal(styleOf(tabs[2], SHEETS, 'color'), 'var(--rm-accent)', 'the chosen tab in the accent');
  assert.equal(styleOf(tabs[0], SHEETS, 'color'), 'var(--rm-ink-2)');
  const rows = sheet.querySelectorAll('.us-row'); assert.equal(rows.length, 2);
  for (const r of rows) { assert.equal(styleOf(r, SHEETS, 'background'), 'transparent'); assert.equal(styleOf(r, SHEETS, 'border'), '0'); assert.equal(styleOf(r, SHEETS, 'border-radius'), '0'); }
  assert.equal(styleOf(rows[0], SHEETS, 'border-top'), '', 'no line above the first row');
  assert.equal(styleOf(rows[1], SHEETS, 'border-top'), '1px solid var(--rm-rule)', 'a hairline between rows');
  assert.equal(styleOf(rows[1].querySelector('.us-bar i'), SHEETS, 'background'), 'var(--wz-danger, var(--red))', 'a low window stays marked');
  // The same rows in Settings (outside the sheet): their own boxed look, untouched.
  const host = b.doc.createElement('div'); host.className = 'st-root'; host.innerHTML = b.ctx.WosUsage.html(); b.doc.body.append(host);
  const out = host.querySelector('.us-row');
  assert.match(styleOf(out, SHEETS, 'border'), /1px solid/); assert.equal(styleOf(out, SHEETS, 'border-radius'), '14px');
});

test('under the obsidian skin, the menu look still wins over the skin\'s own .rs-sheet / .rs-detail-head rules', async () => {
  const b = boot(), sheet = await openAi(b);
  b.doc.documentElement.setAttribute('data-skin', 'obsidian');
  const withSkin = [...SHEETS, parseCss(read('web/skins/obsidian/skin.css'))];
  assert.equal(styleOf(sheet, withSkin, 'border-radius'), '18px', 'the menu\'s corners beat the skin\'s plain sheet');
  assert.match(styleOf(sheet, withSkin, 'background-image'), /linear-gradient\(var\(--wz-panel/, 'opaque panel fill beats the skin');
  assert.equal(styleOf(sheet.querySelector('.rs-detail-head'), withSkin, 'min-height'), '52px', 'header geometry (the Apps menu tighter header, wizard-ux#3153) beats the skin\'s own .rs-detail-head rule');
  const tab = sheet.querySelector('[data-res-tab="ai"]');
  assert.equal(styleOf(tab, withSkin, 'color'), 'var(--rm-accent)', 'the selected tab stays the accent pill under the skin');
});
