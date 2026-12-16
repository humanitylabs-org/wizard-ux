// Chats tabs at the top (wizard-ux issue 2081, switch wizard/top-tabs, off by default): the real Chats part
// (core/chats-sent.js) with the real list model on a stand-in Chats. Off: no row. On: Inbox · Sent · Tags as words with
// their count (Inbox = the count the list hands in, or the badge's number on another tab; Sent = threads still Working;
// Tags = tags with something new), the same data-chtab taps as the bottom tabs, only on the main agent's own list
// (never a host-profile, container or restricted agent's). Browser proof: tests/qa-chats-top-tabs.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ID = 'wizard/top-tabs';
const sid = c => 'sent_' + c.repeat(24);
const send = (c, extra = {}) => ({ id: sid(c), at: 1000, source: 'orb', text: 'Words ' + c, route: 'agent', decidedBy: 'model', rules: [], state: 'done', thread: 'thread_' + c, record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '', ...extra });

function part({ tweaks = '', rows = [], ready = 4, tags = [], side = false, elsewhere = false } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {}, 'main::side': {} }, chatVars = { chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null }, 'main::side': { id: 'main::side', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, gone: false, rows, next: null };
  const sessions = rows.filter(r => r.thread).map(r => ({ id: r.thread, title: 'T ' + r.thread, status: r.state === 'running' ? 'running' : 'completed', channel: r.tags[0] || '' }));
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: id => sessions.find(s => s.id === id) || null, sessionsFor: () => sessions, cardAt: () => '' };
  const ctx = { document: { documentElement: { dataset: { tweaks } } }, window: { WizCore: { activityReady: () => ready, workspaceNav: { chatsCount: () => ready } }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  vm.runInContext(readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8'), ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => elsewhere, chanSide: () => side, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => tags.map(t => ({ id: t.id, name: t.id })), chanFace: c => ({ emoji: '#', label: c.name }), inChannel: (c, s) => s.channel === c.id, chanUnreadN: list => list.filter(s => tags.find(t => t.id === s.channel)?.fresh).length, // (a tag's dot: an unread chat in it, wizard-ux issue 2236)
    chanAt: () => 0,
    chanAgentsList: () => [], owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: w => agentOf[w.id] || '' });
  const click = (w, k) => p.sentClick({ target: { closest: sel => sel === '[data-chtab]' ? { dataset: { chtab: k } } : null } }, w.id, w);
  const tabs = w => [...p.topTabs(w, 7).matchAll(/data-chtab="(\w+)" aria-selected="(true|false)"[^>]*><span>([^<]+)<\/span>(?:<i aria-hidden="true">(\d+)<\/i>)?/g)].map(m => ({ k: m[1], on: m[2] === 'true', word: m[3], n: m[4] || '' }));
  return { p, W, chatVars, click, tabs, ctx };
}

test('switch off: no row anywhere, the bottom tabs stay', () => {
  const f = part({ rows: [send('a', { state: 'running' })] });
  assert.equal(f.p.topTabs.on(), false);
  for (const id of ['main', 'host-ops', 'box', 'locked']) assert.equal(f.p.topTabs(f.W[id], 7), '', id);
  assert.match(f.p.sentBar(f.W.main), /class="ch-tabbar"/, 'today\'s bottom tabs are unchanged');
  assert.equal(part({ tweaks: 'wizard/top-tabsx wizard/smart-inbox' }).p.topTabs.on(), false, 'only the exact id turns it on');
});

test('switch on: Inbox · Sent · Folders, words and counts, no icons; the counts follow the tab', () => {
  const f = part({ tweaks: 'wizard/desktop-chats ' + ID, rows: [send('a', { state: 'running', tags: ['trip'] }), send('b')], ready: 9, tags: [{ id: 'trip', fresh: 2 }, { id: 'work', fresh: 0 }] });
  assert.equal(f.p.topTabs.on(), true);
  const html = f.p.topTabs(f.W.main, 7);
  assert.doesNotMatch(html, /<svg/, 'no icons');
  assert.doesNotMatch(html, /Notifications/, 'notifications stay in Inbox');
  assert.match(html, /^<nav class="ch-toptabs" role="tablist" aria-label="Chats"/);
  assert.deepEqual(f.tabs(f.W.main), [{ k: 'inbox', on: true, word: 'Inbox', n: '7' }, { k: 'sent', on: false, word: 'Sent', n: '1' }, { k: 'tags', on: false, word: 'Folders', n: '1' }],
    'Inbox = the list\'s own count, Sent = one thread still Working, Folders = one folder with something new');
  assert.equal(f.click(f.W.main, 'sent'), true); assert.equal(f.p.sentOpen(f.W.main), true, 'the same tap opens Sent');
  assert.deepEqual(f.tabs(f.W.main).map(t => [t.k, t.on, t.n]), [['inbox', false, '9'], ['sent', true, '1'], ['tags', false, '1']], 'away from Inbox its count is the badge\'s number');
  assert.equal(f.click(f.W.main, 'tags'), true); assert.equal(f.chatVars.chanView, 'channels', 'Tags = the Channels view, as today');
  assert.deepEqual(f.tabs(f.W.main).map(t => t.on), [false, false, true]);
  assert.equal(f.click(f.W.main, 'inbox'), true); assert.equal(f.chatVars.chanView, 'activity');
  const none = part({ tweaks: ID, rows: [send('b')], ready: 0 });
  assert.deepEqual(none.tabs(none.W.main).map(t => t.n), ['7', '', ''], 'a zero shows no pill');
  assert.doesNotMatch(none.p.topTabs(none.W.main, 0), /<i /, 'nothing to count: no pills at all');
});

test('main versus routed agents: only the main agent\'s own list (and its AI apps sidebar pane) gets the row', () => {
  const f = part({ tweaks: ID, rows: [send('a')] });
  assert.notEqual(f.p.topTabs(f.W.main, 1), '');
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.p.topTabs(f.W[id], 1), '', `${id} (${{ 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }[id]}) keeps today's list`);
  const sb = part({ tweaks: ID, side: true, elsewhere: true });
  assert.notEqual(sb.p.topTabs(sb.W['main::side'], 1), '', 'the AI apps sidebar pane has the row');
  const feed = part({ tweaks: ID, side: true, elsewhere: false });
  assert.equal(feed.p.topTabs(feed.W['main::side'], 1), '', 'the main column feed window has none');
});
