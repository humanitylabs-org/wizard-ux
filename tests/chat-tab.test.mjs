// The Chat view beside Inbox and Sent (switch wizard/chat-tab, off by default): humanitylabs-org/wizard-ux#3087, a real
// chat of its own since #3113. Runs the real chat-thread store and lists of web/live.js, the real count
// (core/workspace-navigation.js), the real Inbox rows part (core/chats-inboxrows.js) and the real Sent part
// (core/chats-sent.js) over one fake box with a Daily channel and one chat thread, on the phone and the desktop's AI apps
// pane. Off: the pill bar is Inbox · Sent, Inbox draws exactly what origin/main draws and nothing is hidden. On: the bar
// is Inbox · Sent · Chat, Daily stays first in Inbox, the chat thread is in no list and no count, and Chat opens the
// agent's chat thread (a fresh one before the first). Browser proof: tests/qa-chat-tab.cjs.
// Run: node --test tests/chat-tab.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs, { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withLiveParts } from './fixtures/live-parts.mjs';
import { withWebParts } from './fixtures/web-parts.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/chat-tab', CHAT = 'wizard_1797000000000_0123456789ab', CHAT2 = 'wizard_1797000100000_ba9876543210';
const BOXCHAT = 'wizard_1797000200000_00000000beef'; // a chat started on another device: only the box's mark says so
const M = modelContext({}).WizChatsListModel;
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const mainSrc = p => { try { return execFileSync('git', ['show', 'origin/main:' + p], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return null; } };
const CHANNELS = [{ id: 'daily', kind: 'daily', agent: 'hermes', name: 'Daily' }];
const DAYS = { daily: { ok: true, today: 'd0', days: [{ day: '2026-12-17', sessionId: 'd0' }] } };

// web/live.js as a box loads it: its store, unified() / sessionsFor() and the Chats count.
function live({ on = false, chats = {}, boxChat = true } = {}) {
  const src = f => withWebParts(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
  const storage = new Map([['wos.chat-threads.v1', JSON.stringify(chats)]]);
  const c = { console, AbortSignal, document: { documentElement: { dataset: { tweaks: on ? 'miguel/send-and-go ' + SWITCH : 'miguel/send-and-go' } }, readyState: 'loading', hidden: false, addEventListener() {} }, navigator: {},
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    setInterval() {}, setTimeout() {}, addEventListener() {}, dispatchEvent() {}, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    WizConfig: { dayStart: n => n - n % 864e5 }, WosAgents: { isOther: id => id !== 'hermes', get: id => ({ id, privacy: 'standard' }), others: () => [] },
    fetch: async () => ({ ok: true, json: async () => ({}) }), WosBell: { unreadCount: () => 0, readyMore: () => false, inChats: () => false, isOff: () => false } };
  c.window = c; modelContext(c); vm.runInContext(withLiveParts(src('web/live.js')), c); vm.runInContext(src('web/core/workspace-navigation.js'), c);
  const L = c.WizLive; L.ok = true; L.seen = { initializedAt: 1, threads: {} };
  const row = (id, extra = {}) => ({ id, title: id, updatedAt: iso(NOW - 6e4), status: 'completed', previewRole: 'assistant', preview: 'Synthetic reply', previewAt: iso(NOW - 6e4), lastAssistantAt: iso(NOW - 6e4), messageCount: 2, ...extra });
  L.sessions = [row('d0', { channel: 'daily' }), row('new'), row(CHAT), ...(boxChat ? [row(BOXCHAT, { chat: true })] : [])];
  L.agentSessions = { 'host-profile': [row(CHAT2, { agent: 'host-profile' }), row('ops', { agent: 'host-profile' })] };
  return { L, count: () => c.WizCore.workspaceNav.chatsCount(L), storage };
}

function box({ shell = 'phone', layout = '', on = false, src = read, chats = { hermes: [CHAT] }, boxChat = true } = {}) {
  const lv = live({ on, chats, boxChat });
  const rows = [
    { id: 'd0', status: 'completed', at: NOW - 0.5 * H, fresh: true, channel: 'daily' },
    { id: 'new', status: 'completed', at: NOW - 1 * H, fresh: true },
    { id: 'read', status: 'completed', at: NOW - 3 * H },
    { id: CHAT, status: 'completed', at: NOW - 0.2 * H, fresh: true },
  ].map(s => ({ title: 'T ' + s.id, updatedAt: iso(s.at), messageCount: 2, ...s }));
  const sentRows = ['read', CHAT].map((t, i) => ({ id: 'sent_' + String(i).repeat(24), at: NOW - 24 * H, source: 'typed', text: 'Do ' + t, route: 'agent', decidedBy: 'owner_words', rules: ['typed'], state: 'done', thread: t, record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '' }));
  const st = { ok: true, gone: false, rows: sentRows, next: null };
  const groups = r => ({ working: [], ready: r.filter(s => !s.archived), deferred: [], archive: r.filter(s => s.archived) });
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, sentLog: { state: () => st, fresh() {}, read: async () => st },
    agentInbox: { needs: () => [], records: () => [] }, onChange() {}, session: id => rows.find(s => s.id === id) || null, sessionsFor: () => rows, isNew: s => !!s.fresh,
    chanStore: { state: () => ({ channels: CHANNELS }) }, chanDaily: { state: id => DAYS[id] || null }, chatIds: lv.L.chatIds };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { shell, ...(layout ? { layout } : {}), tweaks: on ? 'miguel/send-and-go ' + SWITCH : 'miguel/send-and-go' } } };
  ctx.localStorage = { setItem() {} };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, activityReady: () => 0, inboxIds: () => new Set(rows.filter(s => s.id !== 'read' && s.id !== CHAT).map(s => s.id)) }; // (read and the chat: in Sent)
  vm.runInContext(src('web/core/chats-sent.js'), ctx); // (defines WizCore.pillBar)
  vm.runInContext(src('web/core/chats-inboxrows.js'), ctx);
  const CH = { main: {} }, chatVars = { readyOrder: 'newest', secOpen: { snoozed: false }, chanView: 'activity' };
  const W = { main: { id: 'main', thread: null } };
  const opened = [];
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actNeeds: () => false, actUnread: s => !!s.fresh,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: () => null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: CHANNELS }), chatVars, ch: id => CH[id] || {}, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: () => false, LIVE, noteAt: n => n.at, noteRow: () => '', renderChatList: () => {}, rowAgent: () => 'hermes',
    sentTabsOn: () => true, sentWorkRows: () => [], spacesOf: () => [], threadAct: () => {}, toast: () => {}, W, winAgent: () => '',
  });
  const sent = ctx.WizCore.chatsParts.sent({ ago: () => '3m', AGS: () => ({ defaultId: () => 'hermes' }), ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanAt: s => s.at, chanOpen: () => null, chanAgentsList: () => [],
    ibMark: ib.ibMark, ibRow: ib.ibRow, ibTagFace: ib.ibTagFace, ibThreadRow: ib.ibThreadRow, owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: () => '',
    openChat: (wid, sid, o = {}) => { opened.push(JSON.parse(JSON.stringify({ wid, sid, ...o }))); W[wid].thread = sid; if (o.chat) W[wid].chat = o.chat; else delete W[wid].chat; }, toast() {} });
  const inboxIds = () => [...ib.inboxRowsBody(W.main, lv.L.chatIds.on() ? lv.L.chatIds.drop(rows) : rows, { awake: [], later: [] }).matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]);
  const sentIds = () => { CH.main.sent = true; const h = sent.sentBody(W.main); CH.main.sent = false; return [...h.matchAll(/data-ch(?:open|sent)="([^"]+)"/g)].map(m => m[1]); };
  const pills = view => [...sent.topTabs.pills(view, W.main).matchAll(/data-chpill="([^"]+)"/g)].map(m => m[1]);
  return { W, ctx, sent, lv, inboxIds, sentIds, pills, opened, rawInbox: () => ib.inboxRowsBody(W.main, rows, { awake: [], later: [] }) };
}
const SHELLS = [{ shell: 'phone' }, { shell: 'desktop', layout: 'ai-apps' }];

test('off: Inbox · Sent, Daily first, nothing hidden, exactly what origin/main draws', t => {
  // the switch: a Chats tweak, off by default, linked to both issues, with its reason
  const catalog = JSON.parse(read('web/tweaks/catalog.json')), m = JSON.parse(read('web/tweaks/wizard/chat-tab/manifest.json'));
  assert.ok(catalog.tweaks.includes(SWITCH)); assert.ok(!catalog.defaults.includes(SWITCH));
  assert.equal(m.id, SWITCH); assert.equal(m.area, 'chats'); assert.equal(m.reason, 'preference');
  assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#3087', 'humanitylabs-org/wizard-ux#3113']);
  for (const sh of SHELLS) {
    const b = box(sh);
    assert.deepEqual(b.pills('inbox'), ['inbox', 'sent'], sh.shell);
    assert.equal(b.inboxIds()[0], 'd0', 'Daily pinned first');
    assert.ok(b.inboxIds().includes(CHAT), 'a kept chat id is an ordinary thread while off');
    assert.equal(b.ctx.WizCore.chatTab.hides(CHAT), false, 'nothing hidden while off');
    assert.equal(b.ctx.WizCore.chatTab.of({ thread: CHAT }), '', 'no chat look while off');
    assert.ok(!b.sent.switcher.views(b.W.main).base.some(x => x.key === 'chat'), 'no Chat in the ▾ menu');
    assert.ok(b.sentIds().includes(CHAT), 'Sent as today');
    const main = mainSrc('web/core/chats-inboxrows.js'), mainSent = mainSrc('web/core/chats-sent.js');
    if (!main || !mainSent) { t.diagnostic('origin/main not fetched: byte compare skipped'); continue; }
    const base = box({ ...sh, src: p => p.endsWith('chats-inboxrows.js') ? main : mainSent });
    assert.equal(b.rawInbox(), base.rawInbox(), `${sh.shell}: off draws exactly what main draws`);
  }
  // live.js: every thread listed and counted while off
  const lv = live({ chats: { hermes: [CHAT], 'host-profile': [CHAT2] } });
  assert.deepEqual(lv.L.unified().map(s => s.id), ['d0', 'new', CHAT, BOXCHAT, CHAT2, 'ops']);
  assert.equal(lv.L.visibleUnread(lv.L.unified()).length, 6);
});

test('on: Inbox · Sent · Chat, Daily stays first, the chat thread is in no list and no count', () => {
  for (const sh of SHELLS) {
    const b = box({ ...sh, on: true });
    assert.deepEqual(b.pills('inbox'), ['inbox', 'sent', 'chat'], sh.shell);
    assert.deepEqual(b.pills('sent'), ['inbox', 'sent', 'chat']);
    const ib = b.inboxIds();
    assert.equal(ib[0], 'd0', 'Daily is first in Inbox, as with the switch off ' + ib);
    assert.ok(!ib.includes(CHAT), 'no chat thread in Inbox ' + ib);
    const se = b.sentIds();
    assert.ok(!se.includes(CHAT) && se.includes('read'), 'no chat thread in Sent, his other sends stay ' + se);
    assert.ok(b.sent.switcher.views(b.W.main).base.some(x => x.key === 'chat' && x.label === 'Chat'), 'Chat in the ▾ menu');
  }
  // live.js: unified() and sessionsFor() (Inbox, Archive, channels, Focus, the badge) leave every agent's chat threads out
  const lv = live({ on: true, chats: { hermes: [CHAT], 'host-profile': [CHAT2] } });
  assert.deepEqual(lv.L.unified().map(s => s.id), ['d0', 'new', 'ops'], 'this device’s chats and the box’s marked one');
  assert.deepEqual(lv.L.sessionsFor('host-profile').map(s => s.id), ['ops']);
  assert.equal(lv.L.visibleUnread(lv.L.unified()).length, 3, 'the unread chats add nothing');
  assert.equal(lv.count(), 3, 'nor to the Chats badge');
  assert.equal(lv.L.session(CHAT)?.id, CHAT, 'the chat itself still opens');
  assert.ok(lv.L.searchRows('').every(s => ![CHAT, BOXCHAT].includes(s.id)), 'nor in Archive / search rows');
  // another device: nothing kept there, the box's mark alone hides it, and Chat opens it
  const other = live({ on: true });
  assert.deepEqual(other.L.unified().map(s => s.id), ['d0', 'new', CHAT, CHAT2, 'ops'], 'only the box-marked chat is known there');
  assert.deepEqual([...other.L.chatIds.list('hermes')], [BOXCHAT]);
  assert.equal(other.L.chatIds.agentFor(BOXCHAT), 'hermes');
});

test('on: Chat opens a fresh chat before the first, then the same thread; New chat and an earlier one', () => {
  const b = box({ on: true, chats: {}, boxChat: false }), C = b.ctx.WizCore.chatTab, W = b.W.main;
  assert.equal(b.sent.switcher.go(W, 'chat'), true);
  assert.deepEqual(b.opened.at(-1), { wid: 'main', sid: '__new__', chat: { agent: 'hermes' } }, 'a fresh chat for the main agent');
  assert.equal(C.of(W), 'hermes', 'drawn as a chat');
  b.lv.L.chatIds.add('hermes', CHAT); W.thread = CHAT; delete W.chat; // (its first send keeps its id, core/chats-send.js)
  assert.equal(C.of(W), 'hermes', 'the sent chat is still a chat');
  W.thread = null;
  b.sent.switcher.go(W, 'chat');
  assert.deepEqual(b.opened.at(-1), { wid: 'main', sid: CHAT }, 'Chat again: the same thread');
  C.go(W, { fresh: true });
  assert.deepEqual(b.opened.at(-1), { wid: 'main', sid: '__new__', chat: { agent: 'hermes' } }, 'New chat: a fresh one');
  b.lv.L.chatIds.add('hermes', CHAT2);
  assert.deepEqual([...C.list('hermes')], [CHAT2, CHAT], 'Earlier chats: newest first');
  C.go(W, { id: CHAT });
  assert.deepEqual(b.opened.at(-1), { wid: 'main', sid: CHAT }, 'an earlier chat');
  W.thread = 'read';
  assert.equal(C.of(W), '', 'a thread a link opens is drawn as a thread');
  assert.equal(JSON.parse(b.lv.storage.get('wos.chat-threads.v1')).hermes.length, 2, 'kept on this device');
  // a fresh chat left unsent for another agent: the list's own agent's Chat opens, not that one's (Codex review)
  W.thread = null; W.chat = { agent: 'host-profile' };
  C.go(W);
  assert.deepEqual(b.opened.at(-1), { wid: 'main', sid: CHAT2 }, 'the list’s agent’s chat, not a stale fresh one');
});
