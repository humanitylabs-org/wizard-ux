// Auto-archive after with Smart inbox on (humanitylabs-org/wizard-ux#3395). Runs the real list model and the real Chats
// ready part (core/chats-ready.js: inboxIds, autoArchived) over one fake box holding main, host-profile, container and
// restricted agents' chats. Browser proof: tests/qa-auto-archive.cjs. Run: node --test tests/auto-archive.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { stale, simultaneous, liveDevice, tick } from './two-devices.mjs';

const M = modelContext({}).WizChatsListModel, DAY = 864e5, NOW = Date.now();
const att = state => ({ attention: { state, ask: 'x' } });
const THREADS = () => [
  { id: 'fresh', age: 0.1, ...att('done') }, { id: 'done', age: 2, ...att('done') }, { id: 'fyi', age: 2, ...att('fyi') }, { id: 'plain', age: 2 },
  { id: 'host', age: 2, agent: 'ops', ...att('done') }, { id: 'container', age: 2, agent: 'box', ...att('done') }, { id: 'restricted', age: 2, agent: 'locked', ...att('done') },
  { id: 'needs', age: 2, ...att('needs_you') }, { id: 'check', age: 2, ...att('check') }, { id: 'failed', age: 2, status: 'failed' }, { id: 'sendFailed', age: 2, ...att('done') },
  { id: 'pinned', age: 2, ...att('done') }, { id: 'unread', age: 2, ...att('done') }, { id: 'placed', age: 2, ...att('done') }, { id: 'voted', age: 2, ...att('done') }, { id: 'run', age: 2, status: 'running' },
  { id: 'archived', age: 0.1, archived: true },
].map(s => ({ status: 'completed', messageCount: 2, previewRole: 'assistant', preview: 'ok', at: NOW - s.age * DAY, ...s }));
const GONE = ['done', 'fyi', 'plain', 'host', 'container', 'restricted'];

function box({ smart = true, days = 1, list = THREADS() } = {}) {
  const live = { days };
  const LIVE = { ok: true, onChange() {}, sessionsFor: () => list, session: id => list.find(s => s.id === id) || null, ownerOf: s => s.agent || '', handled: () => false, markedUnread: s => s.id === 'unread',
    inArchive: s => s.archived || (live.days > 0 && s.status !== 'running' && s.status !== 'failed' && s.at <= NOW - live.days * DAY),
    workGroups(rows) { const g = { errors: [], working: [], ready: [], yesterday: [], pastWeek: [], deferred: [], archive: [] }; for (const s of rows) g[this.inArchive(s) ? 'archive' : s.status === 'running' ? 'working' : s.status === 'failed' ? 'errors' : 'ready'].push(s); return g; },
    sentLog: { state: () => ({ ok: true, rows: list.map(s => ({ id: 'sent_' + s.id, at: s.at, thread: s.id, text: 'What is it?', rules: ['question'], state: s.id === 'sendFailed' ? 'failed' : 'done' })) }) } };
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, queueMicrotask, addEventListener() {}, WizChatsListModel: M, WosChatPins: { has: id => id === 'pinned' } });
  ctx.window = ctx.globalThis = ctx;
  ctx.document = { addEventListener() {}, documentElement: { dataset: { tweaks: smart ? 'wizard/smart-inbox' : '' } } };
  ctx.WizCore = { attentionVotes: { placeVote: s => s.id === 'voted' ? 'inbox' : '' }, backgroundLists: { facts: () => ({ placed: s => s.id === 'placed', waits: () => false }) } };
  vm.runInContext(readFileSync(new URL('../web/core/chats-ready.js', import.meta.url), 'utf8'), ctx);
  ctx.WizCore.chatsParts.ready({ actNeeds: s => s.attention?.state === 'needs_you', actUnread: () => false, CH: {}, chanAt: s => s.at, elOf: () => null, H: {}, LIST_PLACE_KEY: 'x', LIST_PLACE_TTL: 1, listPlace: () => null, listSig: () => '', LIVE, W: {} });
  const W = ctx.WizCore, groups = () => M.activityGroups(LIVE.workGroups(list), { needs: s => s.attention?.state === 'needs_you', unread: () => false, at: s => s.at }, { place: W.inboxPlace() });
  return { live, list, W, inbox: () => [...W.inboxIds()], aged: () => list.filter(s => W.autoArchived(s)).map(s => s.id), archive: () => Array.from(groups().archive, s => s.id),
    sent: () => { const ids = W.inboxIds(), f = { session: id => LIVE.session(id), at: s => s.at, main: () => true, aged: W.autoArchived }, g = M.sentThreads(LIVE.sentLog.state().rows, ids, f); return [...g, ...M.sentRest(list, ids, new Set(g.map(x => x.thread)), f)].map(x => x.thread); } };
}
const next = () => new Promise(r => setTimeout(r));

test('1 day: finished chats older than a day are in Archived only, for every kind of agent', () => {
  const b = box();
  assert.deepEqual(b.aged().sort(), [...GONE].sort());
  for (const id of GONE) { assert.ok(!b.inbox().includes(id), 'not in Inbox: ' + id); assert.ok(!b.sent().includes(id), 'not in Sent: ' + id); assert.ok(b.archive().includes(id), 'in Archived: ' + id); }
});

test('what still waits on him, or he kept himself, stays in Inbox', () => {
  const b = box(), inbox = b.inbox();
  for (const id of ['fresh', 'needs', 'check', 'failed', 'sendFailed', 'pinned', 'unread', 'placed', 'voted']) assert.ok(inbox.includes(id), id);
  assert.ok(b.sent().includes('run'), 'a running chat stays in Sent');
});

test('Never, a longer age and a new message bring them back', async () => {
  const b = box();
  assert.ok(!b.inbox().includes('done'));
  for (const days of [0, 7]) { b.live.days = days; await next(); assert.deepEqual(b.aged(), []); assert.ok(b.inbox().includes('done')); }
  b.live.days = 1; await next(); b.list.find(s => s.id === 'done').at = NOW; assert.ok(b.inbox().includes('done'), 'new activity');
});

test('Smart inbox off: age moves nothing', () => {
  const b = box({ smart: false });
  assert.deepEqual(b.aged(), []); for (const id of GONE) assert.ok(b.inbox().includes(id), id);
  assert.deepEqual(b.archive(), ['archived']);
});

// The age is a box setting (live-work.js PREFS). Two Restores at once: tests/qa-auto-archive.cjs (two browsers, one box).
for (const patch of [true, false]) for (const [name, run] of [['stale device', stale], ['simultaneous edits', simultaneous]])
  test(`the age, ${name}, ${patch ? 'service with item operations' : 'older service'}: it and the other device's edit both survive, every device reads it`, async () => {
    const box = await run({ patch, initial: { archiveAfterDays: 7, readyOrder: 'newest' },
      first: async a => { await a.putPrefs({ archiveAfterDays: 1 }); await a.prefOps([]); }, second: async b => { await b.putPrefs({ readyOrder: 'oldest' }); await b.prefOps([]); } });
    assert.equal(box.state.archiveAfterDays, 1); assert.equal(box.state.readyOrder, 'oldest');
    const third = liveDevice(box); await tick(); await third.pullPrefs(); await tick();
    assert.equal(third.store.get('wos.chats.archiveAfter.v1'), '1');
  });
