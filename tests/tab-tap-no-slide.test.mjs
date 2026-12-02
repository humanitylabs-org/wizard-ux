// owner-correction: humanitylabs-org/wizard-ux#2336 · 2026-12-02 · "there's a weird sliding animation when I tap between the two tabs. Let's get rid of that."
// wizard-ux issue 2336: on the phone a tap on a bottom-bar tile (Home, Chats, the Messenger slot, Apps) paints its
// section in the same frame. The tap runs with WizCore.secTapping set (app-sections.js); a desk move it makes (goDesk,
// app-desks.js) puts .tab-snap on the device, and core/phone-sections.css turns every transition off on the track, the
// Settings panel riding it, the scrim, the desk blur and the background for that move. A swipe, and a tap that moves no
// desk, never carry it. The same in a real browser (every transition that starts is recorded): tests/qa-tab-tap-instant.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/app-sections.js', import.meta.url), 'utf8');
const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');

function phone({ idx = 0, sheet = null } = {}) {
  const moves = [];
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
    document: { documentElement: root, getElementById: () => null, createElement: () => { const e = el(); made.push(e); return e; }, querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem() {} },
    MutationObserver: class { observe() {} }, addEventListener() {}, Date, Math, JSON, Object, Set, console,
  };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(barSrc, ctx); vm.runInContext(src, ctx);
  const store = new Map([['sections.v1', { apps: ['dn'] }]]);
  const api = ctx.window.WizCore.appParts.sections({
    $: s => ({ '#dock': dock, '#orbWrap': el() })[s] ?? made.find(e => '#' + e.id === s) ?? null, APP, APPS: Object.values(APP), appVars, CHATS_APP: { id: 'wizard', name: 'Chats' },
    closeSheets: () => { appVars.sheet = null; }, closeWin() {},
    esc: s => String(s), HOME: 0, launcher: el(), LIVE: {}, mainChats: w => !!w && w.app === 'chats',
    // goDesk: record whether it ran inside a bar tap (goDesk then moves with no slide; tested below on the real goDesk).
    goDesk: n => { moves.push({ to: n, snap: !!ctx.window.WizCore.secTapping }); const k = api.sectionsArrange(appVars.desks[n]); appVars.idx = k >= 0 ? k : n; },
    openApp: a => moves.push({ open: a.id, snap: !!ctx.window.WizCore.secTapping }), openSheet: w => { appVars.sheet = w; }, renderDots() {}, renderLauncher() {},
    save() {}, store: { get: (k, d) => store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : d, set: (k, v) => store.set(k, JSON.parse(JSON.stringify(v))) },
    syncDesks() {}, toast() {}, vib() {}, winApp: w => APP[w.appId] || APP.wizard,
  });
  const tap = sec => dock.listeners.click.forEach(f => f({ target: { closest: () => ({ dataset: { sec } }) }, stopPropagation() {} }));
  return { api, appVars, moves, tap, tapping: () => !!ctx.window.WizCore.secTapping, armedUntil: () => ctx.window.WizCore.secTapUntil || 0, at: () => appVars.desks[appVars.idx].id };
}

for (const [sec, desk] of [['chats', 'dc'], ['slot', 'dg'], ['apps', 'dn']]) {
  test(`phone: tapping the ${sec} tile and then Home moves the desks as a bar tap (no slide), and only while the tap runs`, () => {
    const h = phone({ sheet: 'settings' });
    h.tap(sec); assert.equal(h.at(), desk);
    h.tap('home'); assert.equal(h.at(), 'home');
    assert.deepEqual(h.moves.map(m => m.snap), [true, true]);
    assert.equal(h.tapping(), false, 'over once the tap has run');
  });
}
test('phone: a first tap that opens the Chats section is a bar tap too', () => {
  const h = phone(); h.appVars.desks = h.appVars.desks.filter(d => d.id !== 'dc');
  h.tap('chats'); assert.deepEqual(h.moves, [{ open: 'wizard', snap: true }]);
});
test('phone: a swipe to the next section is not a bar tap (it still slides)', () => {
  const h = phone();
  h.api.sectionsSwipe(1);
  assert.equal(h.at(), 'dc'); assert.deepEqual(h.moves.map(m => m.snap), [false]);
});
test('phone: a tap that opens a section arms the move that comes a moment later (an app behind a setup gate); a swipe disarms it', () => {
  const h = phone(); h.appVars.desks = h.appVars.desks.filter(d => d.id !== 'dg');
  h.tap('slot'); assert.deepEqual(h.moves, [{ open: 'messenger', snap: true }]);
  assert.ok(h.armedUntil() > Date.now(), 'armed');
  h.api.sectionsSwipe(1); assert.equal(h.armedUntil(), 0, 'a swipe disarms it');
  h.tap('home'); assert.equal(h.armedUntil(), 0, 'a tap that only moves arms nothing');
});

/* ---- the real goDesk (app-desks.js): a move inside a bar tap carries .tab-snap until the frame after it is painted ---- */
const desksSrc = readFileSync(new URL('../web/app-desks.js', import.meta.url), 'utf8');
function desksPart() {
  const frames = [], classes = new Set(), placed = [];
  const device = { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } };
  const el = () => ({ addEventListener() {}, setAttribute() {}, removeAttribute() {}, toggleAttribute() {}, appendChild() {}, querySelectorAll: () => [], classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, innerHTML: '', className: '', dataset: {}, style: {}, children: [], hidden: true, id: '' });
  const ctx = {
    window: { WizCore: { appParts: {}, workspaceNav: { icon: () => '' } }, WizSigil: { orb() {} } },
    document: { documentElement: { dataset: { shell: 'phone' }, toggleAttribute() {} }, getElementById: () => null, createElement: el, querySelector: s => s === '.device' ? device : null, querySelectorAll: () => [], addEventListener() {}, hidden: false, body: { classList: { add() {}, remove() {} } } },
    requestAnimationFrame: f => frames.push(f), addEventListener() {}, MutationObserver: class { observe() {} }, navigator: { userAgent: '' }, setTimeout, clearTimeout, Date, Math, console,
  };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(desksSrc, ctx);
  const appVars = { desks: [{ id: 'home', home: true, wins: [] }, { id: 'dc', wins: ['c'], focus: 'c' }], W: { c: { id: 'c', app: 'chats' } }, idx: 0, sheet: null, dockSwiped: 0, LINKS: null };
  const { goDesk, bindLate } = ctx.window.WizCore.appParts.desks({ $: s => s === '#deskLabel' ? el() : el(), appVars, CHATS: { beforeNavigate: () => true, CH: {} }, deskName: () => 'x', esc: s => s, HOME: 0, isReviewDesk: () => false, markVisibleThreadsSeen() {}, placeTrack: (dx, anim) => placed.push({ anim, snap: classes.has('tab-snap') }), save() {}, scheduleParking() {}, syncDesks() {}, syncImmersive() {}, tourEv() {}, vib() {}, winApp: () => ({}) });
  bindLate({ closeOverview() {}, liftSettings() {}, newDesk() {}, openOverview() {}, paintOrbBadge() {}, sectionsArrange: () => -1, sectionsPaint() {}, syncBound() {}, syncReviewChip() {} });
  return { ctx, goDesk, appVars, placed, frames, snapping: () => classes.has('tab-snap'), flush: () => { while (frames.length) frames.shift()(); } };
}
test('goDesk: a move inside a bar tap puts .tab-snap on the device before the track moves, and takes it off after the next frame', () => {
  const d = desksPart();
  d.ctx.window.WizCore.secTapping = true; d.goDesk(1); d.ctx.window.WizCore.secTapping = false;
  assert.equal(d.appVars.idx, 1);
  assert.deepEqual(d.placed.map(p => p.snap), [true], 'the track was placed with transitions off');
  assert.ok(d.snapping(), 'still off for the frame that paints the move');
  d.frames.shift()(); assert.ok(d.snapping(), 'one frame is not enough: the move must be painted first');
  d.flush(); assert.equal(d.snapping(), false, 'transitions are back afterwards');
});
test('goDesk: a move outside a bar tap (a swipe, Back, a link) keeps the slide', () => {
  const d = desksPart(); d.goDesk(1);
  assert.deepEqual(d.placed.map(p => p.snap), [false]); assert.equal(d.snapping(), false);
});
test('goDesk: the first move after a tap opened a section (armed) has no slide, and it disarms', () => {
  const d = desksPart(); d.ctx.window.WizCore.secTapUntil = Date.now() + 1500;
  d.goDesk(1); assert.deepEqual(d.placed.map(p => p.snap), [true]); assert.equal(d.ctx.window.WizCore.secTapUntil, 0);
  d.flush(); d.goDesk(0); assert.deepEqual(d.placed.map(p => p.snap), [true, false], 'the next move slides again');
});
test('goDesk: an armed tap that ran out (1.5 s) does not take a later move', () => {
  const d = desksPart(); d.ctx.window.WizCore.secTapUntil = Date.now() - 1;
  d.goDesk(1); assert.deepEqual(d.placed.map(p => p.snap), [false]);
});
test('goDesk: a bar tap that moves no desk leaves transitions on (its sheets animate as before)', () => {
  const d = desksPart();
  d.ctx.window.WizCore.secTapping = true; d.goDesk(0); d.ctx.window.WizCore.secTapping = false;
  assert.equal(d.snapping(), false);
});
