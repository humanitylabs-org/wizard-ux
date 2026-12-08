// The Chats + Messenger view shows one app in the centre (wizard-ux issue 2551): the real desktop window part
// (web/desktop/desktop-windows.js) run in a vm. In the view a new window never tiles beside another: it takes the current
// desk when that shows nothing (pinned windows step aside into the columns), else the first desk that shows nothing,
// else a new desk at the end, and goes there. A desk given (opts.ws), a fresh open and every other view tile as before.
// Browser proof (Music open, Home, a link in a chat: the linked app alone on its own desk; Music again: its desk, no new
// one): tests/qa-chats-messenger-view.cjs.
// Run: node --test tests/chats-messenger-one-app.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../web/desktop/desktop-windows.js', import.meta.url), 'utf8');

function world({ view = true, desks = [['music']], cur = 0, aside = [] } = {}) {
  const ctx = { document: { documentElement: { dataset: {} } }, window: { WizCore: {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(code, ctx);
  let n = 0;
  const W = {}, went = [];
  const ws = desks.map((ids, i) => { for (const id of ids) W[id] = { id, app: 'frame', appId: id }; return { id: 'd' + i, wins: [...ids], focus: ids[0] || null, mono: false }; });
  const desktopVars = { W, ws, cur, homeOpen: true, twinAside: id => aside.includes(id) };
  const part = ctx.window.WizCore.desktopParts.windows({ agentApp: () => ({}), agentWin: () => false, appOf: () => ({ name: '?' }), C: {}, CHATS: { views: { defaultId: () => 'all' } },
    desktopVars, freshDesk: () => ({ id: 'new' + (++n), wins: [], focus: null, mono: false }), LIVE: null, OUTBOX: null, panelDeskApp() {}, panelHas: () => false,
    render() {}, save() {}, store: { get: (k, d) => d, set() {} }, threadShown() {}, toast() {}, twinHas: () => false, uid: () => 'w' + (++n), wsOf() {}, cmView: () => view });
  part.bindLate({ leaveHome: () => { desktopVars.homeOpen = false; }, goWs: i => { went.push(i); desktopVars.cur = i; } });
  const open = (appId, opts) => part.newWin({ app: 'frame', appId }, opts);
  const shown = () => desktopVars.ws[desktopVars.cur].wins.filter(id => !aside.includes(id)).map(id => W[id].appId);
  return { desktopVars, open, shown, went };
}

test('Music on the last desk, Home in front, a link opens: the linked app gets a desk of its own and the shell goes there', () => {
  const w = world();
  w.open('morning-report');
  assert.equal(w.desktopVars.ws.length, 2, 'a new desk at the end');
  assert.deepEqual(w.went, [1], 'and the shell went there');
  assert.deepEqual(w.shown(), ['morning-report'], 'alone in the centre');
  assert.deepEqual(w.desktopVars.ws[0].wins, ['music'], 'Music keeps its desk alone');
});

test('the current desk is used while it shows nothing; a pinned window that steps aside counts as nothing', () => {
  const empty = world({ desks: [['music'], []], cur: 1 });
  empty.open('notes');
  assert.equal(empty.desktopVars.ws.length, 2, 'no new desk');
  assert.deepEqual(empty.went, [], 'stays on the current desk');
  assert.deepEqual(empty.shown(), ['notes']);
  const pinned = world({ desks: [['chats']], aside: ['chats'] });
  pinned.open('notes');
  assert.equal(pinned.desktopVars.ws.length, 1, 'the desk under the columns is reused');
  assert.deepEqual(pinned.shown(), ['notes']);
});

test('another empty desk is taken before a new one is made', () => {
  const w = world({ desks: [['music'], [], ['photos']], cur: 2 });
  w.open('notes');
  assert.equal(w.desktopVars.ws.length, 3, 'no new desk');
  assert.deepEqual(w.went, [1], 'to the empty desk');
  assert.deepEqual(w.shown(), ['notes']);
});

test('a desk given, a fresh open and every other view tile as before', () => {
  const given = world({ desks: [['music'], ['photos']], cur: 1 });
  given.open('notes', { ws: 0 });
  assert.deepEqual(given.desktopVars.ws[0].wins, ['music', 'w1'], 'opts.ws: onto that desk');
  const fresh = world();
  fresh.open('notes', { fresh: true });
  assert.deepEqual(fresh.desktopVars.ws[0].wins, ['music', 'w1'], 'fresh: beside, as before');
  const off = world({ view: false });
  off.open('notes');
  assert.equal(off.desktopVars.ws.length, 1, 'another view: no new desk');
  assert.deepEqual(off.shown(), ['music', 'notes'], 'another view: tiled beside the focused window, as before');
});

test('a window that steps aside into a column stays where it was put: the shell does not leave the app in front', () => {
  const w = world({ aside: ['w1'] });
  w.open('chats');
  assert.equal(w.desktopVars.ws.length, 1, 'no new desk');
  assert.deepEqual(w.went, [], 'no desk switch');
  assert.deepEqual(w.shown(), ['music'], 'Music still alone in the centre');
});
