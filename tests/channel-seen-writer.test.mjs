// wizard-ux issue 1266 review: the real LIVE.markSeen writer (web/live.js) and LIVE.threadRows, not only their helpers.
// A Channels feed can mark a row read from a list read older than the record this device already has: that must
// never turn an already-read newer revision unread again, also when the PUT to the box fails. A thread longer than
// threadRows' page ceiling comes back marked truncated rather than silently cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withLiveParts } from './fixtures/live-parts.mjs'; // live.js parts moved out verbatim (issue 1665)
const live = withLiveParts(readFileSync(new URL('../web/live.js', import.meta.url), 'utf8'));
const cut = (a, b) => { const i = live.indexOf(a); assert.ok(i >= 0, a); const j = live.indexOf(b, i); assert.ok(j > i, b); return live.slice(i, j); };
const seenBlock = cut('  /* ---- thread-seen', '  /* ---- network');
const markSeen = cut('    markSeen(ids) {', '    async markUnread(ids) {');
const threadRows = cut('    async threadRows(id, agent = \'\') {', '    // When this row was last read');
const rowsMax = live.match(/const THREAD_ROWS_MAX = (\d+);/) || [0, '50000'];

function harness({ put = async s => s } = {}) {
  const store = new Map(), puts = [], reqs = [], timers = [], listeners = {}, putOpts = [];
  const ctx = {
    // Saves after the first wait out a gap (wizard-os issue 1806): timers run when a test calls runTimers().
    setTimeout: f => { timers.push(f); return timers.length; }, clearTimeout: () => {},
    addEventListener: (t, f) => (listeners[t] ||= []).push(f),
    otherAgent: id => !!id && id !== 'hermes', MAX: 500, READY_OR_ATTENTION: new Set(['completed', 'failed', 'interrupted', 'waiting_for_approval', 'unknown']),
    SEEN_BASE: 'wos.seen', SEEN_KEY: 'wos.seen:t', THREAD_ROWS_MAX: Number(rowsMax[1]),
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    putSeen: (s, o) => { puts.push(JSON.parse(JSON.stringify(s))); putOpts.push(o || {}); return put(s); },
    pages: null,
    req: async path => { reqs.push(path); const off = Number(/offset=(\d+)/.exec(path)[1]); const page = ctx.pages(off); return { json: async () => ({ data: page, pagination: { returned: page.length } }) }; },
    encodeURIComponent, Date, Math, JSON, Object, Array, Number, Promise, Error,
  };
  vm.createContext(ctx);
  vm.runInContext(seenBlock + `;this.L={ seen: null, emits: 0, rows: {}, emit() { this.emits++; }, session(id) { return this.rows[id] || null; },\n${markSeen}\n${threadRows}\n};this.api={recordFor,hasNew,seenKeyOf,readLocal,resendSeen,merge};`, ctx);
  const runTimers = async () => { while (timers.length) { timers.shift()(); await settle(); } };
  const fire = t => { for (const f of listeners[t] || []) f({ type: t }); };
  return { ...ctx.api, L: ctx.L, ctx, store, puts, putOpts, reqs, timers, runTimers, fire };
}
const T = Date.UTC(2026, 10, 11, 4);
const row = (n, extra = {}) => ({ id: 'jonathan', runtime: 'direct', status: 'completed', messageCount: n, updatedAt: new Date(T + n * 1000).toISOString(), lastAssistantAt: new Date(T + n * 1000).toISOString(), preview: 'reply ' + n, ...extra });
const settle = () => new Promise(r => setImmediate(r));

test('marking a stale row (revision 4) read keeps revision 6 read: the newer known revision is not regressed', async () => {
  const h = harness(), r6 = row(6), r4 = row(4);
  h.L.markSeen([r6]); await settle();
  assert.equal(h.hasNew(r6, h.L.seen), false, 'revision 6 read');
  h.L.markSeen([r4]); await settle();
  assert.equal(h.hasNew(r6, h.L.seen), false, 'still read after the stale mark');
  assert.equal(h.hasNew(r6, h.readLocal()), false, 'and in what this device keeps (a reload)');
  assert.equal(h.hasNew(row(7), h.L.seen), true, 'a reply newer than both stays unread');
  const rec = h.L.seen.threads[h.seenKeyOf(r6)];
  assert.equal(rec.messageCount, 6); assert.equal(rec.assistantActivityAt, r6.lastAssistantAt);
  assert.equal(h.puts.at(-1).threads[h.seenKeyOf(r6)].messageCount, 6, 'the box is sent the newer revision too');
});

test('a rejected PUT leaves no regressed record on this device', async () => {
  const h = harness({ put: async () => { throw new Error('offline'); } }), r6 = row(6), r4 = row(4);
  h.L.markSeen([r6]); await settle();
  h.L.markSeen([r4]); await settle(); await h.runTimers();
  assert.equal(h.puts.length, 2);
  assert.equal(h.hasNew(r6, h.readLocal()), false, 'persisted state keeps revision 6 read');
  assert.equal(h.hasNew(r6, h.L.seen), false);
});

test('marking read still clears an unread mark, and a never-seen row is read as of now', async () => {
  const h = harness(), r = row(4);
  h.L.seen = { initializedAt: 1, threads: { [h.seenKeyOf(r)]: { ...h.recordFor(r, T), unreadAt: T + 5e3 } } };
  assert.equal(h.hasNew(r, h.L.seen), true);
  h.L.markSeen([r]); await settle();
  assert.equal(h.hasNew(r, h.L.seen), false);
  assert.equal(h.L.seen.threads[h.seenKeyOf(r)].unreadAt, undefined);
  const fresh = row(2, { id: 'other' }); h.L.markSeen([fresh]); await settle();
  assert.equal(h.hasNew(fresh, h.L.seen), false);
});

test('routed rows: a stale mark on a host-profile, container or restricted row keeps its own newer revision, not the main one', async () => {
  for (const agent of ['host', 'container', 'restricted']) {
    const h = harness(), main = row(6), r6 = row(6, { agent }), r4 = row(4, { agent });
    h.L.markSeen([r6]); await settle(); h.L.markSeen([r4]); await settle();
    assert.equal(h.hasNew(r6, h.L.seen), false, agent);
    assert.equal(h.hasNew(main, h.L.seen), true, agent + ': the main thread sharing its id is untouched');
  }
});

test('wizard-os issue 1806: an open thread marked on each step of a run is read here at once and saved to the box once, then once more with the newest step', async () => {
  const h = harness();
  for (let n = 3; n <= 12; n++) {
    h.L.markSeen([row(n)]); await settle();
    assert.equal(h.hasNew(row(n), h.L.seen), false, `step ${n} reads as read on screen at once`);
  }
  assert.equal(h.puts.length, 1, 'ten marks within the gap: one PUT /wizard/thread-seen, not ten');
  assert.equal(h.timers.length, 1, 'one save waits for the rest');
  assert.equal(h.resendSeen(h.L, h.L.seen, { initializedAt: 1, threads: {} }), null, 'the list read re-sends nothing while that save waits');
  await h.runTimers();
  assert.equal(h.puts.length, 2, 'the waiting save goes out once');
  assert.equal(h.puts.at(-1).threads[h.seenKeyOf(row(12))].messageCount, 12, 'and carries the newest step read');
  assert.equal(h.hasNew(row(12), h.readLocal()), false, 'kept on this device too');
  await h.runTimers(); assert.equal(h.puts.length, 2, 'nothing more without a new mark');
});

test('wizard-os issue 1806: a save still waiting goes out when the page is left, as a keepalive request', async () => {
  const h = harness();
  h.L.markSeen([row(3)]); await settle(); h.L.markSeen([row(4)]); await settle();
  assert.equal(h.puts.length, 1); assert.notEqual(h.putOpts[0].keepalive, true, 'an ordinary save is a plain PUT');
  h.fire('pagehide'); await settle();
  assert.equal(h.puts.length, 2, 'leaving the page sends the waiting save at once');
  assert.equal(h.putOpts[1].keepalive, true, 'as keepalive, so closing the tab does not cancel it');
  assert.equal(h.puts[1].threads[h.seenKeyOf(row(4))].messageCount, 4, 'with the newest read');
  await h.runTimers(); assert.equal(h.puts.length, 2, 'and the timer sends no second copy');
  // The first save still in flight (no answer yet) when the page is left: the newest read goes out beside it.
  let answer; const g = harness({ put: s => new Promise(r => { answer = () => r(s); }) });
  g.L.markSeen([row(3)]); await settle(); g.L.markSeen([row(5)]); await settle();
  assert.equal(g.puts.length, 1, 'the second mark waits for the save in flight');
  g.fire('pagehide'); await settle();
  assert.equal(g.puts.length, 2); assert.equal(g.putOpts[1].keepalive, true);
  assert.equal(g.puts[1].threads[g.seenKeyOf(row(5))].messageCount, 5, 'leaving sends step 5 beside the save in flight');
  answer(); await settle();
});

// Synced across devices (AGENTS.md): two devices, one box. The box merges every PUT into its state the way the Agent
// Service does (the later record per key, the later seen and unread times), and answers with the merged state.
function sharedSeenBox(merge) {
  let state = { initializedAt: 1, threads: {} };
  return { put: async s => (state = merge(state, JSON.parse(JSON.stringify(s)))), get: () => state };
}

test('wizard-os issue 1806, two devices: a read still waiting on one device never beats a later unread mark from the other', async () => {
  const a = harness(), box = sharedSeenBox(a.merge), A = harness({ put: box.put }), B = harness({ put: box.put });
  A.L.markSeen([row(3)]); await settle();
  A.L.markSeen([row(5)]); await settle();                                  // A's read of step 5 waits for the gap
  assert.equal(A.timers.length, 1);
  // B marks it unread after A read it (B's own markUnread writes at once: a record with unreadAt past A's read).
  const k = A.seenKeyOf(row(5)), unreadAt = A.L.seen.threads[k].seenAt + 1000;
  await box.put({ initializedAt: 1, threads: { [k]: { ...B.recordFor(row(5), 0), unreadAt } } });
  await A.runTimers();                                                     // A's waiting save lands after B's mark
  assert.equal(A.hasNew(row(5), box.get()), true, 'the box keeps the later unread mark');
  assert.equal(A.hasNew(row(5), A.L.seen), true, 'and device A shows it unread too once its save is answered');
});

test('wizard-os issue 1806, two devices: a stale device marking an older step never undoes the newer step the other device saved late', async () => {
  for (const order of [['A', 'B'], ['B', 'A']]) {
    const a = harness(), box = sharedSeenBox(a.merge), A = harness({ put: box.put }), B = harness({ put: box.put });
    A.L.markSeen([row(2)]); B.L.markSeen([row(2)]); await settle();        // both devices saved once already
    A.L.markSeen([row(6)]); B.L.markSeen([row(4)]); await settle();        // A is current, B's list is stale: both wait
    for (const d of order) await (d === 'A' ? A : B).runTimers();          // the waiting saves land in either order
    const tag = order.join(' then ');
    assert.equal(A.hasNew(row(6), box.get()), false, tag + ': step 6 is read on the box');
    assert.equal(A.hasNew(row(7), box.get()), true, tag + ': a newer step stays unread');
    assert.equal(A.hasNew(row(6), A.L.seen), false, tag + ': read on device A');
    B.L.seen = B.merge(B.L.seen, box.get());                                // B's next list read takes the box's state
    assert.equal(B.hasNew(row(6), B.L.seen), false, tag + ': and on device B after its next read');
  }
});

test('threadRows reads past 5,000 rows to the end; past its ceiling it says truncated', async () => {
  const h = harness(), total = 5001;
  h.ctx.pages = off => Array.from({ length: Math.max(0, Math.min(500, total - off)) }, (_, i) => ({ i: off + i }));
  const rows = await h.L.threadRows('jonathan');
  assert.equal(rows.length, 5001, 'the 5,001st row (the only visible answer, say) is there');
  assert.notEqual(rows.truncated, true);
  const big = harness(); big.ctx.pages = () => Array.from({ length: 500 }, () => ({}));
  const all = await big.L.threadRows('jonathan', 'host');
  assert.equal(all.truncated, true); assert.equal(all.length, Number(rowsMax[1]));
  assert.match(big.reqs[0], /agent=host/);
});
