// wizard-ux issue 2438: a typed message waited about 90 s behind a voice note whose upload and transcription kept
// failing. The real web/outbox.js runs here in node:vm against a real HTTP server; transcription is slowed on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

const source = readFileSync(process.env.OUTBOX_TEST_SOURCE || new URL('../web/outbox.js', import.meta.url), 'utf8');
const T0 = Date.now() - 60e3;
const voice = (extra = {}) => ({ id: 'wos-voice', kind: 'reply', intent: 'message', deliveryRequested: true,
  sessionId: 'voice-thread', model: 'm', provider: 'p', createdAt: T0, updatedAt: T0, state: 'queued', nextAt: 0, attempts: 0,
  audio: new Blob(['aaaa'], { type: 'audio/aac' }), audioType: 'audio/aac', ...extra });

function client(origin, rows, transcribe) {
  const timers = new Set();
  const indexedDB = { open() {
    const r = {};
    queueMicrotask(() => {
      r.result = { close() {}, objectStoreNames: { contains: () => true }, transaction() {
        const tx = { objectStore() { return {
          getAll() { return { result: [...rows.values()].map(x => structuredClone(x)) }; },
          put(value) { rows.set(value.id, structuredClone(value)); return {}; },
          delete(id) { rows.delete(id); return {}; },
        }; } };
        setImmediate(() => tx.oncomplete?.()); return tx;
      } }; r.onsuccess();
    }); return r;
  } };
  const ctx = { console, Blob, AbortController, AbortSignal, indexedDB, crypto: { randomUUID },
    document: { documentElement: { dataset: {} }, body: null, addEventListener() {} },
    localStorage: { getItem: () => null, removeItem() {}, setItem() {} }, addEventListener() {}, clearTimeout,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref(); timers.add(t); return t; },
    fetch: (path, init) => fetch(origin + path, init),
    WosModels: { snapshot: (_, route) => route, resolveRoute: async route => route },
    WizConfig: { transcribe, voicePrompt: () => '' },
    WosAgents: { isOther: id => id === 'philosopher', get: () => null },
  };
  ctx.window = ctx; vm.runInNewContext(source, ctx);
  return { api: ctx.WosOutbox, close: () => { for (const t of timers) clearTimeout(t); } };
}
async function until(fn, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  throw Error('condition not reached');
}
// transcribe(): resolves when the test says so (a slow STT), or rejects like the 502 in the report.
async function fixture(t, items, transcribe, hold = async () => {}) {
  const calls = [], rows = new Map(items.map(x => [x.id, structuredClone(x)]));
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    calls.push({ path: req.url, key: req.headers['idempotency-key'], body, at: Date.now() });
    if (req.url.startsWith('/wizard/hermes/v1/runs')) await hold(JSON.parse(body));
    const value = req.url.startsWith('/wizard/files/upload') ? { file: { id: 'voice-receipt', filename: 'v.aac', mime: 'audio/aac', bytes: 4 } }
      : req.url.startsWith('/wizard/hermes/v1/runs') ? { run_id: 'run-' + req.headers['idempotency-key'] } : {};
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const page = client(`http://127.0.0.1:${server.address().port}`, rows, transcribe);
  t.after(async () => { page.close(); server.closeAllConnections(); await new Promise(r => server.close(r)); });
  await page.api.load();
  return { ...page, calls, runs: () => calls.filter(c => c.path.startsWith('/wizard/hermes/v1/runs')).map(c => JSON.parse(c.body)) };
}
const typed = (api, sessionId, text) => api.enqueue({ kind: 'reply', sessionId, text, model: 'm', provider: 'p' });

test('a typed message to another thread reaches /runs while a voice note is still transcribing', async t => {
  let finish; const stt = new Promise(r => { finish = r; });
  const f = await fixture(t, [voice()], () => stt);
  f.api.pump();
  await until(() => f.calls.some(c => c.path.startsWith('/wizard/files/upload'))); // voice attempt is under way
  const started = Date.now();
  const it = await typed(f.api, 'philosopher-thread', 'typed while the voice note transcribes');
  await until(() => f.api.get(it.id)?.state === 'sent', 2000);
  assert.ok(Date.now() - started < 2000, 'typed message went within seconds, not after the voice attempt');
  assert.deepEqual(f.runs().map(r => r.session_id), ['philosopher-thread']);
  assert.equal(f.api.get('wos-voice').state, 'sending', 'the voice note is still on its own attempt');
  finish({ text: 'the voice words' });
  await until(() => f.api.get('wos-voice')?.state === 'sent');
  assert.deepEqual(f.runs().map(r => r.input), ['typed while the voice note transcribes', 'the voice words']);
});

test('a recording that keeps failing never delays other messages', async t => {
  let fail; const stt = () => new Promise((_, reject) => { fail = () => reject(Object.assign(new Error('Wizard was unavailable'), { status: 502 })); });
  const f = await fixture(t, [voice()], stt);
  f.api.pump();
  await until(() => typeof fail === 'function');
  const a = await typed(f.api, 'thread-a', 'first');
  const b = await typed(f.api, 'thread-b', 'second');
  await until(() => f.api.get(a.id)?.state === 'sent' && f.api.get(b.id)?.state === 'sent', 2000);
  fail();
  await until(() => f.api.get('wos-voice')?.state === 'waiting');
  assert.equal(f.runs().length, 2, 'the failing recording admitted nothing');
  const c = await typed(f.api, 'thread-c', 'third');
  await until(() => f.api.get(c.id)?.state === 'sent', 2000);
});

test('the same thread keeps its order: a typed reply waits for the earlier typed reply to be admitted', async t => {
  let release; const slow = new Promise(r => { release = r; });
  const f = await fixture(t, [], async () => ({ text: '' }), body => body.input === 'one' ? slow : null);
  const one = await typed(f.api, 'same-thread', 'one');
  await until(() => f.calls.some(c => c.path.startsWith('/wizard/hermes/v1/runs')));
  const two = await typed(f.api, 'same-thread', 'two');
  const other = await typed(f.api, 'other-thread', 'other');
  await until(() => f.api.get(other.id)?.state === 'sent', 2000); // another thread never waits on it
  await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(f.runs().map(r => r.input), ['one', 'other'], 'the later reply to the same thread has not overtaken');
  release();
  await until(() => [one, two].every(x => f.api.get(x.id)?.state === 'sent'));
  assert.deepEqual(f.runs().filter(r => r.session_id === 'same-thread').map(r => r.input), ['one', 'two']);
});

test('a voice note still transcribing does not hold its own thread; its words go as the next turn', async t => {
  let finish; const stt = new Promise(r => { finish = r; });
  const f = await fixture(t, [voice({ sessionId: 'shared-thread' })], () => stt);
  f.api.pump();
  await until(() => f.calls.some(c => c.path.startsWith('/wizard/files/upload')));
  const it = await typed(f.api, 'shared-thread', 'typed in the same thread');
  await until(() => f.api.get(it.id)?.state === 'sent', 2000);
  finish({ text: 'voice words' });
  await until(() => f.api.get('wos-voice')?.state === 'sent');
  assert.deepEqual(f.runs().map(r => [r.session_id, r.input]), [['shared-thread', 'typed in the same thread'], ['shared-thread', 'voice words']]);
});

test('a routed agent chat sharing a session id with a main-agent chat does not wait on it', async t => {
  let release; const slow = new Promise(r => { release = r; });
  const f = await fixture(t, [], async () => ({ text: '' }), body => body.input === 'main' ? slow : null);
  const main = await typed(f.api, 'shared-id', 'main');
  await until(() => f.calls.some(c => c.path.startsWith('/wizard/hermes/v1/runs')));
  const routed = await f.api.enqueue({ kind: 'reply', sessionId: 'shared-id', agent: 'philosopher', text: 'routed', model: 'm', provider: 'p' });
  await until(() => f.api.get(routed.id)?.state === 'sent', 2000);
  release();
  await until(() => f.api.get(main.id)?.state === 'sent');
});

test('a recording whose words are known frees its slot while its run is admitted', async t => {
  let release; const slow = new Promise(r => { release = r; });
  const items = ['a', 'b', 'c'].map((k, i) => voice({ id: 'wos-voice-' + k, sessionId: 'thread-' + k, createdAt: T0 + i }));
  const f = await fixture(t, items, async () => ({ text: 'words' }), body => body.session_id !== 'thread-c' ? slow : null);
  f.api.pump();
  await until(() => f.api.get('wos-voice-c')?.state === 'sent', 3000); // a and b are stuck at /runs, not in audio work
  release();
  await until(() => ['a', 'b'].every(k => f.api.get('wos-voice-' + k)?.state === 'sent'));
});
