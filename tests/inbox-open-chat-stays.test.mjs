// The open chat stays put (Jan and Miguel, 11 Dec 2026: "for new users the disappearing first chat each time I prompt it
// feels like something is broken ... just chatting makes it disappear for a second or two"). A chat the owner has open
// from Inbox never leaves Inbox while it is open: it keeps its row and its place, with the working spinner while the
// agent runs, instead of jumping to Sent › Working (or the top) and back. Runs the real list model in node:vm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { modelContext } from './fixtures/chats-list-model.mjs';

const M = modelContext({}).WizChatsListModel;
const J = v => JSON.parse(JSON.stringify(v));
const H = 3600e3, NOW = Date.now();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', messageCount: 2, previewRole: 'assistant', at: NOW - h * H, ...extra });
const groups = rows => ({ working: rows.filter(s => s.status === 'running'), ready: rows.filter(s => s.status !== 'running' && !s.archived && !s.deferred), deferred: [], archive: rows.filter(s => s.archived) });
const needs = () => false, unread = () => false;
const inbox = { quiet: () => false, pin: () => 0 };
// The owner opened b (second row) when its list time was 2 h back; he just sent in it, so it runs and its time is now.
const CHECK = { attention: { state: 'check' } };   // (so Smart inbox keeps a and c in Inbox too)
const ROWS = () => [row('a', 1, CHECK), row('b', 0, { status: 'running' }), row('c', 3, CHECK)];
const facts = { needs, unread, at: s => s.at };
const SENT = () => M.sentIndex([{ id: 'sent_b', thread: 'b', state: 'running', at: NOW }]);

for (const smart of [false, true]) test(`smart inbox ${smart ? 'on' : 'off'}: without the hold a running chat leaves Inbox (today's rule)`, () => {
  const g = M.activityGroups(groups(ROWS()), facts, { inbox, place: { sent: SENT(), smart } });
  assert.ok(!g.ready.some(s => s.id === 'b'), 'b is not an Inbox row while it runs');
});

for (const smart of [false, true]) test(`smart inbox ${smart ? 'on' : 'off'}: the open chat stays in Inbox, in its old place, never in Working`, () => {
  const stay = s => s.id === 'b' ? NOW - 2 * H : false;
  const g = M.activityGroups(groups(ROWS()), facts, { inbox, place: { sent: SENT(), smart }, stay });
  assert.deepEqual(J(g.ready.map(s => s.id)), ['a', 'b', 'c'], 'b keeps its row between a and c (no jump to the top)');
  assert.deepEqual(J(g.working.map(s => s.id)), [], 'and no Working row for it');
  // Without Inbox rows facts (the plain Activity list) too.
  const g2 = M.activityGroups(groups(ROWS()), facts, { place: { sent: SENT(), smart }, stay });
  assert.deepEqual(J(g2.ready.map(s => s.id)), ['a', 'b', 'c']);
});

test('once let go (another chat opened, Chats closed) it takes its normal place again', () => {
  const g = M.activityGroups(groups(ROWS()), facts, { inbox, place: { sent: SENT() }, stay: () => false });
  assert.ok(!g.ready.some(s => s.id === 'b'));
  // finished, unfrozen: newest first puts it on top
  const done = ROWS().map(s => s.id === 'b' ? { ...s, status: 'completed' } : s);
  assert.deepEqual(J(M.activityGroups(groups(done), facts, { inbox, place: { sent: SENT() } }).ready.map(s => s.id)), ['b', 'a', 'c']);
});

test('a finished reply while still open does not move it either; `true` keeps it listed by its own time', () => {
  const done = ROWS().map(s => s.id === 'b' ? { ...s, status: 'completed' } : s);
  const g = M.activityGroups(groups(done), facts, { inbox, place: { sent: SENT(), smart: true }, stay: s => s.id === 'b' ? NOW - 2 * H : false });
  assert.deepEqual(J(g.ready.map(s => s.id)), ['a', 'b', 'c']);
  const g2 = M.activityGroups(groups(ROWS()), facts, { inbox, place: { sent: SENT() }, stay: s => s.id === 'b' });
  assert.deepEqual(J(g2.ready.map(s => s.id)), ['b', 'a', 'c'], 'the Meet chat (true) stays in Inbox by its own time');
  assert.equal(M.stayAt(s => s.at, s => s.id === 'b' ? 5 : false)({ id: 'b', at: 9 }), 5);
  assert.equal(M.stayAt(s => s.at, null)({ id: 'b', at: 9 }), 9);
});

test('activityList marks the staying chat with the working spinner, in the Inbox rows', () => {
  const rows = ROWS();
  const out = M.activityList(groups(rows), { live: { cardAt: s => new Date(s.at).toISOString() }, chats: { threadActions: () => [] } }, { inbox, place: { sent: SENT() }, stay: s => s.id === 'b' ? NOW - 2 * H : false });
  const b = out.ready.find(r => r.id === 'b');
  assert.ok(b, 'b is an Inbox row'); assert.equal(b.mark, 'working');
  assert.equal(out.ready.find(r => r.id === 'a').mark, '');
});

