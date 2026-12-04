import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// wizard-ux issue 2437: Chats, Home and an app page each load outbox.js over the same device store. One failing
// voice note was uploaded to /wizard/voice/transcribe three times within 40 ms, because each page pumped its own copy
// and a page that loaded mid-attempt turned the item's `sending` back into `waiting`. Exactly one attempt per item may
// be in flight across every open page; another page takes over only once the sending page is gone.
const OUTBOX_JS = readFileSync(new URL('../web/outbox.js', import.meta.url), 'utf8');
const sessionId = 'wizard_philosopher';

// One origin's Web Locks, shared by every page (navigator.locks semantics: exclusive, ifAvailable, released when the
// holder's callback settles or its page goes away).
function lockManager() {
  const held = new Map(), queue = new Map();
  const grant = name => {
    const q = queue.get(name); if (!q?.length || held.has(name)) return;
    const next = q.shift(); held.set(name, next.page); next.run();
  };
  const release = name => { held.delete(name); grant(name); };
  return {
    held, drop(page) { for (const [name, p] of [...held]) if (p === page) release(name); },
    for(page) { return { request(name, opts, cb) {
      if (typeof opts === 'function') { cb = opts; opts = {}; }
      if (opts.ifAvailable && held.has(name)) return Promise.resolve().then(() => cb(null));
      return new Promise((resolve, reject) => {
        const run = () => Promise.resolve().then(() => cb({ name })).then(resolve, reject).finally(() => { if (held.get(name) === page) release(name); });
        if (!queue.has(name)) queue.set(name, []);
        queue.get(name).push({ page, run }); grant(name);
      });
    } }; },
  };
}

// One origin's IndexedDB as the browser runs it: requests answer later (onsuccess), and readwrite transactions on the
// store run one at a time across every page, each seeing what the one before it wrote.
const turns = new WeakMap();
function indexedDBOver(rows) {
  return { open() {
    const r = {};
    queueMicrotask(() => {
      r.result = { close() {}, objectStoreNames: { contains: () => true }, transaction(_, mode) {
        const ops = [], tx = {};
        const req = run => { const q = {}; ops.push(() => { q.result = run(); q.onsuccess?.(); }); return q; };
        tx.objectStore = () => ({
          getAll: () => req(() => [...rows.values()].map(x => structuredClone(x))),
          get: id => req(() => rows.has(id) ? structuredClone(rows.get(id)) : undefined),
          put: value => req(() => { rows.set(value.id, structuredClone(value)); }),
          delete: id => req(() => { rows.delete(id); }),
        });
        const go = () => new Promise(done => { const step = () => { if (ops.length) { ops.shift()(); setImmediate(step); } else { tx.oncomplete?.(); done(); } }; setImmediate(step); });
        if (mode === 'readwrite') { const prev = turns.get(rows) || Promise.resolve(); const mine = prev.then(go); turns.set(rows, mine); }
        else go();
        return tx;
      } }; r.onsuccess();
    }); return r;
  } };
}
function page(origin, rows, locks, transcribe, store = null) {
  const timers = new Set(), me = {}, chans = new Set();
  // Without Web Locks, pages still hear each other on a BroadcastChannel (closed with the page).
  class Channel extends BroadcastChannel { constructor(name) { super(name); this.unref?.(); chans.add(this); } }
  const indexedDB = indexedDBOver(rows);
  const ctx = { console, Blob, AbortController, AbortSignal, indexedDB, crypto: { randomUUID },
    navigator: locks ? { locks: locks.for(me) } : {}, ...(locks ? {} : { BroadcastChannel: Channel }),
    document: { documentElement: { dataset: {} }, body: null, addEventListener() {} },
    localStorage: store ? { getItem: k => store.has(k) ? store.get(k) : null, removeItem: k => store.delete(k), setItem: (k, v) => store.set(k, String(v)) }
      : { getItem: () => null, removeItem() {}, setItem() {} },
    addEventListener() {}, clearTimeout,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref(); timers.add(t); return t; },
    fetch: (path, init) => fetch(origin + path, init),
    WosModels: { snapshot: (_, route) => route, resolveRoute: async route => route },
    WizConfig: { transcribe, voicePrompt: () => '' },
  };
  ctx.window = ctx; vm.runInNewContext(OUTBOX_JS, ctx);
  return { api: ctx.WosOutbox, close() { for (const t of timers) clearTimeout(t); locks?.drop(me); for (const c of chans) c.close(); } };
}
async function until(fn, ms = 4000) {
  for (let i = 0; i < ms / 5; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  throw new Error('condition not reached');
}
async function server(t) {
  const runs = [];
  const s = createServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    const json = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (req.url === '/wizard/hermes/v1/runs') { runs.push(req.headers['idempotency-key']); return json(202, { run_id: 'run_' + runs.length, status: 'running' }); }
    json(404, { error: 'unexpected' });
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(async () => { s.closeAllConnections(); await new Promise(r => s.close(r)); });
  return { origin: `http://127.0.0.1:${s.address().port}`, runs };
}
// A voice note already on Wizard (upload receipt) whose transcription keeps failing: the issue's retrying take.
function failingTake(id = 'wos-take-2437') {
  return { id, kind: 'reply', sessionId, intent: 'message', deliveryRequested: true, model: 'm', provider: 'p', state: 'waiting',
    attempts: 1, nextAt: 0, createdAt: Date.now() - 60e3, updatedAt: Date.now() - 50e3, text: '', typed: '', files: [{ id: 'drop_voice' }],
    audio: new Blob(['x'.repeat(64)], { type: 'audio/aac' }), audioType: 'audio/aac', audioFile: { id: 'drop_voice', name: 'v.aac', mime: 'audio/aac', bytes: 64 },
    instructions: '', source: 'chat', title: '', agent: '', wid: '', how: '', nativeIds: [], pendingBlobs: {}, meetingEventId: '', steerRunId: '' };
}
// What the shared device store holds for the take right now.
const state = rows => rows.get('wos-take-2437').state;
function stt() {
  const s = { live: 0, peak: 0, total: 0, gate: null };
  s.fn = () => { s.live++; s.total++; s.peak = Math.max(s.peak, s.live);
    return new Promise((_, reject) => setTimeout(() => { s.live--; const e = new Error('Wizard was unavailable (502)'); e.status = 502; reject(e); }, 150)); };
  return s;
}

test('three open pages send one failing voice note one attempt at a time, never in parallel', async t => {
  const f = await server(t), rows = new Map([['wos-take-2437', failingTake()]]), locks = lockManager(), s = stt();
  const pages = ['chats', 'home', 'app'].map(() => page(f.origin, rows, locks, s.fn));
  t.after(() => pages.forEach(p => p.close()));
  await until(() => s.total >= 1);
  // A page that loads while another is mid-attempt must not start its own.
  const late = page(f.origin, rows, locks, s.fn); t.after(late.close);
  await late.api.load(); await late.api.pump();
  await new Promise(r => setTimeout(r, 400));
  assert.equal(s.peak, 1, 'one transcription in flight at a time across every page');
  const left = state(rows);
  assert.ok(['sending', 'waiting'].includes(left), left);
});

test('the late page leaves the sending state alone while its owner is alive', async t => {
  const f = await server(t), rows = new Map([['wos-take-2437', failingTake()]]), locks = lockManager(), s = stt();
  const chats = page(f.origin, rows, locks, s.fn); t.after(chats.close);
  await until(() => rows.get('wos-take-2437').state === 'sending');
  const home = page(f.origin, rows, locks, s.fn); t.after(home.close);
  await home.api.load(); await home.api.pump();
  assert.equal(s.total, 1);
  assert.equal(state(rows), 'sending', 'the late page did not rewrite the in-flight attempt to waiting');
});

test('another page takes over once the sending page is gone, and its next try follows the shared backoff', async t => {
  const f = await server(t), rows = new Map([['wos-take-2437', failingTake()]]), locks = lockManager();
  let calls = 0; const hang = () => { calls++; return new Promise(() => {}); };
  const chats = page(f.origin, rows, locks, hang);
  await until(() => calls === 1);
  let heard = 0; const home = page(f.origin, rows, locks, async () => { heard++; return { text: 'hello from the phone' }; }); t.after(home.close);
  await home.api.load(); await home.api.pump();
  assert.equal(heard, 0, 'no second attempt while the first page still sends');
  chats.close(); // the sending page went away mid-attempt
  await home.api.pump();
  await until(() => home.api.get('wos-take-2437')?.state === 'sent');
  assert.equal(heard, 1); assert.deepEqual(f.runs, ['wos-take-2437']);
});

test('a page never replays a take another page already sent', async t => {
  const f = await server(t), rows = new Map([['wos-take-2437', failingTake()]]), locks = lockManager();
  // Home loads first and keeps its old copy (waiting) in memory; Chats then sends the take.
  const home = page(f.origin, rows, locks, async () => ({ text: 'from home' })); t.after(home.close);
  await home.api.load();
  const chats = page(f.origin, rows, locks, async () => ({ text: 'from chats' })); t.after(chats.close);
  await until(() => rows.get('wos-take-2437').state === 'sent');
  await home.api.pump(); await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(f.runs, ['wos-take-2437'], 'one /runs POST for one typed or spoken message');
  assert.equal(home.api.get('wos-take-2437').state, 'sent');
});

test('typed messages: two pages post one /runs per attempt', async t => {
  const f = await server(t), locks = lockManager();
  const row = { ...failingTake('wos-typed-2437'), text: 'typed words', audio: null, audioType: '', audioFile: null, files: [] };
  const rows = new Map([[row.id, row]]);
  const a = page(f.origin, rows, locks, async () => ({ text: '' })), b = page(f.origin, rows, locks, async () => ({ text: '' }));
  t.after(() => { a.close(); b.close(); });
  await until(() => rows.get(row.id).state === 'sent');
  await a.api.pump(); await b.api.pump(); await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(f.runs, [row.id]);
});

test('without Web Locks a lease taken in one IndexedDB transaction keeps one attempt in flight', async t => {
  const f = await server(t), rows = new Map([['wos-take-2437', failingTake()]]), s = stt();
  const pages = [0, 1, 2].map(() => page(f.origin, rows, null, s.fn));
  t.after(() => pages.forEach(p => p.close()));
  await until(() => s.total >= 1);
  await new Promise(r => setTimeout(r, 400));
  assert.equal(s.peak, 1);
});

test('without Web Locks a typed message goes once, and its lease row is gone afterwards and never listed', async t => {
  const f = await server(t);
  const row = { ...failingTake('wos-typed-2437'), text: 'typed words', audio: null, audioType: '', audioFile: null, files: [] };
  const rows = new Map([[row.id, row]]);
  const pages = [0, 1, 2].map(() => page(f.origin, rows, null, async () => ({ text: '' })));
  t.after(() => pages.forEach(p => p.close()));
  await until(() => rows.get(row.id).state === 'sent');
  await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(f.runs, [row.id]);
  assert.deepEqual([...rows.keys()].filter(k => k.startsWith('wos-lease:')), []);
  const late = page(f.origin, rows, null, async () => ({ text: '' })); t.after(late.close);
  await late.api.load();
  assert.deepEqual([...late.api._items.keys()].filter(id => id.startsWith('wos-lease:')), []);
});

test('without Web Locks a page takes over a lease only once the page that held it stopped answering', async t => {
  const f = await server(t), rows = new Map([['wos-take-2437', failingTake()]]);
  let calls = 0; const hang = () => { calls++; return new Promise(() => {}); };
  const chats = page(f.origin, rows, null, hang);
  await until(() => calls === 1);
  let heard = 0; const home = page(f.origin, rows, null, async () => { heard++; return { text: 'hello from the phone' }; }); t.after(home.close);
  await home.api.load(); await home.api.pump();
  assert.equal(heard, 0, 'the live sending page answered, so no second attempt');
  chats.close(); // reload or closed tab: it no longer answers
  await until(() => home.api.get('wos-take-2437')?.state === 'sent', 8000);
  assert.equal(heard, 1); assert.deepEqual(f.runs, ['wos-take-2437']);
});
