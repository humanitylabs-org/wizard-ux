// The Apps column follows the split (wizard-ux issue 2913, switch wizard/apprail-follows-split, off by default): with
// the switch on and desktop/desktop-apprail.js marking html[data-app-rail-at="split"], the AI apps view lays its Apps
// column out right before the split's right side and moves the left side to the far left; the right side keeps its
// place and size. Without the switch, without the mark, or with no split, the layout is exactly as before. Runs the
// real layouts/ai-apps/desktop-panes.js placePanes with core/pane-layout.js.
// Browser proof (two apps, AI chats left and right, Lock right, close, hover, Mac): tests/qa-apprail-follows-split.cjs.
// Run: node --test tests/apprail-follows-split.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { panesPart } from '../web/layouts/ai-apps/desktop-panes.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const W = 1440, H = 900, SIDE = 288, TABS = 200, APP = 560, STRIP = 56, ID = 'wizard/apprail-follows-split';
const corePanes = () => { const store = new Map(), c = vm.createContext({ localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) } }); vm.runInContext(read('web/core/pane-layout.js'), c); return c.WizCore.panes; };

// chats: AI chats' side of the split ('left' | 'right'), or null for two apps (app2 on the right), or 'none' for one app
function lay({ chats = 'left', on = true, mark = true, bar = false } = {}) {
  const tabs = bar ? 'bar' : 'open';
  const panes = corePanes();
  if (chats === 'right') panes.set({ side: 'end' });
  if (chats === null) panes.set({ slots: ['chats', 'app', 'app2'], app2: 'music' });
  const vars = new Map(), attrs = new Set(['data-aad-split']);
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', aadSide: chats === null || chats === 'none' ? 'none' : 'open', aadTabs: tabs, aadSplit: 'on', tweaks: on ? 'wizard/desktop-chats ' + ID : 'wizard/desktop-chats' },
    hasAttribute: a => attrs.has(a), style: { setProperty: (k, v) => vars.set(k, v), getPropertyValue: k => vars.get(k) || '' } };
  if (mark) root.dataset.appRailAt = 'split';
  globalThis.innerHeight = H;
  const aadVars = { secondEl: chats === null ? { toggleAttribute() {} } : null };
  const railChats = () => chats === 'left' || chats === 'right' ? chats : null;
  const part = panesPart({ aadVars, api: {}, COLS: { tabsStrip: STRIP }, doc: {}, flip: (n, fn) => fn(), one: () => bar, ONE: { split: 1100, bar: 'bottom', barH: 64 }, panes, paneVars: new Set(), RAIL: 52, railChats, root });
  part.bindLate({ vw: () => W });
  part.placePanes({ side: [SIDE], tabs: [TABS], app: [APP] });
  const px = k => Number(String(vars.get('--aad-pane-' + k)).replace('px', ''));
  const box = id => ({ x: px(id + '-x'), w: px(id + '-width') });
  return { root, dock: box('dock'), side: box('side'), app: box('app'), app2: box('app2'), main: box('main'), held: px('held-x') };
}
const plain = o => JSON.parse(JSON.stringify(o));
const same = (a, b) => assert.deepEqual(plain({ ...a, root: null, at: a.root.dataset.aadDockAt ?? null }), plain({ ...b, root: null, at: b.root.dataset.aadDockAt ?? null }));

test('switch off: the mark changes nothing, the column stays at the far left (every kind of split)', () => {
  for (const chats of ['left', 'right', null]) {
    const off = lay({ chats, on: false }), before = lay({ chats, on: false, mark: false });
    same(off, before);
    assert.deepEqual(off.dock, { x: 0, w: STRIP }, `${chats}: the strip at the far left`);
    assert.equal(off.root.dataset.aadDockAt, undefined);
  }
});
test('switch on but no mark (no split, or Lock right on): exactly as before', () => {
  for (const chats of ['left', 'right', null]) same(lay({ chats, mark: false }), lay({ chats, on: false, mark: false }));
});
test('AI chats on the left, an app on the right: the column right before the app, AI chats from the far left', () => {
  const was = lay({ chats: 'left', on: false }), a = lay({ chats: 'left' });
  assert.equal(a.root.dataset.aadDockAt, 'split');
  assert.deepEqual(a.app, was.app, 'the right side keeps its place and size');
  assert.deepEqual(a.dock, { x: was.app.x - STRIP, w: STRIP }, 'the column ends where the app starts');
  assert.deepEqual(a.side, { x: 0, w: SIDE }, 'the chats sidebar at the far left, its own width');
  assert.equal(a.main.x, was.main.x - STRIP, 'the main area moves left with it');
  assert.equal(a.main.x + a.main.w, W, 'and still reaches the right edge (the app sits over it, as before)');
  assert.equal(a.held, was.held - STRIP, 'desks out of sight follow the same main area');
});
test('an app on the left, AI chats on the right: the column right after the app, AI chats keeps its place', () => {
  const was = lay({ chats: 'right', on: false }), a = lay({ chats: 'right' });
  assert.equal(a.root.dataset.aadDockAt, 'split');
  assert.deepEqual(a.side, was.side, 'the chats sidebar keeps its place on the right');
  assert.deepEqual(a.app, { x: 0, w: was.app.w }, 'the app at the far left, its own width');
  assert.deepEqual(a.dock, { x: was.app.w, w: STRIP }, 'the column right after the app, where AI chats (its Home) starts');
  assert.equal(a.main.x, 0, 'the main area from the far left');
  assert.equal(a.main.x + a.main.w, was.main.x + was.main.w, 'up to the sidebar, as before');
});
test('two apps: the column right before the second app, the first app from the far left', () => {
  const was = lay({ chats: null, on: false }), a = lay({ chats: null });
  assert.ok(was.app2.w > 0 && was.app.w > 0, 'a split of two apps: ' + JSON.stringify(was));
  assert.equal(a.root.dataset.aadDockAt, 'split');
  assert.deepEqual(a.app2, was.app2, 'the right app keeps its place and size');
  assert.deepEqual(a.dock, { x: was.app2.x - STRIP, w: STRIP });
  assert.deepEqual(a.app, { x: 0, w: was.app.w }, 'the left app from the far left, its own width');
});
test('one app (no second side) or the narrower window\'s app bar: nothing moves even with the mark', () => {
  same(lay({ chats: 'none' }), lay({ chats: 'none', on: false }));
  const narrow = lay({ chats: 'left', bar: true });
  assert.equal(narrow.root.dataset.aadDockAt, undefined);
  assert.equal(narrow.root.dataset.aadDockEdge, 'bottom', 'the app bar at the bottom, as before');
});
