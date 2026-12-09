// Twin chats (wizard-ux issue 2160, switch wizard/twin-chats, off by default): AI chats and Human chats as twins. The
// switch is offered, off and linked to its issue; it draws AI chats' one-row header (the real core/chats-sent.js); the
// real phone (app-windows.js) and desktop (desktop-windows.js) window code names Messenger's window Human chats only
// while it is on, and the phone marks the two windows its stylesheet styles (data-twin). Browser proof (the real phone shell
// and Classic desktop with the real Messenger page): tests/qa-twin-chats.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ID = 'wizard/twin-chats';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
function sent(tweaks) {
  const ctx = { document: { documentElement: { dataset: { tweaks } } }, window: { WizCore: { activityReady: () => 0 }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(read('web/core/chats-list-model.js'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  const W = { main: { id: 'main', thread: null } };
  return ctx.window.WizCore.chatsParts.sent({ ago: () => '', ch: () => ({}), CH: { main: {} }, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars: {}, clip: s => s, esc: s => String(s), H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: () => 0,
    chanAgentsList: () => [], owner: id => id, LIVE: { sentLog: { state: () => ({ ok: true, rows: [] }), fresh() {}, read: async () => ({}) }, onChange() {}, session: () => null, sessionsFor: () => [], cardAt: () => '' }, renderChatList() {}, rerenderList() {}, W, winAgent: () => '' });
}


// The real phone window part (web/app-windows.js) on stand-ins: winTitle and makeWin.
function phone(tweaks) {
  const el = () => { const e = { dataset: {}, className: '', html: '', set innerHTML(v) { e.html = v; }, get innerHTML() { return e.html; }, querySelector: () => null }; return e; };
  const ctx = { document: { documentElement: { dataset: { tweaks } }, createElement: el }, window: { WizCore: {}, WosAgents: { titlebar: () => '<span data-agent-titlebar></span>' }, WosBoundView: { badge: () => '' } }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(read('web/app-windows.js'), ctx);
  const APPS = { messenger: { id: 'messenger', name: 'Messenger' }, notes: { id: 'notes', name: 'Notes' }, wizard: { id: 'wizard', name: 'Chats' } };
  const parts = ctx.window.WizCore.appParts.windows({ $: () => ({ setAttribute() {} }), $$: () => [], agentApp: () => ({ name: 'Ops' }), agentWin: w => !!(w && w.app === 'chats' && w.agent), APP: APPS, appVars: { desks: [], W: {}, idx: 0 }, CHATS: { listTitle: () => '' },
    esc: s => String(s), HOME: 0, ico: () => '', LIVE: null, MAXW: 1, OUTBOX: null, parkDesks() {}, refreshModes: [], RELOAD_BTN: '', renderChats() {}, store: {}, syncImmersive() {}, track: {}, winApp: w => APPS[w.appId] || APPS.wizard });
  parts.bindLate({ renderFrame: () => '<iframe class="appframe"></iframe>', renderApp: () => '' });
  return parts;
}
// The real desktop window part (web/desktop/desktop-windows.js): winTitle.
function desktop(tweaks) {
  const ctx = { document: { documentElement: { dataset: { tweaks } } }, window: { WizCore: {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(read('web/desktop/desktop-windows.js'), ctx);
  const APPS = { messenger: { name: 'Messenger' }, notes: { name: 'Notes' } };
  return ctx.window.WizCore.desktopParts.windows({ agentApp: () => ({ name: 'Ops' }), agentWin: w => !!(w && w.app === 'chats' && w.agent), appOf: w => APPS[w.appId] || { name: '?' }, C: {}, CHATS: { listTitle: () => '' }, desktopVars: { W: {} }, freshDesk() {}, LIVE: null, OUTBOX: null,
    panelDeskApp() {}, panelHas: () => false, render() {}, save() {}, store: { get: (k, d) => d, set() {} }, threadShown: () => false, toast() {}, twinHas: () => false, uid: () => 'x', wsOf() {} });
}

test('on its own it draws AI chats\' one-row header; off (or another id) it does not; offered off, linked to its issue', () => {
  assert.equal(sent('').topTabs.ai(), false);
  assert.equal(sent(ID + 'x').topTabs.ai(), false, 'only the exact id');
  assert.equal(sent(ID).topTabs.ai(), true);
  assert.equal(sent('wizard/matched-chats').topTabs.ai(), false, 'another switch alone: unchanged');
  const cat = JSON.parse(read('web/tweaks/catalog.json')), man = JSON.parse(read('web/tweaks/wizard/twin-chats/manifest.json'));
  assert.ok(cat.tweaks.includes(ID) && !cat.defaults.includes(ID) && Object.values(cat.bundles || {}).every(m => !m.includes(ID)), 'offered, off by default, in no bundle');
  assert.equal(man.id, ID); assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2160']);
});

test('phone: Messenger\'s window is Human chats only while the switch is on; the two windows are marked, no other', () => {
  const on = phone(ID), off = phone('wizard/matched-chats');
  const m = { id: 'w1', app: 'frame', appId: 'messenger' }, n = { id: 'w2', app: 'frame', appId: 'notes' };
  assert.equal(on.winTitle(m), 'Human Chats');
  assert.equal(on.winTitle({ ...m, appId: 'wizard-messenger' }), 'Human Chats');
  assert.equal(off.winTitle(m), 'Messenger', 'off: unchanged');
  assert.equal(on.winTitle(n), 'Notes', 'another app keeps its name');
  assert.equal(on.makeWin(m).dataset.twin, 'human');
  assert.equal(on.makeWin({ id: 'w3', app: 'chats' }).dataset.twin, 'ai', 'the main agent\'s Chats');
  assert.equal(on.makeWin({ id: 'w4', app: 'chats', agent: 'ops' }).dataset.twin, undefined, 'another agent\'s Chats is not a twin');
  assert.equal(on.makeWin(n).dataset.twin, undefined);
  assert.match(on.makeWin(m).innerHTML, /<span class="wt">Human Chats<\/span>/, 'the bar says Human chats');
  assert.match(off.makeWin(m).innerHTML, /<span class="wt">Messenger<\/span>/);
});

test('desktop: Messenger\'s window is Human chats only while the switch is on', () => {
  assert.equal(desktop(ID).winTitle({ app: 'frame', appId: 'messenger' }), 'Human Chats');
  assert.equal(desktop('').winTitle({ app: 'frame', appId: 'messenger' }), 'Messenger');
  assert.equal(desktop(ID).winTitle({ app: 'frame', appId: 'notes' }), 'Notes');
});
