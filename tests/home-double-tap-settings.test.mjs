// wizard-ux issue 2647, switch wizard/home-double-tap-settings (off by default): on the phone, two taps on Home within
// the bar's double-tap window (core/phone-bar.js doubleTap, the timer AI chats' double tap to Inbox uses) open the same
// Settings sheet as Home's gear (web/app-sections.js secHomeSettings). Settings already open comes back on its page and
// scroll (openSheet's `keep`, web/app-deskset.js). The bar is run over a fake desk strip (as
// tests/settings-stays-on-home.test.mjs does). Browser proof: tests/qa-home-double-tap-settings.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/app-sections.js', import.meta.url), 'utf8');
const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
const desksetSrc = readFileSync(new URL('../web/app-deskset.js', import.meta.url), 'utf8');
const ID = 'wizard/home-double-tap-settings';

function phone({ idx = 0, sheet = null, on = true, shell = 'phone', chatsMenu = false, appsMenu = false } = {}) {
  const store = new Map([['sections.v1', { apps: ['dn'] }]]), local = new Map(), calls = { goDesk: [], closed: [], parked: [], sheets: [], menus: [] };
  const el = () => ({ listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, classList: { add() {}, remove() {}, contains: () => false }, querySelectorAll: () => [], querySelector: () => null, dataset: {}, before() {}, after() {}, remove() {}, setAttribute() {}, removeAttribute() {}, toggleAttribute() {}, hasAttribute: () => false, append() {}, appendChild() {}, style: { setProperty() {} }, id: '', className: '', innerHTML: '', children: [] });
  const dock = el(), made = [];
  const root = { attrs: {}, dataset: { shell, tweaks: on ? 'wizard/unified-inbox ' + ID : 'wizard/unified-inbox' }, getAttribute(k) { return this.attrs[k] ?? null; } };
  const APP = Object.fromEntries(['messenger', 'notes'].map(id => [id, { id, name: id, url: `/${id}/`, kind: 'wizard' }]));
  APP.wizard = { id: 'wizard', name: 'Chats', kind: 'chats' };
  const W = { c: { id: 'c', app: 'chats' }, n: { id: 'n', app: 'frame', appId: 'notes' }, g: { id: 'g', app: 'frame', appId: 'messenger' } };
  const desks = [{ id: 'home', home: true, wins: [] }, { id: 'dc', wins: ['c'], focus: 'c' }, { id: 'dg', wins: ['g'], focus: 'g' }, { id: 'dn', wins: ['n'], focus: 'n' }];
  const appVars = { desks, W, idx, sheet, stDesk: null, dockSwiped: 0 };
  const menus = { chats: chatsMenu, apps: appsMenu };
  const ctx = {
    window: { WizCore: { appParts: {}, workspaceNav: { label: () => '' },
      chatsSwitcher: { close: () => { if (menus.chats) calls.menus.push('chats'); menus.chats = false; } },
      appsPanel: { isOpen: () => menus.apps, close: () => { calls.menus.push('apps'); menus.apps = false; } } } },
    document: { documentElement: root, getElementById: () => null, createElement: () => { const e = el(); made.push(e); return e; }, querySelectorAll: () => [] },
    localStorage: { getItem: k => local.has(k) ? local.get(k) : null, setItem: (k, v) => local.set(k, String(v)) },
    MutationObserver: class { observe() {} }, addEventListener() {}, Date, Math, JSON, Object, Set, Number, console,
  };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(barSrc, ctx); vm.runInContext(src, ctx);
  const api = ctx.window.WizCore.appParts.sections({
    $: s => ({ '#dock': dock, '#orbWrap': el() })[s] ?? made.find(e => '#' + e.id === s) ?? null, APP, APPS: Object.values(APP), appVars, CHATS_APP: { id: 'wizard', name: 'Chats' },
    closeSheets: () => { if (appVars.sheet) calls.closed.push(appVars.sheet); appVars.sheet = null; }, closeWin() {},
    esc: s => String(s), HOME: 0, launcher: el(), LIVE: {}, mainChats: w => !!w && w.app === 'chats',
    // goDesk as app-desks.js has it: moving with Settings open parks it on the desk you leave (liftSettings).
    goDesk: n => { calls.goDesk.push(n); if (n !== appVars.idx && appVars.sheet === 'settings') { appVars.stDesk = appVars.desks[appVars.idx].id; calls.parked.push(appVars.stDesk); appVars.sheet = null; } const k = api.sectionsArrange(appVars.desks[n]); appVars.idx = k >= 0 ? k : n; },
    openApp() {}, openSheet: (w, q, o) => { calls.sheets.push({ w, keep: !!o?.keep }); if (appVars.sheet) calls.closed.push(appVars.sheet); appVars.stDesk = null; appVars.sheet = w; }, renderDots() {}, renderLauncher() {},
    save() {}, store: { get: (k, d) => store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : d, set: (k, v) => store.set(k, JSON.parse(JSON.stringify(v))) },
    syncDesks() {}, toast() {}, vib() {}, winApp: w => APP[w.appId] || APP.wizard,
  });
  // A tap on a tile: its finger-down (with its own time stamp, ms) and its click, as the bar sees them.
  const fire = (type, e) => dock.listeners[type]?.forEach(f => f({ pointerId: 1, isPrimary: true, clientX: 0, clientY: 0, stopPropagation() {}, ...e }));
  const tap = (sec, at) => { const target = { closest: s => s.includes('.sec-tile') ? { dataset: { sec }, setPointerCapture() {} } : null }; fire('pointerdown', { target, timeStamp: at }); fire('pointerup', { target, timeStamp: at + 40 }); fire('click', { target, timeStamp: at + 45 }); };
  return { api, appVars, calls, tap, at: () => appVars.desks[appVars.idx].id, settings: () => appVars.sheet === 'settings', menus };
}

test('2647: switch off, a double tap on Home is two single taps (no Settings)', () => {
  for (const idx of [0, 1]) {
    const h = phone({ on: false, idx });
    h.tap('home', 1000); h.tap('home', 1150);
    assert.equal(h.at(), 'home'); assert.equal(h.settings(), false); assert.deepEqual(h.calls.sheets, []);
  }
});

test('2647: a double tap on Home opens Settings (as the gear: top of the list) from Home, AI chats, Messages and an app', () => {
  for (const [idx, from] of [[0, 'home'], [1, 'chats'], [2, 'messages'], [3, 'app']]) {
    const h = phone({ idx });
    h.tap('home', 1000);
    assert.equal(h.at(), 'home', from + ': the first tap is today\'s single tap'); assert.equal(h.settings(), false, from + ': no Settings after one tap');
    h.tap('home', 1300);
    assert.equal(h.at(), 'home', from + ': Home in front'); assert.equal(h.settings(), true, from + ': Settings open');
    assert.deepEqual(h.calls.sheets, [{ w: 'settings', keep: false }], from + ': opened fresh, as the gear opens it');
  }
});

test('2647: no bar menu is left open (the AI chats menu, the Apps menu)', () => {
  const h = phone({ idx: 3, chatsMenu: true, appsMenu: true });
  h.tap('home', 1000); h.tap('home', 1200);
  assert.equal(h.settings(), true); assert.equal(h.menus.chats, false); assert.equal(h.menus.apps, false);
  const l = phone({ sheet: 'launcher' });
  l.tap('home', 1000); l.tap('home', 1200);
  assert.equal(l.settings(), true, 'the old Apps sheet gives way to Settings');
});

test('2647: Settings already open stays open on its page and scroll (not a toggle)', () => {
  const h = phone({ sheet: 'settings' });
  h.tap('home', 1000);
  assert.equal(h.settings(), false, 'one tap on Home with Settings open closes it, as today');
  h.tap('home', 1200);
  assert.equal(h.settings(), true); assert.deepEqual(h.calls.sheets, [{ w: 'settings', keep: true }], 'reopened as it was');
  // Settings open on AI chats' desk: the first tap goes Home (Settings parks on AI chats), the second brings it Home, as it was.
  const c = phone({ idx: 1, sheet: 'settings' });
  c.tap('home', 1000); assert.deepEqual(c.calls.parked, ['dc']);
  c.tap('home', 1200);
  assert.equal(c.at(), 'home'); assert.equal(c.settings(), true); assert.deepEqual(c.calls.sheets, [{ w: 'settings', keep: true }]);
});

test('2647: slow taps (450 ms or more apart) and a third quick tap are single taps', () => {
  const h = phone({ idx: 1 });
  h.tap('home', 1000); h.tap('home', 1450);
  assert.equal(h.settings(), false, '450 ms: two taps'); assert.deepEqual(h.calls.sheets, []);
  const q = phone();
  q.tap('home', 1000); q.tap('home', 1449); assert.equal(q.settings(), true, '449 ms: a double tap');
  q.tap('home', 1600); assert.equal(q.settings(), false, 'a third quick tap starts a new pair: today\'s single tap (closes it)');
  assert.equal(q.calls.sheets.length, 1);
});

test('2647: the desktop shell is untouched', () => {
  const h = phone({ shell: 'desktop' });
  h.tap('home', 1000); h.tap('home', 1200);
  assert.deepEqual(h.calls.sheets, []); assert.equal(h.settings(), false);
});

test('2647: the bar\'s shared double-tap timer counts finger-downs under 450 ms apart, by their own time stamps', () => {
  const c = { window: { WizCore: {} }, Number, Date, Object }; c.window.window = c.window; vm.createContext(c); vm.runInContext(barSrc, c);
  const { doubleTap, DBL_MS } = c.window.WizCore.phoneBar;
  assert.equal(DBL_MS, 450);
  const t = doubleTap();
  assert.equal(t.down({ timeStamp: 100 }), false); assert.equal(t.double(), false, 'the first tap is not a double');
  assert.equal(t.down({ timeStamp: 549 }), true); assert.equal(t.double(), true); assert.equal(t.double(), false, 'one pair, one double');
  assert.equal(t.down({ timeStamp: 600 }), false, 'a third tap starts a new pair');
  const slow = doubleTap(); slow.down({ timeStamp: 0 }); slow.down({ timeStamp: 450 }); assert.equal(slow.double(), false);
});

test('2647: openSheet keep leaves the Settings page and scroll alone; the gear still opens at the top', () => {
  const run = keep => {
    const body = { scrollTop: 300 }, calls = { focus: 0, render: 0 };
    const el = () => ({ classList: { add() {}, remove() {} }, style: {}, dataset: {}, setAttribute() {}, removeAttribute() {} });
    const c = { window: { WizCore: { appParts: {} } }, document: { activeElement: null } }; c.window.window = c.window; vm.createContext(c); vm.runInContext(desksetSrc, c);
    const appVars = { desks: [{ id: 'home' }], idx: 0, sheet: null, stDesk: null, settingsView: { focus: () => calls.focus++ } };
    const d = c.window.WizCore.appParts.deskset({ $: s => s === '#settingsBody' ? body : el(), appVars, closeMenu() {}, closeSheets() {}, device: el(), foldOpen: {}, inboxEl: el(), launcher: el(), openChatsList() {}, renderLauncher() {}, renderSettings: () => calls.render++, settingsEl: el(), tourEv() {}, vib() {} });
    d.openSheet('settings', '', keep ? { keep: true } : undefined);
    return { top: body.scrollTop, ...calls, sheet: appVars.sheet };
  };
  assert.deepEqual(run(true), { top: 300, focus: 0, render: 1, sheet: 'settings' });
  assert.deepEqual(run(false), { top: 0, focus: 1, render: 1, sheet: 'settings' });
});
