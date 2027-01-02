// WosPoll (web/core/poll-clock.js, wizard-ux issue 2332): one visibility gate for every shell interval, shared wall-clock
// boundaries so slow readers leave in one burst, the 30 s beat, and the Agent Service change number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../web/core/poll-clock.js', import.meta.url), 'utf8');

// A virtual clock: timers run in time order as the test advances it.
function harness({ fetchImpl } = {}) {
  let now = 1_800_000_000_000, seq = 0;
  const timers = new Map();
  const add = (fn, ms, every) => { const id = ++seq; timers.set(id, { fn, at: now + Math.max(0, ms), every }); return id; };
  const clear = id => timers.delete(id);
  const listeners = {};
  const document = {
    visibilityState: 'visible', readyState: 'complete',
    addEventListener: (t, fn) => (listeners[t] ||= []).push(fn),
  };
  const fetches = [];
  const win = {
    setTimeout: (fn, ms) => add(fn, ms, 0), clearTimeout: clear,
    setInterval: (fn, ms) => add(fn, ms, Math.max(1, ms)), clearInterval: clear,
    AbortController, console, reportError: e => { throw e; },
    fetch: (url, opts) => { fetches.push({ url, at: now, opts }); return fetchImpl ? fetchImpl(url, opts) : new Promise(() => {}); },
  };
  win.window = win; win.document = document;
  const ctx = vm.createContext(win);
  // The page's boundaries are anchored at load (and on each show): the virtual clock starts on a 15 s boundary.
  vm.runInContext('Date.now = () => globalThis.__now();', ctx);
  win.__now = () => now;
  vm.runInContext(SRC, ctx);
  async function advance(ms) {
    const end = now + ms;
    for (;;) {
      let next = null;
      for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
      if (!next) break;
      const [id, t] = next; now = t.at;
      if (t.every) t.at += t.every; else timers.delete(id);
      t.fn();
      await new Promise(r => setImmediate(r));
    }
    now = end;
    await new Promise(r => setImmediate(r));
  }
  const setHidden = h => { document.visibilityState = h ? 'hidden' : 'visible'; for (const fn of listeners.visibilitychange || []) fn(); };
  return { win, advance, setHidden, fetches, timers, now: () => now };
}

test('no shell interval runs while the page is hidden, and every one starts again when it is visible', async () => {
  const h = harness(), P = h.win.WosPoll;
  let fast = 0, slow = 0, awake = 0;
  h.win.setInterval(() => fast++, 200);
  h.win.setInterval(() => slow++, 15000);
  h.win.setInterval(P.awake(() => awake++), 1000);
  await h.advance(30000);
  assert.ok(fast >= 140 && slow === 2 && awake >= 29, JSON.stringify({ fast, slow, awake }));
  h.setHidden(true);
  const before = { fast, slow, awake };
  await h.advance(120000);
  assert.equal(fast, before.fast, 'a 200 ms interval ran while hidden');
  assert.equal(slow, before.slow, 'a 15 s interval ran while hidden');
  assert.ok(awake >= before.awake + 119, 'an awake() interval keeps running while hidden');
  h.setHidden(false);
  await h.advance(15000);
  assert.ok(fast > before.fast && slow === before.slow + 1);
});

test('intervals of 5 s or more fire on shared boundaries, so 15 s, 30 s and 60 s readers leave together', async () => {
  const h = harness(), at = { a: [], b: [], c: [] };
  await h.advance(3333); // registered at an odd moment
  h.win.setInterval(() => at.a.push(h.now()), 15000);
  await h.advance(7777);
  h.win.setInterval(() => at.b.push(h.now()), 30000);
  h.win.setInterval(() => at.c.push(h.now()), 60000);
  await h.advance(180000);
  for (const t of [...at.a, ...at.b, ...at.c]) assert.equal(t % 15000, 0, 'every fire is on a 15 s boundary');
  for (const t of at.b) assert.ok(at.a.includes(t), 'the 30 s reader fires with the 15 s one');
  for (const t of at.c) assert.ok(at.b.includes(t), 'the 60 s reader fires with the 30 s one');
});

test('clearInterval and clearTimeout both stop a gated interval', async () => {
  const h = harness();
  let a = 0, b = 0;
  const ia = h.win.setInterval(() => a++, 100), ib = h.win.setInterval(() => b++, 10000);
  await h.advance(1000);
  h.win.clearInterval(ia); h.win.clearTimeout(ib);
  const was = { a, b };
  await h.advance(60000);
  assert.deepEqual({ a, b }, was);
});

test('the 30 s beat: subscribers run together and beat() is true only while they do', async () => {
  const h = harness(), P = h.win.WosPoll, seen = [];
  P.onTick(() => seen.push([h.now(), P.beat()]));
  assert.equal(P.beat(), false);
  await h.advance(95000);
  assert.deepEqual(seen.map(([t]) => t % 30000), [0, 0, 0]);
  assert.ok(seen.every(([, b]) => b));
  assert.equal(P.beat(), false);
  h.setHidden(true); const n = seen.length; await h.advance(120000); assert.equal(seen.length, n, 'no beat while hidden');
});

test('change number: learns the number, re-asks on the beat, tells readers which parts moved, stops while hidden', async () => {
  let rev = 'r1', parts = { sessions: 's1', preferences: 'p1' };
  const pending = [];
  const answer = () => ({ ok: true, status: 200, json: async () => ({ rev, parts: { ...parts } }) });
  const h = harness({
    fetchImpl: (url, opts) => new Promise((resolve, reject) => {
      const u = new URL(url, 'https://box.test'), wait = Number(u.searchParams.get('wait'));
      if (u.searchParams.get('since') !== rev || wait === 0) return resolve(answer());
      const p = { resolve: () => resolve(answer()), reject };
      opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      pending.push(p);
      h.win.setTimeout(() => p.resolve(), wait * 1000);
    }),
  });
  const P = h.win.WosPoll, got = [];
  assert.equal(P.changes.live(), false);
  P.changes.on(['sessions', 'inbox'], ps => got.push(['list', [...ps]]));
  P.changes.on('preferences', ps => got.push(['prefs', [...ps]]));
  await h.advance(10);
  assert.equal(P.changes.live(), true, 'the first answer makes the feed live');
  assert.equal(got.length, 0, 'the first answer is the baseline, not a change');
  assert.equal(new URL(h.fetches[1].url, 'https://box.test').searchParams.get('since'), 'r1');
  // Idle: one request per 30 s beat, each one sent on the boundary.
  await h.advance(90000);
  const idle = h.fetches.slice(1).map(f => f.at % 30000);
  assert.ok(idle.length >= 3 && idle.length <= 5, JSON.stringify(idle));
  assert.equal(got.length, 0);
  // A change on the box answers the waiting request at once and names the part.
  rev = 'r2'; parts = { sessions: 's2', preferences: 'p1' };
  for (const p of pending.splice(0)) p.resolve();
  await h.advance(10);
  assert.deepEqual(got, [['list', ['sessions']]]);
  // Hidden: the wait is ended and nothing is asked.
  await h.advance(5000);
  h.setHidden(true);
  const n = h.fetches.length;
  await h.advance(120000);
  assert.equal(h.fetches.length, n, 'no request while hidden');
  // Visible again: one ask with the last number; a change made while hidden is told at once.
  rev = 'r3'; parts = { sessions: 's2', preferences: 'p2' };
  h.setHidden(false);
  await h.advance(10);
  assert.equal(h.fetches.length, n + 1);
  assert.equal(new URL(h.fetches[n].url, 'https://box.test').searchParams.get('since'), 'r2');
  assert.deepEqual(got.at(-1), ['prefs', ['preferences']]);
});

test('a box without the change number (404) is absent: readers keep their own cadence and nothing re-asks', async () => {
  const h = harness({ fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }) });
  const P = h.win.WosPoll, states = [];
  P.changes.onState(s => states.push(s));
  P.changes.on('sessions', () => {});
  await h.advance(120000);
  assert.equal(P.changes.state(), 'absent');
  assert.equal(P.changes.live(), false);
  assert.deepEqual(states, ['absent']);
  assert.equal(h.fetches.length, 1);
});

test('a box that answers at once without a change (a proxy cut the wait) is asked once per beat, never in a loop', async () => {
  const h = harness({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ rev: 'same', parts: { sessions: 'x' } }) }) });
  h.win.WosPoll.changes.on('sessions', () => assert.fail('nothing changed'));
  await h.advance(120000);
  assert.ok(h.fetches.length <= 6, `${h.fetches.length} requests in 2 minutes`);
});

test('showing the page again re-anchors the beat: the next shared reads go out a full period after the catch-up', async () => {
  const h = harness(), P = h.win.WosPoll, beats = [];
  P.onTick(() => beats.push(h.now()));
  await h.advance(41000);
  h.setHidden(true); await h.advance(60000);
  const shown = h.now() + 4321; await h.advance(4321);
  h.setHidden(false);
  await h.advance(61000);
  const after = beats.filter(t => t > shown);
  assert.deepEqual(after.map(t => t - shown), [30000, 60000]);
});

test('a live change number that stops answering tells its readers (unknown), so they go back to their own cadence', async () => {
  let up = true;
  const h = harness({ fetchImpl: async () => { if (!up) throw new Error('down'); return { ok: true, status: 200, json: async () => ({ rev: 'r', parts: { sessions: 's' } }) }; } });
  const P = h.win.WosPoll, states = [];
  P.changes.onState(st => states.push(st));
  P.changes.on('sessions', () => {});
  await h.advance(10);
  assert.deepEqual(states, ['live']);
  up = false;
  await h.advance(150000);
  assert.deepEqual(states, ['live', 'unknown']);
  assert.equal(P.changes.live(), false);
  up = true;
  await h.advance(40000);
  assert.deepEqual(states, ['live', 'unknown', 'live']);
});

test('a part that stops moving is told once more, and again for a slow box, never between the steps of a busy run (issue 3462)', async () => {
  let rev = 1; const pending = [];
  const answer = () => ({ ok: true, status: 200, json: async () => ({ rev: 'r' + rev, parts: { sessions: 's' + rev, inbox: 'i' } }) });
  const h = harness({ fetchImpl: url => new URL(url, 'https://box.test').searchParams.get('since') === 'r' + rev
    ? new Promise(resolve => pending.push(() => resolve(answer()))) : Promise.resolve(answer()) });
  const P = h.win.WosPoll, at = [], other = []; let t0 = 0;
  P.changes.on(['sessions', 'inbox'], () => {});
  const off = P.changes.onQuiet('sessions', parts => at.push([h.now() - t0, [...parts]]));
  P.changes.onQuiet('inbox', () => other.push(1));
  const move = async () => { rev++; t0 = h.now(); for (const go of pending.splice(0)) go(); await h.advance(10); };
  await h.advance(10);
  assert.deepEqual(at, [], 'the first answer is the baseline');
  // A run writing every 3 s: no extra read while it does.
  for (let i = 0; i < 6; i++) { await move(); await h.advance(2990); }
  assert.deepEqual(at, []);
  await h.advance(60000);
  assert.deepEqual(at.map(x => x[0]), [3210, 5010, 12010], 'counted from the last change, then nothing more');
  assert.deepEqual(at[0][1], ['sessions']);
  assert.equal(other.length, 0, 'a part that did not move is not told');
  // Hidden meanwhile: nothing is read (showing the page reads everything).
  await move(); h.setHidden(true); await h.advance(60000);
  assert.equal(at.length, 3);
  h.setHidden(false); off(); await h.advance(10); await move(); await h.advance(60000);
  assert.equal(at.length, 3, 'unsubscribed');
});
