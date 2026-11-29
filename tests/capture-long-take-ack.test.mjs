// wizard-ux#2111: a 90-minute phone take (~1,078 chunk rows) stuck on "Audio retained … On-device audio storage
// timed out (timeout)" after the server had every chunk. The real transaction()/remove()/ack() run against a
// fake IndexedDB whose deletes cost real time per row, like a slow Android WebView.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../web/core/app-capture.js', import.meta.url), 'utf8');
const cut = (a, b) => { const i = source.indexOf(a), j = source.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return source.slice(i, j); };
const fail = (code, message, extra) => Object.assign(Error(message), { code }, extra);
const later = ms => new Promise(r => setTimeout(r, ms));

// Keys are [id, seq]; IDBKeyRange.bound([id], [id, []]) covers one take (arrays sort above numbers).
const cmp = (a, b) => {
  const rank = v => Array.isArray(v) ? 3 : typeof v === 'string' ? 2 : 1;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (!Array.isArray(a)) return a < b ? -1 : a > b ? 1 : 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = cmp(a[i], b[i]); if (c) return c; }
  return a.length - b.length;
};
const KeyRange = { bound: (lower, upper) => ({ lower, upper, includes: k => cmp(k, lower) >= 0 && cmp(k, upper) <= 0 }),
  only: v => ({ includes: k => cmp(k, v) === 0 }) };
function fakeDb({ perDeleteMs }) {
  const data = { sessions: new Map(), chunks: new Map() };
  const keyOf = (store, v) => store === 'sessions' ? v.id : JSON.stringify([v.id, v.seq]);
  const stats = { transactions: 0, longestMs: 0, timedOut: 0 };
  const db = { version: 1, close() {}, transaction(stores, mode) {
    stats.transactions++;
    const snapshot = { sessions: new Map(data.sessions), chunks: new Map(data.chunks) };
    let pending = 0, done = false, cost = 0; const started = Date.now();
    const tx = { error: null, abort() { if (done) return; done = true; data.sessions = snapshot.sessions; data.chunks = snapshot.chunks; stats.timedOut++; setTimeout(() => tx.onabort?.()); } };
    const settle = () => { if (!pending && !done) setTimeout(() => { if (pending || done) return; done = true; stats.longestMs = Math.max(stats.longestMs, Date.now() - started); tx.oncomplete?.(); }, cost); };
    const request = (fn, ms = 0) => { const req = {}; pending++; cost += ms;
      setTimeout(() => { if (done) return; req.result = fn(); pending--; req.onsuccess?.({ target: req }); settle(); }, 0); return req; };
    const rows = s => [...data[s].values()];
    tx.objectStore = name => ({
      get: id => request(() => data[name].get(id)),
      put: v => request(() => { data[name].set(keyOf(name, v), v); }),
      delete: key => {
        if (name === 'sessions') return request(() => { data.sessions.delete(key); }, perDeleteMs);
        const hit = rows('chunks').filter(c => key.includes([c.id, c.seq]));
        return request(() => { for (const c of hit) data.chunks.delete(keyOf('chunks', c)); }, hit.length * perDeleteMs);
      },
      getAll: () => request(() => rows(name)),
      getAllKeys: (range, count = Infinity) => request(() => name === 'sessions' ? [...data.sessions.keys()]
        : rows('chunks').map(c => [c.id, c.seq]).filter(k => !range || range.includes(k)).sort(cmp).slice(0, count)),
      index: () => ({
        getAll: id => request(() => rows('chunks').filter(c => c.id === id)),
        // The old cleanup: one cursor step (and one delete) per row, all in this transaction.
        openCursor: range => { const list = rows('chunks').filter(c => range.includes(c.id)); let i = 0; const req = {};
          const step = () => { pending++; setTimeout(() => { if (done) return; pending--; const c = list[i++];
            req.result = c ? { delete() { cost += perDeleteMs; data.chunks.delete(keyOf('chunks', c)); }, continue: step } : null; req.onsuccess?.({ target: req }); settle(); }, 0); };
          step(); return req; },
        openKeyCursor: () => { const ids = [...new Set(rows('chunks').map(c => c.id))].sort(); let i = 0; const req = {};
          const step = () => { pending++; setTimeout(() => { if (done) return; pending--; const id = ids[i++];
            req.result = id === undefined ? null : { key: id, continue: step }; req.onsuccess?.({ target: req }); settle(); }, 0); };
          step(); return req; } }) });
    return tx;
  } };
  return { db, data, stats };
}
function shell({ chunks = 1100, perDeleteMs = 5, seed = true } = {}) {
  const f = fakeDb({ perDeleteMs });
  if (seed) f.data.sessions.set('long', { id: 'long', appId: 'mizel', status: 'pending', kind: 'meeting', meta: {} });
  for (let seq = 0; seq < chunks; seq++) f.data.chunks.set(JSON.stringify(['long', seq]), { id: 'long', seq, source: 'me', blob: 'pcm' });
  const c = vm.createContext({ W: {}, indexedDB: {}, IDBKeyRange: KeyRange, DB_NAME: 'synthetic', LOCK: 'synthetic:microphone', fail,
    Date, Promise, Set, Map, JSON, AbortSignal, setTimeout, clearTimeout, structuredClone,
    navigator: { userAgent: 'synthetic', locks: { request: async (name, cb) => cb() } },
    validate() {}, ready: Promise.resolve(), active: null, memoryTakes: new Map(), ownedRows: new Map(), recoveryLive: new Set(),
    changed() {}, channel: null, adapter: () => ({}), bounded: p => p });
  vm.runInContext('var dbPromise = null;' + cut('  function storageFailure(', '  function validate(') + cut('  async function ack(', '  const channel ='), c);
  c.__db = f.db; vm.runInContext('openDB = () => Promise.resolve(__db);', c);
  return { c, ...f };
}
const count = (data, id) => [...data.chunks.values()].filter(r => r.id === id).length;

test('a 1,100-chunk take with slow phone deletes acknowledges within the 5 s storage budget', { timeout: 60000 }, async () => {
  const s = shell();
  const started = Date.now();
  await s.c.ack('mizel', 'long');
  const ms = Date.now() - started;
  assert.ok(ms < 5000, `ack took ${ms} ms`);
  assert.equal(s.data.sessions.has('long'), false, 'the take is no longer pending: Recorder shows it saved');
  assert.equal(s.stats.timedOut, 0, 'no storage transaction timed out');
  // The audio rows are freed after ack, in batches that each fit the budget, with no further call.
  for (let i = 0; i < 200 && count(s.data, 'long'); i++) await later(100);
  assert.equal(count(s.data, 'long'), 0, 'every chunk row is freed');
  assert.equal(s.stats.timedOut, 0, 'no cleanup batch timed out');
  assert.ok(s.stats.longestMs < 5000, `longest transaction ${s.stats.longestMs} ms`);
  await vm.runInContext('purging', s.c);
});

test('a cleanup cut short after the session row went still leaves the take saved, and the next sweep frees its audio', { timeout: 60000 }, async () => {
  // Chunk rows with no session row: what a timed-out or killed cleanup leaves behind.
  const s = shell({ chunks: 600, seed: false });
  s.data.sessions.set('other', { id: 'other', appId: 'mizel', status: 'pending' });
  s.data.chunks.set(JSON.stringify(['other', 0]), { id: 'other', seq: 0, blob: 'keep' });
  await assert.rejects(s.c.ack('mizel', 'long'), e => e.code === 'not_found'); // nothing pending to show as unsaved
  assert.equal(await s.c.sweepOrphans(), 1);
  await vm.runInContext('purging', s.c);
  assert.equal(count(s.data, 'long'), 0, 'orphaned audio is freed on its own');
  assert.equal(count(s.data, 'other'), 1, 'a pending take keeps every chunk');
  assert.equal(s.stats.timedOut, 0);
});

test('cleanup never deletes the audio of a take that still has its session row', async () => {
  const s = shell({ chunks: 5, perDeleteMs: 0 });
  await s.c.purgeChunks('long');
  assert.equal(count(s.data, 'long'), 5);
});


test('an ack while the next take records still frees the earlier take, in small paced batches', { timeout: 30000 }, async () => {
  const s = shell({ chunks: 120, perDeleteMs: 1 });
  s.c.active = { row: { id: 'next' } }; // the owner already started another recording
  await s.c.ack('mizel', 'long');
  assert.equal(s.data.sessions.has('long'), false);
  await vm.runInContext('purging', s.c);
  assert.equal(count(s.data, 'long'), 0, 'its quota is freed for the take that is recording');
  assert.ok(s.stats.transactions >= 1 + 120 / 25, `paced batches: ${s.stats.transactions} transactions`);
});
