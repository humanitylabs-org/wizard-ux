// Settings › Resources as capacity left (wizard-ux issue 3318, switch wizard/resources-left): the real core/usage.js and
// core/resources.js on a mini-dom with a fake box. Off, the page is the bars it was; on, every row says what is left and
// its ten cells drain, like the main interface's fuel meter (layouts/ai-apps/parts.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { fuelEl } from '../web/layouts/ai-apps/parts.js';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const at = () => new Date().toISOString();
const claude = (left, more = {}) => ({ id: 'claude:x', provider: 'claude', name: 'Claude', status: 'ok', fetchedAt: at(), limits: [{ id: 'weekly', label: 'Weekly', remainingPercent: left }], ...more });
const thisBox = (more = {}) => ({ id: 'this', kind: 'this', group: 'agent', name: 'Box', status: 'online', cpus: 4, memoryTotalGB: 16, disks: [], ...more });
function boot({ on = true } = {}) {
  const doc = createDocument(), proto = Object.getPrototypeOf(doc.body);
  proto.getClientRects ||= function () { return this.isConnected ? [{}] : []; };
  if (on) doc.documentElement.dataset.tweaks = 'wizard/resources-left';
  const box = { load: { cpuLoad: 12, percentUsedMemory: 50, percentUsed: 90, memoryTotal: 16, diskSize: 200, diskUsed: 180 }, ai: [claude(64)], devices: [thisBox()] };
  const ctx = { document: doc, localStorage: { getItem: () => null, setItem() {} }, queueMicrotask, AbortController, Event, console, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: f => f(), getComputedStyle: () => ({ visibility: 'visible' }),
    fetch: async url => ({ ok: true, json: async () => url.includes('/load') ? box.load : url.includes('ai-usage') ? { providers: box.ai } : url.includes('devices') ? { devices: box.devices } : { available: true, checks: [] } }) };
  ctx.window = ctx; ctx.addEventListener = () => {}; ctx.dispatchEvent = () => {};
  vm.createContext(ctx); vm.runInContext(read('web/core/usage.js'), ctx); vm.runInContext(read('web/core/resources.js'), ctx);
  doc.body.innerHTML = '<div class="st-root" data-settings-root><div class="st-group st-res" data-st-resources></div></div>';
  const host = doc.querySelector('[data-st-resources]'), R = ctx.WosResources;
  const show = async (now = {}) => { Object.assign(box, now); R.bars(host); await R.update(true); await R.update(true); };
  const row = k => { const r = host.querySelector(`[data-k="${k}"]`); return r && { el: r, label: r.querySelector('.rs-ll').textContent, value: r.querySelector('.rs-lv').textContent, on: r.querySelectorAll('.mh-g-cells i.on').length, state: r.querySelector('.rs-lm')?.dataset.s }; };
  return { host, R, show, row };
}

test('off: the page keeps the bars it had; on: only that page changes', async () => {
  const off = boot({ on: false }); await off.show();
  assert.equal(off.host.innerHTML.replace(/width:[^"]*/g, ''), off.R.barsHtml().replace(/width:[^"]*/g, ''));
  assert.deepEqual({ ...off.R.lowest() }, { k: 'hw:disk', label: 'Disk', left: 10, value: '180/200 GB used' });
  const on = boot(); await on.show();
  assert.equal(on.host.querySelectorAll('.rs-br').length, 0);
  assert.match(on.R.barsHtml(), /Disk/, "Home's bars stay as they are");
});

test('each row says what is left, percentage first, and drains as use rises', async () => {
  const b = boot(); await b.show();
  assert.deepEqual([b.row('hw:mem').label, b.row('hw:mem').value, b.row('hw:mem').on], ['Memory', '50% left · 8/16 GB free', 5]);
  assert.deepEqual([b.row('hw:disk').label, b.row('hw:disk').value, b.row('hw:disk').on, b.row('hw:disk').state], ['Storage', '10% left · 20/200 GB free', 1, 'tight']);
  assert.deepEqual([b.row('hw:cpu').value, b.row('hw:cpu').on], ['88% available · 4 cores', 9]);
  assert.deepEqual([b.row('ai:claude:x').value, b.row('ai:claude:x').on], ['64% left', 6]);
  assert.doesNotMatch(b.host.textContent, /used|Disk/i);
  assert.equal(b.R.lowest().label + ' ' + b.R.lowest().value, 'Storage 10% left');
  const el = b.row('hw:mem').el;
  await b.show({ load: { cpuLoad: 95, percentUsedMemory: 80, percentUsed: 97, memoryTotal: 16, diskSize: 200 }, ai: [claude(5)] });
  assert.equal(b.row('hw:mem').el, el, 'a new reading keeps the row, so focus and taps survive');
  assert.match(el.getAttribute('aria-label'), /^Memory 20% left · 3\/16 GB free/);
  assert.deepEqual([b.row('hw:mem').on, b.row('hw:cpu').on, b.row('hw:cpu').state, b.row('ai:claude:x').state], [2, 1, 'no', 'no']);
});

test('the percentage and the cells come from the reading, not from the rounded GB', async () => {
  const b = boot();
  await b.show({ load: { cpuLoad: 1, percentUsedMemory: 38, percentUsed: 45, memoryTotal: 2, diskSize: 1800 }, devices: [thisBox({ memoryTotalGB: 2 })] });
  assert.deepEqual([b.row('hw:mem').value, b.row('hw:mem').on], ['62% left · 1/2 GB free', 6]);
  assert.equal(b.row('hw:disk').value, '55% left · 990 GB/1.8 TB free');
  await b.show({ load: { percentUsedMemory: 50, percentUsed: 99, memoryTotal: 16, diskSize: 1800 } });
  assert.equal(b.row('hw:disk').value, '1% left · 18 GB/1.8 TB free', 'a nearly full big disk still says how much is free');
  await b.show({ load: { percentUsedMemory: 50, percentUsed: 25, memoryTotal: 16, diskSize: 4000 } });
  assert.equal(b.row('hw:disk').value, '75% left · 3.0/4.0 TB free');
  await b.show({ load: { percentUsedMemory: 97, percentUsed: 45, memoryTotal: 16, diskSize: 200 }, devices: [thisBox()] });
  assert.equal(b.row('hw:mem').value, '3% left · 0.5/16 GB free', 'a little left is not none');
});

test('a missing reading says so and is never 0% left; the capacity still shows without a devices list', async () => {
  const b = boot(); await b.show({ load: { cpuLoad: 20, percentUsedMemory: 50, memoryTotal: 16 }, devices: [] });
  assert.deepEqual([b.row('hw:disk').value, b.row('hw:disk').on, b.row('hw:disk').state], ['No reading', 0, 'none']);
  assert.equal(b.row('hw:mem').value, '50% left · 8/16 GB free');
  assert.equal(b.row('hw:cpu').value, '80% available');
});

test('sign-in, credit and extra usage rows keep their readings and actions', async () => {
  const b = boot();
  await b.show({ ai: [claude(null, { status: 'unavailable', limits: [] }),
    { id: 'tinfoil', provider: 'tinfoil', name: 'Tinfoil', status: 'ok', fetchedAt: at(), limits: [], paid: { type: 'credits', balanceMinor: 700, limitMinor: 1000, exponent: 2, currency: 'USD' } },
    { id: 'chatgpt:a', provider: 'chatgpt', name: 'ChatGPT', status: 'ok', fetchedAt: at(), limits: [{ id: 'weekly', label: 'Weekly', remainingPercent: 40 }], paid: { type: 'spend', enabled: true, usedMinor: 250, limitMinor: 1000, exponent: 2, currency: 'USD' } }] });
  assert.equal(b.row('ai:claude:x').value, 'Sign in');
  assert.equal(b.row('ai:claude:x').el.dataset.resSignin, 'wizard-claude');
  assert.deepEqual([b.row('fuel:tinfoil').value, b.row('fuel:tinfoil').on], ['$7 left', 7]);
  assert.deepEqual([b.row('extra:chatgpt:a').value, b.row('extra:chatgpt:a').on], ['75% left', 8]);
  assert.match(b.row('extra:chatgpt:a').el.textContent, /\$2\.50 spent/);
  assert.equal(b.row('hw:mem').el.dataset.resOpen, 'server');
});

test('several machines: one combined figure, and each machine by name with its own warning', async () => {
  const b = boot();
  await b.show({ devices: [thisBox(), { id: 'm', kind: 'peer', group: 'agent', name: 'Studio', status: 'online', cpus: 8, memoryTotalGB: 32, cpu: 25, memory: 95, disks: [] }] });
  assert.equal(b.row('hw:mem').value, '20% left · 10/48 GB free');
  assert.deepEqual(b.row('hw:mem').el.querySelectorAll('.rs-lby span').map(s => [s.textContent, s.dataset.s]), [['Box 50% left', 'ok'], ['Studio 5% left', 'no']]);
});

test('the meter lights the same cells as the main interface at every reading', async () => {
  const b = boot(), doc = createDocument();
  for (let left = 0; left <= 100; left += 1) {
    await b.show({ load: { cpuLoad: 1, percentUsedMemory: 100 - left, percentUsed: 1, memoryTotal: 16, diskSize: 200 } });
    const main = fuelEl(doc, { left, names: ['Claude'] });
    assert.equal(b.row('hw:mem').on, main.querySelectorAll('i').filter(i => i.className === 'on').length, `${left}% left`);
  }
});
