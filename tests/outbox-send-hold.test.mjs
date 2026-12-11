// wizard-ux issue 2801: a voice note sat unsent for 26 minutes after the phone locked, because the Android app only
// kept itself awake until the take was saved on the phone. The real web/outbox.js runs here in node:vm against a real
// HTTP server, with a stand-in for the Android bridge's sendHold: the page holds the app while a message is on its way
// (upload, a slow transcription, the run) and lets it go once the run is admitted, or when it fails and waits for Retry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

const source = readFileSync(process.env.OUTBOX_TEST_SOURCE || new URL('../web/outbox.js', import.meta.url), 'utf8');
const T0 = Date.now() - 60e3;
const voice = (extra = {}) => ({ id: 'wos-native-rec-1', nativeId: 'rec-1', kind: 'reply', intent: 'message', deliveryRequested: true,
  sessionId: 'philosopher-thread', model: 'm', provider: 'p', createdAt: T0, updatedAt: T0, state: 'queued', nextAt: 0, attempts: 0,
  audio: new Blob(['aaaa'], { type: 'audio/aac' }), audioType: 'audio/aac', ...extra });

async function fixture(t, items, transcribe, { runStatus = 200 } = {}) {
  const calls = [], holds = [], rows = new Map(items.map(x => [x.id, structuredClone(x)])), timers = new Set();
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    calls.push({ path: req.url, key: req.headers['idempotency-key'] });
    const runs = req.url.startsWith('/wizard/hermes/v1/runs');
    const value = req.url.startsWith('/wizard/files/upload') ? { file: { id: 'voice-receipt', filename: 'v.aac', mime: 'audio/aac', bytes: 4 } }
      : runs ? (runStatus === 200 ? { run_id: 'run-1' } : { error: { code: 'refused', message: 'refused' } }) : {};
    res.writeHead(runs ? runStatus : 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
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
    setTimeout(fn, ms) { const x = setTimeout(fn, ms); x.unref(); timers.add(x); return x; },
    fetch: (path, init) => fetch(origin + path, init),
    WosModels: { snapshot: (_, route) => route, resolveRoute: async route => route },
    WizConfig: { transcribe, voicePrompt: () => '' },
    WosAgents: { isOther: id => id === 'philosopher', get: id => (id === 'philosopher' ? { id, permissions: {} } : null) },
    WizardOSDevice: { sendHold(on) { holds.push({ on, at: calls.length }); } },
  };
  ctx.window = ctx; vm.runInNewContext(source, ctx);
  t.after(async () => { for (const x of timers) clearTimeout(x); server.closeAllConnections(); await new Promise(r => server.close(r)); });
  await ctx.WosOutbox.load();
  return { api: ctx.WosOutbox, calls, holds };
}
async function until(fn, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  throw Error('condition not reached');
}

// Main thread and a routed agent's thread (the issue's note went to the Philosopher): the same hold.
for (const [name, extra, runPath] of [['main', {}, '/wizard/hermes/v1/runs'], ['routed (Philosopher)', { agent: 'philosopher' }, '/wizard/hermes/v1/runs?agent=philosopher']]) {
  test(`${name}: the app is held through the upload and a slow transcription, and let go once the run is admitted`, async t => {
    let finish; const stt = new Promise(r => { finish = r; });
    const f = await fixture(t, [voice(extra)], () => stt);
    f.api.pump();
    await until(() => f.calls.some(c => c.path.startsWith('/wizard/files/upload')));
    await new Promise(r => setTimeout(r, 100)); // the upload is done; the transcription still runs (the phone locks here)
    assert.deepEqual(f.holds.map(h => h.on), [true], 'held from the first look, never let go mid-send');
    assert.equal(f.api.get('wos-native-rec-1').state, 'sending');
    finish({ text: 'a long thought about minds' });
    await until(() => f.api.get('wos-native-rec-1')?.state === 'sent');
    await until(() => f.holds.length === 2);
    assert.deepEqual(f.holds.map(h => h.on), [true, false], 'let go once it is sent');
    const runs = f.calls.filter(c => c.path.startsWith('/wizard/hermes/v1/runs'));
    assert.deepEqual(runs.map(r => r.path), [runPath]);
    assert.equal(runs[0].key, 'wos-native-rec-1', 'the run carries the take\'s own idempotency key');
    assert.ok(f.holds[1].at >= f.calls.indexOf(runs[0]) + 1, 'let go only after the run was posted');
  });

  test(`${name}: a message the box refuses waits for the owner's Retry and does not keep the phone awake`, async t => {
    const f = await fixture(t, [voice(extra)], async () => ({ text: 'words' }), { runStatus: 422 });
    f.api.pump();
    await until(() => ['failed', 'held'].includes(f.api.get('wos-native-rec-1')?.state));
    await until(() => f.holds.length === 2);
    assert.deepEqual(f.holds.map(h => h.on), [true, false]);
  });
}

test('a reloaded page lets go of a hold the previous page left on, when nothing is on its way', async t => {
  const f = await fixture(t, [voice({ state: 'held', error: 'kept' })], async () => ({ text: '' }));
  assert.deepEqual(f.holds.map(h => h.on), [false], 'the new page tells the app nothing is on its way');
});

test('nothing on its way: the app is never asked to hold', async t => {
  const f = await fixture(t, [voice({ state: 'sent', text: 'done already', audio: null })], async () => ({ text: '' }));
  f.api.pump();
  await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(f.holds.map(h => h.on), [false], 'only the first look: nothing to hold');
});
