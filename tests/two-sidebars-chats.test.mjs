// Chats left, Apps right (wizard-os issue 1341, switch wizard/two-sidebars, off by default): on the desktop's AI apps
// view the chats pane's bar at its foot reads Inbox · Tags · Working · Sent (core/chats-sent.js topTabs.pills). Tags is
// the tags list, Working the Sent list's Working section alone (its own title), Sent all of Sent. Off, the phone and
// the AI apps view show Inbox · Sent (wizard-ux issues 2483 and 2725), and the Desks view draws no bar. Main versus routed agents (host-profile, container, restricted): only
// the main agent's own list is the switcher's, so only it gets the bar. The real code runs in node:vm; the painted
// pane in Chromium: tests/qa-two-sidebars.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');

function part({ tweaks = '', shell = 'phone', layout = '', rows = [] } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity', secOpen: {} }, opened = [], focus = [];
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const W = Object.fromEntries(['main', 'host-ops', 'box', 'locked'].map(id => [id, { id, thread: null, ...(agentOf[id] ? { agent: agentOf[id] } : {}) }]));
  const state = { ok: true, gone: false, rows, next: null };
  const sessions = { 't-run': { id: 't-run', title: 'Booking the train', status: 'running' }, 't-done': { id: 't-done', title: 'Garden plan', status: 'completed' } };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: id => sessions[id] || null, sessionsFor: () => Object.values(sessions), cardAt: () => '' };
  const ctx = { document: { documentElement: { dataset: { tweaks, shell, ...(layout ? { layout } : {}) } } }, window: { WizCore: { activityReady: () => 4, chatsSwitcher: { on: () => true } }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  const M = ctx.window.WizChatsListModel; ctx.window.WizChatsListModel = { ...M, isListWorking: s => s?.status === 'running' || !!M.isListWorking?.(s) };
  vm.runInContext(src, ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: () => 0, chanOpen: () => null,
    chanAgentsList: () => [], owner: id => id, LIVE, elOf: () => null, renderChatList() {}, rerenderList() {}, W, winAgent: w => agentOf[w.id] || '',
    openChannel: (w, id) => { opened.push([w.id, id]); return true; }, setFocus: (w, f) => focus.push([w.id, f]),
    ibThreadRow: s => `<div data-chopen="${s.id}"></div>`, ibRow: o => `<div ${o.open}></div>`, ibMark: () => '', ibTagFace: () => ({ av: '', from: '' }) });
  return { p, W, CH, chatVars, opened, ctx };
}
// (a pill may carry Sent's running count: aria-label "Sent, N running" and a small <i data-pbadge> after the word)
const pills = html => [...html.matchAll(/data-chpill="(\w+)" aria-selected="(\w+)"(?: aria-label="[^"]*")?>([^<]*)</g)].map(m => [m[1], m[2] === 'true', m[3]]);
const target = (attrs) => ({ closest: q => { const k = q.replace(/[[\]]/g, ''); return k in attrs ? { dataset: attrs[k].dataset || {}, getAttribute: a => attrs[k][a] ?? null } : null; } });

const ID = 'wizard/two-sidebars';
const tap = (f, k) => f.p.sentClick({ target: target({ 'data-chpill': { dataset: { chpill: k }, 'aria-selected': 'false' } }) }, 'main', f.W.main);
const rows = [{ id: 'sent_' + 'a'.repeat(24), at: 2, text: 'Book the train', route: 'agent', state: 'running', thread: 't-run', tags: [], rules: [] },
  { id: 'sent_' + 'b'.repeat(24), at: 1, text: 'Plan the garden', route: 'agent', state: 'done', thread: 't-done', tags: [], rules: [] }];
const secs = html => [...html.matchAll(/data-sec="(\w+)"/g)].map(m => m[1]);

test('off: Inbox · Sent on the desktop like the phone (issues 2483, 2725); the Desks view: no bar', () => {
  for (const o of [{ shell: 'desktop', layout: 'ai-apps' }, { tweaks: ID, shell: 'desktop', layout: 'desks' }]) {
    const f = part(o);
    assert.equal(f.p.topTabs.two(), false, JSON.stringify(o));
    const html = f.p.topTabs.pills('inbox');
    if (o.layout === 'desks') { assert.equal(html, '', 'Desks: no bar'); continue; }
    assert.deepEqual(pills(html).map(p => p[2]), ['Inbox', 'Sent'], JSON.stringify(o));
  }
  // The phone's Inbox and Sent tabs (wizard-ux issue 2483, on for everyone): Archived is a fold under Sent, not a pill,
  // whatever the two-sidebars tweak says.
  const phone = part({ tweaks: ID });
  assert.equal(phone.p.topTabs.two(), false);
  assert.deepEqual(pills(phone.p.topTabs.pills('inbox')).map(p => p[2]), ['Inbox', 'Sent']);
  const f = part({ shell: 'desktop', layout: 'ai-apps', rows });
  assert.equal(tap(f, 'tags'), true); assert.equal(f.chatVars.chanView, 'activity', 'off: no Tags step');
  // (Sent is the phone's one flat list, wizard-ux issue 2483)
  tap(f, 'sent'); assert.equal(f.p.titleBarTab(f.W.main), 'sent'); assert.deepEqual(secs(f.p.sentBody(f.W.main)), ['sentAll']);
});

test('on, the AI apps desktop: Inbox · Tags · Working · Sent, the view in front selected', () => {
  const f = part({ tweaks: ID, shell: 'desktop', layout: 'ai-apps' });
  assert.equal(f.p.topTabs.two(), true);
  for (const v of ['inbox', 'tags', 'working', 'sent']) assert.deepEqual(pills(f.p.topTabs.pills(v)), [['inbox', v === 'inbox', 'Inbox'], ['tags', v === 'tags', 'Folders'], ['working', v === 'working', 'Working'], ['sent', v === 'sent', 'Sent']], v);
});

test('on: each pill shows its list (Tags the tags, Working only what is still worked on, Sent all of it)', () => {
  const f = part({ tweaks: ID, shell: 'desktop', layout: 'ai-apps', rows }), w = f.W.main;
  tap(f, 'tags');
  assert.deepEqual([f.chatVars.chanView, !!f.CH.main.sent, f.p.titleBarTab(w)], ['channels', false, 'tags'], 'Tags: the tags list');
  tap(f, 'working');
  assert.deepEqual([!!f.CH.main.sent, f.p.topTabs.working(w), f.p.titleBarTab(w)], [true, true, 'working'], 'Working: Sent, its Working part, its own title');
  const wk = f.p.sentBody(w);
  assert.match(wk, /data-chopen="t-run"/); assert.doesNotMatch(wk, /t-done/, 'nothing done');
  assert.match(f.p.titleBar('working', { tools: false }), /<span>Working<\/span>/);
  tap(f, 'sent');
  assert.deepEqual([f.p.topTabs.working(w), f.p.titleBarTab(w)], [false, 'sent']);
  assert.deepEqual(secs(f.p.sentBody(w)), ['sentWorking', 'sentProcessed'], 'Sent: Working and Done');
  tap(f, 'inbox');
  assert.deepEqual([!!f.CH.main.sent, f.chatVars.chanView, f.p.titleBarTab(w)], [false, 'activity', 'inbox']);
});

test('main versus routed agents (host-profile, container, restricted): only the main list is the switcher\'s', () => {
  const f = part({ tweaks: ID, shell: 'desktop', layout: 'ai-apps' });
  assert.equal(f.p.switcher.on(f.W.main), true);
  for (const id of ['host-ops', 'box', 'locked']) {
    assert.equal(f.p.switcher.on(f.W[id]), false, id);
    f.CH[id].sent = true; f.CH[id].sentWorking = true;
    assert.equal(f.p.topTabs.working(f.W[id]), false, id + ': never its Working view');
    assert.equal(f.p.titleBarTab(f.W[id]), '', id);
  }
});

test('on, below 1100 px (the app bar layout, html[data-aad-tabs="bar"]): Inbox · Sent as with the switch off', () => {
  const f = part({ tweaks: ID, shell: 'desktop', layout: 'ai-apps' });
  f.ctx.document.documentElement.dataset.aadTabs = 'bar';
  assert.equal(f.p.topTabs.two(), false);
  assert.deepEqual(pills(f.p.topTabs.pills('inbox')).map(p => p[2]), ['Inbox', 'Sent']);
  f.ctx.document.documentElement.dataset.aadTabs = 'open';
  assert.equal(f.p.topTabs.two(), true, 'wide again: the four');
});
