// wizard-ux issue 3454: with the on-screen keyboard up for a field in an app, the app's view switcher and the phone bar
// kept their place above it and covered the field. The real web/app-pinch.js and stylesheets on a small DOM; the whole
// shell with real frames, readable and sealed: tests/qa-app-typing-bars.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const sheets = [read('styles.css'), read('core/phone-sections.css'), read('core/app-title-frame.css')];
const FULL = 780, KEYBOARD = 450;

function phone({ sealed = false, cls = '' } = {}) {
  const doc = createDocument(); doc.documentElement.setAttribute('data-shell', 'phone');
  doc.body.innerHTML = `<div class="device ${cls}" id="device"><div id="track"><div class="tiles"><div class="win"><iframe></iframe><div class="ch-pdock wapp-tabs"></div></div></div></div><div id="launcher"></div><div id="inbox"></div><div id="settings"></div><textarea></textarea><div class="dock" id="dock"></div></div>`;
  const device = doc.querySelector('#device'), frame = doc.querySelector('iframe'), on = {}, seen = [], timers = [];
  const listen = (t, f) => { (on[t] ||= []).push(f); }, fire = (t, e) => (on[t] || []).forEach(f => f(e));
  doc.addEventListener = listen;
  let active = doc.body, inner = null, fieldSaid = null; Object.defineProperty(doc, 'activeElement', { get: () => active, configurable: true });
  Object.defineProperty(frame, 'contentDocument', { get: () => sealed ? null : { activeElement: inner }, configurable: true });
  const window = { WizCore: {}, addEventListener: listen, innerWidth: 412, innerHeight: FULL };
  if (sealed) window.WizBrowserBoundary = { enabled: true, owns: f => f === frame, fieldState: () => ({ focused: false, typing: !!inner, gen: 1 }), onField: f => { fieldSaid = f; } };
  const ctx = vm.createContext({ window, document: doc, performance, setInterval: () => { throw new Error('no polling in the normal layout'); }, clearInterval() {}, clearTimeout: n => { if (n) timers[n - 1] = null; }, setTimeout: (f, ms = 0) => timers.push({ f, ms }),
    MutationObserver: class { constructor(f) { seen.push(f); } observe() {} } });
  vm.runInContext(read('app-pinch.js'), ctx);
  window.WizCore.appParts.pinch({ $: (s, r = doc) => r.querySelector(s), appVars: { zen: false, immOn: false, desks: [], idx: 0 }, deskOf: () => 0, device, menuEl: null, openOverview() {}, setFull() {}, track: doc.querySelector('#track'), winEl: () => null });
  const run = (ms = 400) => { for (const t of timers.slice()) if (t && t.ms <= ms) { timers[timers.indexOf(t)] = null; t.f(); } };
  const shown = s => cascade(doc.querySelector(s), sheets).display?.value !== 'none';
  return { device, run, fire, bars: () => [shown('.wapp-tabs'), shown('#dock')],
    size: (h, w = window.innerWidth) => { window.innerHeight = h; window.innerWidth = w; fire('resize'); },
    focusApp: (tagName, type) => { active = frame; inner = tagName && { tagName, type }; fieldSaid?.(); run(); },
    focusShell: () => { active = doc.querySelector('textarea'); inner = null; fire('focusin', { target: active }); run(); },
    voice: v => { device.dataset.voice = v; seen.forEach(f => f()); } };
}
const BOTH = [true, true], NONE = [false, false];

for (const sealed of [false, true]) test(`keyboard up for an app's field${sealed ? ' (sealed window)' : ''}: both bars aside, back when it closes with the focus kept`, () => {
  const s = phone({ sealed });
  s.focusApp('INPUT', 'number'); assert.deepEqual(s.bars(), BOTH, 'focus alone (a hardware keyboard) hides nothing');
  s.size(FULL - 60); assert.deepEqual(s.bars(), BOTH, "nor does a browser's own bar");
  s.size(KEYBOARD); assert.deepEqual(s.bars(), NONE);
  s.focusApp(null); assert.deepEqual(s.bars(), NONE, 'nothing flickers between two fields');
  s.size(FULL); assert.deepEqual(s.bars(), BOTH);
});

test('a field of the shell, a button in the app and a shorter window with no field keep the bars', () => {
  const s = phone(); s.focusShell(); s.size(KEYBOARD); assert.deepEqual(s.bars(), BOTH);
  const b = phone(); b.focusApp('INPUT', 'checkbox'); b.size(KEYBOARD); assert.deepEqual(b.bars(), BOTH);
  b.run(1000); b.focusApp('TEXTAREA'); assert.deepEqual(b.bars(), BOTH, 'split screen: that is the full height now');
  b.size(KEYBOARD - 200); assert.deepEqual(b.bars(), NONE, 'and its own keyboard still counts');
  const w = phone({ sealed: true }); w.focusApp('TEXTAREA'); w.size(KEYBOARD); w.focusApp(null); w.run(1000);
  assert.deepEqual(w.bars(), BOTH, 'split screen entered while typing: the bars are back once the field is left');
});

test('a recording has the bar; a press on the shell moves nothing until it is over', () => {
  const s = phone(); s.focusApp('TEXTAREA'); s.size(KEYBOARD);
  s.voice('listen'); assert.deepEqual(s.bars(), BOTH); s.voice('idle'); assert.deepEqual(s.bars(), NONE);
  s.fire('pointerdown', {}); s.size(FULL); assert.deepEqual(s.bars(), NONE, 'not under the finger');
  s.fire('pointerup', {}); s.run(); assert.deepEqual(s.bars(), BOTH);
});

test('turned with the keyboard up: still aside, and back once it closes', () => {
  const s = phone(); s.focusApp('TEXTAREA'); s.size(KEYBOARD); s.size(180, 804); assert.deepEqual(s.bars(), NONE);
  s.size(388); assert.deepEqual(s.bars(), BOTH); s.size(FULL, 412); assert.deepEqual(s.bars(), BOTH);
});

test('full screen: the switcher goes, the corner orb that dictates into the field stays', () => {
  const s = phone(); s.device.classList.add('immersive', 'orb-corner', 'app-typing'); assert.deepEqual(s.bars(), [false, true]);
});
