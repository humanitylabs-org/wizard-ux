// owner-correction: humanitylabs-org/wizard-ux#2524 · 2026-12-07 · "I have clicked \"didn't need me\" for dozens of these \"I filed this for the builder, blah blah blah\" responses, and you never learn from my feedback"
// Smart inbox learns the kind of reply he doesn't need (wizard-ux issue 2524): votes on builder-filing replies teach
// every later filing whatever its topic, and an fyi filing is a progress note (Sent); the "is live on your phone"
// delivery that answers his words stays Inbox. Runs the real list model (WizChatsListModel.placeOf / learnKind /
// learnedPlace / replyForm) and the real WizCore.attentionVotes.learned (core/chats-threadacts.js) on the box's vote
// list. Browser proof: tests/qa-handoff-learned.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const iso = ms => new Date(ms).toISOString();
const M = modelContext({}).WizChatsListModel;

// The four asks the issue quotes verbatim (agent-inbox attention_votes, 30 Nov - 7 Dec), then the same filings in the
// other shapes it names ("filed for / sent to / with / went to the builder", "I'll tell you when it's on your phone").
const ASKS = [
  'Chat back-swipe bug is filed for the builder; I\'ll report here when the fix is on your phone.',
  'Photo Save bug found and sent to the builder; you\'ll get a note here when it\'s fixed on your phone',
  'Chat title bar style A is with the builder. I\'ll say when it\'s on your phone.',
  'Quote icon and dropping Counter are with the builder. You\'ll get the yes-or-no once it\'s on your box.',
  'Calendar week view bug is filed for the builder.',
  'Mail attachment preview went to the builder; I\'ll tell you when it\'s on your phone.',
  'Sent the Notes sync bug to the builder. You\'ll hear from me once the fix is on your box.',
  'The Music shuffle request is with the builder now.',
  'Filed the Maps reroute bug for the builder; I\'ll let you know when it lands on your phone.',
  'Handed the Recorder upload bug to the builder.',
  'Podcasts speed button is queued for the builder; I\'ll report back once it reaches your phone.',
  'Telegram read receipts bug logged for the builder. You\'ll get a note here when it\'s on your box.',
  'News source picker is filed for the builder; you\'ll get the yes-or-no once it\'s on your box.',
  'Inbox swipe-to-archive went to the builder. I\'ll say when it\'s on your phone.',
  'Health steps card is with the builder; I\'ll report here when the fix is on your phone.',
  'Movies trailer bug sent to the builder.',
  'Contacts merge request passed to the builder; you\'ll hear once it\'s on your box.',
  'Search results bug filed for the builder. I\'ll tell you when the fix is on your phone.',
  'Wallpaper picker crash is with the builder. You\'ll get a note once it\'s on your phone.',
];
const LIVE = 'Back-swipe fix is live on your phone. Swipe back from any chat to see it.';
const WORDS = ['Why does swiping back in a chat do nothing?', 'Can you look at the Save button in Photos?', 'Could we try title bar style A?',
  'Add a quote icon and drop Counter', 'The week view in Calendar is broken?', 'Attachments in Mail do not preview?', 'Notes stopped syncing?'];

test('issue 2524: every builder-filing reply is one form; a delivery, an answer or no reply text are not', () => {
  for (const a of ASKS) assert.equal(M.replyForm(a), 'handoff', a);
  // Issue 2377's progress notes are the same form.
  assert.equal(M.replyForm('It is waiting in the builder\'s queue.'), 'handoff');
  assert.equal(M.replyForm(LIVE), '', 'the delivery');
  assert.equal(M.replyForm('Photo Save fix is now on your phone.'), '', 'a delivery on his phone');
  assert.equal(M.replyForm('Sunny, 18 °C, light wind from the north.'), '', 'an answer');
  assert.equal(M.replyForm(''), null, 'no reply text: unknown');
  // A reply that says both: filed, then delivered, is a delivery (past-tense forms too).
  assert.equal(M.replyForm('Filed the bug for the builder yesterday; it went live on your phone today.'), '', 'filed, then went live');
  assert.equal(M.replyForm('Sent to the builder this morning and it has shipped to your phone.'), '', 'filed, then shipped');
  // A promise about something else reaching his phone is not a filing.
  assert.equal(M.replyForm('Your flight is booked; I\'ll tell you when the check-in opens on your phone.'), '', 'a flight check-in');
});

test('issue 2524: after 2 Didn\'t need me votes on two filings, each of the other real asks places Sent', () => {
  const needs = s => s.attention?.state === 'needs_you';
  const kind = (ask, i) => M.learnKind({ said: WORDS[i % WORDS.length], title: ask.split(/[;.]/)[0], reply: ask });
  const votes = [0, 1].map(i => ({ thread: 'v' + i, vote: 'not_needed', kind: kind(ASKS[i], i) }));
  const base = { previewRole: 'assistant', messageCount: 2, lastAssistantAt: iso(5e6), previewAt: iso(5e6), status: 'completed' };
  ASKS.slice(2).forEach((ask, j) => {
    const i = j + 2, id = 't' + i, s = { ...base, id, preview: ask, attention: { state: 'fyi', ask } };
    // His words were a question: the answer-to-his-words branch would put it in Inbox; the votes teach it Sent.
    const rows = [{ id: 'sent_' + String(i).padStart(24, 'a'), thread: id, at: 1, text: WORDS[i % WORDS.length], state: 'done', route: 'agent', rules: ['question'] }];
    const learned = () => M.learnedPlace(kind(ask, i), votes, id);
    assert.equal(M.learnedPlace(kind(ask, i), votes, id), 'sent', 'learned: ' + ask);
    assert.equal(M.placeOf(s, rows, { needs, smart: true, learned }), 'sent', 'placed: ' + ask);
    // Without any vote it is a progress note when his words asked nothing.
    assert.equal(M.placeOf(s, [{ ...rows[0], text: 'note this', rules: ['typed'] }], { needs, smart: true }), 'sent', 'progress note: ' + ask);
    assert.equal(M.progressNote(s), true);
  });
  // Smart inbox off moves nothing.
  assert.equal(M.placeOf({ ...base, id: 'x', attention: { state: 'fyi', ask: ASKS[3] } }, null, { needs, smart: false }), 'inbox');
});

test('issue 2524: the "live on your phone" delivery that answers his words stays Inbox; other branches keep their place', () => {
  const needs = s => s.attention?.state === 'needs_you';
  const votes = [0, 1].map(i => ({ thread: 'v' + i, vote: 'not_needed', kind: M.learnKind({ said: WORDS[i], reply: ASKS[i] }) }));
  // Even when his words repeat the voted filing's topic word for word.
  const said = 'Why does swiping back in a chat do nothing?';
  const kind = M.learnKind({ said, title: 'Back swipe', reply: LIVE });
  assert.equal(M.learnedPlace(kind, votes, 'live'), '', 'a delivery learns nothing from votes on filings');
  const base = { id: 'live', previewRole: 'assistant', preview: LIVE, messageCount: 2, lastAssistantAt: iso(5e6), previewAt: iso(5e6), status: 'completed' };
  const rows = [{ id: 'sent_' + 'c'.repeat(24), thread: 'live', at: 1, text: said, state: 'done', route: 'agent', rules: ['question'] }];
  const P = (s, extra = {}) => M.placeOf(s, rows, { needs, smart: true, learned: () => M.learnedPlace(kind, votes, 'live'), ...extra });
  assert.equal(P({ ...base, attention: { state: 'done', ask: LIVE } }), 'inbox', 'the delivery');
  assert.equal(M.progressNote({ attention: { state: 'fyi', ask: LIVE } }), false);
  // A filing reply's other branches: needs you, check, failed, approval, a routed agent, a transcription stay Inbox.
  const filing = ask => ({ ...base, id: 'f', preview: ask, attention: { state: 'fyi', ask } });
  const L = { learned: () => 'sent' };
  assert.equal(P({ ...filing(ASKS[4]), attention: { state: 'needs_you', ask: ASKS[4] } }, L), 'inbox', 'needs you');
  assert.equal(P({ ...filing(ASKS[4]), attention: { state: 'check', ask: ASKS[4] } }, L), 'inbox', 'check');
  assert.equal(P({ ...filing(ASKS[4]), status: 'failed' }, L), 'inbox', 'failed');
  assert.equal(P({ ...filing(ASKS[4]), status: 'waiting_for_approval' }, L), 'inbox', 'approval');
  assert.equal(P({ ...filing(ASKS[4]), agent: 'philosopher' }, L), 'inbox', 'the Philosopher');
  assert.equal(P({ ...filing(ASKS[4]), origin: 'transcription' }, L), 'inbox', 'a transcription result');
});

// The shell half: WizCore.attentionVotes.learned with the box's vote list (its `ask`), else the shell's own list rows.
function shell({ list = [], sessions = {}, agents = {} } = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, Promise, Map, Set, WeakSet, Date, JSON, Math, Number, String, Array, Object, Infinity, Symbol, Error, RegExp, encodeURIComponent, decodeURIComponent, URL });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks: 'wizard/smart-inbox' } }, querySelectorAll: () => [], fonts: null };
  ctx.fetch = async u => ({ ok: true, status: 200, json: async () => (String(u) === '/wizard/v1/attention-votes' ? { votes: list } : { votes: [] }) });
  ctx.WizLive = { emit() {}, agentOf: id => agents[id] || '', ownerOf: s => s?.agent || '', session: id => sessions[id] || null, sessionFor: id => sessions[id] || null, sessions: Object.values(sessions), sentLog: { state: () => ({ ok: true, rows: [] }) } };
  vm.runInContext(read('web/core/chats-list-model.js'), ctx);
  vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
  return ctx;
}
const nap = ms => new Promise(r => setTimeout(r, ms));

test('issue 2524: the shell learns the filing form from the box\'s ask, or from its own list row', async () => {
  const next = { id: 'qa-titlebar', title: 'Title bar style', previewRole: 'assistant', preview: ASKS[2], attention: { state: 'fyi', ask: ASKS[2] } };
  const live = { id: 'qa-live', title: 'Back-swipe fix', previewRole: 'assistant', preview: LIVE, attention: { state: 'done', ask: LIVE } };
  const votes = [{ thread_id: 'qa-swipe', turn: 'm1', vote: 'not_needed', at: 10, title: 'Back swipe in chats', said: WORDS[0], ask: ASKS[0] },
    { thread_id: 'qa-photo', turn: 'm2', vote: 'not_needed', at: 9, title: 'Photo Save button', said: WORDS[1], ask: ASKS[1] }];
  const c = shell({ list: votes });
  c.WizCore.attentionVotes.learned(next, { text: WORDS[2] }); await nap(20);
  assert.equal(c.WizCore.attentionVotes.learned(next, { text: WORDS[2] }), 'sent', 'from the box\'s ask');
  assert.equal(c.WizCore.attentionVotes.learned(live, { text: 'Is the back-swipe fix out yet?' }), '', 'the delivery learns nothing');
  // An older box without `ask`: the voted threads' own list rows say what the reply was.
  const d = shell({ list: votes.map(({ ask, ...v }) => v), sessions: { 'qa-swipe': { id: 'qa-swipe', previewRole: 'assistant', preview: ASKS[0] }, 'qa-photo': { id: 'qa-photo', attention: { state: 'fyi', ask: ASKS[1] } } } });
  d.WizCore.attentionVotes.learned(next, { text: WORDS[2] }); await nap(20);
  assert.equal(d.WizCore.attentionVotes.learned(next, { text: WORDS[2] }), 'sent', 'from the shell\'s own rows');
});

// Agent chat parity (AGENTS.md): the learning is per agent. The main agent's filing votes never teach a routed agent's
// threads (host-profile, container, restricted), a routed agent's filing votes teach only its own threads, and a
// routed agent's reply is a result he wants (Inbox) whatever any vote taught.
test('issue 2524: main versus routed threads (host-profile, container, restricted)', async () => {
  const filing = (id, agent, ask) => ({ id, agent, title: 'Filing', previewRole: 'assistant', preview: ask, attention: { state: 'fyi', ask } });
  const mainVotes = [{ thread_id: 'qa-swipe', turn: 'm1', vote: 'not_needed', at: 10, ask: ASKS[0] }, { thread_id: 'qa-photo', turn: 'm2', vote: 'not_needed', at: 9, ask: ASKS[1] }];
  const c = shell({ list: mainVotes });
  const A = c.WizCore.attentionVotes;
  A.learned(filing('qa-main', '', ASKS[2]), null); await nap(20);
  assert.equal(A.learned(filing('qa-main', '', ASKS[2]), null), 'sent', 'main learns from main');
  for (const agent of ['ops-host', 'box-container', 'locked-restricted']) assert.equal(A.learned(filing('qa-' + agent, agent, ASKS[2]), null), '', `${agent}: main votes teach nothing`);
  // A routed agent's own filing votes teach that agent only.
  const r = shell({ agents: { 'qa-r1': 'ops-host' }, list: [{ agent: 'ops-host', thread_id: 'qa-r1', turn: 'x', vote: 'not_needed', at: 10, ask: ASKS[0] }] });
  r.WizCore.attentionVotes.learned(filing('qa-r2', 'ops-host', ASKS[3]), null); await nap(20);
  assert.equal(r.WizCore.attentionVotes.learned(filing('qa-r2', 'ops-host', ASKS[3]), null), 'sent', 'the routed agent learns from its own votes');
  assert.equal(r.WizCore.attentionVotes.learned(filing('qa-m2', '', ASKS[3]), null), '', 'the main agent does not learn from a routed agent');
  assert.equal(r.WizCore.attentionVotes.learned(filing('qa-c2', 'box-container', ASKS[3]), null), '', 'nor does another routed agent');
  // Placement: a routed agent's filing reply stays Inbox (wanted result) even when learning says Sent.
  const needs = s => s.attention?.state === 'needs_you';
  const base = { messageCount: 2, lastAssistantAt: iso(5e6), previewAt: iso(5e6), status: 'completed' };
  for (const agent of ['ops-host', 'box-container', 'locked-restricted']) assert.equal(M.placeOf({ ...base, ...filing('qa-p', agent, ASKS[2]) }, null, { needs, smart: true, learned: () => 'sent' }), 'inbox', agent);
  assert.equal(M.placeOf({ ...base, ...filing('qa-p', '', ASKS[2]) }, null, { needs, smart: true, learned: () => 'sent' }), 'sent', 'main');
});
