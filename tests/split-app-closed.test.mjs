// Regression for wizard-ux issue 3311: closing an app of a desktop split for good (its right-click menu's Close, the
// column's ✕, a middle click, ⌥W) left the other app as "the second app" of a split with no first one: half a window
// beside the chat list, and no Hide in its header. The split now sees that one of its apps has gone and shows the side
// that is left alone. Runs the real desktop/desktop-apprail.js in a vm with a small fake page. Browser proof:
// tests/qa-split-app-closed.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/desktop/desktop-apprail.js', import.meta.url), 'utf8');
const IDS = ['importer', 'notes', 'messenger'];

// Importer open, as the view's app panel; the desktop tells its watchers about every change (host.onChange)
function page() {
  const store = new Map(), panes = { slots: ['chats', 'app'], app2: null }, opened = [], watchers = [];
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps' }, style: { getPropertyValue: () => '', setProperty() {}, removeProperty() {} } };
  const wins = {}, ws = IDS.map((id, i) => { wins['w' + i] = { id: 'w' + i, app: 'frame', appId: id }; return { wins: ['w' + i], focus: 'w' + i }; });
  const view = { panel: 'importer', chats: 0 };
  const node = id => { const i = ws.findIndex(d => wins[d.wins[0]]?.appId === id); return i < 0 ? null : { dataset: { ws: String(i) }, querySelector: () => null, closest: () => null }; };
  const doc = {
    documentElement: root, readyState: 'complete', body: { appendChild() {} }, addEventListener() {}, querySelectorAll: () => [],
    querySelector: sel => sel.includes('data-aad-role="app"]') ? node(view.panel) : sel.includes('data-aad-role="app2"]') ? (panes.app2 === view.panel ? null : node(panes.app2))
      : sel === '.aad-vt .aad-vchats' ? { click() { view.chats++; view.panel = ''; } } : null,
    createElement: () => ({ style: {}, remove() {} }),
  };
  const APP = Object.fromEntries(IDS.map(id => [id, { id, name: id }]));
  const ctx = {
    document: doc, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    WizDesktop: { host: { onChange: fn => { watchers.push(fn); return () => {}; } } },
    __wux: { arrange: fn => { fn?.(); return true; }, ws, wins, cur: 0, toast() {}, openApp: a => { opened.push(a.id); view.panel = a.id; return true; } },
    WizCore: { apps: () => ({ APP, APPS: Object.values(APP) }), panes: { get: () => ({ ...panes, slots: [...panes.slots] }), set: p => Object.assign(panes, p), subscribe() {} } },
    MutationObserver: class { constructor(fn) { ctx.mutate = fn; } observe() {} },
    Event: class { constructor(type) { this.type = type; } },
    addEventListener() {}, dispatchEvent: () => true,
    requestAnimationFrame: fn => fn(), getComputedStyle: () => ({ backgroundColor: '' }), setTimeout, Date, JSON, Object, String, Number, Array, Set, Math,
  };
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(src, ctx);
  const changed = () => watchers.forEach(fn => fn());
  // the app's desk goes, as the desktop's own close does; next: the app whose desk comes in front by itself, if any
  const close = (id, next = '') => { const i = ws.findIndex(d => wins[d.wins[0]]?.appId === id); delete wins[ws[i].wins[0]]; ws.splice(i, 1); if (view.panel === id) view.panel = next; changed(); };
  const saved = () => JSON.parse(store.get('wos.app-rail.state.v1') || '{}');
  return { rail: ctx.WosAppRail, root, panes, view, opened, close, changed, saved, mutate: () => ctx.mutate([]) };
}
const alone = (p, id) => { assert.equal(p.view.panel, id, 'the app that is left is the view\'s panel (its header has Hide)'); assert.equal(p.panes.app2, null); assert.ok(!p.panes.slots.includes('app2')); assert.equal(p.rail.state.split, false); };

test('two apps: closing the left one leaves the right one alone, unlocked', () => {
  const p = page(); p.rail.openSplit('notes'); p.rail.lock('left');
  assert.deepEqual([p.rail.state.left, p.rail.state.right, p.rail.state.lock], ['importer', 'notes', 'left']);
  p.close('importer'); alone(p, 'notes'); assert.equal(p.saved().alock, null);
});

test('two apps: closing the right one leaves the left one alone, and the split is not kept for later', () => {
  const p = page(); p.rail.openSplit('notes'); p.close('notes'); alone(p, 'importer');
  assert.deepEqual(p.opened, [], 'nothing opened again');
});

test('another app coming in front as the closed one goes does not take its side', () => {
  const p = page(); p.rail.openSplit('notes'); p.close('importer', 'messenger'); alone(p, 'notes');
});

test('sides swapped: the app that is left still shows alone', () => {
  const p = page(); p.rail.openSplit('notes'); p.rail.swap();
  assert.equal(p.rail.state.left, 'notes'); p.close('importer'); alone(p, 'notes');
});

test('AI chats and an app: closing the app leaves AI chats alone at once, no side kept', () => {
  const p = page(); p.rail.openSplit('wizard'); assert.equal(p.root.dataset.appRailChats, 'right');
  p.close('importer'); assert.equal('appRailChats' in p.root.dataset, false); assert.equal(p.saved().chats, null); assert.equal(p.view.chats, 1);
});

test('closing an app that is not on screen, or after the split has ended, moves nothing', () => {
  const p = page(); p.rail.openSplit('notes'); p.close('messenger');
  assert.deepEqual([p.rail.state.left, p.rail.state.right], ['importer', 'notes']);
  p.rail.close('right'); alone(p, 'importer'); const n = p.opened.length; p.close('notes'); assert.equal(p.opened.length, n); alone(p, 'importer');
});

test('closed while a Look is worn or the window is narrow: the split ends, what shows stays', () => {
  const p = page(); p.rail.openSplit('notes'); p.root.dataset.aadTabs = 'bar'; p.changed();
  p.close('importer'); assert.equal(p.panes.app2, null); assert.deepEqual(p.opened, []); assert.equal(p.view.chats, 0);
  // (and the app the Look opened after the close stays in front once Classic is back)
  const q = page(); q.rail.openSplit('notes'); q.root.dataset.look = 'office'; q.mutate(); q.close('importer', 'messenger');
  assert.equal(q.panes.app2, 'notes', 'the split rests while the Look is worn');
  delete q.root.dataset.look; q.mutate(); assert.equal(q.panes.app2, null); assert.equal(q.view.panel, 'messenger'); assert.deepEqual(q.opened, []);
});

test('a Look worn and gone with both apps still open: closing one then still leaves the other alone', () => {
  const p = page(); p.rail.openSplit('notes'); p.root.dataset.look = 'office'; p.mutate(); delete p.root.dataset.look; p.mutate();
  p.close('importer'); alone(p, 'notes');
});

// Home (wizard-ux issue 3323): the view hides its app panel; the split goes with it and comes back with it
const parts = p => [p.rail.state.left, p.rail.state.right, p.rail.state.lock];
test('Home puts the whole split away and brings it back: sides, order and lock', () => {
  const p = page(); p.rail.openSplit('notes'); p.rail.swap(); p.rail.lock('left'); const before = parts(p);
  assert.deepEqual(before, ['notes', 'importer', 'left']);
  const was = p.rail.putAway(); p.view.panel = ''; p.changed();
  assert.equal(p.panes.app2, null, 'no second app left on screen'); assert.equal(p.rail.state.split, false); assert.equal(p.rail.putAway(), null, 'nothing more to put away');
  assert.equal(p.rail.bringBack(was), true); p.view.panel = 'importer'; p.changed(); assert.deepEqual(parts(p), before);
});

test('Home and back with AI chats as a side; the second app closed meanwhile does not come back', () => {
  const p = page(); p.rail.openSplit('wizard'); const chats = p.rail.putAway(); assert.equal('appRailChats' in p.root.dataset, false);
  p.rail.bringBack(chats); assert.equal(p.root.dataset.appRailChats, 'right');
  const q = page(); q.rail.openSplit('notes'); const was = q.rail.putAway(); q.view.panel = ''; q.close('notes');
  assert.equal(q.rail.bringBack(was), false); assert.equal(q.panes.app2, null);
});

test('hiding the panel at Home or in the narrow window puts the split away; a worn Look keeps Classic\'s', async () => {
  const { closingPart } = await import('../web/layouts/ai-apps/desktop-closing.js');
  for (const [home, split, away] of [[false, true, 1], [true, false, 1], [true, true, 0]]) {
    let n = 0; const alone = [], aadVars = { pane: { id: 'importer', desk: 0, el: {} } }, nop = () => {};
    globalThis.WosAppRail = { state: { split, left: 'importer', right: 'notes' }, alone: id => alone.push(id), putAway: () => { n++; } };
    try {
      const part = closingPart({ aadVars, anim: nop, api: { listen: nop, frame: nop, sessions: { newChat: nop }, nav: { goDesk: nop } }, doneLoading: nop, flip: (_, fn) => fn(), mainChats: () => null, one: () => true, paintSplit: nop, reduced: () => true, retileSoon: nop, root: { dataset: {} } });
      part.bindLate({ here: () => ({ app: '' }), paintTop: nop }); part.hidePanel({ home });
    } finally { delete globalThis.WosAppRail; }
    assert.equal(n, away); assert.deepEqual(alone, away ? [] : ['notes']);
  }
  const p = page(); p.rail.openSplit('notes'); p.root.dataset.look = 'office'; p.mutate(); assert.equal(p.rail.putAway(), null); assert.equal(p.panes.app2, 'notes');
});

// A look at AI Chats or Home from the narrow window's bar keeps the split (wizard-ux issue 3332)
function looking(second = 'notes') {
  const p = page(); p.rail.openSplit(second); p.root.dataset.aadTabs = 'bar'; p.changed();
  const was = p.rail.putAway(); p.view.panel = ''; p.rail.rest('importer', was); p.changed();
  assert.equal(p.panes.app2, null, 'nothing left for half a window');
  p.shows = id => { p.view.panel = id; const back = p.rail.opened(id); p.changed(); return back; };
  p.widen = () => { delete p.root.dataset.aadTabs; p.changed(); };
  return p;
}
test('a look at AI Chats or Home in the narrow window: the app again brings the split back, narrow or wide', () => {
  const p = looking(); p.shows('importer'); p.widen(); assert.deepEqual(parts(p), ['importer', 'notes', null]); assert.equal(p.saved().rest, null);
  const q = looking(); q.widen(); assert.equal(q.rail.state.split, false); q.shows('importer'); assert.deepEqual(parts(q), ['importer', 'notes', null]);
  const c = looking('wizard'); c.shows('importer'); c.widen(); assert.deepEqual(parts(c), ['importer', 'wizard', null]);
});

test('back after a look and still narrow: one of its apps closed for good ends the split', () => {
  for (const [second, gone, next] of [['notes', 'importer', 'messenger'], ['notes', 'notes', 'importer'], ['wizard', 'importer', '']]) {
    const p = looking(second); p.shows('importer'); p.close(gone, next); assert.equal(p.panes.app2, null); assert.equal(p.saved().chats ?? null, null);
    p.widen(); assert.equal(p.rail.state.split, false, `${second}, ${gone} closed`);
  }
});

test('the resting split ends with another app in the wide window, one of its apps closed, or a new split', () => {
  const p = looking(); p.widen(); p.shows('messenger'); alone(p, 'messenger'); p.shows('importer'); alone(p, 'importer');
  for (const id of ['importer', 'notes']) { const q = looking(); q.close(id); assert.equal(q.saved().rest, null); }
  const r = looking(); r.widen(); r.rail.openSplit('messenger'); assert.equal(r.saved().rest, null);
});

test('hiding the panel: a look rests the split, a hide on purpose does not', async () => {
  const { closingPart } = await import('../web/layouts/ai-apps/desktop-closing.js');
  for (const [how, rests] of [[{ home: false }, 1], [{ look: true }, 1], [undefined, 0]]) {
    const rested = [], token = {}, nop = () => {}, aadVars = { pane: { id: 'importer', desk: 0, el: {} } };
    globalThis.WosAppRail = { state: { split: false }, putAway: () => token, rest: (id, was) => { assert.equal(aadVars.pane, null); assert.equal(was, token); rested.push(id); } };
    try {
      const part = closingPart({ aadVars, anim: nop, api: { listen: nop, frame: nop, sessions: { newChat: nop }, nav: { goDesk: nop } }, doneLoading: nop, flip: (_, fn) => fn(), mainChats: () => null, one: () => true, paintSplit: nop, reduced: () => true, retileSoon: nop, root: { dataset: {} } });
      part.bindLate({ here: () => ({ app: '' }), paintTop: nop }); part.hidePanel(how);
    } finally { delete globalThis.WosAppRail; }
    assert.deepEqual(rested, rests ? ['importer'] : []);
  }
});
