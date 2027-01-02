// The first-run tour holds the install banner while it runs (Codex P2 on #569): tour.js calls
// window.WizardPwaInstall?.hold?.(true/false), so pwa-install.js must expose a real hold() that hides the banner.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { block, runRecording } from './fixtures/source-slice.mjs';

const SRC = readFileSync(new URL('../web/pwa-install.js', import.meta.url), 'utf8');
const TOUR = readFileSync(new URL('../web/core/tour.js', import.meta.url), 'utf8');

function page() {
  const listeners = {}, shown = [];
  const el = () => ({ dataset: {}, style: {}, id: '', setAttribute() {}, addEventListener() {}, remove() { const i = shown.indexOf(this); if (i >= 0) shown.splice(i, 1); },
    attachShadow() { return { set innerHTML(v) {}, querySelector: () => ({ textContent: '', disabled: false, addEventListener() {} }) }; } });
  const window = { addEventListener: (t, f) => (listeners[t] = f) };
  window.top = window.self = window;
  const ctx = vm.createContext({
    window, console, Date, URL, navigator: {},
    location: { origin: 'https://box.example', pathname: '/wizard-os-home/' },
    document: { currentScript: { dataset: {}, src: 'https://box.example/wizard-os-home/pwa-install.js' }, title: 'Wizard',
      body: { prepend: n => shown.push(n) }, createElement: el, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} },
  });
  vm.runInContext(SRC, ctx);
  return { window, listeners, nodes: shown };
}

test('pwa-install exposes the hold() the tour calls', () => {
  const { window } = page();
  assert.equal(typeof window.WizardPwaInstall?.hold, 'function');
  // the real tour start() and finish() hold the banner, then let it go
  const holds = [], cls = () => ({ add() {}, remove() {} });
  const ctx = { window: { WizardPwaInstall: { hold: v => holds.push(v) } }, el: { classList: cls(), remove() {} }, H: { prepare() {}, noMic: () => false, device: { classList: cls() }, orbWrap: { classList: cls() }, toast() {} } };
  runRecording(`${block(TOUR, '  function start(why) {')}\n${block(TOUR, '  function finish(how) {')}\nthis.start = start; this.finish = finish;`, ctx);
  assert.equal(ctx.start('first'), true);
  assert.deepEqual(holds, [true], 'held while the tour runs');
  ctx.finish('done');
  assert.deepEqual(holds, [true, false], 'released when it ends');
});

test('named holds do not release one another', () => {
  const { window, listeners, nodes } = page();
  window.WizardPwaInstall.hold(true, 'tour');
  window.WizardPwaInstall.hold(true, 'resources');
  listeners.beforeinstallprompt({ preventDefault() {}, prompt: async () => {}, userChoice: Promise.resolve({}) });
  window.WizardPwaInstall.hold(false, 'resources');
  assert.equal(nodes.length, 0, 'the tour still holds the banner');
  window.WizardPwaInstall.hold(false, 'tour');
  assert.equal(nodes.length, 1, 'the banner returns after every owner releases it');
});

test('a held banner is not shown, and shows again once released', () => {
  const { window, listeners, nodes } = page();
  window.WizardPwaInstall.hold(true);
  listeners.beforeinstallprompt({ preventDefault() {}, prompt: async () => {}, userChoice: Promise.resolve({}) });
  assert.ok(listeners.beforeinstallprompt, 'listener registered');
  assert.equal(nodes.length, 0, 'no banner while the tour holds it');
  window.WizardPwaInstall.hold(false);
  assert.equal(nodes.length, 1, 'the banner returns after the tour');
});

test('a page that started on a saved worker asks for the new one later; a first visit does not (wizard-ux issue 3459)', async () => {
  for (const controller of [{}, null]) {
    const on = {}, later = []; let asked = 0;
    const reg = { active: { postMessage() {} }, update: async () => { asked++; } }, window = { addEventListener() {} }; window.top = window.self = window;
    const serviceWorker = { controller, register: async () => reg, ready: Promise.resolve(reg), addEventListener() {} };
    vm.runInContext(SRC, vm.createContext({ window, console, Date, URL, navigator: { serviceWorker }, addEventListener: (t, f) => (on[t] = f), setTimeout: f => later.push(f),
      location: new URL('https://box.example/wizard-os-home/'), localStorage: { getItem: () => null }, document: { currentScript: { dataset: {}, src: 'https://box.example/wizard-os-home/pwa-install.js' }, title: 'Wizard' } }));
    serviceWorker.controller = {}; // (the first worker claims the page while it loads)
    await on.load(); assert.equal(asked, 0, 'not while the page starts');
    for (const f of later) f(); assert.equal(asked, controller ? 1 : 0);
  }
});
