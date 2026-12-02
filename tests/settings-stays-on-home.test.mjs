// owner-correction: humanitylabs-org/wizard-ux#2307 · 2026-12-02 · "settings doesn't stay open on home screen when I toggle between chats and home"
// wizard-ux issue 2307: Settings opened on Home stays there across Home → Chats → Home. Phone: the bottom bar's
// section taps (web/app-sections.js) leave Settings to goDesk, which parks it on the desk you leave, instead of closing
// it first; a tap that stays on the same desk still closes it. Desktop (classic view): leaving Home puts the Home
// Settings panel aside and going Home brings it back (web/desktop/desktop-steps.js + desktop-settings.js).
// The same round trip in a real browser: tests/qa-settings-roundtrip.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/app-sections.js', import.meta.url), 'utf8');
const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');

/* ---- phone: the four-tile bar over a fake desk strip (the same fakes as tests/phone-sections.test.mjs) ---- */
function phone({ idx = 0, sheet = 'settings', apps = ['dn'] } = {}) {
  const store = new Map([['sections.v1', { apps }]]), local = new Map(), calls = { goDesk: [], closed: [], parked: [], opened: [] };
  const el = () => ({ listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, classList: { add() {}, remove() {}, contains: () => false }, querySelectorAll: () => [], querySelector: () => null, dataset: {}, before() {}, after() {}, remove() {}, setAttribute() {}, removeAttribute() {}, toggleAttribute() {}, hasAttribute: () => false, append() {}, appendChild() {}, style: { setProperty() {} }, id: '', className: '', innerHTML: '', children: [] });
  const dock = el(), launcher = el(), made = [];
  const root = { attrs: {}, dataset: { shell: 'phone', tweaks: '' }, getAttribute(k) { return this.attrs[k] ?? null; } };
  const APP = Object.fromEntries(['messenger', 'notes', 'music'].map(id => [id, { id, name: id, url: `/${id}/`, kind: 'wizard' }]));
  APP.wizard = { id: 'wizard', name: 'Chats', kind: 'chats' };
  const W = { c: { id: 'c', app: 'chats' }, n: { id: 'n', app: 'frame', appId: 'notes' }, g: { id: 'g', app: 'frame', appId: 'messenger' } };
  const desks = [{ id: 'home', home: true, wins: [] }, { id: 'dc', wins: ['c'], focus: 'c' }, { id: 'dg', wins: ['g'], focus: 'g' }, { id: 'dn', wins: ['n'], focus: 'n' }];
  const appVars = { desks, W, idx, sheet, dockSwiped: 0 };
  const ctx = {
    window: { WizCore: { appParts: {}, workspaceNav: { label: () => '' } } },
    document: { documentElement: root, getElementById: () => null, createElement: () => { const e = el(); made.push(e); return e; }, querySelectorAll: () => [] },
    localStorage: { getItem: k => local.has(k) ? local.get(k) : null, setItem: (k, v) => local.set(k, String(v)) },
    MutationObserver: class { observe() {} }, addEventListener() {}, Date, Math, JSON, Object, Set, console,
  };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(barSrc, ctx); vm.runInContext(src, ctx);
  const api = ctx.window.WizCore.appParts.sections({
    $: s => ({ '#dock': dock, '#orbWrap': el() })[s] ?? made.find(e => '#' + e.id === s) ?? null, APP, APPS: Object.values(APP), appVars, CHATS_APP: { id: 'wizard', name: 'Chats' },
    closeSheets: () => { if (appVars.sheet) calls.closed.push(appVars.sheet); appVars.sheet = null; }, closeWin() {},
    esc: s => String(s), HOME: 0, launcher, LIVE: {}, mainChats: w => !!w && w.app === 'chats',
    // goDesk as app-desks.js has it: moving with Settings open parks it on the desk you leave (liftSettings).
    goDesk: n => { calls.goDesk.push(n); const to = appVars.desks[n]; if (n !== appVars.idx && appVars.sheet === 'settings') { calls.parked.push(appVars.desks[appVars.idx].id); appVars.sheet = null; } const k = api.sectionsArrange(to); appVars.idx = k >= 0 ? k : n; },
    openApp: a => calls.opened.push(a.id), openSheet: w => { if (appVars.sheet) calls.closed.push(appVars.sheet); appVars.sheet = w; }, renderDots() {}, renderLauncher() {},
    save() {}, store: { get: (k, d) => store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : d, set: (k, v) => store.set(k, JSON.parse(JSON.stringify(v))) },
    syncDesks() {}, toast() {}, vib() {}, winApp: w => APP[w.appId] || APP.wizard,
  });
  const tap = sec => dock.listeners.click.forEach(f => f({ target: { closest: () => ({ dataset: { sec } }) }, stopPropagation() {} }));
  return { api, appVars, calls, tap, at: () => appVars.desks[appVars.idx].id };
}

for (const [sec, desk] of [['chats', 'dc'], ['slot', 'dg'], ['apps', 'dn']]) {
  test(`phone: Settings open on Home, the bar's ${sec} tile parks it on Home instead of closing it; Home again lands back on Home`, () => {
    const h = phone();
    h.tap(sec);
    assert.equal(h.at(), desk, `the ${sec} section is in front`);
    assert.deepEqual(h.calls.closed, [], 'Settings was not closed');
    assert.deepEqual(h.calls.parked, ['home'], 'Settings stays on Home (parked there, page and scroll kept by the shell)');
    h.tap('home');
    assert.equal(h.at(), 'home');
    assert.deepEqual(h.calls.closed, [], 'still not closed on the way back');
  });
}
test('phone: with Chats not open yet, the Chats tile opens it without closing Settings (the new desk parks it, as an app open does)', () => {
  const h = phone();
  h.appVars.desks = h.appVars.desks.filter(d => d.id !== 'dc');
  h.tap('chats');
  assert.deepEqual(h.calls.opened, ['wizard']); assert.deepEqual(h.calls.closed, []);
});
test('phone: a tap that stays on this desk still closes Settings (Home on Home, Chats on Chats)', () => {
  let h = phone(); h.tap('home');
  assert.deepEqual(h.calls.closed, ['settings']); assert.deepEqual(h.calls.goDesk, []);
  h = phone({ idx: 1 }); h.tap('chats');
  assert.deepEqual(h.calls.closed, ['settings']); assert.deepEqual(h.calls.goDesk, []);
});
test('phone: without Settings open, the bar still closes any other sheet before it moves (unchanged)', () => {
  const h = phone({ sheet: 'launcher' });
  h.tap('chats');
  assert.deepEqual(h.calls.closed, ['launcher']); assert.equal(h.at(), 'dc'); assert.deepEqual(h.calls.parked, []);
});

/* ---- desktop, classic view: Home's Settings panel is put aside when you leave Home and comes back on Home ---- */
const steps = readFileSync(new URL('../web/desktop/desktop-steps.js', import.meta.url), 'utf8');
const settingsPart = readFileSync(new URL('../web/desktop/desktop-settings.js', import.meta.url), 'utf8');
const slice = (text, start, end) => text.slice(text.indexOf(start), text.indexOf(end, text.indexOf(start)));

function desktop() {
  const cls = new Set(['is-modal']), attrs = {};
  const scrollers = [{ scrollTop: 0 }, { scrollTop: 140 }, { scrollTop: 0 }];
  const focusEl = { focused: 0, focus() { this.focused++; } };
  const setEl = {
    hidden: false, parentNode: 'body', classList: { add: c => cls.add(c), remove: (...c) => c.forEach(x => cls.delete(x)), contains: c => cls.has(c) },
    setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: k => { delete attrs[k]; },
    querySelectorAll: () => scrollers, querySelector: sel => sel.includes('data-st-back') ? focusEl : null,
  };
  const scrim = { hidden: false };
  const desktopVars = { W: {}, homeOpen: true, settingsModal: true, settingsPromoted: false, settingsParked: null };
  const calls = { renders: 0, page: 'chats', resets: 0, homeFocus: 0 };
  const showSettingsModal = () => { desktopVars.settingsModal = true; setEl.classList.add('is-modal'); scrim.hidden = false; };
  const settingsView = { focus: f => { if (!f) calls.page = ''; calls.resets++; } };
  const ctx = {
    desktopVars, setEl, scrim, showSettingsModal, settingsView, calls, document: { activeElement: null, documentElement: { hasAttribute: () => false } },
    renderSettings: () => { calls.renders++; }, settingsWin: () => null, closeWin() {}, hostSettings() {}, closePalette() {}, toggleKeys() {}, focusWin() {}, newWin() {},
    window: {}, settingsOver: () => false, CHATS: { beforeNavigate: () => true, saveDraft() {}, closeOverlay: () => false }, closeUsage() {}, LINKS: null, globalThis: {},
    store: { set() {} }, render() {}, $: () => ({ focus() { calls.homeFocus++; } }),
  };
  vm.createContext(ctx);
  const body = slice(settingsPart, '  function closeSettings(', '  function toggleSettings(') + slice(settingsPart, '  function openSettings(', '  // The Home Settings dialog')
    + slice(steps, '  function leaveHome(', '  /* Home: moved verbatim') + '\nthis.api = { closeSettings, parkSettings, unparkSettings, openSettings, leaveHome, goHome };';
  vm.runInContext(body, ctx);
  return { ...ctx.api, desktopVars, setEl, scrim, scrollers, calls, focusEl };
}

test('desktop classic: leaving Home with its Settings panel open puts it aside, page and scroll kept; Home again shows it', () => {
  const d = desktop();
  d.leaveHome();
  assert.equal(d.desktopVars.homeOpen, false);
  assert.equal(d.setEl.hidden, true, 'not over the desk'); assert.equal(d.scrim.hidden, true); assert.equal(d.desktopVars.settingsModal, false, 'no focus trap while away');
  assert.deepEqual(JSON.parse(JSON.stringify(d.desktopVars.settingsParked)), { scroll: [0, 140, 0] });
  d.scrollers[1].scrollTop = 0; // (what a hidden panel may lose)
  d.goHome();
  assert.equal(d.desktopVars.homeOpen, true);
  assert.equal(d.setEl.hidden, false, 'Settings is open again'); assert.equal(d.desktopVars.settingsModal, true, 'as the centred panel'); assert.equal(d.scrim.hidden, false);
  assert.equal(d.calls.page, 'chats', 'on the same page (the view is re-rendered, never sent to its list)'); assert.equal(d.calls.resets, 0);
  assert.equal(d.scrollers[1].scrollTop, 140, 'at the same scroll');
  assert.equal(d.focusEl.focused, 1, 'the keyboard is inside the panel again'); assert.equal(d.calls.homeFocus, 0);
  assert.equal(d.desktopVars.settingsParked, null);
});
test('desktop classic: Settings closed on Home stays closed after the round trip, and opening Settings drops a parked panel', () => {
  let d = desktop();
  d.closeSettings();
  assert.equal(d.setEl.hidden, true); assert.equal(d.desktopVars.settingsParked, null, 'a real close parks nothing');
  d.leaveHome(); d.goHome();
  assert.equal(d.setEl.hidden, true, 'Home comes back with nothing open'); assert.equal(d.calls.homeFocus, 1);
  d = desktop();
  d.leaveHome(); assert.ok(d.desktopVars.settingsParked);
  d.openSettings(); assert.equal(d.desktopVars.settingsParked, null);
});
