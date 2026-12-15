// Answers to the owner's own questions reach Inbox (humanitylabs-org/wizard-agent-service#962, switch
// wizard/answers-in-inbox, off by default; only with Smart inbox on). The agent marks the answer to a question he asked
// ("answer": true on a done / fyi status line, attention.answer on the row), so it is Inbox however his words were
// routed (a voice capture sent to the background) or worded (no question mark), and whatever his votes on other threads
// taught; his own vote on that thread still wins, and progress notes (no mark) stay in Sent. Switch off: unchanged.
// Runs the real list model (WizChatsListModel.placeOf) and the real row normaliser (web/live-seen.js) for main and
// routed agents' rows. Synthetic threads only.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const iso = ms => new Date(ms).toISOString();
const M = modelContext({}).WizChatsListModel;
const needs = s => s.attention?.state === 'needs_you';
const reply = (o = {}) => ({ id: 'q1', previewRole: 'assistant', preview: 'The bill exempts hosted inference.', messageCount: 2, lastAssistantAt: iso(5e6), previewAt: iso(5e6), status: 'completed', ...o });
const P = (s, rows = null, facts = {}) => M.placeOf(s, rows, { needs, smart: true, ...facts });
const answer = { state: 'fyi', ask: 'Synthetic bill would likely only need account checks. Read the answer', answer: true };
// His voice research question, routed to the background with no question mark (the case that went to Sent).
const dump = [{ at: 1e6, state: 'done', route: 'dump', source: 'orb', text: 'research whether the synthetic bill affects us', rules: [] }];

test('the switch is its own tweak id and is read from the tweak list', () => {
  assert.equal(M.ANSWERS_INBOX, 'wizard/answers-in-inbox');
  assert.equal(M.answersInboxOn('wizard/smart-inbox wizard/answers-in-inbox'), true);
  assert.equal(M.answersInboxOn('wizard/smart-inbox'), false);
});

test('a marked answer to his voice question is Inbox with the switch on; off, the same row keeps today\'s place (Sent)', () => {
  const s = reply({ attention: answer });
  assert.equal(P(s, dump), 'sent', 'switch off: unchanged');
  assert.equal(P(s, dump, { answers: true }), 'inbox', 'switch on');
  assert.equal(P(reply({ attention: { ...answer, state: 'done' } }), dump, { answers: true }), 'inbox', 'a done answer too');
  // Votes on other threads of the same kind do not move it out; his own vote on this thread does.
  assert.equal(P(s, dump, { answers: true, learned: () => 'sent' }), 'inbox', 'learned votes never hide the answer');
  assert.equal(P(s, dump, { answers: true, kept: () => 'sent' }), 'sent', 'his own Didn\'t need me on this thread wins');
  assert.equal(P(s, dump, { answers: true, vote: () => 'sent' }), 'sent');
});

test('progress notes, silent replies and a running thread are not answers', () => {
  assert.equal(P(reply({ attention: { state: 'fyi', ask: 'Still researching, a few minutes left.' } }), dump, { answers: true }), 'sent', 'no mark: Sent');
  assert.equal(P(reply({ preview: '[SILENT]', attention: answer }), dump, { answers: true }), 'sent', 'a silent reply');
  assert.equal(P(reply({ attention: answer }), dump, { answers: true, working: () => true }), 'sent', 'still working: Sent › Working');
  assert.equal(P(reply({ attention: answer }), dump, { answers: false, smart: false }), 'inbox', 'Smart inbox off: everything is Inbox as before');
});

test('the box\'s list rows keep the mark through normalisation (main and routed agents), only on done / fyi', () => {
  const ctx = { console, Date, Map, Set, URL, JSON, structuredClone, document: { documentElement: { dataset: {} }, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {};
  modelContext(ctx);
  vm.runInContext(read('web/live-seen.js'), ctx);
  const norm = ctx.WizCore.liveParts.seen({}).normalize;
  const base = { id: 'q1', title: 'Synthetic bill', status: 'completed', message_count: 2, last_assistant_at: iso(5e6), latest_message: { role: 'assistant', content: 'The bill exempts hosted inference.', timestamp: 5e3 } };
  for (const agent of [undefined, 'host-profile', 'container', 'restricted']) {
    const row = norm({ ...base, ...(agent ? { agent } : {}), wizard_attention: answer });
    assert.equal(row.attention.answer, true, `${agent || 'main'}: the mark is kept`);
    assert.equal(P(row, dump, { answers: true }), 'inbox', `${agent || 'main'}: Inbox`);
  }
  assert.equal(norm({ ...base, wizard_attention: { ...answer, state: 'needs_you' } }).attention.answer, undefined, 'never on a blocker');
  assert.equal(norm({ ...base, wizard_attention: { ...answer, answer: 'yes' } }).attention.answer, undefined, 'only true counts');
  // Compact list rows (listVersion 1) carry the Service's own attention (session-list-view attentionOf keeps the mark).
  const compact = norm({ listVersion: 1, id: 'q2', title: 'Synthetic bill', status: 'completed', messageCount: 2, previewRole: 'assistant', preview: 'The bill exempts hosted inference.', lastAssistantAt: iso(5e6), previewAt: iso(5e6), attention: answer });
  assert.equal(compact.attention.answer, true);
});
