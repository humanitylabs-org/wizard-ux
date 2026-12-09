// Tags only once you add one (wizard-os issue 1145; James said yes, on for everyone, 9 Dec 2026, switch
// wizard/tags-when-added removed): the real Chats part (core/chats-sent.js) on a stand-in Chats. The Tags tab of
// the bottom tabs, the top tabs and the AI chats row is drawn `hidden` while the only tag is General (the box's
// Daily and Alerts channels don't count as added), shown with its count once the owner has a tag of their own, and
// kept while the Tags view is open. Only the main agent's own list draws tabs at all (host-profile, container and
// restricted agents' lists have none). Browser proof: the tester's probe on the issue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const GENERAL = { id: '__general__', name: 'General', general: true };

function part({ tweaks = '', tags = [], kinds = {}, fresh = { __general__: 1 } } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, gone: false, rows: [], next: null };
  const store = { channels: tags.map(t => ({ id: t, name: t, kind: kinds[t] || '' })) };
  // A tag with something new holds an unread chat (a tag's dot since wizard-ux issue 2236: a chat in it that is unread).
  const unreadRows = Object.entries(fresh).filter(([, n]) => n).map(([id]) => ({ id: 's-' + id, chan: id }));
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, chanStore: { state: () => store }, onChange() {}, session: () => null, sessionsFor: () => unreadRows, cardAt: () => '' };
  // (the Classic desktop: on the phone and in AI apps the AI chats pill bar holds the tabs, wizard-ux issue 2235)
  const ctx = { document: { documentElement: { dataset: { tweaks, shell: 'desktop' } } }, window: { WizCore: { activityReady: () => 3 }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  vm.runInContext(readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8'), ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => store.channels.map(c => ({ id: c.id, name: c.name })).concat(GENERAL), chanFace: c => ({ emoji: '#', label: c.name }), inChannel: (c, s) => s.chan === c.id, chanUnreadN: list => list.length, chanAt: () => 0,
    chanAgentsList: () => [], owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: w => agentOf[w.id] || '' });
  // Each tab of a row: its key, whether it is drawn hidden, its count.
  const tabs = html => [...html.matchAll(/<button([^>]*?)data-chtab="(\w+)"[^>]*>([\s\S]*?)<\/button>/g)].map(m => ({ k: m[2], hidden: /\shidden(\s|$)/.test(m[1] + ' ') || /^<button hidden /.test(m[0]), n: (/<i aria-hidden="true">(\d+)<\/i>/.exec(m[3]) || [])[1] || '' }));
  const rows = w => ({ bottom: tabs(p.sentBar(w)), top: tabs(p.topTabs(w, 7)), ai: tabs(p.topTabs.aiRow(w, { n: 7 })) });
  return { p, W, chatVars, rows, store };
}
const tagTab = r => ({ bottom: r.bottom.find(t => t.k === 'tags'), top: r.top.find(t => t.k === 'tags'), ai: r.ai.find(t => t.k === 'tags') });

test('only General: the Tags tab is hidden in the bottom tabs, the top tabs and the AI chats row', () => {
  const f = part({ tweaks: 'wizard/top-tabs' });
  const r = f.rows(f.W.main), t = tagTab(r);
  assert.equal(t.bottom.hidden, true); assert.equal(t.top.hidden, true); assert.equal(t.ai.hidden, true);
  for (const row of [r.bottom, r.top, r.ai]) assert.deepEqual(row.filter(x => x.k !== 'tags').map(x => x.hidden), [false, false], 'Inbox and Sent stay');
  // The box's own Daily and Alerts channels are not tags the owner added.
  const box = part({ tweaks: 'wizard/top-tabs', tags: ['daily', 'alerts'], kinds: { daily: 'daily', alerts: 'alerts' } });
  assert.equal(tagTab(box.rows(box.W.main)).top.hidden, true);
});

test('the owner adds a tag: the Tags tab shows with its count, at the next paint', () => {
  const f = part({ tweaks: 'wizard/top-tabs', fresh: { __general__: 1, trip: 1 } });
  assert.equal(tagTab(f.rows(f.W.main)).top.hidden, true);
  f.store.channels.push({ id: 'trip', name: '✈️ Trip', kind: '' });
  const t = tagTab(f.rows(f.W.main));
  assert.equal(t.bottom.hidden, false); assert.equal(t.top.hidden, false); assert.equal(t.ai.hidden, false);
  assert.equal(t.top.n, '2', 'its count, as today');
});

test('while the Tags view is open its tab stays, so the open tab never disappears', () => {
  const f = part({ tweaks: 'wizard/top-tabs' });
  f.chatVars.chanView = 'channels';
  const t = tagTab(f.rows(f.W.main));
  assert.equal(t.top.hidden, false); assert.equal(t.bottom.hidden, false); assert.equal(t.ai.hidden, false);
});

test('routed agents (host-profile, container, restricted) draw no tabs, as today', () => {
  const f = part({ tweaks: 'wizard/top-tabs', tags: ['trip'] });
  for (const id of ['host-ops', 'box', 'locked']) {
    assert.equal(f.p.topTabs(f.W[id], 7), '', id);
    assert.equal(f.p.topTabs.aiRow(f.W[id], { n: 7 }), '', id);
  }
});
