import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fixture } from './fixtures/tweaks.mjs';
import { modelContext } from './fixtures/chats-list-model.mjs';
const boom = readFileSync(new URL('../web/core/scheduled-reminders.js', import.meta.url), 'utf8');
function someday({ archived = false, restoreOK = true, deferOK = true } = {}) {
  const calls = [], events = [], s = { id: 's', archived };
  const L = { session: () => s, restore: async () => { calls.push('restore'); return restoreOK; }, defer: async () => { calls.push('defer'); return deferOK; } };
  const c = vm.createContext({ chosen: () => {}, live: () => L, close: () => calls.push('close'), window: { dispatchEvent: e => events.push(e) }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o.detail; } } });
  vm.runInContext(boom.slice(boom.indexOf('  async function someday('), boom.indexOf('  // A timed Snooze also takes')), c);
  return { run: opts => c.someday({ sessionId: 's', ...opts }), calls, events };
}

test('stock Someday (picker) never restores an archived thread', async () => {
  const f = someday({ archived: true }); await f.run(); assert.deepEqual(f.calls, ['defer', 'close']); assert.equal(f.events[0].type, 'wos:snooze-someday');
});
test('one-tap Snooze (restore) restores an archived thread before deferring; success only after persistence', async () => {
  const f = someday({ archived: true }); await f.run({ restore: true }); assert.deepEqual(f.calls, ['restore', 'defer', 'close']); assert.equal(f.events.length, 1);
  const awake = someday(); await awake.run({ restore: true }); assert.deepEqual(awake.calls, ['defer', 'close']);
  const blocked = someday({ archived: true, restoreOK: false }); await assert.rejects(blocked.run({ restore: true }), /kept where it was/); assert.deepEqual(blocked.calls, ['restore']); assert.equal(blocked.events.length, 0);
  const partial = someday({ archived: true, deferOK: false }); await assert.rejects(partial.run({ restore: true }), /restored to Ready/); assert.equal(partial.events.length, 0);
  const fail = someday({ deferOK: false }); await assert.rejects(fail.run({ restore: true }), /kept where it was/); assert.equal(fail.events.length, 0);
});

test('nav.snoozeOrder: last for everyone (no switch); a package may still ask, trusted nav only, last only, and it changes nothing', async () => {
  const man = id => ({ id, name: 'x', version: '1.0.0', author: 'miguel', apiVersion: 1, capabilities: ['nav'], description: 'x' });
  const f = fixture({ manifests: { 'miguel/snooze-probe': man('miguel/snooze-probe') } }); let api;
  assert.equal(f.host.snoozeOrder, 'last', 'stock: Snooze waits at the bottom of the list');
  f.host._test.setImporter(async () => ({ default: a => { api = a; return () => {}; } }));
  await f.host.loadTweaks(['miguel/snooze-probe'], f.slots);
  assert.throws(() => api.nav.snoozeOrder('last'), /Trusted navigation/);
  await f.host.loadTweaks(['miguel/snooze-probe'], f.slots, { teamAuthors: ['miguel'] });
  assert.throws(() => api.nav.snoozeOrder('first'), /Unknown order/);
  api.nav.snoozeOrder('last'); assert.equal(f.host.snoozeOrder, 'last');
  const stale = api; await f.clear(); assert.equal(f.host.snoozeOrder, 'last', 'still last after teardown');
  assert.throws(() => stale.nav.snoozeOrder('last'), /Trusted navigation/);
  assert.equal(f.host.action('snooze', { sessionId: 's1' }), false, 'nothing intercepts Snooze');
});
test('one-tap Snooze for everyone: Snooze in an open chat (threadAct) defers in one tap, restoring an archived thread, no picker', async () => {
  const src = readFileSync(new URL('../web/core/chats-rowacts.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('  async function threadAct(wid, sid, a) {'), src.indexOf('  /* Archive asks first'));
  const seen = [], opened = [], toasts = [];
  const run = (host, B) => {
    const ctx = vm.createContext({ owner: w => w, rowOf: (_, id) => ({ id, title: 'T' }), notifAct() {}, markDone() {}, ACT: { snooze: 1, done: 1 }, W: { w1: { thread: 's1' } }, vib() {},
      BOOM: () => B, toast: (...x) => toasts.push(x), window: { WosSkinHost: host }, Promise });
    vm.runInContext(`${body}; this.threadAct = threadAct;`, ctx); return ctx.threadAct;
  };
  const B = { someday: async opts => { seen.push(opts); }, open: (...x) => opened.push(x), nextFor: () => null };
  await run({ action: () => false }, B)('w1', 's1', 'snooze'); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(JSON.stringify(seen)), [{ sessionId: 's1', restore: true }], 'the routed Defer, archived threads restored first');
  assert.equal(opened.length, 0, 'no picker');
  await run(undefined, B)('w1', 's2', 'snooze'); await new Promise(r => setTimeout(r, 0));
  assert.equal(seen.length, 2, 'no skin host: the same one tap');
  const failing = { someday: async () => { throw new Error('Couldn’t snooze · thread restored to Ready'); }, open: (...x) => opened.push(x) };
  await run({ action: () => false }, failing)('w1', 's3', 'snooze'); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(toasts.at(-1), ['!', 'Couldn’t snooze · thread restored to Ready', 3200], 'a failed defer says so');
  const intercepted = []; await run({ action: (n, c) => { intercepted.push([n, c.sessionId]); return true; } }, B)('w1', 's4', 'snooze');
  assert.deepEqual(intercepted, [['snooze', 's4']], 'a package that intercepts Snooze still gets it'); assert.equal(seen.length, 2);
  assert.equal(opened.length, 0);
});
test('one-tap Snooze: a snoozed chat stays at the bottom of the list it lives in, uncounted, with no Snoozed group', () => {
  const ctx = {}; modelContext(ctx); const L = ctx.WizChatsListModel, ids = l => Array.from(l, x => x.id);
  const s = (id, at, extra = {}) => ({ id, title: id, status: 'completed', updatedAt: new Date(at).toISOString(), ...extra });
  const groups = { working: [], ready: [s('a', 3000), s('z', 9000, { deferred: true, deferredAt: new Date(9000).toISOString() }), s('b', 2000)], archive: [] };
  const facts = { needs: () => false, unread: () => true, at: x => Date.parse(x.updatedAt) };
  const last = L.activityGroups(groups, facts, { order: 'newest', snoozeLast: true });
  assert.deepEqual(ids(last.ready), ['a', 'b', 'z'], 'the newest chat, snoozed, waits at the bottom');
  assert.deepEqual(ids(last.counted), ['a', 'b'], 'never counted'); assert.deepEqual(ids(last.asleep), ['z']); assert.equal(last.snoozed.length, 0, 'no Snoozed group');
  const inbox = L.activityGroups(groups, facts, { order: 'newest', snoozeLast: true, inbox: { quiet: () => false, pin: () => 0 } });
  assert.deepEqual(ids(inbox.ready).at(-1), 'z', 'the Inbox too');
  const fold = L.activityGroups(groups, facts, { order: 'newest', snoozeLast: false });
  assert.deepEqual(ids(fold.snoozed), ['z'], 'a page without the skin host keeps the Snoozed group');
});
