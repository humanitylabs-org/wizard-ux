// A hidden [SILENT] turn never brings a thread back into Inbox (wizard-ux issue 2203, inside Smart inbox's rule,
// switch wizard/smart-inbox). The Agent Service leaves [SILENT] replies and machine wakes out of the preview, but
// lastAssistantAt moves with them; "a delivery fired" is measured from the newest reply he can read.
// Run: node --test tests/smart-inbox-silent-turn.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { modelContext } from './fixtures/chats-list-model.mjs';

const M = modelContext({}).WizChatsListModel;
const MIN = 60e3, SEND = Date.UTC(2026, 10, 30, 17, 39);
const iso = t => new Date(t).toISOString();
const needs = s => ['needs_you'].includes(s.attention?.state);
const facts = (o = {}) => ({ needs, working: s => s.status === 'running', smart: true, pinned: s => s.id.startsWith('wizard_'), ...o });
// Today's Daily: James answered at 17:39 (an acknowledgement, so the answer to it is not Inbox: issue 1977), the
// readable answer came at 17:40 and the Daily left Inbox.
const daily = (o = {}) => ({ id: 'wizard_1795993204041_91dcb5450388', title: 'Daily · Mon 30 Nov', status: 'completed', messageCount: 12,
  previewRole: 'assistant', preview: 'Moved all three to Thursday.', previewAt: iso(SEND + MIN), lastAssistantAt: iso(SEND + MIN),
  attention: { state: 'done', ask: 'Moved all three to Thursday.' }, ...o });
const sent = (o = {}) => [{ id: 'sent_' + 'b'.repeat(24), thread: 'wizard_1795993204041_91dcb5450388', at: SEND, text: 'Perfect, thanks 👍', rules: [], route: 'thread', state: 'done', ...o }];
const P = (s, rows = sent(), f) => M.placeOf(s, rows, facts(f));

// owner-correction: humanitylabs-org/wizard-ux#2203 · 2026-11-30 · "it should only come back into my inbox once there is something that needs me to handle"
test('James: a [SILENT] helper turn 47 minutes later leaves the answered Daily in Sent', () => {
  assert.equal(P(daily()), 'sent', 'answered, nothing new: Sent');
  assert.equal(P(daily({ lastAssistantAt: iso(SEND + 47 * MIN) })), 'sent', 'a hidden [SILENT] reply at 18:26, preview still 17:40: Sent, not Inbox');
  assert.equal(P(daily({ lastAssistantAt: iso(SEND + 47 * MIN), previewRole: 'user', preview: 'Perfect, thanks 👍', previewAt: iso(SEND) })), 'sent', 'newest visible message is his own: nothing new for him');
});

test('a new readable post still brings the Daily back', () => {
  const later = { lastAssistantAt: iso(SEND + 47 * MIN), previewAt: iso(SEND + 47 * MIN), preview: 'Your 3pm moved to 4pm.', attention: { state: 'fyi', ask: 'Your 3pm moved to 4pm.' } };
  assert.equal(P(daily(later)), 'inbox', 'a readable delivery 47 minutes after his send');
  assert.equal(P(daily({ lastAssistantAt: iso(SEND + 47 * MIN), attention: { state: 'needs_you', ask: 'Which room?' } })), 'inbox', 'needs you');
  assert.equal(P(daily({ status: 'failed' })), 'inbox', 'failed');
  // An app or scheduled report appended as the latest message without moving lastAssistantAt still counts.
  assert.equal(P(daily({ previewAt: iso(SEND + 3 * 60 * MIN), lastAssistantAt: iso(SEND + MIN) })), 'inbox', 'report appended later');
  // A row with no preview time (older box, past the preview limit) keeps reading lastAssistantAt.
  assert.equal(P(daily({ previewAt: undefined, lastAssistantAt: iso(SEND + 47 * MIN) })), 'inbox', 'no preview time: lastAssistantAt');
});

test('a reminder only fires on a reply he can read', () => {
  const rows = sent({ text: 'remind me to call mum at 6', route: 'reminder' });
  const s = { id: 'chat_mum', status: 'completed', messageCount: 4, previewRole: 'assistant', preview: 'Reminder set for 6.', previewAt: iso(SEND + MIN), attention: { state: 'done', ask: 'Reminder set for 6.' } };
  assert.equal(P({ ...s, lastAssistantAt: iso(SEND + 3 * 60 * MIN) }, rows), 'sent', 'a [SILENT] wake later is not the reminder firing');
  assert.equal(P({ ...s, lastAssistantAt: iso(SEND + 3 * 60 * MIN), previewAt: iso(SEND + 3 * 60 * MIN), preview: 'Time to call mum.' }, rows), 'inbox', 'the reminder fired');
});

test('switch off: nothing changes (everything is Inbox)', () => {
  assert.equal(M.placeOf(daily({ lastAssistantAt: iso(SEND + 47 * MIN) }), sent(), { needs, working: () => false }), 'inbox');
});
