// One global desktop title bar across apps (wizard-ux issue 3219, switch wizard/global-title-bar, off by default).
// Runs the real layouts/ai-apps/desktop-gbar.js (the bar) and desktop-modes.js (the window arrangement group it hosts)
// on a small DOM: with the switch off nothing is drawn and the name stays in the sidebar; on, in the wide window, one bar
// holds the name (the sidebar's own button, moved), the active pane's app name, Search and the arrangement group, and
// only the name changes when the active pane changes. The narrow window (the phone's bar) and a worn Look keep no bar.
// Browser proof (phone, wide and narrow desktop, Split View, a click inside an app's frame): tests/qa-global-title-bar.cjs.
// Run: node --test tests/global-title-bar.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument } from './fixtures/mini-dom.mjs';
import { gbarPart, GBAR_SWITCH } from '../web/layouts/ai-apps/desktop-gbar.js';
import { modesPart } from '../web/layouts/ai-apps/desktop-modes.js';

const NAMES = { chats: 'Chats', 'wizard-calendar': 'Calendar', 'wizard-mail': 'Mail' };

function world({ on = true, narrow = false } = {}) {
  const doc = createDocument(), root = doc.documentElement;
  root.dataset.shell = 'desktop'; root.dataset.layout = 'ai-apps';
  root.dataset.tweaks = on ? 'wizard/unified-inbox ' + GBAR_SWITCH : 'wizard/unified-inbox';
  const el = (tag, cls, attrs = {}) => { const n = doc.createElement(tag); if (cls) n.className = cls; for (const [k, v] of Object.entries(attrs)) { if (v == null) continue; if (k === 'text') n.textContent = v; else n.setAttribute(k, v); } return n; };
  const icon = name => el('i', 'ico-' + name);
  const shown = n => { n.getClientRects = () => [{}]; n.getBoundingClientRect = () => ({ x: 0, left: 0, top: 0, width: 400, height: 800 }); return n; };
  const scene = el('div', 'aad'), head = el('div', 'aad-sh'), wsBtn = el('button', 'aad-ws'), find = el('button', 'aad-find');
  head.append(wsBtn, find); doc.body.append(scene, head);
  const chats = shown(el('div', 'wsp', { 'data-aad-role': 'chat' })), app = shown(el('div', 'wsp', { 'data-aad-role': 'app' }));
  const frame = el('iframe'); app.append(frame); doc.body.append(chats, app);
  const aadVars = { pane: { id: 'wizard-calendar', el: app }, secondEl: null, docked: true };
  let model = { mode: 'tiled', focus: 'chats', app2: null };
  globalThis.WizCore = { panes: { get: () => model, set: v => { model = { ...model, ...v }; } } };
  globalThis.getComputedStyle = n => ({ display: n.hidden ? 'none' : 'flex' });
  const handlers = [];
  const timers = [];
  const api = { listen: (t, type, fn) => handlers.push({ t, type, fn }), after: (ms, fn) => { if (ms) timers.push(fn); else fn(); } };
  const tick = () => { for (const fn of timers.splice(0)) fn(); };
  const fire = (type, target, t) => { for (const h of handlers) if (h.type === type && (!t || h.t === t)) h.fn({ type, target, stopPropagation() {} }); };
  const state = { narrow };
  const g = gbarPart({ aadVars, api, appName: id => NAMES[id] || '', chatsEl: () => chats, doc, el, head, icon, oneBar: () => state.narrow, root, scene, wsBtn });
  return { doc, root, scene, head, wsBtn, find, chats, app, frame, aadVars, g, fire, state, el, tick, setModel: v => { model = { ...model, ...v }; }, bar: g.gbar };
}
const name = w => w.bar.querySelector('.aad-gapp').textContent;
const order = w => [...w.bar.querySelectorAll('button, .aad-gapp, .aad-gmodes')].map(n => n.className);

test('switch off: no bar, the name stays first in the sidebar header, nothing marked', () => {
  const w = world({ on: false });
  w.g.paintGbar(); w.g.paintGbar();
  assert.equal(w.bar.hidden, true);
  assert.equal(w.root.dataset.aadGbar, undefined);
  assert.equal(w.wsBtn.parentNode, w.head);
  assert.equal(w.head.childNodes[0], w.wsBtn);
  assert.equal(w.head.hasAttribute('data-gbar-empty'), false);
  assert.equal(w.g.modesHome(), null, 'the arrangement group keeps its old place in a pane header');
});

test('switch on, wide window: one bar with the name (moved, not copied), the active app, Search, then the arrangement', () => {
  const w = world();
  w.g.paintGbar(); w.g.paintGbar(); w.g.paintGbar();
  assert.equal(w.bar.hidden, false);
  assert.equal(w.root.dataset.aadGbar, '');
  assert.equal(w.scene.querySelectorAll('.aad-gbar').length, 1, 'one bar, however often it paints');
  assert.equal(w.wsBtn.parentNode.className, 'aad-gl', 'the sidebar\'s own name button now leads the bar');
  assert.equal(w.doc.querySelectorAll('.aad-ws').length, 1, 'no second name button');
  assert.deepEqual(order(w), ['aad-ws', 'aad-gapp', 'aad-ib aad-gfind', 'aad-gmodes']);
  assert.equal(w.bar.querySelector('.aad-gfind').getAttribute('aria-label'), 'Search apps, chats and commands');
  assert.equal(w.bar.querySelector('svg, i[class*="hat"]'), null, 'no hat icon');
  assert.equal(name(w), 'Chats');
});

test('Search opens the shell\'s global search & launch', () => {
  const w = world(); w.g.paintGbar();
  let opened = 0; globalThis.__wux = { openPalette: () => { opened++; } };
  w.fire('click', w.bar.querySelector('.aad-gfind'));
  assert.equal(opened, 1);
  delete globalThis.__wux;
});

test('the active pane changes: only the app name changes, the controls stay the same nodes in the same order', () => {
  const w = world(); w.g.paintGbar();
  const before = [...w.bar.querySelectorAll('button')];
  // the shell brings the app panel forward (the pane model's focus)
  w.setModel({ focus: 'app' }); w.g.paintGbar();
  assert.equal(name(w), 'Calendar');
  // a click in the chat column
  w.fire('pointerdown', w.chats); assert.equal(name(w), 'Chats');
  // a click inside the app's own frame: the page only sees its frame take the focus
  w.doc.activeElement = w.frame; w.fire('blur', null, globalThis); assert.equal(name(w), 'Calendar');
  assert.deepEqual([...w.bar.querySelectorAll('button')], before, 'same controls');
  assert.equal(w.scene.querySelectorAll('.aad-gbar').length, 1, 'no second bar');
});

test('a pane that is not on screen never names the bar: the one that shows does', () => {
  const w = world(); w.g.paintGbar();
  w.chats.getClientRects = () => []; w.setModel({ focus: 'chats' });
  w.g.paintGbar();
  assert.equal(name(w), 'Calendar');
});

test('narrow window (the phone\'s bar) or a worn Look: no bar, the name goes back to the sidebar; back to wide: the bar again', () => {
  const w = world(); w.g.paintGbar();
  w.state.narrow = true; w.g.paintGbar();
  assert.equal(w.bar.hidden, true); assert.equal(w.root.dataset.aadGbar, undefined); assert.equal(w.head.childNodes[0], w.wsBtn);
  w.state.narrow = false; w.g.paintGbar();
  assert.equal(w.bar.hidden, false); assert.equal(w.wsBtn.parentNode.className, 'aad-gl');
  w.root.dataset.look = 'terminal'; w.g.paintGbar();
  assert.equal(w.bar.hidden, true); assert.equal(w.head.childNodes[0], w.wsBtn);
});

test('the sidebar header with nothing left in it folds away; with its own buttons it stays', () => {
  const w = world(); w.g.paintGbar();
  assert.equal(w.head.hasAttribute('data-gbar-empty'), false, 'Search chats is still there');
  w.find.hidden = true; w.g.paintGbar();
  assert.equal(w.head.hasAttribute('data-gbar-empty'), true);
  w.g.disposeGbar();
  assert.equal(w.head.hasAttribute('data-gbar-empty'), false); assert.equal(w.head.childNodes[0], w.wsBtn); assert.equal(w.root.dataset.aadGbar, undefined);
});

test('the window arrangement group sits at the bar\'s end and keeps its place: out of sight with one window, shown with two', () => {
  const w = world(); w.g.paintGbar();
  const { el, doc, root } = w;
  const cTop = el('div', 'aad-ctop'), cX = el('button'), pTop = el('div', 'aad-ptop'), pX = el('button'), sTop = el('div'), top = el('header');
  cTop.append(cX); pTop.append(pX); sTop.hidden = true;
  const aadVars = { docked: false, pane: { id: 'wizard-calendar' }, secondEl: null, paneGeometry: { panes: {} } };
  const panes = globalThis.WizCore.panes;
  const m = modesPart({ aadVars, api: { listen: (t, type, fn) => t.addEventListener(type, fn) }, cTop, cX, doc, el, gbar: () => w.g, MODE_LABELS: { full: 'Full screen' }, modeBars: [], panes, pTop, pX, root, sTop, top, windowMode() {} });
  const group = () => doc.querySelector('.aad-modes');
  w.chats.getClientRects = () => [];   // one window: the app alone
  m.paintModes();
  assert.equal(group().parentNode.className, 'aad-gmodes', 'in the bar');
  assert.equal(group().hidden, false); assert.equal(group().hasAttribute('data-idle'), true, 'one window: kept in place, out of sight');
  aadVars.docked = true; m.paintModes();
  assert.equal(group().parentNode.className, 'aad-gmodes'); assert.equal(group().hasAttribute('data-idle'), false, 'two windows: shown');
  assert.equal(group().querySelector('[data-mode="half"]').getAttribute('aria-pressed'), 'true', 'tiled = Half screen pressed');
  // the one-app-at-a-time view (the Apps column's own split, desktop/desktop-apprail.js): its split drives the buttons
  aadVars.docked = false; root.dataset.aadOne = 'app';
  const calls = [];
  let st = { split: true, left: 'wizard-calendar', right: 'wizard-mail' };
  globalThis.WosAppRail = { get state() { return st; }, close: side => { calls.push('close ' + side); st = { split: false, left: null, right: null }; return true; }, openSplit: id => { calls.push('split ' + id); st = { split: true, left: 'wizard-calendar', right: id }; return true; } };
  m.paintModes();
  const pressed = () => [...group().querySelectorAll('[data-mode]')].map(b => b.dataset.mode + '=' + b.getAttribute('aria-pressed')).join(' ');
  assert.equal(group().hasAttribute('data-idle'), false, 'two apps side by side: shown');
  assert.equal(pressed(), 'full=false half=true');
  // Full screen: the active side (Calendar, the app panel) alone, the other closed from view
  w.setModel({ focus: 'app' }); group().querySelector('[data-mode="full"]').click();
  assert.deepEqual(calls, ['close right']); assert.equal(pressed(), 'full=true half=false');
  // Half screen: Split View again with the side shown last
  group().querySelector('[data-mode="half"]').click();
  assert.deepEqual(calls, ['close right', 'split wizard-mail']); assert.equal(pressed(), 'full=false half=true');
  delete globalThis.WosAppRail; delete root.dataset.aadOne;
});

test('Split View of two apps: focus going straight from one app\'s frame to the other\'s renames the bar (no page event)', () => {
  const w = world(); w.g.paintGbar();
  const second = w.el('div', 'wsp', { 'data-aad-role': 'app2' }), f2 = w.el('iframe'); second.append(f2); w.doc.body.append(second);
  second.getClientRects = () => [{}]; second.getBoundingClientRect = () => ({ width: 500 });
  w.aadVars.secondEl = second; w.setModel({ app2: 'wizard-mail' });
  w.doc.activeElement = w.frame; w.tick(); assert.equal(name(w), 'Calendar');
  w.doc.activeElement = f2; w.tick(); assert.equal(name(w), 'Mail');
  w.doc.activeElement = w.frame; w.tick(); assert.equal(name(w), 'Calendar');
  // the shell bringing a pane forward still wins while the focus stays where it was
  w.setModel({ focus: 'app2' }); w.g.paintGbar(); assert.equal(name(w), 'Mail');
  w.tick(); assert.equal(name(w), 'Mail', 'an unchanged frame focus does not take it back');
  // switch the bar off: the look stops
  w.state.narrow = true; w.g.paintGbar(); w.tick(); w.tick();
});

test('switch off: the arrangement group behaves as before (in the last pane header, hidden with one window)', () => {
  const w = world({ on: false }); w.g.paintGbar();
  const { el, doc, root } = w;
  const cTop = el('div', 'aad-ctop'), cX = el('button'), pTop = el('div', 'aad-ptop'), pX = el('button'), sTop = el('div'), top = el('header');
  cTop.append(cX); pTop.append(pX); sTop.hidden = true;
  const aadVars = { docked: false, pane: { id: 'wizard-calendar' }, secondEl: null, paneGeometry: { panes: { chats: { x: 0, width: 400 }, app: { x: 400, width: 600 } } } };
  const m = modesPart({ aadVars, api: { listen() {} }, cTop, cX, doc, el, gbar: () => w.g, MODE_LABELS: { full: 'Full screen' }, modeBars: [], panes: globalThis.WizCore.panes, pTop, pX, root, sTop, top, windowMode() {} });
  const group = () => [cTop, pTop, doc].map(n => n.querySelector('.aad-modes')).find(Boolean);
  m.paintModes(); assert.equal(group().hidden, true); assert.equal(group().hasAttribute('data-idle'), false);
  aadVars.docked = true; m.paintModes();
  assert.equal(group().hidden, false); assert.equal(group().parentNode, pTop, 'the header at the end of the row');
});
