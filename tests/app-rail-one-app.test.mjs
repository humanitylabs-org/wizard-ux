// owner-correction: humanitylabs-org/wizard-ux#2297 · 2026-12-02 · "What we had discussed… clicking on them should replace the main app that is open. And we talked about having a split view that can be enabled with a right click."
// One app at a time with the Apps column on the left (wizard-ux issue 2297, on for everyone since issue 2237): in
// a wide window the AI apps view shows one thing at a time right of the strip (the app in front fills the main area, no
// fixed chats column); its split view keeps a second app beside it (two apps share the main area); AI chats as one side
// of a split is the view's own chats-plus-app layout with the chats on that side (left: the layout of before, Robert's
// case). The narrower window's app bar stays as it was (no split there). Runs the real layouts/ai-apps/desktop-panes.js
// placePanes with core/pane-layout.js. Browser proof (clicks, menus, locks, ✕, Back, a reload, two skins):
// tests/qa-app-rail.cjs. Run: node --test tests/app-rail-one-app.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { panesPart } from '../web/layouts/ai-apps/desktop-panes.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const W = 1440, H = 900, SIDE = 288, TABS = 200, APP = 560, STRIP = 56;

// mode: 'wide' (one app at a time, the sidebar open), 'one' (one app at a time), 'chats-left' / 'chats-right' (AI chats as a
// side of a split), 'bar' (the narrower window's app bar); app2: a second app in the saved model
function lay({ mode = 'one', app2 = null, sideMode = mode === 'one' ? 'none' : 'open', wide = mode === 'one', look = '' } = {}) {
  const store = new Map(), c = vm.createContext({ localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) } });
  vm.runInContext(read('web/core/pane-layout.js'), c);
  const panes = c.WizCore.panes; if (app2) panes.set({ slots: ['chats', 'app', 'app2'], app2 });
  const vars = new Map(), attrs = new Set(['data-aad-split', ...(wide ? ['data-aad-wide'] : [])]);
  const chats = mode.startsWith('chats-') ? mode.slice(6) : null;
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', aadSide: sideMode, aadTabs: mode === 'bar' ? 'bar' : 'open', aadSplit: 'on', tweaks: '', ...(chats ? { appRailChats: chats } : {}), ...(look ? { look } : {}) },
    hasAttribute: a => attrs.has(a), style: { setProperty: (k, v) => vars.set(k, v), getPropertyValue: k => vars.get(k) || '' } };
  globalThis.innerHeight = H;
  // (desktop.js: oneBar = the narrower window; railOne = a wide window, no AI chats side)
  const oneBar = () => mode === 'bar', railChats = () => !oneBar() ? chats : null, railOne = () => !oneBar() && !chats;
  const aadVars = { secondEl: app2 ? { toggleAttribute() {} } : null }, part = panesPart({ aadVars, api: {}, COLS: { tabsStrip: STRIP }, doc: {}, flip: (n, fn) => fn(), one: () => oneBar() || railOne(), oneBar, ONE: { split: 680, bar: 'bottom', barH: 64 }, panes, paneVars: new Set(), RAIL: 52, railChats, railOne, root });
  part.bindLate({ vw: () => W });
  part.placePanes({ side: [SIDE], tabs: [TABS], app: [APP] });
  const px = k => Number(String(vars.get('--aad-pane-' + k)).replace('px', ''));
  const box = id => ({ x: px(id + '-x'), w: px(id + '-width') });
  return { root, part, dock: box('dock'), side: box('side'), app: box('app'), app2: box('app2'), main: box('main') };
}

test('one app at a time: the app in front fills the main area right of the strip, no chats column beside it', () => {
  const on = lay();
  assert.equal(on.root.dataset.aadDockEdge, 'start');
  assert.deepEqual(on.dock, { x: 0, w: STRIP }, 'the strip on the left edge');
  assert.equal(on.side.w, 0, 'no fixed chats column');
  assert.deepEqual(on.app, { x: STRIP, w: W - STRIP }, 'the app fills everything right of the strip');
  assert.equal(on.part.paneModel().app2, null, 'one app: no second app');
});

test('split view: a second app beside the first, the two sharing the main area', () => {
  const on = lay({ app2: 'music' });
  assert.deepEqual(on.part.paneModel().slots, ['chats', 'app', 'app2'], 'the split keeps its second app in the one-app layout');
  assert.equal(on.app.x, STRIP, 'the first app on the left, right after the strip');
  assert.equal(on.app.x + on.app.w, on.app2.x, 'the second app right after it');
  assert.equal(on.app2.x + on.app2.w, W, 'to the right edge');
  assert.ok(Math.abs(on.app.w - on.app2.w) <= 1, 'half each');
});

test('a Look worn (try-wizard issue 449): Classic\'s second app stays out of the window the Look opens, and is kept', () => {
  const on = lay({ app2: 'music', look: 'office' });
  assert.deepEqual(on.part.paneModel().slots, ['chats', 'app'], 'one app at a time while the Look is worn');
  assert.equal(on.part.paneModel().app2, null);
  delete on.root.dataset.look;
  assert.deepEqual(on.part.paneModel().slots, ['chats', 'app', 'app2'], 'Classic back: the second app beside the first again');
});

test('AI chats locked on the left (Robert\'s case): the chats-plus-app layout of before, the strip on the left', () => {
  const r = lay({ mode: 'chats-left' }), before = lay({ mode: 'wide', wide: false, sideMode: 'open' });
  assert.equal(r.root.dataset.aadPaneSide, 'start');
  assert.deepEqual(r.side, { x: STRIP, w: SIDE }, 'the chats sidebar right after the strip');
  assert.deepEqual([r.app.w, r.app.x + r.app.w], [APP, W], 'the app panel at its width, at the right edge');
  assert.deepEqual([r.side, r.app, r.dock], [before.side, before.app, before.dock], 'exactly the layout of before one app at a time');
  assert.equal(r.part.paneModel().app2, null);
});

test('AI chats on the right of an app: the same layout mirrored, the chats sidebar at the right edge', () => {
  const r = lay({ mode: 'chats-right' });
  assert.equal(r.root.dataset.aadPaneSide, 'end');
  assert.deepEqual(r.dock, { x: 0, w: STRIP }, 'the strip stays on the left');
  assert.equal(r.side.x + r.side.w, W, 'the chats sidebar at the right edge');
  assert.equal(r.app.x, STRIP, 'the app on the left, right after the strip');
  assert.equal(r.part.swapped(), true);
});

test('the narrower window keeps its app bar: one app, no split there', () => {
  const r = lay({ mode: 'bar', app2: 'music' });
  assert.equal(r.root.dataset.aadDockEdge, 'bottom');
  assert.equal(r.part.paneModel().app2, null);
});
