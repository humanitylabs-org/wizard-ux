// wizard-ux issue 3140: while the phone has no network (WosPoll.offline(), core/poll-clock.js), a waiting send is held:
// no retry is tried and none of its automatic tries is spent. The 'online' event sends it at once. The real
// web/outbox.js runs in node:vm against a real HTTP server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

const source = readFileSync(new URL('../web/outbox.js', import.meta.url), 'utf8');
const nap = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await nap(5); }
  throw Error('condition not reached');
}

test('a waiting send is held while the device is offline and goes out once on online', async t => {
  const net = { offline: false, connections: 0 }, runs = [], rows = new Map(), timers = new Set(), on = {};
  const server = createServer(async (req, res) => {
    net.connections++;
    for await (const _ of req) { /* drain */ }
    if (req.url.startsWith('/wizard/hermes/v1/runs')) runs.push(req.url);
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ run_id: 'run-1' }));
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
    navigator: { onLine: true }, // a VPN keeps it true: only the device signal knows
    WosPoll: { offline: () => net.offline },
    document: { documentElement: { dataset: { tweaks: '' } }, body: null, addEventListener() {} },
    localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
    addEventListener: (type, fn) => { (on[type] ||= []).push(fn); }, clearTimeout,
    setTimeout(fn, ms) { const h = setTimeout(fn, ms); h.unref(); timers.add(h); return h; },
    // The gate in core/poll-clock.js: offline, a read to the box fails at once without a connection.
    fetch: (path, init) => (net.offline ? Promise.reject(Object.assign(new TypeError('Failed to fetch: this device is offline'), { offline: true })) : fetch(origin + path, init)),
    WosModels: { snapshot: (_, route) => route, resolveRoute: async route => route },
    WizConfig: { transcribe: async () => ({ text: '' }), voicePrompt: () => '' },
    WosAgents: { isOther: () => false, get: () => null },
  };
  ctx.window = ctx; vm.runInNewContext(source, ctx);
  const api = ctx.WosOutbox;
  t.after(async () => { for (const h of timers) clearTimeout(h); server.closeAllConnections(); await new Promise(r => server.close(r)); });
  await api.load();

  net.offline = true;
  const it = await api.enqueue({ kind: 'reply', sessionId: 'chat-a', text: 'written in airplane mode', model: 'm', provider: 'p' });
  await until(() => api.get(it.id)?.state === 'waiting');
  const tries = api.get(it.id).attempts;
  await nap(api.BACKOFF[0] + api.BACKOFF[1] + 500); // past two backoff steps
  assert.equal(api.get(it.id).state, 'waiting', 'still waiting, never failed');
  assert.equal(api.get(it.id).attempts, tries, 'no automatic try was spent while offline');
  assert.equal(net.connections, 0, 'nothing reached the network');

  net.offline = false;
  for (const fn of on.online || []) fn();
  await until(() => api.get(it.id)?.state === 'sent', 3000);
  assert.equal(runs.length, 1, 'sent once, right after online');
});
