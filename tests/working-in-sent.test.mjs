// Working chats wait in Sent (wizard-ux issue 2123, switch wizard/working-in-sent, off by default; Miguel: "while the
// agent is working, the chat lives in Sent (with its spinner), and it comes back to Inbox when the reply is done. No
// Working section in Inbox."). Runs the real list model, the real Inbox rows part (core/chats-inboxrows.js) and the real
// Sent part (core/chats-sent.js) over one fake box: off, Inbox keeps its Working section; on, Inbox has none and Sent ›
// Working lists every running chat (his and one the agent started), and a finished chat is back in Inbox. A routed
// agent's list (host-profile, container, restricted: no Sent tab) and a box with no Sent log keep Working.
// Browser proof: tests/qa-chats-working-in-sent.cjs.
// Run: node --test tests/working-in-sent.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/working-in-sent', SMART = 'wizard/smart-inbox';
const M = modelContext({}).WizChatsListModel;
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sid = c => 'sent_' + c.repeat(24);
// mine: he sent into it and it runs; agent: a run the agent started (no Sent row); done1: his finished chat; read1: an older reply.
const sessions = () => [
  { id: 'mine', title: 'T mine', status: 'running', at: NOW - 0.1 * H, updatedAt: iso(NOW - 0.1 * H), messageCount: 1 },
  { id: 'agent', title: 'T agent', status: 'running', at: NOW - 0.2 * H, updatedAt: iso(NOW - 0.2 * H), lastAssistantAt: iso(NOW - 0.2 * H), messageCount: 2 },
  { id: 'done1', title: 'T done1', status: 'completed', fresh: true, at: NOW - 1 * H, updatedAt: iso(NOW - 1 * H), lastAssistantAt: iso(NOW - 1 * H), messageCount: 2 },
  { id: 'read1', title: 'T read1', status: 'completed', at: NOW - 30 * H, updatedAt: iso(NOW - 30 * H), lastAssistantAt: iso(NOW - 30 * H), messageCount: 2 },
];
const sentRows = () => [
  { id: sid('a'), at: NOW - 0.1 * H, source: 'typed', text: 'Fix the build', route: 'agent', decidedBy: 'owner_words', rules: ['typed'], state: 'running', thread: 'mine', record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '' },
  { id: sid('b'), at: NOW - 1 * H, source: 'typed', text: 'Is the Mac app ready?', route: 'agent', decidedBy: 'owner_words', rules: ['short_question'], state: 'done', thread: 'done1', record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '' },
];
const working = s => s.status === 'running';
const needs = () => false, unread = s => !!s.fresh && !working(s);
const groups = rows => ({ working: rows.filter(working), ready: rows.filter(s => !working(s) && !s.archived && !s.deferred), deferred: [], archive: rows.filter(s => s.archived) });

// (shell: the Classic desktop by default: on the phone and in AI apps the AI chats pill bar, on for everyone since wizard-ux
// issue 2235, always keeps Working in Sent; see the last test)
function box({ tweaks = '', gone = false, ok = true, shell = 'desktop', layout = '' } = {}) {
  const rows = sessions(), st = { ok, gone, rows: sentRows(), next: null };
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, sentLog: { state: () => st, fresh() {}, read: async () => st },
    agentInbox: { needs: () => [], records: () => [] }, onChange() {}, session: id => rows.find(s => s.id === id) || null, sessionsFor: () => rows };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks, ...(shell ? { shell } : {}), ...(layout ? { layout } : {}) } } };
  ctx.localStorage = { setItem() {} };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, activityReady: () => 0, inboxIds: () => new Set(['done1', 'read1']) };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { readyOrder: 'newest', secOpen: {}, chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }, winAgent = w => agentOf[w?.id] || '';
  let sent;
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actMark: s => working(s) ? 'working' : '', actNeeds: needs, actUnread: unread,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: [] }), chatVars, ch: id => CH[id] || {}, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: working, LIVE, noteAt: n => n.at, noteRow: () => '', renderChatList: () => {}, rowAgent: () => 'hermes',
    sentTabsOn: w => sent.sentTabsOn(w), spacesOf: () => [], threadAct: () => {}, toast: () => {}, W, winAgent,
  });
  sent = ctx.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: s => s.at,
    chanAgentsList: () => [], ibMark: ib.ibMark, ibRow: ib.ibRow, ibTagFace: ib.ibTagFace, ibThreadRow: ib.ibThreadRow, owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent });
  // Inbox as drawn: each thread id and the section it sits in.
  const inbox = (w = W.main) => {
    const html = ib.inboxRowsBody(w, rows, { awake: [], later: [] }), out = {};
    for (const m of html.matchAll(/<section class="[^"]*" data-sec="(\w+)">([\s\S]*?)<\/section>/g)) for (const r of m[2].matchAll(/data-chopen="([^"]+)"/g)) out[r[1]] = m[1];
    return { html, out };
  };
  // Sent as drawn: each thread and its section (Working / Processed), and whether its row carries the spinner.
  const sentList = () => {
    CH.main.sent = true;
    const html = sent.sentBody(W.main), out = {};
    for (const m of html.matchAll(/<section class="[^"]*" data-sec="(\w+)">([\s\S]*?)<\/section>/g)) for (const r of m[2].matchAll(/data-chopen="([^"]+)"/g)) out[r[1]] = m[1];
    CH.main.sent = false;
    return { html, out };
  };
  return { rows, inbox, sentList, W, st };
}

test('switch off: Inbox keeps its Working section on top and Sent lists only the threads he sent into (as today)', () => {
  const f = box({ tweaks: 'wizard/desktop-chats' });
  const i = f.inbox();
  assert.deepEqual(i.out, { mine: 'working', agent: 'working', done1: 'ready', read1: 'ready' });
  assert.match(i.html, /^<section class="ch-sec ch-act open" data-sec="working">/, 'Working is the first section');
  assert.deepEqual(f.sentList().out, { mine: 'sentWorking', done1: 'sentProcessed' }, 'no agent-started thread in Sent');
  assert.equal(box({ tweaks: ID + 'x' }).inbox().out.mine, 'working', 'only the exact id turns it on');
});

test('switch on: no Working section in Inbox; every running chat is in Sent › Working with its spinner', () => {
  const f = box({ tweaks: 'wizard/desktop-chats ' + ID });
  const i = f.inbox();
  assert.deepEqual(i.out, { done1: 'ready', read1: 'ready' }, 'Inbox holds only what is done');
  assert.doesNotMatch(i.html, /data-sec="working"|<span>Working<\/span>/, 'no Working section');
  const s = f.sentList();
  assert.deepEqual(s.out, { mine: 'sentWorking', agent: 'sentWorking', done1: 'sentProcessed' }, 'his running chat and the one the agent started are in Sent › Working');
  for (const id of ['mine', 'agent']) assert.match(s.html, new RegExp(`data-chopen="${id}"[\\s\\S]*?ch-spin`), id + ' carries the spinner');
});

test('switch on: when the reply is done the chat leaves Sent › Working and is back in Inbox', () => {
  const f = box({ tweaks: ID });
  assert.equal(f.inbox().out.agent, undefined);
  const a = f.rows.find(s => s.id === 'agent'), m = f.rows.find(s => s.id === 'mine');
  Object.assign(a, { status: 'completed', fresh: true, at: NOW, lastAssistantAt: iso(NOW) });
  Object.assign(m, { status: 'completed', fresh: true, at: NOW, lastAssistantAt: iso(NOW), messageCount: 2 });
  f.st.rows[0].state = 'done';
  const i = f.inbox();
  assert.equal(i.out.agent, 'ready', 'the agent-started chat is in Inbox');
  assert.equal(i.out.mine, 'ready', 'his chat is in Inbox');
  const s = f.sentList().out;
  assert.equal(s.agent, undefined, 'an agent-started chat is not in Sent once done');
  assert.equal(s.mine, 'sentProcessed', 'his chat stays in Sent › Processed, as today with Smart inbox off');
  assert.doesNotMatch(f.sentList().html, /data-sec="sentWorking"/, 'nothing is Working');
});

test('switch on: a routed agent\'s list (no Sent tab) and a box with no Sent log keep the Working section', () => {
  const f = box({ tweaks: ID });
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.inbox(f.W[id]).out.mine, 'working', id + ' keeps Working');
  assert.equal(box({ tweaks: ID, gone: true }).inbox().out.mine, 'working', 'no Sent log: Working stays');
  assert.equal(box({ tweaks: ID, ok: false }).inbox().out.mine, 'working', 'Sent log not read yet: Working stays');
});

test('switch on with Smart inbox on: Sent is as Smart inbox draws it (running chats already there)', () => {
  const on = box({ tweaks: `${SMART} ${ID}` }), smart = box({ tweaks: SMART });
  assert.deepEqual(on.sentList().out, smart.sentList().out);
  assert.equal(on.inbox().out.mine, undefined);
  assert.equal(on.inbox().out.agent, undefined);
});

// The AI chats pill bar (wizard-ux issue 2235, on for everyone) on the phone and the desktop's AI apps view: the main
// list keeps Working in Sent (its second section is Done); the routed agents' lists (host-profile, container,
// restricted) keep Working in their own Inbox and have no Sent; the Desks view is unchanged.
test('pill bar on the desktop AI apps view: main list moves Working to Sent (Working, Done); routed lists and Desks keep it', () => {
  const f = box({ shell: 'desktop', layout: 'ai-apps' });
  assert.deepEqual(f.inbox().out, { done1: 'ready', read1: 'ready' }, 'main: Inbox holds only what is done');
  const s = f.sentList();
  assert.deepEqual(s.out, { mine: 'sentWorking', agent: 'sentWorking', done1: 'sentProcessed' });
  assert.match(s.html, /<span>Done<\/span>/); assert.doesNotMatch(s.html, /<span>Processed<\/span>/);
  for (const id of ['host-ops', 'box', 'locked']) {
    const i = f.inbox(f.W[id]);
    assert.equal(i.out.mine, 'working', id + ' keeps Working in its own list');
    assert.equal(i.out.agent, 'working', id);
  }
  const desks = box({ shell: 'desktop', layout: 'desks' });
  assert.equal(desks.inbox().out.mine, 'working', 'the Desks view: as today');
  assert.match(desks.sentList().html, /<span>Processed<\/span>/, 'the Desks view: Sent as today');
});

// The phone's Inbox and Sent tabs (wizard-ux issue 2483, on for everyone): Sent is one flat card, working chats first,
// with no Working/Done headings at all (the running chat still carries the spinner).
test('pill bar on the phone (issue 2483\'s flat Sent): main list moves Working to Sent, with no Working/Done headings', () => {
  const f = box({ shell: 'phone' });
  assert.deepEqual(f.inbox().out, { done1: 'ready', read1: 'ready' }, 'main: Inbox holds only what is done');
  const s = f.sentList();
  assert.deepEqual(s.out, { mine: 'sentAll', agent: 'sentAll' }, 'one flat card; done1 stays Inbox-only (one list per chat, issue 2483)');
  assert.doesNotMatch(s.html, /<span>Working<\/span>|<span>Done<\/span>|<span>Processed<\/span>/, 'no section headings');
  for (const id of ['mine', 'agent']) assert.match(s.html, new RegExp(`data-chopen="${id}"[\\s\\S]*?ch-spin`), id + ' keeps the spinner');
  for (const id of ['host-ops', 'box', 'locked']) {
    const i = f.inbox(f.W[id]);
    assert.equal(i.out.mine, 'working', id + ' keeps Working in its own list');
    assert.equal(i.out.agent, 'working', id);
  }
});
