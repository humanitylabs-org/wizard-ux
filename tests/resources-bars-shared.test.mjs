// Resource readings from one group list (AI resources, Compute resources): Home on skins that draw bars and the rows of
// Settings › Resources (WosResources.bars), so a page never hand-rolls its own readings.
// The real core/usage.js + core/resources.js run in node:vm on a mini-dom with a fake fetch and manual timers, and
// the real settings.css and resources.css are cascaded on what they drew (wizard-ux issue 1674: tests run the code).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const readings = (cpu = 20) => url => url.includes('/load') ? { cpuLoad: cpu, percentUsedMemory: 40, percentUsed: 50 }
  : url.includes('ai-usage') ? { providers: [{ id: 'claude:x', provider: 'claude', name: 'Claude', status: 'ok', fetchedAt: new Date().toISOString(), limits: [{ id: 'weekly', label: 'Weekly', remainingPercent: 60 }] }] }
    : url.includes('devices') ? { devices: [] } : { available: true, checks: [] };

function boot({ cpu = 20 } = {}) {
  const doc = createDocument(), proto = Object.getPrototypeOf(doc.body);
  proto.getClientRects ||= function () { return this.isConnected ? [{}] : []; }; // on screen = attached (no layout here)
  proto.before ||= function (...n) { for (const x of n) this.parentNode.insertBefore(x, this); };
  const fetches = [], timers = [], clock = { shift: 0 };
  const FakeDate = class extends Date { static now() { return Date.now() + clock.shift; } };
  const ctx = { document: doc, localStorage: { getItem: () => null, setItem() {} }, queueMicrotask, AbortController, Event, console, Date: FakeDate,
    setTimeout: (f, ms) => (timers.push({ f, ms }), timers.length), clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null; },
    requestAnimationFrame: f => f(), getComputedStyle: () => ({ visibility: 'visible' }),
    fetch: async url => { fetches.push(url); return { ok: true, json: async () => readings(cpu)(url) }; } };
  ctx.window = ctx; ctx.addEventListener = () => {}; ctx.dispatchEvent = () => {};
  vm.createContext(ctx);
  vm.runInContext(read('web/core/usage.js'), ctx);
  vm.runInContext(read('web/core/resources.js'), ctx);
  // Settings › Resources: the host core/settings.js registers for the page.
  doc.body.innerHTML = '<div class="st-root" data-settings-root><section><div class="st-group st-res" data-st-resources></div></section></div>';
  const host = doc.querySelector('[data-st-resources]');
  const settle = async () => { for (let i = 0; i < 30; i++) await null; };
  const pending = () => timers.filter(t => t.f && t.ms === 15000);
  return { doc, ctx, R: ctx.WosResources, host, fetches, timers, settle, pending, clock };
}

test('one group list feeds every bar host; Settings hosts count as viewers so readings stay fresh', async () => {
  const b = boot();
  assert.deepEqual([...b.R.groups()], ['ai', 'hw']);
  b.R.bars(b.host);
  await b.settle();
  assert.deepEqual(b.fetches, ['/api/system/load', '/api/system/devices', '/api/system/health', '/wizard-os-home/store-install/_backup-health', '/wizard/ai-usage'], 'a Settings host alone (no Home) reads');
  const groups = b.host.querySelectorAll('[data-rs-group]');
  assert.deepEqual(groups.map(g => g.dataset.rsGroup), ['ai', 'hw']);
  assert.deepEqual(groups.map(g => g.querySelector('.rs-gh b').textContent), ['AI resources', 'Compute resources']);
  assert.deepEqual(b.host.querySelectorAll('.rs-lr .rs-ll').map(x => x.textContent), ['Claude', 'Memory', 'Storage', 'CPU']);
  // A second host draws the same rows; a detached host is dropped and no longer counts as a viewer.
  const other = b.doc.createElement('div'); other.setAttribute('data-st-resources', ''); b.doc.body.appendChild(other); b.R.bars(other);
  assert.equal(other.innerHTML, b.host.innerHTML);
  b.host.closest('.st-root').remove(); other.remove();
  const before = b.fetches.length;
  b.R.sync(); await b.settle();
  assert.equal(b.fetches.length, before, 'no viewer: no reads');
  assert.equal(b.R.state.timer, false, 'and no polling');
});

test('Settings styles the rows in the skin\'s own tokens (stock skins included), scoped to the Resources page', async () => {
  const css = read('web/core/settings.css') + read('web/core/resources.css');
  const b = boot({ cpu: 97 });
  b.R.bars(b.host); await b.settle();
  assert.equal(cascade(b.host.querySelector('.rs-left'), css).background?.value, 'none', 'Settings draws the rows flat on its own page');
  const crit = b.host.querySelector('[data-k="hw:cpu"] .rs-lm');
  assert.equal(crit.dataset.s, 'no', 'CPU 97% used is critical');
  assert.match(cascade(crit.querySelector('.mh-g-cells i'), css).background?.value, /--wz-text/, 'empty cells are the skin text token');
});

test('a Settings host keeps the readings polling (not only Home), and the detail sheet returns focus to the row that opened it', async () => {
  const b = boot();
  b.R.bars(b.host); await b.settle();
  assert.equal(b.pending().length, 1, 'the next read is scheduled while Settings shows the bars');
  const n = b.fetches.length;
  b.clock.shift = 16000; const t = b.pending()[0], fire = t.f; t.f = null; fire(); await b.settle();
  assert.ok(b.fetches.length > n, 'and it reads again');
  assert.equal(b.pending().length, 1, 'and keeps polling');
  // Tap the CPU row: the sheet opens; closing returns focus to that very row.
  const bar = b.host.querySelector('[data-k="hw:cpu"]');
  bar.click(); await b.settle();
  assert.equal(b.R.state.panel, true);
  assert.notEqual(b.doc.activeElement, bar);
  assert.equal(b.R.back(), true); await b.settle();
  assert.equal(b.R.state.panel, false);
  assert.equal(b.doc.querySelector('[data-k="hw:cpu"]'), b.doc.activeElement, 'focus is back on the bar that opened the sheet');
});

test('Settings hands a provider sign-in to its app after dismissing the modal', async () => {
  const b = boot(), order = [];
  const root = b.host.closest('.st-root');
  const modal = b.doc.createElement('section'); modal.id = 'dsettings';
  const close = b.doc.createElement('button'); close.className = 'st-close';
  close.addEventListener('click', () => order.push('close'));
  modal.append(close, root); b.doc.body.append(modal);
  b.ctx.WizOpenApp = (id, path) => { order.push(['open', id, path]); return true; };
  b.R.bars(b.host); await b.settle();
  b.R.state.ai.providers[0].status = 'unavailable';
  b.R.bars(b.host);
  const signIn = b.host.querySelector('[data-res-signin="wizard-claude"]');
  assert.ok(signIn, 'Claude is offered as a sign-in action');
  signIn.click();
  assert.deepEqual(order, ['close', ['open', 'wizard-claude', '/wizard-claude/?reconnect=1']]);
});
