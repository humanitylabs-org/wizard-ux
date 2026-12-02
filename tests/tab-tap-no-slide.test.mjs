// owner-correction: humanitylabs-org/wizard-ux#2336 · 2026-12-02 · "there's a weird sliding animation when I tap between the two tabs. Let's get rid of that."
// wizard-ux issue 2336: on the phone a tap on a bottom-bar tile (Home, Chats, the Messenger slot, Apps) paints its
// section in the same frame. The tap moves the desks while the device carries .tab-snap, and core/phone-sections.css
// turns every transition off on the track, the Settings panel riding it, the scrim, the desk blur and the background
// for that change; a swipe never carries it and still slides. The same in a real browser (every transition that starts
// is recorded): tests/qa-tab-tap-instant.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/app-sections.js', import.meta.url), 'utf8');
const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/core/phone-sections.css', import.meta.url), 'utf8');

function phone({ idx = 0, sheet = null } = {}) {
  const frames = [], moves = [];
  const classes = new Set(), device = { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) }, get offsetWidth() { return 412; } };
  const el = () => ({ listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, classList: { add() {}, remove() {}, contains: () => false }, querySelectorAll: () => [], querySelector: () => null, dataset: {}, before() {}, after() {}, remove() {}, setAttribute() {}, removeAttribute() {}, toggleAttribute() {}, hasAttribute: () => false, append() {}, appendChild() {}, style: { setProperty() {} }, id: '', className: '', innerHTML: '', children: [] });
  const dock = el(), made = [];
  const root = { attrs: {}, dataset: { shell: 'phone', tweaks: '' }, getAttribute(k) { return this.attrs[k] ?? null; } };
  const APP = Object.fromEntries(['messenger', 'notes'].map(id => [id, { id, name: id, url: `/${id}/`, kind: 'wizard' }]));
  APP.wizard = { id: 'wizard', name: 'Chats', kind: 'chats' };
  const W = { c: { id: 'c', app: 'chats' }, n: { id: 'n', app: 'frame', appId: 'notes' }, g: { id: 'g', app: 'frame', appId: 'messenger' } };
  const desks = [{ id: 'home', home: true, wins: [] }, { id: 'dc', wins: ['c'], focus: 'c' }, { id: 'dg', wins: ['g'], focus: 'g' }, { id: 'dn', wins: ['n'], focus: 'n' }];
  const appVars = { desks, W, idx, sheet, dockSwiped: 0 };
  const ctx = {
    window: { WizCore: { appParts: {}, workspaceNav: { label: () => '' } } },
    document: { documentElement: root, getElementById: () => null, createElement: () => { const e = el(); made.push(e); return e; }, querySelectorAll: () => [], querySelector: s => s === '.device' ? device : null },
    localStorage: { getItem: () => null, setItem() {} },
    requestAnimationFrame: f => frames.push(f),
    MutationObserver: class { observe() {} }, addEventListener() {}, Date, Math, JSON, Object, Set, console,
  };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(barSrc, ctx); vm.runInContext(src, ctx);
  const store = new Map([['sections.v1', { apps: ['dn'] }]]);
  const api = ctx.window.WizCore.appParts.sections({
    $: s => ({ '#dock': dock, '#orbWrap': el() })[s] ?? made.find(e => '#' + e.id === s) ?? null, APP, APPS: Object.values(APP), appVars, CHATS_APP: { id: 'wizard', name: 'Chats' },
    closeSheets: () => { appVars.sheet = null; }, closeWin() {},
    esc: s => String(s), HOME: 0, launcher: el(), LIVE: {}, mainChats: w => !!w && w.app === 'chats',
    // goDesk as the shell has it: it places the track; record whether transitions were off (.tab-snap) when it did.
    goDesk: n => { moves.push({ to: n, snap: classes.has('tab-snap') }); const k = api.sectionsArrange(appVars.desks[n]); appVars.idx = k >= 0 ? k : n; },
    openApp: a => moves.push({ open: a.id, snap: classes.has('tab-snap') }), openSheet: w => { appVars.sheet = w; }, renderDots() {}, renderLauncher() {},
    save() {}, store: { get: (k, d) => store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : d, set: (k, v) => store.set(k, JSON.parse(JSON.stringify(v))) },
    syncDesks() {}, toast() {}, vib() {}, winApp: w => APP[w.appId] || APP.wizard,
  });
  const tap = sec => dock.listeners.click.forEach(f => f({ target: { closest: () => ({ dataset: { sec } }) }, stopPropagation() {} }));
  const flush = () => { while (frames.length) frames.shift()(); };
  return { api, appVars, moves, tap, flush, snapping: () => classes.has('tab-snap'), at: () => appVars.desks[appVars.idx].id };
}

for (const [sec, desk] of [['chats', 'dc'], ['slot', 'dg'], ['apps', 'dn']]) {
  test(`phone: tapping the ${sec} tile and then Home moves with every transition off (no slide), and they come back after the frame`, () => {
    const h = phone({ sheet: 'settings' });
    h.tap(sec);
    assert.equal(h.at(), desk);
    assert.deepEqual(h.moves.map(m => m.snap), [true], 'the tap moved the desks with .tab-snap on');
    assert.ok(h.snapping(), 'still off until the new places are painted');
    h.flush(); assert.equal(h.snapping(), false, 'transitions are back after the frame');
    h.tap('home'); assert.equal(h.at(), 'home');
    assert.deepEqual(h.moves.map(m => m.snap), [true, true]);
    h.flush(); assert.equal(h.snapping(), false);
  });
}
test('phone: a first tap that opens the Chats section also paints without a slide', () => {
  const h = phone(); h.appVars.desks = h.appVars.desks.filter(d => d.id !== 'dc');
  h.tap('chats'); assert.deepEqual(h.moves, [{ open: 'wizard', snap: true }]);
});
test('phone: a swipe to the next section still slides (no .tab-snap)', () => {
  const h = phone();
  h.api.sectionsSwipe(1);
  assert.equal(h.at(), 'dc'); assert.deepEqual(h.moves.map(m => m.snap), [false]); assert.equal(h.snapping(), false);
});
test('phone: two quick taps keep transitions off until the last one is painted', () => {
  const h = phone();
  h.tap('chats'); h.tap('home');
  assert.ok(h.snapping()); h.flush(); assert.equal(h.snapping(), false);
});
test('phone-sections.css: .tab-snap turns transitions off on the track, the Settings sheet, the scrim, the desks and the background', () => {
  const rule = css.match(/\.device\.tab-snap\s+:is\(([^)]*)\)\s*\{\s*transition:\s*none\s*!important;\s*\}/);
  assert.ok(rule, 'the .tab-snap rule is there');
  for (const sel of ['.track', '.sheet', '.scrim', '.desk', '.nebula']) assert.ok(rule[1].split(',').map(s => s.trim()).includes(sel), sel);
});
