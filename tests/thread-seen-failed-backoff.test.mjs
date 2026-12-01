// wizard-ux issue 2278: when a thread-seen save failed (a 429 from the box's rate limiter, or any error), the re-send
// rule forgot the record at once, so the very next Chats list read sent it again. Under the rate limiter every retry
// failed too: 17,590 PUT /wizard/thread-seen 429s in ten minutes on Robert's Mac, and chat switching stopped. A failed
// re-send now waits (30 s, doubling on each further failure, at most 5 min); a success clears the wait.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withLiveParts } from './fixtures/live-parts.mjs';
import { modelContext } from './fixtures/chats-list-model.mjs';
const live = withLiveParts(readFileSync(new URL('../web/live.js', import.meta.url), 'utf8'));
const cut = (a, b) => { const i = live.indexOf(a); assert.ok(i >= 0, a); const j = live.indexOf(b, i); assert.ok(j > i, b); return live.slice(i, j); };
const seenBlock = cut('  /* ---- thread-seen', '  /* ---- network');
const settle = () => new Promise(r => setImmediate(r));
const T = Date.UTC(2026, 11, 1, 6);
const rec = (seenAt) => ({ messageCount: 3, status: 'completed', updatedAt: new Date(T - 60e3).toISOString(), previewFingerprint: 'abc', seenAt });

function harness() {
  const clock = { t: T }, store = new Map(), box = { state: { initializedAt: 1, threads: {} }, puts: [], fail: true };
  class FakeDate extends Date { static now() { return clock.t; } }
  const ctx = { otherAgent: () => false, MAX: 500, READY_OR_ATTENTION: new Set(['completed']), SEEN_BASE: 'wos.seen', SEEN_KEY: 'wos.seen:t',
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    Date: FakeDate, Math, JSON, Object, Array, Number, Promise, Error, Map };
  vm.createContext(ctx);
  vm.runInContext(seenBlock + ';this.api={merge,resendSeen,readLocal,writeLocal};', ctx);
  const { merge, resendSeen, readLocal, writeLocal } = ctx.api;
  ctx.putSeen = async s => {
    box.puts.push(JSON.parse(JSON.stringify(s)));
    if (box.fail) { const e = new Error('HTTP 429'); e.status = 429; throw e; }
    box.state = merge(box.state, JSON.parse(JSON.stringify(s))); return JSON.parse(JSON.stringify(box.state));
  };
  const L = { seen: null, emit() {} };
  const refresh = () => { const remote = JSON.parse(JSON.stringify(box.state)); const m = merge(readLocal(), merge(L.seen, remote)); L.seen = m; writeLocal(m); return resendSeen(L, m, remote); };
  const repaint = async n => { for (let i = 0; i < n; i++) { await refresh(); await settle(); } };
  return { clock, box, L, refresh, repaint, writeLocal };
}

test('with thread-seen saves failing, 500 list repaints send one write per cooldown, not one per repaint', async () => {
  const h = harness();
  h.L.seen = { initializedAt: 1, threads: { 'direct:a': rec(T), 'direct:b': rec(T + 1) } }; h.writeLocal(h.L.seen);
  await h.repaint(500);
  assert.equal(h.box.puts.length, 1, '500 repaints after a failed save made one attempt');
  h.clock.t += 29_000; await h.repaint(500);
  assert.equal(h.box.puts.length, 1, 'still waiting before the 30 s are up');
  h.clock.t += 1_000; await h.repaint(500);
  assert.equal(h.box.puts.length, 2, 'one retry after the full 30 s');
  h.clock.t += 30_000; await h.repaint(50);
  assert.equal(h.box.puts.length, 2, 'a second failure waits longer (60 s)');
  h.clock.t += 30_000; await h.repaint(50);
  assert.equal(h.box.puts.length, 3);
  for (let i = 0; i < 10; i++) { h.clock.t += 10 * 60_000; await h.repaint(5); }
  assert.equal(h.box.puts.length, 13, 'the wait stops growing at 5 minutes: one try per wait, never a storm');
});

test('a later successful save clears the backoff, and then nothing repeats', async () => {
  const h = harness();
  h.L.seen = { initializedAt: 1, threads: { 'direct:a': rec(T) } }; h.writeLocal(h.L.seen);
  await h.repaint(10); h.clock.t += 30_000; await h.repaint(10); // two failures: the wait is now 60 s
  assert.equal(h.box.puts.length, 2);
  h.box.fail = false; h.clock.t += 60_000; await h.repaint(500);
  assert.equal(h.box.puts.length, 3, 'the retry landed, and 500 repaints after the success sent nothing more');
  assert.ok(h.box.state.threads['direct:a'], 'the box has the read');
  // Backoff cleared: a new read is sent on the next repaint, with no wait, and fails into a fresh 30 s wait.
  h.box.fail = true;
  h.L.seen = { ...h.L.seen, threads: { ...h.L.seen.threads, 'direct:b': rec(T + 5) } }; h.writeLocal(h.L.seen);
  await h.repaint(1);
  assert.equal(h.box.puts.length, 4, 'sent at once after the success cleared the wait');
  h.clock.t += 30_000; await h.repaint(5);
  assert.equal(h.box.puts.length, 5, 'and its first failure waits 30 s again, not 120 s');
});

// The whole live.js: LIVE.refresh against a box whose PUT /wizard/thread-seen answers 429, as on Robert's Mac.
test('LIVE.refresh: a box answering 429 to every thread-seen save gets one PUT over 500 list reads', async () => {
  const storage = new Map(), puts = [];
  let now = T;
  class FakeDate extends Date { static now() { return now; } }
  const state = { initializedAt: 1, threads: {} };
  const c = { console, AbortSignal, AbortController, URL, URLSearchParams, Date: FakeDate, document: { documentElement: { dataset: {} }, readyState: 'loading', hidden: false, addEventListener() {} }, navigator: {},
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    setInterval() {}, setTimeout: () => 0, clearTimeout() {}, addEventListener() {}, dispatchEvent() {}, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    WizConfig: { dayStart: n => n - n % 864e5 }, location: { origin: 'https://box.test', search: '' },
    fetch: async (url, init = {}) => {
      if (String(url).startsWith('/wizard/thread-seen') && init.method === 'PUT') {
        puts.push(1);
        return { ok: false, status: 429, json: async () => ({ error: { message: 'Too many requests' } }), headers: { get: () => null } };
      }
      const body = String(url).startsWith('/wizard/thread-seen') ? { state } : { sessions: [] };
      return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } };
    } };
  c.window = c; modelContext(c);
  vm.runInContext(live, c);
  const L = c.WizLive;
  storage.set('wizard.thread-seen.v1:wizard-account-local', JSON.stringify({ initializedAt: 1, threads: { 'direct:mine': rec(T) } }));
  for (let i = 0; i < 500; i++) { await L.refresh(true); await settle(); await settle(); }
  assert.equal(puts.length, 1, 'one save attempt, not one per list read');
  assert.equal(L.ok, true, 'the list itself still loads while saves fail');
  now += 30_000;
  for (let i = 0; i < 20; i++) { await L.refresh(true); await settle(); await settle(); }
  assert.equal(puts.length, 2, 'retried once after the cooldown');
});
