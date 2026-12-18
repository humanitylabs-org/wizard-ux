// Regression for try-wizard issue 449: Classic's split view leaked into other Looks. While a Look other
// than Classic is worn (html[data-look], core/looks.js) the Apps column's split rests: AI chats' side comes off the page
// (so the window a Look opens shows one thing), not out of the saved state, no split menus or state are offered, and
// with Classic back the split is on the page again. Runs the real desktop/desktop-apprail.js in a vm with a small fake
// page. Browser proof: tests/qa-look-no-classic-split.cjs (Office and Pasture, wide and narrow, a reload, back to Classic).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/desktop/desktop-apprail.js', import.meta.url), 'utf8');

function page({ saved = { chats: 'left' }, look = '' } = {}) {
  const store = new Map([['wos.app-rail.state.v1', JSON.stringify(saved)]]), observers = [], resizes = [];
  const style = { getPropertyValue: () => '', setProperty() {}, removeProperty() {} };
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', ...(look ? { look } : {}) }, style };
  const doc = {
    documentElement: root, readyState: 'complete', body: { appendChild() {} },
    addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    createElement: () => ({ style: {}, remove() {} }),
  };
  const ctx = {
    document: doc, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    __wux: { arrange: () => true, ws: [], wins: {}, cur: 0, toast() {} },
    WizCore: { apps: () => ({ APP: {}, APPS: [] }), panes: { get: () => ({ slots: ['chats', 'app'] }), set() {}, subscribe() {} } },
    MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} },
    Event: class { constructor(type) { this.type = type; } },
    addEventListener() {}, dispatchEvent: e => { resizes.push(e.type); return true; },
    requestAnimationFrame: fn => fn(), getComputedStyle: () => ({ backgroundColor: '' }), setTimeout, Date, JSON, Object, String, Number, Array, Set,
  };
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(src, ctx);
  const mutate = () => { for (const o of observers) o.fn([]); };
  return { root, store, resizes, mutate, rail: () => ctx.WosAppRail, saved: () => JSON.parse(store.get('wos.app-rail.state.v1')) };
}

test('Classic: the saved AI chats side of the split is on the page (as before)', () => {
  const p = page();
  assert.equal(p.root.dataset.appRailChats, 'left');
  assert.equal(p.rail().state?.chats, 'left');
});

test('a Look worn: the split comes off the page, stays saved, and the column offers nothing', () => {
  const p = page();
  p.root.dataset.look = 'office'; p.mutate();
  assert.equal('appRailChats' in p.root.dataset, false, 'AI chats is no side of a split while the Look is worn');
  assert.equal(p.saved().chats, 'left', 'Classic\'s split is kept');
  assert.equal(p.rail().state, null, 'no split state while the Look is worn');
  assert.equal(p.rail().openSplit('messenger'), false, 'no split can be made from a Look');
  assert.deepEqual([...p.rail().columnActs('messenger')], [], 'no split entries in the column menu');
  assert.ok(p.resizes.includes('resize'), 'the view lays itself out again');
});

test('Classic back: the split as he left it', () => {
  const p = page();
  p.root.dataset.look = 'pasture'; p.mutate();
  delete p.root.dataset.look; p.mutate();
  assert.equal(p.root.dataset.appRailChats, 'left');
  assert.equal(p.saved().chats, 'left');
});

test('a reload with a Look worn: the split never shows, and comes back with Classic', () => {
  const p = page({ look: 'office' });
  assert.equal('appRailChats' in p.root.dataset, false);
  delete p.root.dataset.look; p.mutate();
  assert.equal(p.root.dataset.appRailChats, 'left');
});

test('no split saved: a Look worn and gone leaves the page as it was', () => {
  const p = page({ saved: {} });
  p.root.dataset.look = 'office'; p.mutate(); delete p.root.dataset.look; p.mutate();
  assert.equal('appRailChats' in p.root.dataset, false);
  assert.equal(p.saved().chats, undefined);
});
