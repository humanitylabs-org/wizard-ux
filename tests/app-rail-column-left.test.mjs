// owner-correction: humanitylabs-org/wizard-ux#2265 · 2026-12-01 · "Move the app rail to the left, but make it look exactly like the icons looked when they were on the right. … I didn't ask for any change to any icons."
// The Apps column on the left (wizard-ux issue 2265, switch wizard/app-rail, off by default): with the switch on, the AI
// apps view lays out its own Apps column at the left edge with the same width, the chats sidebar right after it and the
// app panel still at the right edge; off, the column is on the right as before. No icon-only rail is drawn and no
// column gives up its place. Runs the real layouts/ai-apps/desktop-panes.js placePanes with core/pane-layout.js.
// Browser proof (pixel-identical column crops, split view, locks, Back, two skins): tests/qa-app-rail.cjs.
// Run: node --test tests/app-rail-column-left.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { panesPart } from '../web/layouts/ai-apps/desktop-panes.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const W = 1440, H = 900, SIDE = 288, TABS = 200, APP = 560, STRIP = 56;

function lay({ on, side = 'start', tabs = 'open' } = {}) {
  const store = new Map(), c = vm.createContext({ localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) } });
  vm.runInContext(read('web/core/pane-layout.js'), c);
  const panes = c.WizCore.panes; if (side !== 'start') panes.set({ side, dock: { edge: side === 'end' ? 'start' : 'end' } });
  const vars = new Map(), attrs = new Set(['data-aad-split']);
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', aadSide: 'open', aadTabs: tabs, aadSplit: '', tweaks: on ? 'wizard/desktop-chats wizard/app-rail' : 'wizard/desktop-chats', ...(on ? { appRail: '' } : {}) },
    hasAttribute: a => attrs.has(a), style: { setProperty: (k, v) => vars.set(k, v), getPropertyValue: k => vars.get(k) || '' } };
  globalThis.innerHeight = H;
  const aadVars = {}, part = panesPart({ aadVars, api: {}, COLS: { tabsRail: 52, tabsStrip: STRIP }, doc: {}, flip: (n, fn) => fn(), one: () => false, ONE: { split: 1100, bar: 'bottom', barH: 64 }, panes, paneVars: new Set(), RAIL: 52, root });
  part.bindLate({ vw: () => W });
  part.placePanes({ side: [SIDE], tabs: [TABS], app: [APP] });
  const px = k => Number(String(vars.get('--aad-pane-' + k)).replace('px', ''));
  const box = id => ({ x: px(id + '-x'), w: px(id + '-width') });
  return { root, g: aadVars.paneGeometry, dock: box('dock'), side: box('side'), app: box('app'), main: box('main') };
}

test('switch off: the Apps column on the right edge, the chats sidebar on the left, as before', () => {
  const { root, dock, side, app } = lay({ on: false });
  assert.equal(root.dataset.aadDockEdge, 'end');
  assert.deepEqual(dock, { x: W - TABS, w: TABS });
  assert.deepEqual(side, { x: 0, w: SIDE });
  assert.equal(app.x + app.w, W - TABS, 'the app panel docks to the column');
});

// owner-correction: humanitylabs-org/wizard-ux#2282 · 2026-12-01 · "I asked it to be collapsed by default and to open when hovered over."
test('switch on: the Apps column on the left edge collapsed to its icon strip, the chats sidebar right after it, the app panel at the right edge', () => {
  const off = lay({ on: false }), on = lay({ on: true });
  assert.equal(on.root.dataset.aadDockEdge, 'start');
  assert.deepEqual(on.dock, { x: 0, w: STRIP }, 'only the icon strip takes room, on the left edge (hover slides the column out over the content: tweak.css)');
  assert.deepEqual(on.side, { x: STRIP, w: SIDE }, 'the chats sidebar sits right next to the strip, the same width');
  assert.equal(on.app.w, off.app.w, 'the app panel keeps its width');
  assert.equal(on.app.x + on.app.w, W, 'and docks to the right edge');
  assert.equal(on.main.x, off.main.x + STRIP, 'the main area starts after the strip and the sidebar');
});

test('switch on with the column folded to the 52 px rail: the rail as before, on the left', () => {
  const on = lay({ on: true, tabs: 'rail' });
  assert.deepEqual(on.dock, { x: 0, w: 52 });
  assert.deepEqual(on.side, { x: 52, w: SIDE });
});

test('switch on with the sides swapped: the column stays on the left, the chats sidebar on the right (as Swap sides had it)', () => {
  const on = lay({ on: true, side: 'end' });
  assert.equal(on.root.dataset.aadDockEdge, 'start');
  assert.deepEqual(on.dock, { x: 0, w: STRIP });
  assert.equal(on.side.x + on.side.w, W);
});
