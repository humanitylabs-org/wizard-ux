// The Chats + Messenger desktop view (wizard-ux issue 2119, switch wizard/chats-messenger-view, off by default; it
// replaced the twin panels of issue 2087): the desktop part web/desktop/desktop-twin.js run in a vm with the shell's
// names faked. Switch off, or on but another view (AI apps, Desks) in front: nothing is routed to the columns and no
// window is made. In the view: the main Chats opens in the left column and a chat with it; the right column holds the
// phone's Messenger slot (the pinned app, else Messenger, else the first chat app, never an agent); other apps are not
// ours (they open on the desk between); a column is never hidden; Full width toggles and Esc ends it first; leaving the
// view closes both windows.
// Browser proof (from AI apps and Desks, 1440 and 1280 wide): tests/qa-chats-messenger-view.cjs.
// Run: node --test tests/chats-messenger-view.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ID = 'wizard/chats-messenger-view';
const code = readFileSync(new URL('../web/desktop/desktop-twin.js', import.meta.url), 'utf8');

function world({ on = false, view = true, apps = null, pinned = '', setup = null } = {}) {
  const calls = [], observers = [], store = {};
  const html = { dataset: { tweaks: on ? 'wizard/top-tabs ' + ID : 'wizard/top-tabs', ...(view ? { deskView: 'chats-messenger' } : {}) }, toggleAttribute() {} };
  const stage = { style: { setProperty() {}, removeProperty() {} }, querySelector: () => null, appendChild: n => n, addEventListener() {} };
  const document = { documentElement: html, activeElement: null, getElementById: () => null, createElement: () => ({}), querySelector: () => null };
  const APPS = apps || [
    { id: 'wizard', kind: 'chats', name: 'Chats', url: '' },
    { id: 'messenger', kind: 'wizard', name: 'Messenger', url: '/messenger/' },
    { id: 'notes', kind: 'wizard', name: 'Notes', url: '/notes/' },
  ];
  const APP = Object.fromEntries(APPS.map(a => [a.id, a]));
  const ctx = {
    window: { WizCore: {}, ...(setup ? { WosAppSetup: setup } : {}) }, document, MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} },
    localStorage: { getItem: k => k === 'wos.phone.slot.v1' ? pinned : null }, setTimeout: () => 0, queueMicrotask: () => {},
  };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const desktopVars = { W: {} };
  let n = 0;
  const twin = { left: null, right: null, open: { left: false, right: false }, full: '' };
  const CHATS = {
    openChat: (id, sid) => { desktopVars.W[id].thread = sid; calls.push(['openChat', id, sid]); },
    openNewDraft: id => { desktopVars.W[id].thread = '__new__'; calls.push(['newDraft', id]); },
    markVisibleThreadsSeen() {}, saveDraft: id => calls.push(['saveDraft', id]), forget: id => calls.push(['forget', id]), threadBack: w => { w.thread = null; return 'thread'; },
  };
  const part = ctx.window.WizCore.desktopParts.twin({
    $$: () => [], APP, APPS, appOf: w => APP[w.appId] || APP.wizard, CHATS, desktopVars, esc: s => String(s), ico: () => '<i></i>',
    mountWin: () => ({}), render: () => calls.push(['render']), save: () => calls.push(['save']), stage, toast: (...a) => calls.push(['toast', ...a]),
    twin, twinOn: () => html.dataset.deskView === 'chats-messenger' && html.dataset.tweaks.split(' ').includes(ID), uid: () => 'w' + (++n), winTitle: w => w.appId || 'Chats',
  });
  part.bindLate({ focusInside: id => calls.push(['focus', id]), framePage: (w, path) => calls.push(['page', w.appId, path]), openApp: a => calls.push(['openApp', a.id]), syncChatsPane: () => {} });
  const flip = v => { html.dataset.tweaks = v ? 'wizard/top-tabs ' + ID : 'wizard/top-tabs'; observers.forEach(fn => fn()); };
  const leave = () => { delete html.dataset.deskView; observers.forEach(fn => fn()); };
  const focusIn = side => { document.activeElement = { closest: () => ({ dataset: { win: twin[side] } }) }; };
  return { part, twin, desktopVars, calls, APP, flip, leave, focusIn };
}

for (const [name, opts] of [['switch off', {}], ['switch on, AI apps or Desks in front', { on: true, view: false }]]) test(name + ': no open is routed to the columns and no window is made', () => {
  const { part, twin, desktopVars, APP } = world(opts);
  assert.equal(part.twinOpenApp(APP.wizard), false);
  assert.equal(part.twinOpenApp(APP.messenger), false);
  assert.equal(part.twinThread('s1'), null);
  assert.equal(part.twinNew(), null);
  assert.equal(part.twinOpen('left'), null);
  assert.deepEqual(JSON.parse(JSON.stringify(twin)), { left: null, right: null, open: { left: false, right: false }, full: '' });
  assert.deepEqual(Object.keys(desktopVars.W), []);
});

test('switch on: Chats and a chat open in the left panel, Messenger in the right, both at once', () => {
  const { part, twin, desktopVars, APP } = world({ on: true });
  assert.equal(part.twinOpenApp(APP.wizard), true);
  assert.equal(desktopVars.W[twin.left].app, 'chats'); assert.equal(twin.open.left, true);
  const left = twin.left;
  part.twinThread('s1');
  assert.equal(twin.left, left, 'the same left window'); assert.equal(desktopVars.W[left].thread, 's1');
  assert.equal(part.twinOpenApp(APP.messenger, { path: '/messenger/t/1' }), true);
  assert.deepEqual({ ...desktopVars.W[twin.right] }, { id: twin.right, app: 'frame', appId: 'messenger', url: '/messenger/t/1' });
  assert.deepEqual({ ...twin.open }, { left: true, right: true });
  assert.equal(part.twinOpenApp(APP.notes), false, 'any other app opens as today');
  assert.equal(part.twinOpenApp(APP.messenger, { fresh: true }), false, 'a fresh window asked for opens as today');
  assert.equal(part.twinOpenApp({ ...APP.wizard, agent: 'box' }), false, 'an agent\'s Chats opens as today');
});

test('the right panel is the phone\'s Messenger slot: pinned app, else Messenger, else the first chat app', () => {
  const pinned = world({ on: true, pinned: 'notes' });
  assert.equal(pinned.part.twinSlot().id, 'notes');
  const apps = [{ id: 'wizard', kind: 'chats', name: 'Chats' }, { id: 'agent-x', kind: 'wizard', name: 'Chat agent', url: '/a/', agent: 'x' }, { id: 'wizard-signal', kind: 'wizard', name: 'Signal', url: '/wizard-signal/' }];
  assert.equal(world({ on: true, apps }).part.twinSlot().id, 'wizard-signal');
  const none = world({ on: true, apps: [{ id: 'wizard', kind: 'chats', name: 'Chats' }] });
  assert.equal(none.part.twinSlot(), null);
  assert.equal(none.part.twinOpen('right'), null);
  assert.ok(none.calls.some(c => c[0] === 'toast'), 'says Messenger is missing');
});

test('a column is never hidden; Full width toggles; Esc ends full width first, then walks the chat to its list', () => {
  const { part, twin, desktopVars, focusIn } = world({ on: true });
  part.twinThread('s1');
  const id = twin.left;
  assert.equal(part.twinHide(id), false, 'no Hide: the column stays');
  assert.equal(twin.open.left, true);
  assert.equal(part.twinFull('left'), true); assert.equal(twin.full, 'left');
  assert.equal(part.twinFull('left'), true); assert.equal(twin.full, '', 'the same button puts it back');
  part.twinFull('left'); focusIn('left');
  assert.equal(part.twinBack(), 'twin-full'); assert.equal(twin.full, '', 'Esc: back to the column');
  assert.equal(desktopVars.W[id].thread, 's1', 'the chat still open');
  assert.equal(part.twinBack(), 'thread'); assert.equal(desktopVars.W[id].thread, null, 'Esc again: the list');
  part.twinFull('left');
  assert.equal(part.twinHide(id), true, 'closing a full-width column only ends full width'); assert.equal(twin.full, '');
  assert.equal(desktopVars.W[id] !== undefined, true);
});

for (const how of ['switch off', 'another view picked']) test(how + ': both windows close and the chat\'s draft is kept', () => {
  const { part, twin, desktopVars, calls, APP, flip, leave } = world({ on: true });
  part.twinThread('s1'); part.twinOpenApp(APP.messenger);
  const left = twin.left, right = twin.right;
  if (how === 'switch off') flip(false); else leave();
  assert.equal(desktopVars.W[left], undefined); assert.equal(desktopVars.W[right], undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(twin)), { left: null, right: null, open: { left: false, right: false }, full: '' });
  assert.ok(calls.some(c => c[0] === 'saveDraft' && c[1] === left));
  assert.equal(part.twinOpenApp(APP.wizard), false);
});

test('the right panel opens through the app\'s setup sheet, and an open panel goes to a page asked for', () => {
  const gated = [];
  const { part, twin, desktopVars, calls, APP } = world({ on: true, setup: { gate: (a, go) => { gated.push(a.id); go(); return 'gated'; } } });
  const again = o => part.twinOpenApp(APP.messenger, o, again);
  assert.equal(part.twinOpenApp(APP.messenger, {}, again), true);
  assert.deepEqual(gated, ['messenger'], 'the setup sheet first');
  assert.equal(desktopVars.W[twin.right].appId, 'messenger', 'then the panel');
  const id = twin.right;
  part.twinOpenApp(APP.messenger, { setupChecked: true, path: '/messenger/t/2' }, again);
  assert.equal(twin.right, id, 'the same window');
  assert.deepEqual(calls.filter(c => c[0] === 'page'), [['page', 'messenger', '/messenger/t/2']]);
});
