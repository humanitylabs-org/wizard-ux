// The open chat stays put (Jan and Miguel, 11 Dec 2026: "for new users the disappearing first chat each time I prompt it
// feels like something is broken ... just chatting makes it disappear for a second or two"). A chat the owner has open
// from Inbox never leaves Inbox while it is open: it keeps its row and its place, with the working spinner while the
// agent runs, instead of jumping to Sent › Working (or the top) and back. Runs the real list model in node:vm.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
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


// The real shell hold (core/chats-ready.js chatStayOpen / chatStay) over a fake box: main and a routed agent share the
// thread id 'b' (live.js sessionFor); only main's row is held, and closing the Chats window (or a hosted layer) lets go.
function shellBox(tweaks = '') {
  const ctx = { console, Date, Map, Set, structuredClone, document: { documentElement: { dataset: { tweaks, shell: 'desktop' } }, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {}; ctx.WizCore = { chatsParts: {} };
  modelContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-ready.js', import.meta.url), 'utf8'), ctx);
  const main = ROWS(), routed = { ...row('b', 0, { status: 'running' }), agent: 'scout' };
  const LIVE = { ok: true, sessionsFor: () => main, session: id => main.find(t => t.id === id) || null, ownerOf: x => (x && x.agent) || '',
    cardAt: t => new Date(t.at).toISOString(), workGroups: rows => groups(rows || main), quietReply: () => false, onChange() {},
    sentLog: { state: () => ({ ok: true, rows: [{ id: 'sent_b', thread: 'b', state: 'running', at: NOW }] }), fresh() {}, read: async () => ({}) } };
  const W = { win1: { id: 'win1' } };
  ctx.WizCore.chatsParts.ready({ actNeeds: needs, actUnread: unread, CH: {}, chanAt: x => x.at, elOf: () => null, H: { root: () => ({ querySelectorAll: () => [] }) }, LIST_PLACE_KEY: 'k', LIST_PLACE_TTL: 1, listPlace: () => null, listSig: () => '', LIVE, W });
  return { C: ctx.WizCore, main, routed, W, ctx };
}

test('shell: opening the main chat holds main\'s row only, never the routed agent\'s chat with the same id', () => {
  const { C, main, routed } = shellBox();
  // b opened from Inbox before it ran: its list time then
  main[1].status = 'completed'; main[1].at = NOW - 2 * H; C.chatStayOpen('win1', 'b', '');
  main[1].status = 'running'; main[1].at = NOW;
  assert.equal(C.chatStay(main[1]), NOW - 2 * H, 'main b holds its old place');
  assert.equal(C.chatStay(routed), false, 'the routed agent\'s b is not held');
});

test('shell: a routed agent\'s chat opened in its window holds nothing', () => {
  const { C, main, routed } = shellBox();
  main[1].status = 'completed'; C.chatStayOpen('win1', 'b', 'scout');
  assert.equal(C.chatStay(main[1]), false); assert.equal(C.chatStay(routed), false);
});

test('shell: another chat, New chat, a closed window or a closed hosted layer lets go', () => {
  for (const close of [C => C.chatStayOpen('win1', 'a', ''), C => C.chatStayOpen('win1', '__new__', ''), (C, W) => { delete W.win1; }, C => C.chatStayOpen('win1', null)]) {
    const { C, main, W } = shellBox();
    main[1].status = 'completed'; C.chatStayOpen('win1', 'b', '');
    assert.ok(C.chatStay(main[1]));
    close(C, W);
    assert.equal(C.chatStay(main[1]), false);
  }
});

test('shell: a woken snooze (he wrote after snoozing) stays held; a live snooze does not', () => {
  const { C, main } = shellBox();
  main[1].status = 'completed'; C.chatStayOpen('win1', 'b', '');
  Object.assign(main[1], { deferred: true, deferredAt: new Date(NOW - 3 * H).toISOString(), lastUserAt: new Date(NOW).toISOString() });
  assert.ok(C.chatStay(main[1]), 'his reply woke it: still held');
  main[1].lastUserAt = new Date(NOW - 4 * H).toISOString();
  assert.equal(C.chatStay(main[1]), false, 'snoozed: lets go');
});

test('activityList: the held row carries its place (stayAt), so a later activitySort (AI apps sidebar) keeps it', () => {
  const live = { cardAt: s => new Date(s.at).toISOString(), isNew: () => false };
  const chats = { threadActions: () => [], inboxStay: () => s => s.id === 'b' ? NOW - 2 * H : false, inboxPlace: () => ({ sent: SENT(), smart: false }), inboxRows: () => inbox };
  const l = M.activityList(groups(ROWS()), { live, chats });
  const b = l.ready.find(r => r.id === 'b');
  assert.equal(b.stayAt, NOW - 2 * H); assert.equal(b.mark, 'working');
  assert.deepEqual(J(M.activitySort(l.ready, 'newest').map(r => r.id)), ['a', 'b', 'c'], 'no jump to the top in a re-sort');
});

// Smart inbox on (humanitylabs-org/wizard-ux#2818, regression from #2803): a thread he replies to from Inbox leaves Inbox
// at once for Sent › Working (James's rule, issues 1990 / 2123). The open chat is not held; the onboarding Meet chat is.
test('shell, Smart inbox on: the open chat is not held, so the running reply leaves Inbox and its ids (Sent lists it)', () => {
  const { C, main } = shellBox('wizard/smart-inbox');
  // b is in Inbox when he opens it (a check, like a and c), then he replies and it runs
  Object.assign(main[1], CHECK, { status: 'completed', at: NOW - 2 * H }); assert.ok(C.inboxIds().has('b'), 'b was in Inbox'); C.chatStayOpen('win1', 'b', '');
  main[1].status = 'running'; main[1].at = NOW;
  assert.equal(C.chatStay(main[1]), false, 'no hold with Smart inbox on');
  const g = M.activityGroups(groups(main), facts, { inbox, place: { sent: SENT(), smart: true }, stay: C.chatStay });
  assert.ok(!g.ready.some(s => s.id === 'b'), 'b is not an Inbox row while it runs');
  assert.ok(!C.inboxIds().has('b'), 'nor in the Inbox ids Sent and the count read');
  assert.ok(C.inboxIds().has('a') && C.inboxIds().has('c'), 'the others stay');
});

test('shell, Smart inbox on: main versus a routed agent sharing the id: neither is held, opened from either window', () => {
  for (const agent of ['', 'scout']) {
    const { C, main, routed } = shellBox('wizard/smart-inbox');
    Object.assign(main[1], CHECK, { status: 'completed', at: NOW - 2 * H }); C.chatStayOpen('win1', 'b', agent);
    main[1].status = 'running'; main[1].at = NOW;
    assert.equal(C.chatStay(main[1]), false, `main b not held (opened from ${agent || 'main'})`);
    assert.equal(C.chatStay(routed), false, `routed b not held (opened from ${agent || 'main'})`);
    assert.ok(!C.inboxIds().has('b'), 'main b left Inbox while it runs');
  }
});

test('shell, Smart inbox on: the onboarding Meet chat keeps its hold', () => {
  const { C, main, ctx } = shellBox('wizard/smart-inbox');
  ctx.WosChatOnboarding = { listsChat: id => id === 'b' };
  assert.equal(C.chatStay(main[1]), true);
});

test('shell, Smart inbox off: the #2803 hold is unchanged', () => {
  const { C, main } = shellBox('');
  main[1].status = 'completed'; main[1].at = NOW - 2 * H; C.chatStayOpen('win1', 'b', '');
  main[1].status = 'running'; main[1].at = NOW;
  assert.equal(C.chatStay(main[1]), NOW - 2 * H);
  assert.ok(C.inboxIds().has('b'));
});
