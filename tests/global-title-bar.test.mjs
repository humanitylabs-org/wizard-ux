// One global desktop title bar across apps (wizard-ux issue 3219; on for everyone, no switch).
// Runs the real layouts/ai-apps/desktop-gbar.js (the bar) and desktop-modes.js (the window arrangement group it hosts)
// on a small DOM: in the wide window, one bar holds the name (the sidebar's own button, moved), the active pane's
// app name, Search and the arrangement group, and only the name changes when the active pane changes. The narrow
// window (the phone's bar) and a worn Look keep no bar.
// Browser proof (phone, wide and narrow desktop, Split View, a click inside an app's frame): tests/qa-global-title-bar.cjs.
// Run: node --test tests/global-title-bar.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument } from './fixtures/mini-dom.mjs';
import { gbarPart } from '../web/layouts/ai-apps/desktop-gbar.js';
import { modesPart } from '../web/layouts/ai-apps/desktop-modes.js';

const NAMES = { chats: 'Chats', 'wizard-calendar': 'Calendar', 'wizard-mail': 'Mail' };

function world({ narrow = false } = {}) {
  const doc = createDocument(), root = doc.documentElement;
  root.dataset.shell = 'desktop'; root.dataset.layout = 'ai-apps';
  root.dataset.tweaks = 'wizard/unified-inbox';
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

test('wide window: one bar with the name (moved, not copied), the active app, Search, then the arrangement', () => {
  const w = world();
  w.g.paintGbar(); w.g.paintGbar(); w.g.paintGbar();
  assert.equal(w.bar.hidden, false);
  assert.equal(w.root.dataset.aadGbar, '');
  assert.equal(w.scene.querySelectorAll('.aad-gbar').length, 1, 'one bar, however often it paints');
  assert.equal(w.wsBtn.parentNode.className, 'aad-gl', 'the sidebar\'s own name button now leads the bar');
  assert.equal(w.doc.querySelectorAll('.aad-ws').length, 1, 'no second name button');
  assert.deepEqual(order(w), ['aad-ws', 'aad-gapp', 'aad-ib aad-gfind', 'aad-gmodes', 'aad-ib aad-gswap']);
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
  // the narrow window (no bar): the look stops
  w.state.narrow = true; w.g.paintGbar(); w.tick(); w.tick();
});

// wizard-ux issue 3227: the stock bar's notices (the WizardOS update notice) keep to the room between the app name and
// Search, also when the name or the buttons change size without a window resize (a Split View focus change), and they
// stay in the bar's row (data-pills-stay, core/update-pill-fit.js), never dropped under it over a pane's header.
// Browser proof: tests/qa-gbar-update-notice-focus.cjs.
test('the notices\' room follows the name and the buttons as they change size; the notices stay in the row', () => {
  const observers = [];
  globalThis.ResizeObserver = class { constructor(fn) { this.fn = fn; this.seen = []; observers.push(this); } observe(n) { this.seen.push(n); } disconnect() { this.seen = []; } };
  globalThis.innerWidth = 1280;
  try {
    const w0 = world();
    const stock = w0.el('header'); stock.id = 'bar'; w0.doc.body.append(stock);
    const appEl = w0.bar.querySelector('.aad-gapp'), right = w0.bar.querySelector('.aad-gr');
    let nameEnd = 263, searchAt = 1177;
    appEl.getBoundingClientRect = () => ({ left: 200, right: nameEnd, width: nameEnd - 200 });
    right.getBoundingClientRect = () => ({ left: searchAt, right: 1270, width: 1270 - searchAt });
    w0.g.paintGbar();
    assert.equal(stock.hasAttribute('data-pills-stay'), true, 'the bar keeps its notices in its row');
    assert.equal(w0.root.style.getPropertyValue('--aad-gbar-l'), '275px');
    assert.equal(w0.root.style.getPropertyValue('--aad-gbar-r'), '115px');
    const ro = observers.find(o => o.seen.includes(appEl) && o.seen.includes(right));
    assert.ok(ro, 'the name and the buttons are watched for size');
    // the name grows and the buttons widen, with no resize event and no repaint of the bar
    nameEnd = 340; searchAt = 1100; ro.fn([{ target: appEl }, { target: right }]);
    assert.equal(w0.root.style.getPropertyValue('--aad-gbar-l'), '352px', 'the room starts after the longer name');
    assert.equal(w0.root.style.getPropertyValue('--aad-gbar-r'), '192px', 'the room ends before the wider buttons');
    // the narrow window (no title bar): the notices may leave the row again
    w0.state.narrow = true; w0.g.paintGbar();
    assert.equal(stock.hasAttribute('data-pills-stay'), false);
    w0.state.narrow = false; w0.g.paintGbar(); assert.equal(stock.hasAttribute('data-pills-stay'), true);
    w0.g.disposeGbar();
    assert.equal(stock.hasAttribute('data-pills-stay'), false, 'gone with the bar');
    assert.equal(ro.seen.length, 0, 'no watching after the bar is gone');
  } finally { delete globalThis.ResizeObserver; delete globalThis.innerWidth; }
});

test('AI chats beside an app in the Apps column\'s split (issue 3237): every Full screen is the side in front alone, the column kept; again, Half screen or Esc: the same split back', () => {
  const w = world(); w.g.paintGbar();
  const { root } = w;
  root.dataset.appRailChats = 'left';   // AI chats | Messages: no one-app view (no data-aad-one)
  w.aadVars.pane = { id: 'wizard-messenger', el: w.app };
  const calls = [];
  let st = { split: true, chats: 'left', left: 'wizard', right: 'wizard-messenger' };
  const two = (left, right) => { st = { split: true, chats: left === 'wizard' ? 'left' : right === 'wizard' ? 'right' : null, left, right }; };
  globalThis.WosAppRail = { get state() { return st; },
    // (AI chats alone: the view shows no app panel; an app alone: that app is the panel)
    close: side => { calls.push('close ' + side); const keep = side === 'left' ? st.right : st.left; w.aadVars.pane = keep === 'wizard' ? null : { id: keep, el: w.app }; st = { split: false, chats: null, left: null, right: null }; return true; },
    openSplit: id => { calls.push('split ' + id); const cur = w.aadVars.pane?.id || 'wizard'; w.aadVars.pane = { id: id === 'wizard' ? cur : id, el: w.app }; two(cur, id); return true; },
    openSide: (id, side) => { calls.push(side + ' ' + id); const o = st.left === id ? st.right : st.left; two(side === 'left' ? id : o, side === 'left' ? o : id); return true; } };
  try {
    assert.deepEqual(w.g.railModes(), { split: true, usable: true }, 'the buttons follow the split');
    // the title bar's button, ⌥⇧F (windowMode('full')): the chat in front: AI chats alone, Messages kept as the partner
    w.setModel({ focus: 'chats' }); w.fire('pointerdown', w.chats);
    assert.equal(w.g.arrange('full'), true); assert.deepEqual(calls, ['close right']);
    assert.equal(w.g.inFull(), true);
    // the palette's Full screen again: the split as it was
    assert.equal(w.g.toggleFull(), true); assert.deepEqual(calls.slice(1), ['split wizard-messenger']);
    assert.deepEqual([st.left, st.right], ['wizard', 'wizard-messenger']); assert.equal(w.g.inFull(), false);
    // the app in front: Messages alone; Half screen puts AI chats back on the left, where it was
    calls.length = 0; w.setModel({ focus: 'app' }); w.fire('pointerdown', w.frame);
    assert.equal(w.g.toggleFull(), true); assert.deepEqual(calls, ['close left']);
    assert.equal(w.g.arrange('half'), true); assert.deepEqual(calls.slice(1), ['split wizard', 'left wizard']);
    assert.deepEqual([st.left, st.right], ['wizard', 'wizard-messenger']);
    // Esc: back from a Full screen made here only; a split made another way ends it
    calls.length = 0; assert.equal(w.g.leaveFull(), false, 'not in Full screen: Esc is not ours');
    w.g.arrange('full'); two('wizard', 'wizard-mail'); w.aadVars.pane = { id: 'wizard-mail', el: w.app };
    assert.equal(w.g.inFull(), false, 'a split made from the column ends Full screen'); assert.equal(w.g.leaveFull(), false);
    calls.length = 0; w.g.arrange('full'); assert.equal(w.g.leaveFull(), true); assert.deepEqual(calls, ['close left', 'split wizard', 'left wizard']);
    // elsewhere (no Apps column split: the Chats-left-Apps-right switch, a Look): not this view
    delete root.dataset.appRailChats; delete globalThis.WosAppRail;
    assert.equal(w.g.arrange('full'), false); assert.equal(w.g.toggleFull(), false); assert.equal(w.g.railModes(), null);
  } finally { delete globalThis.WosAppRail; delete root.dataset.appRailChats; }
});
