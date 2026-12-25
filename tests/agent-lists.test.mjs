// owner-correction: humanitylabs-org/wizard-ux#2786 · 2026-12-10 · "So keep it the same as the inbox view, it's just a filter."
// An agent's section is the Inbox list filtered to that agent (humanitylabs-org/wizard-ux#2786): an agent opened in the
// main AI chats list (its channel '@agent:<id>', core/chats-channels.js) gets that list's own Inbox and Sent tabs, its
// Sent lists only that agent's threads, its pills switch inside the agent, and Back from its Archived is its Sent.
// The real core/chats-sent.js runs in node:vm; the whole list (no posts, the rows, the tabs, phone and desktop) is
// checked in Chromium by tests/qa-agent-lists.cjs. Main versus routed agents (host-profile, container, restricted):
// a routed agent's own window keeps today's list (no tabs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');
const ROUTED = { philosopher: 'host-profile', box: 'container', locked: 'restricted' };

function part() {
  const CH = { main: {}, philosopher: {}, box: {}, locked: {} }, chatVars = { chanView: 'activity', secOpen: {} }, calls = [];
  // main: the owner's main Chats window; the others are routed agents' own windows (w.agent).
  const W = Object.fromEntries(Object.keys(CH).map(id => [id, { id, thread: null, chan: null, ...(ROUTED[id] ? { agent: id } : {}) }]));
  const sessions = {
    't-run': { id: 't-run', title: 'Booking the train', status: 'running', agent: 'hermes' },
    'p-run': { id: 'p-run', title: 'Stoics reading list', status: 'running', agent: 'philosopher' },
    'b-run': { id: 'b-run', title: 'Box build', status: 'running', agent: 'box' },
    'p-arch': { id: 'p-arch', title: 'Old ethics chat', archived: true, agent: 'philosopher' },
    't-arch': { id: 't-arch', title: 'Old tax question', archived: true, agent: 'hermes' },
  };
  const rows = [['t-run', ''], ['p-run', 'philosopher'], ['b-run', 'box']].map(([thread, agent], i) => ({ id: 'sent_' + i, at: 1000 - i, text: 'x', route: 'agent', state: 'running', thread, ...(agent ? { agent } : {}), tags: [] }));
  const state = { ok: true, gone: false, rows, next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: id => sessions[id] || null, sessionFor: id => sessions[id] || null,
    ownerOf: s => (s.agent === 'hermes' ? '' : s.agent), sessionsFor: () => Object.values(sessions), searchRows: () => [], cardAt: () => '' };
  const ctx = { document: { documentElement: { dataset: { tweaks: '', shell: 'phone' } } }, window: { WizCore: { activityReady: () => 0, chatsSwitcher: { on: () => true } }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  const M = ctx.window.WizChatsListModel || ctx.WizChatsListModel; ctx.window.WizChatsListModel = { ...M, isListWorking: s => s?.status === 'running' };
  vm.runInContext(src, ctx);
  // The open view of a window, as core/chats-channels.js chanOpen draws it: an agent ('@agent:<id>') while its Focus
  // holds, or Archived (that agent's when opened from its Sent).
  const chanOpen = w => {
    const c = W[w.id]?.chan; if (!c) return null;
    if (c.id === '__archived__') return { id: c.id, name: 'Archived', agent: c.agent || '', agentFeed: true, archivedFeed: true };
    return c.id.startsWith('@agent:') ? { id: c.id, name: c.id.slice(7), agent: c.id.slice(7), agentFeed: true } : { id: c.id, name: c.id };
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, elOf: () => null, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanAt: () => 0, chanOpen, chanAgentsList: () => [], owner: id => id, LIVE,
    renderChatList() {}, rerenderList: w => calls.push(['paint', w.id]), W, rowAgent: s => s.agent || 'hermes', AGS: () => ({ defaultId: () => 'hermes' }),
    // (the main window with an agent's Focus routes to that agent: core/chats.js winAgent)
    winAgent: w => W[w.id].agent || (W[w.id].chan?.id.startsWith('@agent:') ? W[w.id].chan.id.slice(7) : W[w.id].chan?.agent || ''),
    openChannel: (w, id) => { calls.push(['open', w.id, id]); W[w.id].chan = id === '__archived__' ? { id, agent: W[w.id].chan?.id.slice(7) || '' } : { id }; return true; },
    setFocus: (w, f) => calls.push(['focus', w.id, f]),
    ibThreadRow: s => `<div data-chopen="${s.id}"></div>`, ibRow: o => `<div ${o.open}></div>`, ibMark: () => '', ibTagFace: () => ({ av: '', from: '' }) });
  return { p, W, CH, calls, win: ctx.window };
}
const ids = html => [...html.matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]);
const target = attrs => ({ closest: q => { const k = q.replace(/[[\]]/g, ''); return k in attrs ? { dataset: attrs[k].dataset || {}, getAttribute: a => attrs[k][a] ?? null } : null; } });

test('an agent opened in the main list has the Inbox and Sent tabs; a routed agent\'s own window (host-profile, container, restricted) does not', () => {
  const f = part();
  assert.equal(f.p.sentTabsOn(f.W.main), true, 'the main list');
  f.W.main.chan = { id: '@agent:philosopher' };
  assert.equal(f.p.sentTabsOn(f.W.main), true, 'the main list showing Philosopher');
  assert.equal(f.p.switcher.view(f.W.main), '#@agent:philosopher', 'the menu marks the agent');
  for (const id of Object.keys(ROUTED)) assert.equal(f.p.sentTabsOn(f.W[id]), false, `${ROUTED[id]} agent's own window: no tabs`);
});

test('an agent\'s Sent lists only that agent\'s threads; the main Sent keeps every agent\'s', () => {
  const f = part();
  f.CH.main.sent = true;
  assert.deepEqual(ids(f.p.sentBody(f.W.main)).sort(), ['b-run', 'p-run', 't-run'], 'main Sent: all of them');
  f.W.main.chan = { id: '@agent:philosopher' };
  assert.deepEqual(ids(f.p.sentBody(f.W.main)), ['p-run'], 'Philosopher\'s Sent');
  assert.match(f.p.sentBody(f.W.main), /aria-label="Archived, 1 chat"/, 'its Archived row counts its archived chats only');
  f.W.main.chan = { id: '@agent:box' };
  assert.deepEqual(ids(f.p.sentBody(f.W.main)), ['b-run'], 'a container agent\'s Sent');
  f.W.main.chan = { id: '@agent:hermes' };
  assert.deepEqual(ids(f.p.sentBody(f.W.main)), ['t-run'], 'the main agent\'s own section: its threads only');
});

test('its Inbox and Sent pills stay on the agent; Archived from its Sent comes Back to its Sent', () => {
  const f = part(), w = f.W.main, e = attrs => ({ target: target(attrs) });
  w.chan = { id: '@agent:philosopher' };
  assert.equal(f.p.sentClick(e({ 'data-chpill': { dataset: { chpill: 'sent' }, 'aria-selected': 'false' } }), 'main', w), true);
  assert.equal(f.CH.main.sent, true, 'Sent shows'); assert.equal(w.chan.id, '@agent:philosopher', 'still Philosopher');
  assert.equal(f.p.sentClick(e({ 'data-chpill': { dataset: { chpill: 'inbox' }, 'aria-selected': 'false' } }), 'main', w), true);
  assert.equal(f.CH.main.sent, false, 'Inbox shows'); assert.equal(w.chan.id, '@agent:philosopher', 'still Philosopher');
  // Sent's Archived row: that agent's archived chats; Back is its Sent.
  f.p.sentClick(e({ 'data-chpill': { dataset: { chpill: 'sent' }, 'aria-selected': 'false' } }), 'main', w);
  assert.equal(f.p.sentClick(e({ 'data-chtgarch': {} }), 'main', w), true);
  assert.equal(w.chan.id, '__archived__'); assert.equal(f.CH.main.agentArch, '@agent:philosopher');
  assert.equal(f.p.sentBack(w), true);
  assert.equal(w.chan.id, '@agent:philosopher', 'back on Philosopher'); assert.equal(f.CH.main.sent, true, 'its Sent');
  // Back from its Sent is its Inbox (the next Back, core/chats-channels.js channelBack, leaves the agent).
  assert.equal(f.p.sentBack(w), true); assert.equal(f.CH.main.sent, false); assert.equal(w.chan.id, '@agent:philosopher');
});

test('the main list\'s own pills and Archived are as before', () => {
  const f = part(), w = f.W.main, e = attrs => ({ target: target(attrs) });
  f.p.sentClick(e({ 'data-chpill': { dataset: { chpill: 'sent' }, 'aria-selected': 'false' } }), 'main', w);
  assert.equal(f.CH.main.sent, true); assert.equal(w.chan, null);
  f.p.sentClick(e({ 'data-chtgarch': {} }), 'main', w);
  assert.equal(w.chan.id, '__archived__'); assert.ok(!f.CH.main.agentArch, 'no agent to come back to');
});

// Archive on the Sent pill (humanitylabs-org/wizard-ux#3260, switch wizard/sent-archive-shortcut): the hold opens one
// menu item, Archive, which opens the same Archived view as Sent's own link does, for the list that was held.
test('holding Sent offers Archive: the main list\'s archived chats, or the open agent\'s with Back to its Sent', () => {
  for (const agent of ['', ...Object.keys(ROUTED)]) {
    const f = part(), w = f.W.main; let hold, menu;
    f.win.WizAppServices = { bindHold: (root, sel, fire, how) => { hold = { root, sel, fire, how }; }, tookHold: p => p.held === true };
    f.win.WosContextMenu = { open: m => { menu = m; } };
    if (agent) w.chan = { id: '@agent:' + agent };
    f.p.sentHold('root', () => 'main');
    assert.match(hold.sel, /^html\[data-tweaks~="wizard\/sent-archive-shortcut"\] /, 'only while the switch is on');
    assert.equal(hold.how.mouse, true, 'a mouse button held counts too (desktop)');
    const before = JSON.stringify(w.chan); hold.fire('pill');
    assert.equal(menu.anchor, 'pill'); assert.deepEqual(Array.from(menu.items, i => i.label), ['Archive']);
    assert.equal(JSON.stringify(w.chan), before, 'the hold alone opens nothing'); assert.ok(!f.CH.main.sent);
    menu.items[0].action();
    assert.equal(w.chan.id, '__archived__', agent + ': Archived shows'); assert.equal(f.CH.main.agentArch || '', agent ? '@agent:' + agent : '');
    if (agent) { assert.equal(f.p.sentBack(w), true); assert.equal(w.chan.id, '@agent:' + agent); assert.equal(f.CH.main.sent, true, 'Back: its Sent'); }
  }
});
test('the lift after a hold on Sent is not a tap on it; the next tap is', () => {
  const f = part(), w = f.W.main, held = new Set([1]);
  f.win.WizAppServices = { tookHold: () => held.delete(1) };
  const tap = () => f.p.sentClick({ target: target({ 'data-chpill': { dataset: { chpill: 'sent' }, 'aria-selected': 'false' } }) }, 'main', w);
  assert.equal(tap(), true); assert.ok(!f.CH.main.sent, 'the lift switches nothing');
  assert.equal(tap(), true); assert.equal(f.CH.main.sent, true, 'a plain tap opens Sent');
});
