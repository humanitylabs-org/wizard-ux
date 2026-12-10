// Bigger desktop text and Text size (switch wizard/text-size, wizard-ux issue 2660). James: "The default text size on
// desktop seems really small to me." Runs the real core/skins.js (the per-device choice and html[data-text-size]) and
// the real core/settings.js (Settings › Look › Text size, only with the switch on). The sizes themselves are measured
// in a real browser by tests/qa-text-size.cjs (desktop and phone, Nebula and Light, switch on and off).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { settingsWorld } from './fixtures/r5A-settings.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

function boot(saved = {}) {
  const store = new Map(Object.entries(saved));
  const root = { dataset: {}, style: { setProperty() {}, removeProperty() {} } };
  const events = [];
  const ctx = {
    console, Math, Number, JSON, Object, Array, Set, Map, String, Error, parseFloat, isFinite,
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    document: { documentElement: root, readyState: 'loading', addEventListener() {}, querySelector: () => null, createElement: () => ({}) },
    addEventListener() {}, dispatchEvent: e => events.push([e.type, e.detail]), CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    requestAnimationFrame() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('web/core/skins.js'), ctx);
  return { S: ctx.window.WosSkin, root, store, events };
}

test('Text size is one per-device choice on the page root: Default sets nothing, a pick sticks after a reload', () => {
  const b = boot();
  assert.equal(b.S.textSize, 'default');
  assert.equal(b.root.dataset.textSize, undefined, 'Default leaves the page as it is');
  assert.deepEqual(JSON.parse(JSON.stringify(b.S.textSizes)), [
    { id: 'small', name: 'Small', scale: 0.9 }, { id: 'default', name: 'Default', scale: 1 },
    { id: 'large', name: 'Large', scale: 1.15 }, { id: 'larger', name: 'Larger', scale: 1.3 }]);
  assert.equal(b.S.setTextSize('larger'), 'larger');
  assert.equal(b.root.dataset.textSize, 'larger');
  assert.equal(b.store.get('wos.text-size.v1'), 'larger', 'kept on this device');
  assert.deepEqual(JSON.parse(JSON.stringify(b.events.at(-1))), ['wos:text-size', { textSize: 'larger' }]);
  const again = boot({ 'wos.text-size.v1': 'larger', 'wos.skin': 'obsidian-light' });
  assert.equal(again.root.dataset.textSize, 'larger', 'applied at load, before anything paints, on any skin');
  again.S.set('grove');
  assert.equal(again.root.dataset.textSize, 'larger', 'a skin change keeps it');
  again.S.setTextSize('default');
  assert.equal(again.root.dataset.textSize, undefined);
  assert.equal(again.store.has('wos.text-size.v1'), false, 'Default forgets the choice');
  assert.throws(() => again.S.setTextSize('huge'), /Unknown text size/);
  assert.equal(boot({ 'wos.text-size.v1': 'huge' }).root.dataset.textSize, undefined, 'junk is ignored');
});

test('Settings › Look shows Text size only with the switch on; a tap picks the size', () => {
  for (const shell of ['desktop', 'phone']) {
    const b = boot();
    const off = settingsWorld({ shell, scope: { WosSkin: b.S } });
    off.open('appearance');
    assert.equal(off.root.querySelector('[data-settings-feature="text-size"]'), null, shell + ': switch off, no Text size');

    const w = settingsWorld({ shell, scope: { WosSkin: b.S } });
    w.doc.documentElement.setAttribute('data-tweaks', 'wizard/text-size');
    w.open('appearance');
    const sec = w.root.querySelector('[data-settings-feature="text-size"]');
    assert.ok(sec, shell + ': switch on, Look shows Text size');
    const buttons = sec.querySelectorAll('[data-text-size]');
    assert.deepEqual(buttons.map(w.text), ['Small', 'Default', 'Large', 'Larger']);
    assert.deepEqual(buttons.map(x => x.getAttribute('aria-pressed')), ['false', 'true', 'false', 'false']);
    buttons[3].click();
    assert.equal(b.S.textSize, 'larger', shell + ': Larger picked');
    assert.equal(b.root.dataset.textSize, 'larger');
    const now = w.root.querySelector('[data-settings-feature="text-size"]').querySelectorAll('[data-text-size]');
    assert.deepEqual(now.map(x => x.getAttribute('aria-pressed')), ['false', 'false', 'false', 'true'], shell + ': the row shows the pick');
  }
});
