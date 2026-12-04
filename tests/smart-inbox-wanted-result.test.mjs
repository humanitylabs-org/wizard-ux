// owner-correction: humanitylabs-org/wizard-ux#2377 · 2026-12-04 · "If I ask Philosopher a question, 100% of the time I want to see his response."
// Smart inbox brings the results he wants to Inbox (wizard-ux issue 2377, on for everyone with Smart inbox on; James,
// 3 Dec 2026: "Anything from the philosopher put it in my inbox. Any automatic transcription processing put it in my
// inbox."). A routed agent's finished readable reply (the Philosopher, the Private agent) and an automatic transcription
// result (the producer's origin stamp, or the Meetings subject until every box stamps it) are Inbox, also when no Sent
// row names the thread (his ask reached the agent through main). Only his own Didn't need me on that thread keeps it in
// Sent; votes learned from other threads never move it out. The noise half: his vote sticks to any thread over the
// agent's later replies (a later needs you, failure or approval still reaches him), an fyi progress note on a thread he
// sent into is Sent, and a check ask on a thread he voted Didn't need me stays in Sent. Runs the
// real list model (WizChatsListModel.placeOf), the real Chats ready + Sent parts (WizCore.inboxIds, sentBody) and the
// real WizCore.attentionVotes.keptVote (core/chats-threadacts.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const iso = ms => new Date(ms).toISOString();
const nap = ms => new Promise(r => setTimeout(r, ms));
const M = modelContext({}).WizChatsListModel;
const needs = s => s.attention?.state === 'needs_you';
const reply = (o = {}) => ({ previewRole: 'assistant', preview: 'Here are my thoughts.', messageCount: 2, lastAssistantAt: iso(5e6), previewAt: iso(5e6), status: 'completed', ...o });
const P = (s, rows = null, facts = {}) => M.placeOf(s, rows, { needs, smart: true, ...facts });
const fyi = { state: 'fyi', ask: 'Some thoughts on it.' };

test('James: a Philosopher reply with no Sent row naming his thread is in Inbox (F1), also after a vote lapsed on a new reply (F2)', () => {
  const ph = reply({ id: 'ph-cold-war', title: 'AI Cold War perspective', agent: 'philosopher', attention: fyi });
  assert.equal(P(ph), 'inbox', 'F1: no Sent row, fyi, no vote');
  assert.equal(P(ph, null, { vote: () => '', kept: () => 'inbox' }), 'inbox', 'F2: his Should\'ve notified me, then the Philosopher replied again');
  assert.equal(P({ ...ph, attention: { state: 'done' } }), 'inbox', 'a done reply');
  assert.equal(P({ ...ph, attention: null }), 'inbox', 'no status line');
  // F5: his ask went to main ("send this to the philosopher and have him message me in a thread"): the Sent row names
  // main's thread, never the Philosopher's, so the Philosopher's thread has none.
  assert.equal(P(ph, undefined), 'inbox', 'F5: the requested result');
});

test('James: the Private agent and every other routed agent too (F4); the main agent\'s own notices stay in Sent (F10)', () => {
  assert.equal(P(reply({ id: 'pv', agent: 'private', title: 'Mizel riff', attention: { state: 'done' } })), 'inbox', 'F4');
  assert.equal(P(reply({ id: 'ops1', agent: 'ops', attention: fyi })), 'inbox', 'any non-main agent');
  assert.equal(P(reply({ id: 'sec', title: 'Security patch window', attention: fyi })), 'sent', 'F10: main, agent-started');
  assert.equal(P(reply({ id: 'sec', agent: 'hermes', attention: fyi })), 'sent', 'hermes is the main agent');
});

test('James: automatic transcription results are in Inbox, keyed on the producer stamp or the Meetings subject, never title words (F3)', () => {
  assert.equal(P(reply({ id: 'call1', title: '📞 Steve Witty', origin: 'transcription', attention: fyi })), 'inbox', 'origin stamp on the row');
  assert.equal(P(reply({ id: 'call2', title: '📞 Parents & James', attention: { ...fyi, origin: 'transcription' } })), 'inbox', 'origin stamp on the status line');
  assert.equal(P(reply({ id: 'call3', title: '📞 HHH 4', attention: { ...fyi, subject: 'Meetings' } })), 'inbox', 'Meetings subject');
  assert.equal(P(reply({ id: 'mt', title: 'Meeting transcript, 3 Dec', attention: fyi })), 'sent', 'title words alone decide nothing');
});

test('James: only his own Didn\'t need me on that thread moves it to Sent, and it holds over later replies; learning never moves it out', () => {
  const ph = reply({ id: 'ph-squid', agent: 'philosopher', attention: fyi });
  assert.equal(P(ph, null, { kept: () => 'sent' }), 'sent', 'his own vote on this thread, also after the Philosopher wrote again');
  assert.equal(P(ph, null, { vote: () => 'sent' }), 'sent', 'the vote on this turn');
  assert.equal(P(ph, null, { learned: () => 'sent' }), 'inbox', 'votes on main-agent threads teach nothing here');
  const call = reply({ id: 'call', attention: { ...fyi, subject: 'Meetings' } });
  assert.equal(P(call, null, { learned: () => 'sent' }), 'inbox');
  assert.equal(P(call, null, { kept: () => 'sent' }), 'sent');
});

test('the rest of the rule is unchanged: blockers in Inbox (F6), a [SILENT] run and a running turn in Sent, Smart inbox off places everything in Inbox', () => {
  assert.equal(P(reply({ id: 'b', agent: 'philosopher', attention: { state: 'needs_you', ask: 'Which one?' } }), null, { kept: () => 'sent' }), 'inbox', 'F6: needs you beats an old vote');
  assert.equal(P(reply({ id: 'b2', status: 'waiting_for_approval' })), 'inbox', 'F6: an approval');
  assert.equal(P(reply({ id: 's', agent: 'philosopher', preview: '[SILENT] nothing new', attention: fyi })), 'sent', 'a [SILENT] run');
  assert.equal(P(reply({ id: 'r', agent: 'philosopher', status: 'running' }), null, { working: () => true }), 'sent', 'still working');
  assert.equal(M.placeOf(reply({ id: 'sec', attention: fyi }), null, { needs, smart: false }), 'inbox', 'off: no triage');
  assert.equal(M.wantedResult({ agent: 'philosopher' }), true);
  assert.equal(M.wantedResult({ agent: '' }), false);
});

// Noise (the issue's rules 2, 7 and 8): his vote sticks to the thread, an fyi progress note on a thread he sent into is
// Sent, and a check ask on a thread he voted Didn't need me stays in Sent. Blockers still reach him.
const row = (o = {}) => ({ id: 'sent_' + 'b'.repeat(24), thread: 'x', at: 1, state: 'done', route: 'agent', rules: ['task_verb'], text: 'Fix the tag list double header', ...o });
test('James: an fyi progress note on a thread he sent into is Sent (F8); the delivery is Inbox (F7)', () => {
  const tell = [row({ text: 'fix the Home widget freeze, tell me when it\'s done', rules: ['task_verb'] })];
  assert.equal(P(reply({ id: 'x', attention: { state: 'done', ask: 'Fixed and running on your box.' } }), tell), 'inbox', 'F7: done');
  assert.equal(P(reply({ id: 'x', attention: { state: 'fyi', ask: 'Hasn\'t been started yet, waiting in the builder\'s queue.' } }), [row()]), 'sent', 'F8: not started, queued');
  assert.equal(P(reply({ id: 'x', attention: { state: 'fyi', ask: 'Attach menu order is now part of the bigger photo-attach job.' } }), [row({ text: 'Put Photo first in the attach menu' })]), 'sent', 'folded into other work');
  assert.equal(P(reply({ id: 'x', attention: { state: 'fyi', ask: 'Right-click now opens the clip in a new tab.' } }), [row({ text: 'I need to right click a clip and open a new tab' })]), 'inbox', 'an fyi that delivers (issue 1977)');
  assert.equal(P(reply({ id: 'x', attention: { state: 'fyi', ask: 'The Mac app build is still running.' } }), [row({ text: 'is the mac app ready?', rules: ['short_question'] })]), 'inbox', 'his question answered, whatever it says');
  assert.equal(M.progressNote({ attention: { state: 'done', ask: 'Queued and then finished.' } }), false, 'only an fyi');
});

test('James: his vote sticks to the thread over the agent\'s later turns (F2, F9); a later blocker still reaches him (F6)', () => {
  const check = reply({ id: 'jump', title: 'Jump pill over message box', attention: { state: 'check', ask: 'Say if it reads well.' } });
  assert.equal(P(check, [row({ thread: 'jump' })]), 'inbox', 'a check ask, no vote');
  assert.equal(P(check, [row({ thread: 'jump' })], { kept: () => 'sent' }), 'sent', 'F9: an earlier Didn\'t need me holds for a new check ask');
  const notice = reply({ id: 'sec', title: 'Security patch window', attention: fyi });
  assert.equal(P(notice, null, { kept: () => 'inbox' }), 'inbox', 'an earlier Should\'ve notified me holds on a main-agent notice');
  const tag = reply({ id: 'tag', attention: { state: 'done', ask: 'Fixed.' } });
  assert.equal(P(tag, [row({ thread: 'tag' })], { kept: () => 'sent' }), 'sent', 'an answer to his words, voted Didn\'t need me');
  assert.equal(P(reply({ id: 'tag', attention: { state: 'needs_you', ask: 'Which header?' } }), [row({ thread: 'tag' })], { kept: () => 'sent' }), 'inbox', 'F6: a later needs you');
  assert.equal(P(reply({ id: 'tag', status: 'failed' }), [row({ thread: 'tag' })], { kept: () => 'sent' }), 'inbox', 'a failed run');
  assert.equal(P(tag, [row({ thread: 'tag', state: 'failed' })], { kept: () => 'sent' }), 'inbox', 'his send failed');
  assert.equal(P(reply({ id: 'tag', status: 'waiting_for_approval' }), [row({ thread: 'tag' })], { kept: () => 'sent' }), 'inbox', 'an approval');
  assert.equal(P(tag, [row({ thread: 'tag' })], { kept: () => 'inbox', working: () => true }), 'sent', 'a run going is Working');
});

// The real Chats ready + Sent parts over one fake box: the Philosopher's thread is in Inbox and not in Sent.
function shell(threads, kept = () => '') {
  const ctx = { console, Date, Map, Set, structuredClone, document: { documentElement: { dataset: { tweaks: 'wizard/smart-inbox' } }, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {}; ctx.WizCore = { chatsParts: {}, attentionVotes: { placeVote: () => '', learned: () => 'sent', keptVote: kept } };
  modelContext(ctx);
  const st = { ok: true, gone: false, rows: [], next: null };
  const groups = rows => ({ working: [], errors: [], ready: rows, deferred: [], archive: [] });
  const LIVE = { ok: true, sessionsFor: () => threads, session: id => threads.find(t => t.id === id) || null, cardAt: t => iso(t.at), workGroups: rows => groups(rows || threads), quietReply: () => false, onChange() {}, sentLog: { state: () => st, fresh() {}, read: async () => st } };
  vm.runInContext(read('web/core/chats-ready.js'), ctx);
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  ctx.WizCore.chatsParts.ready({ actNeeds: needs, actUnread: () => false, CH: {}, chanAt: s => s.at, elOf: () => null, H: { root: () => ({ querySelectorAll: () => [] }) }, LIST_PLACE_KEY: 'k', LIST_PLACE_TTL: 1, listPlace: () => null, listSig: () => '', LIVE, W: {} });
  ctx.WizCore.inboxRowsFacts = () => ({ quiet: () => false, pin: () => 0, extra: () => 0 });
  const W = { main: { id: 'main', thread: null } }, CH = { main: { sent: true } };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars: { chanView: 'activity' }, clip: (s, n) => String(s).slice(0, n), elOf: () => ({}), esc, H: { win: id => W[id] },
    LIVE, openChat() {}, renderChatList() {}, rerenderList() {}, toast() {}, W, winAgent: () => '',
    ibThreadRow: (t, _pin, sent) => `<div data-chopen="${esc(t.id)}" data-chsentthread="${esc(sent?.key || '')}"></div>`, ibRow: o => `<div ${o.open}></div>`, ibMark: () => '', ibTagFace: () => ({ av: '', from: '' }) });
  return { inbox: () => [...(ctx.WizCore.inboxIds(LIVE) || [])].sort(), sent: () => [...new Set([...p.sentBody(W.main).matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]))].sort() };
}

test('James: on the lists, the Philosopher and a call summary are in Inbox (never in Sent); his own Didn\'t need me puts one in Sent', () => {
  const now = Date.now();
  const threads = [
    reply({ id: 'ph1', title: 'AI Cold War perspective', agent: 'philosopher', at: now - 60e3, attention: fyi }),
    reply({ id: 'call', title: '📞 Steve Witty', at: now - 120e3, attention: { ...fyi, subject: 'Meetings' } }),
    reply({ id: 'sec', title: 'Security patch window', at: now - 180e3, attention: fyi }),
  ];
  const s = shell(threads);
  assert.deepEqual(s.inbox(), ['call', 'ph1'], 'Inbox: the Philosopher and the call summary (a main-agent learned Didn\'t need me changes nothing)');
  assert.ok(!s.sent().includes('ph1') && !s.sent().includes('call'), 'never in both');
  const v = shell(threads, x => (x.id === 'ph1' ? 'sent' : ''));
  assert.deepEqual(v.inbox(), ['call'], 'his Didn\'t need me on that thread');
});

test('keptVote: his newest vote on the thread, not lapsing when the agent writes again; nothing with Smart inbox off', async () => {
  const votes = [{ thread_id: 'ph1', turn: 'm1', vote: 'not_needed', at: 1000, agent: 'philosopher' }, { thread_id: 'ph2', turn: 'm1', vote: 'needed', at: 1000, agent: 'philosopher' }];
  const mk = tweaks => {
    const fetch = async url => (new URL(url, 'https://box.test').pathname === '/wizard/v1/attention-votes' ? { ok: true, status: 200, json: async () => ({ votes }) } : { ok: true, status: 200, json: async () => ({ votes: [] }) });
    const ctx = vm.createContext({ document: { documentElement: { dataset: { tweaks } }, querySelectorAll: () => [] }, fetch, setTimeout, clearTimeout, URL, JSON, Map, Set, Date, Promise, console });
    ctx.window = ctx; ctx.globalThis = ctx; ctx.WizLive = { agentOf: () => 'philosopher', emit() {} };
    vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
    return ctx.WizCore.attentionVotes;
  };
  const V = mk('wizard/smart-inbox');
  V.keptVote({ id: 'ph1' }); await nap(10);
  const later = { lastAssistantAt: iso(Date.now() + 60e3) };
  assert.equal(V.placeVote({ id: 'ph1', ...later }), '', 'the per-turn vote lapsed on the new reply');
  assert.equal(V.keptVote({ id: 'ph1', ...later }), 'sent', 'his Didn\'t need me still holds');
  assert.equal(V.keptVote({ id: 'ph2', ...later }), 'inbox');
  assert.equal(V.keptVote({ id: 'none' }), '');
  const off = mk(''); off.keptVote({ id: 'ph1' }); await nap(10);
  assert.equal(off.keptVote({ id: 'ph1' }), '', 'Smart inbox off');
});

test('the box\'s list rows keep the transcription stamp through normalisation (row and status line), so the rule sees it', () => {
  const ctx = { console, Date, Map, Set, URL, JSON, structuredClone, document: { documentElement: { dataset: {} }, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {};
  modelContext(ctx);
  vm.runInContext(read('web/live-seen.js'), ctx);
  const norm = ctx.WizCore.liveParts.seen({}).normalize;
  assert.equal(typeof norm, 'function', 'live-seen exposes normalize');
  const base = { id: 'call1', title: '📞 Steve Witty', status: 'completed', message_count: 2, last_assistant_at: iso(5e6), latest_message: { role: 'assistant', content: 'Call summary: three follow-ups.', timestamp: 5e3 } };
  const line = norm({ ...base, wizard_attention: { state: 'fyi', ask: 'Call summary is ready.', origin: 'transcription' } });
  assert.equal(line.attention.origin, 'transcription', 'status-line stamp kept');
  assert.equal(P(line), 'inbox', 'a stamped call summary is Inbox');
  const row = norm({ ...base, origin: 'transcription', wizard_attention: { state: 'fyi', ask: 'Call summary is ready.' } });
  assert.equal(row.origin, 'transcription', 'row stamp kept');
  assert.equal(P(row), 'inbox');
  assert.equal(P(norm({ ...base, wizard_attention: { state: 'fyi', ask: 'Call summary is ready.', origin: 'other' } })), 'sent', 'another stamp is nothing');
});
