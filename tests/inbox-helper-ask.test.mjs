// owner-correction: humanitylabs-org/wizard-ux#2320 · 2026-12-02 · "This should have appeared in my inbox because it had a response that was ready for me to act on."
// A needs-you reply whose background helper still runs is in Inbox (wizard-ux issue 2320). With Smart inbox on, an open
// needs you or check ask is Inbox even while a helper the agent started runs; its own turn running, or a done / fyi
// reply with a helper, stays in Sent › Working. Runs the real list model (placeOf, activityGroups, sessionRow) with
// the real Working rule (isListWorking). Browser proof: tests/qa-inbox-helper-ask.cjs (phone, Classic, AI apps).
import test from 'node:test';
import assert from 'node:assert/strict';
import { modelContext } from './fixtures/chats-list-model.mjs';

const M = modelContext({}).WizChatsListModel;
const ids = list => JSON.parse(JSON.stringify((list || []).map(s => s.id))).sort(); // across the vm realm
const NOW = Date.now(), MIN = 60e3, at = s => s.at;
const ASK = { state: 'needs_you', ask: 'Five catch-up items need a yes or no. Tap one button each.' };
const CHECK = { state: 'check', ask: 'Say if the new colours feel right.' };
const row = (id, extra) => ({ id, title: id, status: 'completed', at: NOW - MIN, messageCount: 2, previewRole: 'assistant', preview: 'Reply', ...extra });
// The shell's needs(s) (core/chats-daily.js actNeeds): an open needs you.
const needs = s => s?.attention?.state === 'needs_you';
const unread = () => false;
const sent = id => [{ id: 'sent_' + id, thread: id, at: NOW - 2 * MIN, state: 'needs_you', route: 'thread', text: 'Catch me up', rules: [] }];
const working = s => M.isListWorking(s);
const smart = { needs, working, smart: true };
// The shell's groups (live-work.js groupWork): Working is isListWorking, the rest Ready.
const groupsOf = rows => ({ working: rows.filter(working), ready: rows.filter(s => !working(s)), errors: [], yesterday: [], pastWeek: [], deferred: [], archive: [] });
const placeFor = rows => { const by = new Map(rows.map(s => [s.id, sent(s.id)])); return { sent: by, smart: true }; };
const inboxFacts = { quiet: () => false, pin: () => 0, top: () => false };
const where = (g, id) => g.ready.some(s => s.id === id) ? 'inbox' : g.working.some(s => s.id === id) ? 'inbox-working' : 'sent';

const helperAsk = row('ask', { background: 'helper', attention: ASK });
const helperCheck = row('check', { background: 'helper', attention: CHECK });
const helperRunning = row('helper-run', { helperStatus: { phase: 'running', pending: 2 }, attention: ASK });
const ownRun = row('own', { status: 'running', attention: ASK });
const ownQueued = row('queued', { status: 'queued', background: 'helper', attention: ASK });
const liveRunId = row('live-run', { runId: 'r1', lastRunStatus: 'running', background: 'helper', attention: ASK });
const helperFyi = row('fyi', { background: 'helper', attention: { state: 'fyi', ask: 'Export started.' } });
const helperDone = row('done', { background: 'helper', attention: { state: 'done', ask: 'Done.' } });

test('placeOf (Smart inbox on): a background helper running + an open needs you or check ask → Inbox', () => {
  for (const s of [helperAsk, helperRunning]) {
    assert.equal(M.isListWorking(s), true, `${s.id}: the helper keeps it Working`);
    assert.equal(M.placeOf(s, sent(s.id), smart), 'inbox', `${s.id}: needs you while the helper runs → Inbox`);
  }
  assert.equal(M.placeOf(helperCheck, sent('check'), smart), 'inbox', 'check ask while the helper runs → Inbox');
});

test('placeOf (Smart inbox on): its own turn running stays in Sent › Working, whatever the earlier ask', () => {
  for (const s of [ownRun, ownQueued, liveRunId]) assert.equal(M.placeOf(s, sent(s.id), smart), 'sent', `${s.id}: own turn live → Sent`);
  for (const status of ['submitting', 'stopping']) assert.equal(M.placeOf({ ...ownRun, status }, sent('own'), smart), 'sent', status);
});

test('placeOf (Smart inbox on): a done / fyi reply with a helper running stays in Sent › Working', () => {
  assert.equal(M.placeOf(helperFyi, sent('fyi'), smart), 'sent');
  assert.equal(M.placeOf(helperDone, sent('done'), smart), 'sent');
});

test('he answers the ask while the helper runs → back to Sent › Working', () => {
  // A tap or a message starts the thread's own run; the box clears the ask once he answered.
  assert.equal(M.placeOf({ ...helperAsk, status: 'running' }, sent('ask'), smart), 'sent', 'his reply runs');
  assert.equal(M.placeOf({ ...helperAsk, attention: null }, sent('ask'), smart), 'sent', 'ask cleared, helper still running');
  // His vote on the reply still wins (issue 2182).
  assert.equal(M.placeOf(helperAsk, sent('ask'), { ...smart, vote: () => 'sent' }), 'sent', 'voted to Sent');
});

test('activityGroups: the ask is in Inbox itself (counted), never in a Working fold, and only once', () => {
  const rows = [helperAsk, helperCheck, ownRun, helperFyi];
  const g = M.activityGroups(groupsOf(rows), { needs, unread, at }, { inbox: inboxFacts, place: placeFor(rows) });
  assert.equal(where(g, 'ask'), 'inbox');
  assert.equal(where(g, 'check'), 'inbox');
  assert.equal(where(g, 'own'), 'sent');
  assert.equal(where(g, 'fyi'), 'sent');
  assert.deepEqual(ids(g.working), [], 'no Inbox › Working fold for an ask');
  assert.deepEqual(ids(g.counted || g.ready), ['ask', 'check'], 'the Inbox count and the badge count both asks');
  // Sent leaves out what Inbox shows (one place only, issue 1829).
  const inboxIds = new Set(g.ready.map(s => s.id));
  const groups = M.sentThreads(rows.flatMap(s => sent(s.id)), inboxIds, { session: id => rows.find(s => s.id === id), working });
  assert.deepEqual(ids(groups.filter(x => x.working).map(x => ({ id: x.thread }))), ['fyi', 'own'], 'Sent › Working does not double-list the asks');
  // The same without Inbox rows facts (older layouts): still Inbox.
  const g2 = M.activityGroups(groupsOf(rows), { needs, unread, at }, { place: placeFor(rows) });
  assert.deepEqual(ids(g2.ready), ['ask', 'check']);
});

test('the Inbox row keeps its ask and its background mark', () => {
  const facts = { live: { cardAt: s => new Date(s.at).toISOString() }, chats: { threadActions: () => [] } };
  const r = M.sessionRow(helperAsk, 'ready', facts);
  assert.deepEqual(JSON.parse(JSON.stringify(r.workingAsk)), ASK, 'its ask text');
  assert.equal(r.background, 'helper', 'still busy');
  assert.equal(r.needs, true);
  assert.equal(M.sessionRow(row('plain', { attention: ASK }), 'ready', facts).workingAsk, undefined, 'a plain Ready ask row is unchanged');
  // A check stays green in Inbox (issue 2316): no amber ask line on its Ready row; its Working row keeps it as before.
  assert.equal(M.sessionRow(helperCheck, 'ready', facts).workingAsk, undefined, 'check in Inbox: no amber ask line');
  assert.equal(M.sessionRow(helperCheck, 'ready', facts).needs, false);
  assert.deepEqual(JSON.parse(JSON.stringify(M.sessionRow(helperCheck, 'working', facts).workingAsk)), CHECK, 'a Working check row unchanged');
});

// Agent chat parity (AGENTS.md): the rule reads only the row's own status, helper and attention, so a routed agent's
// thread (host-profile, container, restricted) is placed exactly like a main one.
test('main and routed threads (host-profile, container, restricted) follow the same rule', () => {
  for (const kind of ['main', 'host-profile', 'container', 'restricted']) {
    const agent = kind === 'main' ? '' : `qa-${kind}`, r = s => ({ ...s, id: `${s.id}-${kind}`, agent, runtimeKind: kind });
    const rows = [r(helperAsk), r(helperCheck), r(ownRun), r(helperFyi)];
    const g = M.activityGroups(groupsOf(rows), { needs, unread, at }, { inbox: inboxFacts, place: placeFor(rows) });
    assert.deepEqual(ids(g.ready), [`ask-${kind}`, `check-${kind}`], `${kind}: the asks are in Inbox`);
    assert.deepEqual(ids(g.working), [], `${kind}: no Working fold`);
    assert.equal(M.placeOf(r(ownRun), sent('own'), smart), 'sent', `${kind}: own turn running → Sent`);
    assert.equal(M.placeOf(r(helperFyi), sent('fyi'), smart), 'sent', `${kind}: fyi with a helper → Sent`);
    assert.equal(M.placeOf({ ...r(helperAsk), status: 'running' }, sent('ask'), smart), 'sent', `${kind}: answered → Sent`);
    assert.equal(M.placeOf(r(helperAsk), sent('ask'), { needs, working }), 'inbox', `${kind}: Smart inbox off unchanged`);
  }
});

test('Smart inbox off: nothing changes (a helper-running thread stays in Inbox › Working)', () => {
  const rows = [helperAsk, ownRun, helperFyi];
  assert.equal(M.placeOf(helperAsk, sent('ask'), { needs, working }), 'inbox');
  const g = M.activityGroups(groupsOf(rows), { needs, unread, at }, { inbox: inboxFacts, place: { sent: new Map() } });
  assert.deepEqual(ids(g.working), ['ask', 'fyi', 'own'], 'off: all three under Inbox › Working as before');
  assert.deepEqual(ids(g.ready), []);
});
