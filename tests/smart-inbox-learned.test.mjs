// owner-correction: humanitylabs-org/wizard-ux#2340 · 2026-12-02 · "mine doesn't seem to be learning from 'didn't need me', still get a bunch of the same mistakes"
// Smart inbox learns from attention votes (wizard-ux issue 2340): a Didn't need me on one thread keeps later finished
// (done / fyi) threads of the same kind out of Inbox, also when they answer his words or are a delivery he set up; a
// Should've notified me brings them in. Needs you, check, failed, approvals and running threads never move, and Smart
// inbox off changes nothing. Runs the real list model (WizChatsListModel.placeOf / learnedPlace) and the real
// WizCore.attentionVotes.learned (core/chats-threadacts.js) on the box's vote list. Browser proof: tests/qa-learned-quiet.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const iso = ms => new Date(ms).toISOString();
const M = modelContext({}).WizChatsListModel;
const kind = (said, title = '', extra = {}) => M.learnKind({ said, title, ...extra });

test('issue 2340: the kind of a thread: same job, or his words / the title sharing most of their content words, same agent only', () => {
  const lisbon = kind('What is the weather in Lisbon tomorrow?', 'Lisbon weather tomorrow');
  assert.equal(M.sameKind(lisbon, kind('What is the weather in Porto tomorrow?')), true, 'a similar ask');
  assert.equal(M.sameKind(lisbon, kind('', 'Porto weather tomorrow')), true, 'a similar title');
  assert.equal(M.sameKind(lisbon, kind('How should I plan the garden beds?', 'Garden beds plan')), false, 'an unrelated ask');
  assert.equal(M.sameKind(kind('Email the Lisbon office'), kind('Lisbon weather')), false, 'one shared word is not the same kind');
  assert.equal(M.sameKind(lisbon, kind('What is the weather in Porto tomorrow?', '', { agent: 'ops' })), false, 'another agent');
  const run = id => kind('', 'Morning headlines', { id, source: 'cron' });
  assert.equal(M.sameKind(run('cron_9f3a1c_20261201_070000'), run('cron_9f3a1c_20261202_070000')), true, 'the same scheduled job');
  assert.equal(M.sameKind(run('cron_9f3a1c_20261201_070000'), run('cron_77aa00_20261202_070000')), false, 'another job, even with the same title');
  assert.equal(M.sameKind(run('cron_9f3a1c_20261201_070000'), kind('', 'Morning headlines')), false, 'a job run and a chat');
  assert.deepEqual([...M.learnWords('[WIZARD_TAPS_V1]x[/WIZARD_TAPS_V1] Can you check the TSLA stock price?')], ['check', 'tsla', 'stock', 'price']);
});

test('issue 2340: learnedPlace: Didn\'t need me → Sent, Should\'ve notified me → Inbox and counts double, its own vote never', () => {
  const k = kind('What is the weather in Porto tomorrow?');
  const v = (thread, vote, said = 'What is the weather in Lisbon tomorrow?') => ({ thread, vote, kind: kind(said) });
  assert.equal(M.learnedPlace(k, [v('a', 'not_needed')], 'p'), 'sent');
  assert.equal(M.learnedPlace(k, [v('a', 'needed')], 'p'), 'inbox');
  assert.equal(M.learnedPlace(k, [v('a', 'not_needed'), v('b', 'not_needed'), v('c', 'needed')], 'p'), '', 'a tie decides nothing');
  assert.equal(M.learnedPlace(k, [v('a', 'not_needed'), v('b', 'not_needed'), v('c', 'not_needed'), v('d', 'needed')], 'p'), 'sent');
  assert.equal(M.learnedPlace(k, [v('p', 'not_needed')], 'p'), '', 'its own vote is vote(s) (issue 2182), not learning');
  assert.equal(M.learnedPlace(k, [v('a', 'not_needed', 'Plan the garden beds')], 'p'), '', 'another kind teaches nothing');
});

test('issue 2340: the Smart inbox rule follows what it learned for a finished done / fyi reply only', () => {
  const needs = s => s.attention?.state === 'needs_you';
  const base = { id: 'p', previewRole: 'assistant', messageCount: 2, lastAssistantAt: iso(5e6), previewAt: iso(5e6), status: 'completed' };
  const asked = [{ id: 'sent_' + 'a'.repeat(24), thread: 'p', at: 1, text: 'What is the weather in Porto tomorrow?', state: 'done', route: 'agent', rules: ['question'] }];
  const P = (s, learned, rows = asked, extra = {}) => M.placeOf(s, rows, { needs, smart: true, learned: () => learned, ...extra });
  // Without learning: the answer to his words is Inbox (issue 1977), an agent-started fyi Sent.
  assert.equal(P({ ...base, attention: { state: 'done' } }, ''), 'inbox');
  assert.equal(P({ ...base, attention: { state: 'fyi' } }, '', null), 'sent');
  assert.equal(P({ ...base, attention: { state: 'done' } }, 'sent'), 'sent', 'an answer to his words, learned Didn\'t need me');
  assert.equal(P({ ...base, id: 'cron_9f3a1c_20261202_070000', source: 'cron', attention: { state: 'fyi' } }, 'sent', null), 'sent', 'a delivery he set up, learned Didn\'t need me');
  assert.equal(P({ ...base, attention: { state: 'fyi' } }, 'inbox', null), 'inbox', 'learned Should\'ve notified me');
  // Never moved by learning.
  assert.equal(P({ ...base, attention: { state: 'needs_you' } }, 'sent'), 'inbox', 'needs you');
  assert.equal(P({ ...base, attention: { state: 'check' } }, 'sent'), 'inbox', 'a check ask');
  assert.equal(P({ ...base, status: 'failed' }, 'sent'), 'inbox', 'a failed run');
  assert.equal(P({ ...base, status: 'waiting_for_approval' }, 'sent'), 'inbox', 'an approval');
  assert.equal(P({ ...base, attention: { state: 'done' } }, 'sent', [{ ...asked[0], state: 'failed' }]), 'inbox', 'his send failed');
  assert.equal(P({ ...base, attention: { state: 'done' } }, 'inbox', asked, { working: () => true }), 'sent', 'a run going stays in Working');
  assert.equal(P({ ...base, preview: '[SILENT] nothing', attention: { state: 'done' } }, 'inbox', null), 'sent', 'a [SILENT] run');
  // Its own vote still wins (issue 2182), and Smart inbox off moves nothing.
  assert.equal(P({ ...base, attention: { state: 'done' } }, 'sent', asked, { vote: () => 'inbox' }), 'inbox', 'its own vote first');
  assert.equal(M.placeOf({ ...base, attention: { state: 'done' } }, asked, { needs, smart: false, learned: () => 'sent' }), 'inbox', 'Smart inbox off');
});

// The shell half: WizCore.attentionVotes.learned on the box's vote list (the box's title / said fields, else the
// shell's own list row and Sent log).
function shell({ smart = true, list = [], sessions = {}, sent = [], agents = {} } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, Promise, Map, Set, WeakSet, Date, JSON, Math, Number, String, Array, Object, Infinity, Symbol, Error, RegExp, encodeURIComponent, decodeURIComponent, URL });
  const tweaks = smart ? 'wizard/smart-inbox' : '';
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } }, querySelectorAll: () => [], fonts: null };
  ctx.fetch = async u => ({ ok: true, status: 200, json: async () => (String(u) === '/wizard/v1/attention-votes' ? { votes: list } : { votes: [] }) });
  ctx.WizLive = { emit() {}, agentOf: id => agents[id] || '', ownerOf: s => s?.agent || '', session: id => sessions[id] || null, sessionFor: (id, a) => (sessions[id] && (sessions[id].agent || '') === a ? sessions[id] : null), sessions: Object.values(sessions), sentLog: { state: () => ({ ok: true, rows: sent }) } };
  vm.runInContext(read('web/core/chats-list-model.js'), ctx);
  vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
  return ctx;
}
const nap = ms => new Promise(r => setTimeout(r, ms));

test('issue 2340: the shell learns from the box\'s vote list on every device; Smart inbox off learns nothing', async () => {
  const porto = { id: 'qa-porto', title: 'Porto weather tomorrow' };
  const said = { text: 'What is the weather in Porto tomorrow?' };
  // The box names what each voted thread was (wizard-agent-service): no list row or Sent row needed for it.
  const c = shell({ list: [{ thread_id: 'qa-lisbon', turn: 'm1', vote: 'not_needed', at: 10, title: 'Lisbon weather tomorrow', said: 'What is the weather in Lisbon tomorrow?' },
    { thread_id: 'qa-stock1', turn: 'm2', vote: 'needed', at: 9, title: 'Stock price alert NVDA' }] });
  const A = c.WizCore.attentionVotes;
  A.learned(porto, said); await nap(20);
  assert.equal(A.learned(porto, said), 'sent', 'a similar ask learned Didn\'t need me');
  assert.equal(A.learned({ id: 'qa-stock2', title: 'Stock price alert TSLA' }, null), 'inbox', 'a similar alert learned Should\'ve notified me');
  assert.equal(A.learned({ id: 'qa-garden', title: 'Garden beds plan' }, { text: 'How should I plan the garden beds?' }), '', 'an unrelated thread learned nothing');
  // An older box without those fields: the shell's own list row and Sent log say what the voted thread was.
  const d = shell({ list: [{ thread_id: 'qa-lisbon', turn: 'm1', vote: 'not_needed', at: 10 }], sessions: { 'qa-lisbon': { id: 'qa-lisbon', title: 'Lisbon' } },
    sent: [{ id: 'sent_' + 'b'.repeat(24), thread: 'qa-lisbon', at: 5, text: 'What is the weather in Lisbon tomorrow?' }] });
  d.WizCore.attentionVotes.learned(porto, said); await nap(20);
  assert.equal(d.WizCore.attentionVotes.learned(porto, said), 'sent', 'from the shell\'s own Sent log');
  // Smart inbox off: nothing learned, no read.
  const e = shell({ smart: false, list: [{ thread_id: 'qa-lisbon', turn: 'm1', vote: 'not_needed', at: 10, said: 'What is the weather in Lisbon tomorrow?' }] });
  e.WizCore.attentionVotes.learned(porto, said); await nap(20);
  assert.equal(e.WizCore.attentionVotes.learned(porto, said), '');
});

test('issue 2340: votes teach only their own agent\'s threads, also when a main and a routed thread share an id', async () => {
  // The routed agent ops voted Didn't need me on its weather thread; the main agent has a thread with the same id.
  const c = shell({ agents: { 'qa-twin': 'ops' }, list: [{ agent: 'ops', thread_id: 'qa-twin', turn: 'm1', vote: 'not_needed', at: 10, said: 'What is the weather in Lisbon tomorrow?' }] });
  const A = c.WizCore.attentionVotes, said = { text: 'What is the weather in Porto tomorrow?' };
  A.learned({ id: 'x', agent: 'ops' }, said); await nap(20);
  assert.equal(A.learned({ id: 'qa-porto-ops', agent: 'ops', title: 'Porto' }, said), 'sent', 'the same agent learns');
  assert.equal(A.learned({ id: 'qa-porto', title: 'Porto' }, said), '', 'the main agent does not learn from a routed agent\'s vote');
  assert.equal(A.learned({ id: 'qa-twin', title: 'Porto' }, said), '', 'nor does the main thread that shares the voted id');
  assert.equal(A.learned({ id: 'qa-twin', agent: 'ops', title: 'Porto' }, said), '', 'the voted thread itself: its own vote is vote(s)');
});
