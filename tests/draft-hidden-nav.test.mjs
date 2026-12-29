// wizard-ux issue 3348: with the phone's navigation hidden, the swipe-up handle's strip (24 px + the safe area) lay over
// a chat's message box, so a draft's last line, + and Send took no touch. While a text field has the focus the strip
// steps aside (the real web/app-pinch.js); otherwise the box of the window that reaches the screen's bottom sits above it
// (the real applyLayout in web/app-windows.js, the real stylesheets). Real touches: tests/qa-draft-hidden-nav.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const sheets = [read('styles.css'), read('core/chats.css'), read('core/phone-sections.css')];
const value = (el, p) => cascade(el, sheets)[p]?.value.replace(/\s+/g, ' ').trim() ?? '';
const $of = doc => (s, r = doc) => r.querySelector(s);

function typing({ zen = false, immOn = false } = {}) {
  const doc = createDocument(); doc.documentElement.setAttribute('data-shell', 'phone');
  doc.body.innerHTML = `<div class="device${zen ? ' zen' : ''}${immOn ? ' immersive orb-corner' : ''}" id="device"><div id="track"></div><div id="launcher"></div><div id="inbox"></div><div id="settings"></div><textarea></textarea><button></button><div class="zen-edge" id="zenEdge"></div></div>`;
  const device = doc.querySelector('#device'), on = {}, ticks = [], seen = [];
  doc.addEventListener = (t, f) => { on[t] = f; };
  let active = doc.body; Object.defineProperty(doc, 'activeElement', { get: () => active, configurable: true });
  const appVars = { zen, immOn, desks: [], idx: 0 }, window = { WizCore: {}, addEventListener: (t, f) => { on[t] = f; } };
  const ctx = vm.createContext({ window, document: doc, performance, clearTimeout() {}, setTimeout: () => 0, setInterval: f => ticks.push(f), clearInterval: n => { ticks[n - 1] = null; },
    MutationObserver: class { constructor(f) { seen.push(f); } observe() {} } });
  vm.runInContext(read('app-pinch.js'), ctx);
  window.WizCore.appParts.pinch({ $: $of(doc), appVars, deskOf: () => 0, device, menuEl: null, openOverview() {}, setFull() {}, track: doc.querySelector('#track'), winEl: () => null });
  return { device, appVars, edge: doc.querySelector('#zenEdge'), field: doc.querySelector('textarea'), ticking: () => ticks.some(Boolean),
    press: t => on[t]?.(), focus: el => { active = el; on.focusin?.({ target: el }); }, blur: () => { active = doc.body; }, tick: () => ticks.forEach(f => f?.()), changed: () => seen.forEach(f => f()) };
}

test('hidden navigation: the handle steps aside as soon as a text field has the focus, and is back after it', () => {
  const s = typing({ zen: true });
  assert.equal(value(s.edge, 'display'), 'block');
  s.focus(s.field);
  assert.equal(value(s.edge, 'display'), 'none', 'the bottom edge belongs to the draft');
  s.blur();
  assert.equal(value(s.edge, 'display'), 'none', 'nothing moves during the tap that left the field');
  s.tick();
  assert.equal(value(s.edge, 'display'), 'block', 'the swipe up is back');
});

test('a press on Send, which takes the focus, moves nothing until it is released', () => {
  const s = typing({ zen: true }); s.focus(s.field);
  s.press('pointerdown'); s.focus(s.device.querySelector('button')); s.tick();
  assert.equal(s.device.classList.contains('imm-typing'), true, 'the box stays under the pointer');
  s.press('pointerup'); assert.equal(s.device.classList.contains('imm-typing'), true, 'also for the click that follows');
  s.tick(); assert.equal(s.device.classList.contains('imm-typing'), false);
});

test('the check runs only in full screen or with the navigation hidden', () => {
  const s = typing(); assert.equal(s.ticking(), false);
  s.focus(s.field); assert.equal(s.device.classList.contains('imm-typing'), false);
  s.appVars.zen = true; s.device.classList.add('zen'); s.changed();
  assert.equal(s.ticking(), true); assert.equal(value(s.edge, 'display'), 'none', 'hidden while already typing');
  s.appVars.zen = false; s.device.classList.remove('zen'); s.changed(); assert.equal(s.ticking(), false);
  assert.equal(typing({ immOn: true }).ticking(), true);
});

function windows(n, { full = -1, cls = 'zen', shell = 'phone', doc: docScroll = false } = {}) {
  const doc = createDocument(), html = doc.documentElement; html.setAttribute('data-shell', shell); if (docScroll) html.className = 'wos-doc-scroll';
  doc.body.innerHTML = `<div class="device ${cls}" id="device"><div class="nebula"></div><div id="track"></div></div>`;
  const ids = ['w0', 'w1', 'w2', 'w3'].slice(0, n), W = Object.fromEntries(ids.map(id => [id, { id, app: 'chats' }]));
  const appVars = { W, desks: [{ id: 'home', home: true, wins: [], focus: null }, { id: 'd1', wins: ids, focus: ids[Math.max(full, 0)], full: full >= 0 }], idx: 1 };
  const window = { WizCore: {}, WosAgents: { titlebar: () => '' }, WosBoundView: { badge: () => '' } }, ctx = vm.createContext({ window, document: doc });
  vm.runInContext(read('core/lazy-frames.js'), ctx); vm.runInContext(read('app-windows.js'), ctx);
  const $ = $of(doc), store = { get: (k, d) => d, set() {} };
  const parts = window.WizCore.appParts.windows({ $, $$: (s, r = doc) => r.querySelectorAll(s), agentApp: () => ({}), agentWin: () => false, APP: {}, appVars, CHATS: {}, esc: String, HOME: 0, ico: () => '', LIVE: null, MAXW: 4, OUTBOX: null,
    parkDesks() {}, refreshModes: [], RELOAD_BTN: '', renderChats() {}, store, syncImmersive() {}, track: $('#track'), winApp: () => null });
  parts.bindLate({ closeWin() {}, paintHome() {}, renderApp: () => '', renderDots() {}, renderEmpty: () => '', renderHome: () => '', renderMoons() {}, rideSettings() {}, syncReviewChip() {}, renderFrame: () => '', watchFrames() {} });
  parts.buildDesks();
  return ids.map(id => { const w = $(`.win[data-win="${id}"]`); w.querySelector('.wbody').innerHTML = `<div class="${docScroll ? 'wos-doc-thread' : ''}"><form class="ch-compose"></form></div>`;
    return value(w.querySelector('.ch-compose'), 'padding-bottom') || value(w.querySelector('.ch-compose'), 'padding'); });
}
const UP = 'calc(var(--safe-b, 0px) + 28px)', REST = '8px 10px 10px';

test('hidden navigation: the message box at the bottom of the screen sits above the handle strip', () => {
  assert.deepEqual(windows(1), [UP]);
  assert.deepEqual(windows(2), [REST, UP], 'the upper window keeps its box');
  assert.deepEqual(windows(4), [REST, REST, UP, UP]);
  assert.equal(windows(2, { full: 0 })[0], UP, 'full: that window reaches the bottom');
  assert.deepEqual(windows(1, { doc: true }), ['28px'], 'a document-scrolled box is already above the safe area');
});

test('typing, the normal navigation and the desktop keep the message box where it was', () => {
  assert.deepEqual(windows(1, { cls: 'zen imm-typing' }), [REST]);
  assert.deepEqual(windows(1, { cls: '' }), [REST]);
  assert.deepEqual(windows(1, { shell: 'desktop' }), [REST]);
});
