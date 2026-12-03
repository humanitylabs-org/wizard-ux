// owner-correction: humanitylabs-org/wizard-ux#2265 · 2026-12-01 · "Move the app rail to the left, but make it look exactly like the icons looked when they were on the right. … I didn't ask for any change to any icons."
// The Apps column on the left (wizard-ux issue 2265, on for everyone; the switch wizard/app-rail is removed): the AI apps
// view lays out its own Apps column at the left edge collapsed to its icon strip, the chats sidebar right after it and
// the app panel at the right edge, the panel as wide as it was when the column sat on the right (the core pane geometry
// with the column at the end, the layout of before). No icon-only rail is drawn and no column gives up its place. Runs
// the real layouts/ai-apps/desktop-panes.js placePanes with core/pane-layout.js.
// Browser proof (column crops, split view, locks, Back, two skins): tests/qa-app-rail.cjs.
// Run: node --test tests/app-rail-column-left.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { panesPart } from '../web/layouts/ai-apps/desktop-panes.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const W = 1440, H = 900, SIDE = 288, TABS = 200, APP = 560, STRIP = 56;
const corePanes = () => { const store = new Map(), c = vm.createContext({ localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) } }); vm.runInContext(read('web/core/pane-layout.js'), c); return c.WizCore.panes; };

function lay({ side = 'start', tabs = 'open' } = {}) {
  const panes = corePanes(); if (side !== 'start') panes.set({ side, dock: { edge: side === 'end' ? 'start' : 'end' } });
  const vars = new Map(), attrs = new Set(['data-aad-split']);
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', aadSide: 'open', aadTabs: tabs, aadSplit: 'on', tweaks: '' },
    hasAttribute: a => attrs.has(a), style: { setProperty: (k, v) => vars.set(k, v), getPropertyValue: k => vars.get(k) || '' } };
  globalThis.innerHeight = H;
  // (AI chats beside the app, the split's left side: the chats-plus-app layout)
  const aadVars = {}, part = panesPart({ aadVars, api: {}, COLS: { tabsStrip: STRIP }, doc: {}, flip: (n, fn) => fn(), one: () => false, ONE: { split: 1100, bar: 'bottom', barH: 64 }, panes, paneVars: new Set(), RAIL: 52, railChats: () => side === 'end' ? 'right' : 'left', root });
  part.bindLate({ vw: () => W });
  part.placePanes({ side: [SIDE], tabs: [TABS], app: [APP] });
  const px = k => Number(String(vars.get('--aad-pane-' + k)).replace('px', ''));
  const box = id => ({ x: px(id + '-x'), w: px(id + '-width') });
  return { root, g: aadVars.paneGeometry, dock: box('dock'), side: box('side'), app: box('app'), main: box('main') };
}
// The layout of before: the same panes with the 200 px column at the right edge (core/pane-layout.js alone).
function before() {
  const g = corePanes().geometry({ dock: { edge: 'end' } }, { width: W, height: H }, { sideWidth: SIDE, dockWidth: TABS, appWidth: APP, chatOn: false, appOn: true, wide: false, app2On: false });
  const box = b => ({ x: b.x, w: b.width });
  return { dock: box(g.dock), side: box(g.sidebar), app: box(g.panes.app), main: box(g.content) };
}

test('the column of before sat at the right edge (the reference the left column is held to)', () => {
  const off = before();
  assert.deepEqual(off.dock, { x: W - TABS, w: TABS });
  assert.deepEqual(off.side, { x: 0, w: SIDE });
  assert.equal(off.app.x + off.app.w, W - TABS, 'the app panel docked to the column');
});

// owner-correction: humanitylabs-org/wizard-ux#2282 · 2026-12-01 · "I asked it to be collapsed by default and to open when hovered over."
test('the Apps column on the left edge collapsed to its icon strip, the chats sidebar right after it, the app panel at the right edge', () => {
  const off = before(), on = lay();
  assert.equal(on.root.dataset.aadDockEdge, 'start');
  assert.deepEqual(on.dock, { x: 0, w: STRIP }, 'only the icon strip takes room, on the left edge (hover slides the column out over the content: tweak.css)');
  assert.deepEqual(on.side, { x: STRIP, w: SIDE }, 'the chats sidebar sits right next to the strip, the same width');
  assert.equal(on.app.w, off.app.w, 'the app panel keeps its width');
  assert.equal(on.app.x + on.app.w, W, 'and docks to the right edge');
  assert.equal(on.main.x, off.main.x + STRIP, 'the main area starts after the strip and the sidebar');
});
test('AI chats on the right of a split: the column stays on the left, the chats sidebar on the right', () => {
  const on = lay({ side: 'end' });
  assert.equal(on.root.dataset.aadDockEdge, 'start');
  assert.deepEqual(on.dock, { x: 0, w: STRIP });
  assert.equal(on.side.x + on.side.w, W);
});
