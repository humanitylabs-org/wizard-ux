// The Chat view beside Inbox and Sent (humanitylabs-org/wizard-ux#3087, switch wizard/chat-tab, off by default).
// Runs the real list model, the real Inbox rows part (core/chats-inboxrows.js) and the real Sent part
// (core/chats-sent.js) over one fake box with a Daily channel (today's thread unread, yesterday's he sent into), on the
// phone and the desktop's AI apps pane. Off: the pill bar is Inbox · Sent and Inbox draws exactly what origin/main
// draws (Daily first). On: the bar is Inbox · Sent · Chat, the ▾ menu lists Chat, no Daily thread is an Inbox or Sent
// row, a tap on Chat opens the list's agent's own Daily (an agent's list: that agent's) as the Chat view.
// Browser proof: tests/qa-chat-tab.cjs. Run: node --test tests/chat-tab.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/chat-tab';
const M = modelContext({}).WizChatsListModel;
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sessions = () => [
  { id: 'd0', status: 'completed', at: NOW - 0.5 * H, fresh: true, channel: 'daily' },
  { id: 'd1', status: 'completed', at: NOW - 24 * H },
  { id: 'a0', status: 'completed', at: NOW - 2 * H },
  { id: 'new', status: 'completed', at: NOW - 1 * H, fresh: true },
  { id: 'read', status: 'completed', at: NOW - 3 * H },
].map(s => ({ title: 'T ' + s.id, updatedAt: iso(s.at), messageCount: 2, ...s }));
const CHANNELS = [{ id: 'daily', kind: 'daily', agent: 'hermes', name: 'Daily' }, { id: 'ops-daily', kind: 'daily', agent: 'host-profile', name: 'Daily' }];
const DAYS = { daily: { ok: true, today: 'd0', days: [{ day: '2026-12-17', sessionId: 'd0' }, { day: '2026-12-16', sessionId: 'd1' }] }, 'ops-daily': { ok: true, today: 'a0', days: [{ day: '2026-12-17', sessionId: 'a0' }] } };
const sentRows = () => ['d1', 'read'].map((t, i) => ({ id: 'sent_' + String(i).repeat(24), at: NOW - 24 * H, source: 'typed', text: 'Do ' + t, route: 'agent', decidedBy: 'owner_words', rules: ['typed'], state: 'done', thread: t, record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '' }));
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived), deferred: [], archive: rows.filter(s => s.archived) });
const mainSrc = p => { try { return execFileSync('git', ['show', 'origin/main:' + p], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return null; } };

function box({ shell = 'phone', layout = '', on = false, src = read, channels = CHANNELS } = {}) {
  const rows = sessions(), st = { ok: true, gone: false, rows: sentRows(), next: null };
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, sentLog: { state: () => st, fresh() {}, read: async () => st },
    agentInbox: { needs: () => [], records: () => [] }, onChange() {}, session: id => rows.find(s => s.id === id) || null, sessionsFor: () => rows, isNew: s => !!s.fresh,
    chanStore: { state: () => ({ channels }) }, chanDaily: { state: id => DAYS[id] || null } };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { shell, ...(layout ? { layout } : {}), tweaks: on ? 'miguel/send-and-go ' + SWITCH : 'miguel/send-and-go' } } };
  ctx.localStorage = { setItem() {} };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, activityReady: () => 0, inboxIds: () => new Set(rows.filter(s => s.id !== 'read' && s.id !== 'd1').map(s => s.id)) }; // (read and d1: in Sent)
  vm.runInContext(src('web/core/chats-sent.js'), ctx); // (defines WizCore.pillBar)
  vm.runInContext(src('web/core/chats-inboxrows.js'), ctx);
  const CH = { main: {} }, chatVars = { readyOrder: 'newest', secOpen: { snoozed: false }, chanView: 'activity' };
  const W = { main: { id: 'main', thread: null } };
  const opened = [], toasts = [];
  let feed = null;
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actNeeds: () => false, actUnread: s => !!s.fresh,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: () => null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels }), chatVars, ch: id => CH[id] || {}, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: () => false, LIVE, noteAt: n => n.at, noteRow: () => '', renderChatList: () => {}, rowAgent: () => 'hermes',
    sentTabsOn: () => true, sentWorkRows: () => [], spacesOf: () => [], threadAct: () => {}, toast: () => {}, W, winAgent: () => '',
  });
  const sent = ctx.WizCore.chatsParts.sent({ ago: () => '3m', AGS: () => ({ defaultId: () => 'hermes' }), ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanAt: s => s.at, chanOpen: () => feed, chanAgentsList: () => [],
    ibMark: ib.ibMark, ibRow: ib.ibRow, ibTagFace: ib.ibTagFace, ibThreadRow: ib.ibThreadRow, owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: () => '',
    openDaily: (w, id, o) => { opened.push({ w: w.id, id, chat: !!o?.chat }); return true; }, toast: (...a) => toasts.push(a) });
  const inboxIds = () => [...ib.inboxRowsBody(W.main, rows, { awake: [], later: [] }).matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]);
  const sentIds = () => { CH.main.sent = true; const h = sent.sentBody(W.main); CH.main.sent = false; return [...h.matchAll(/data-ch(?:open|sent)="([^"]+)"/g)].map(m => m[1]); };
  const pills = view => [...sent.topTabs.pills(view, W.main).matchAll(/data-chpill="([^"]+)"/g)].map(m => m[1]);
  return { W, ctx, sent, inboxIds, sentIds, pills, opened, toasts, agentList: () => { feed = { id: '@agent:host-profile', agentFeed: true, agent: 'host-profile' }; }, rawInbox: () => ib.inboxRowsBody(W.main, rows, { awake: [], later: [] }) };
}
const SHELLS = [{ shell: 'phone' }, { shell: 'desktop', layout: 'ai-apps' }];

test('off: Inbox · Sent, Daily first in Inbox, exactly what origin/main draws', t => {
  // the switch: a Chats tweak, off by default, linked to its issue, with its reason
  const catalog = JSON.parse(read('web/tweaks/catalog.json')), m = JSON.parse(read('web/tweaks/wizard/chat-tab/manifest.json'));
  assert.ok(catalog.tweaks.includes(SWITCH)); assert.ok(!catalog.defaults.includes(SWITCH));
  assert.equal(m.id, SWITCH); assert.equal(m.area, 'chats'); assert.equal(m.reason, 'preference');
  assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#3087']);
  for (const sh of SHELLS) {
    const b = box(sh);
    assert.deepEqual(b.pills('inbox'), ['inbox', 'sent'], sh.shell);
    assert.equal(b.inboxIds()[0], 'd0', 'Daily pinned first');
    assert.equal(b.ctx.WizCore.chatTab.hides('d0'), false, 'nothing hidden while off');
    assert.ok(!b.sent.switcher.views(b.W.main).base.some(x => x.key === 'chat'), 'no Chat in the ▾ menu');
    assert.deepEqual(b.sentIds().sort(), ['d1', 'read'], 'Sent as today');
    const main = mainSrc('web/core/chats-inboxrows.js'), mainSent = mainSrc('web/core/chats-sent.js');
    if (!main || !mainSent) { t.diagnostic('origin/main not fetched: byte compare skipped'); continue; }
    if (main === read('web/core/chats-inboxrows.js')) { t.diagnostic('already on main'); continue; }
    const base = box({ ...sh, src: p => p.endsWith('chats-inboxrows.js') ? main : mainSent });
    assert.equal(b.rawInbox(), base.rawInbox(), `${sh.shell}: off draws exactly what main draws`);
  }
});

test('on: Inbox · Sent · Chat, no Daily thread in Inbox or Sent, Chat opens the Daily as the Chat view', () => {
  for (const sh of SHELLS) {
    const b = box({ ...sh, on: true });
    assert.deepEqual(b.pills('inbox'), ['inbox', 'sent', 'chat'], sh.shell);
    assert.deepEqual(b.pills('sent'), ['inbox', 'sent', 'chat']);
    const ib = b.inboxIds();
    assert.ok(!ib.includes('d0') && !ib.includes('d1'), 'no Daily day in Inbox ' + ib);
    // (a0 is the routed agent's Daily id, but this row is a main thread with the same id: it stays)
    assert.ok(ib.includes('new') && ib.includes('read') && ib.includes('a0'), 'other chats stay ' + ib);
    const se = b.sentIds();
    assert.ok(!se.includes('d1'), 'no Daily day in Sent ' + se);
    assert.ok(se.includes('read'), 'his other sends stay in Sent ' + se);
    assert.ok(b.sent.switcher.views(b.W.main).base.some(x => x.key === 'chat' && x.label === 'Chat'), 'Chat in the ▾ menu');
    assert.equal(b.sent.switcher.go(b.W.main, 'chat'), true);
    assert.deepEqual(b.opened, [{ w: 'main', id: 'daily', chat: true }]);
  }
});

test('on: a Daily thread is matched with its own agent (main and routed threads may share an id)', () => {
  const b = box({ on: true }), C = b.ctx.WizCore.chatTab;
  assert.equal(C.hides({ id: 'a0', agent: 'host-profile' }), true, 'the routed agent’s Daily');
  assert.equal(C.hides({ id: 'a0' }), false, 'a main thread with that id');
  assert.equal(C.hides({ id: 'd0', agent: 'host-profile' }), false, 'a routed thread with the main Daily’s id');
  assert.equal(C.hides({ id: 'old', channel: 'daily' }), true, 'an older main day, by its channel');
  assert.equal(C.hides({ id: 'old', channel: 'daily', agent: 'host-profile' }), false);
  assert.equal(C.hidesThread('a0', 'host-profile'), true); assert.equal(C.hidesThread('a0'), false); assert.equal(C.hidesThread('d1'), true);
});

test('on: each agent’s list opens its own Daily; no Daily, no Chat pill', () => {
  const b = box({ on: true }); b.agentList();
  assert.equal(b.sent.switcher.go(b.W.main, 'chat'), true);
  assert.deepEqual(b.opened, [{ w: 'main', id: 'ops-daily', chat: true }]);
  const none = box({ on: true, channels: [] });
  assert.deepEqual(none.pills('inbox'), ['inbox', 'sent']);
  assert.equal(none.sent.switcher.go(none.W.main, 'chat'), false);
  assert.equal(none.ctx.WizCore.chatTab.hides('d0'), false);
});
