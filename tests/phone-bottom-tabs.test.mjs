// wizard-ux issue 2220 (switch wizard/phone-bottom-tabs, off by default; the phone only): Inbox · Sent · Tags move to
// one slim row at the bottom of the main agent's list (topTabs.bottom, web/core/chats-sent.js), the AI chats row keeps
// only Catch me up, search and filter, and the orb loses its ring (the tweak's CSS). Main versus routed agents
// (host-profile, container, restricted): only the main agent's list gets the row. Off, or the desktop shell: nothing.
// The real Chats part runs in node:vm (harness from tests/phone-chat-bar.test.mjs); the painted list, the look and the
// orb are checked in a real browser by tests/qa-phone-bottom-tabs.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');

function part({ tweaks = 'wizard/phone-bottom-tabs', shell = 'phone' } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, gone: false, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: () => null, sessionsFor: () => [], cardAt: () => '' };
  const ctx = { document: { documentElement: { dataset: { tweaks, shell } } }, window: { WizCore: { activityReady: () => 4 }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  vm.runInContext(src, ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: () => 0,
    chanAgentsList: () => [], owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: w => agentOf[w.id] || '' });
  return { p, W };
}
const tabs = html => [...html.matchAll(/data-chtab="(\w+)"/g)].map(m => m[1]);

test('on, the phone: the main list draws Inbox · Sent · Tags in one bottom row, word plus count, the one in front marked', () => {
  const f = part();
  assert.equal(f.p.topTabs.bottomOn(), true);
  const html = f.p.topTabs.bottom(f.W.main, 4);
  assert.match(html, /^<nav class="ch-btabs" role="tablist" aria-label="Chats"/);
  assert.deepEqual(tabs(html), ['inbox', 'sent', 'tags']);
  assert.match(html, /class="ch-btab on" data-chtab="inbox" aria-selected="true" aria-label="Inbox, 4"><span>Inbox<\/span><i aria-hidden="true">4<\/i>/, 'Inbox with its count, in front');
  assert.match(html, /class="ch-btab" data-chtab="sent" aria-selected="false"><span>Sent<\/span><\/button>/, 'Sent: no count, not in front');
  assert.doesNotMatch(html, /<svg/, 'words, no icons');
});

test('on: the AI chats row keeps Catch me up, search and filter, and no tabs', () => {
  const f = part({ tweaks: 'wizard/phone-bottom-tabs wizard/ai-chats' });
  const html = f.p.topTabs.aiRow(f.W.main, { n: 4, catchup: true });
  assert.deepEqual(tabs(html), [], 'no tab at the top');
  assert.match(html, /class="ch-top ch-aic ch-aic-notabs"/);
  for (const k of ['data-chtgcatchup', 'data-chtbsearch', 'data-chfbtn']) assert.match(html, new RegExp(k));
  const both = part({ tweaks: 'wizard/phone-bottom-tabs wizard/phone-chat-bar' });
  assert.deepEqual(tabs(both.p.topTabs.aiRow(both.W.main, { n: 4, catchup: true })), [], 'with the AI and Humans bar too');
});

test('main versus routed agents: host-profile, container and restricted lists get no bottom row', () => {
  const f = part();
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.p.topTabs.bottom(f.W[id], 1), '', id);
});

test('off, or the desktop shell: nothing changes', () => {
  for (const o of [{ tweaks: '' }, { tweaks: 'wizard/ai-chats wizard/top-tabs' }, { shell: 'desktop' }, { tweaks: 'wizard/phone-bottom-tabs wizard/ai-chats', shell: 'desktop' }]) {
    const f = part(o);
    assert.equal(f.p.topTabs.bottomOn(), false, JSON.stringify(o));
    assert.equal(f.p.topTabs.bottom(f.W.main, 4), '', JSON.stringify(o));
  }
  const ai = part({ tweaks: 'wizard/ai-chats' });
  assert.deepEqual(tabs(ai.p.topTabs.aiRow(ai.W.main, { n: 4 })), ['inbox', 'sent', 'tags'], 'wizard/ai-chats alone keeps its tabs at the top');
  assert.doesNotMatch(ai.p.topTabs.aiRow(ai.W.main, { n: 4 }), /ch-aic-notabs/);
});
