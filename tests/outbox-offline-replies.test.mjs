// Offline replies (humanitylabs-org/wizard-ux#3133, switch wizard/offline-replies, off by default): the delivery side.
// The real web/outbox.js runs here in node:vm against a real HTTP server that can be "offline" (every request's
// connection dropped), answer with an error, or take a run and lose its answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';

const source = readFileSync(new URL('../web/outbox.js', import.meta.url), 'utf8');
const SWITCH = 'wizard/offline-replies';
const T0 = Date.now() - 60e3;

function client(origin, rows, { on, net }) {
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
    navigator: { get onLine() { return net.online; } },
    document: { documentElement: { dataset: { tweaks: on ? SWITCH : '' } }, body: null, addEventListener() {} },
    localStorage: { getItem: () => null, removeItem() {}, setItem() {} }, addEventListener() {}, clearTimeout,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref(); timers.add(t); return t; },
    fetch: (path, init) => fetch(origin + path, init),
    WosModels: { snapshot: (_, route) => route, resolveRoute: async route => route },
    WizConfig: { transcribe: async () => ({ text: '' }), voicePrompt: () => '' },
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
const nap = ms => new Promise(r => setTimeout(r, ms));
// net.mode: 'offline' drops every connection; 'error' answers 503; 'lose' takes a run, then drops its answer once.
async function fixture(t, { on, items = [] }) {
  const net = { online: true, mode: 'up', inFlight: 0, overlap: 0 };
  const runs = [], seen = new Set(), rows = new Map(items.map(x => [x.id, structuredClone(x)]));
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    if (net.mode === 'offline') return req.socket.destroy();
    if (net.mode === 'error') { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end('{"error":"down"}'); }
    if (!req.url.startsWith('/wizard/hermes/v1/runs')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{}'); }
    const key = req.headers['idempotency-key'], body = JSON.parse(Buffer.concat(chunks).toString());
    if (net.inFlight) net.overlap++;
    net.inFlight++;
    // The box keeps one run per Idempotency-Key: a repeat is answered, never posted again.
    if (!seen.has(key)) { seen.add(key); runs.push({ key, session: body.session_id, input: body.input, url: req.url, agent: body.agent || '', model: body.model }); }
    await nap(40);
    net.inFlight--;
    if (net.mode === 'lose') { net.mode = 'up'; return req.socket.destroy(); }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ run_id: 'run-' + key }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const page = client(`http://127.0.0.1:${server.address().port}`, rows, { on, net });
  t.after(async () => { page.close(); server.closeAllConnections(); await new Promise(r => server.close(r)); });
  await page.api.load();
  return { ...page, net, runs };
}
const reply = (api, sessionId, text) => api.enqueue({ kind: 'reply', sessionId, text, model: 'm', provider: 'p' });
async function writeOffline(f) {
  f.net.online = false; f.net.mode = 'offline';
  const out = [];
  for (const [sid, text] of [['chat-a', 'one'], ['chat-b', 'two'], ['chat-a', 'three']]) { out.push(await reply(f.api, sid, text)); await nap(5); }
  await until(() => out.every(it => f.api.get(it.id)?.state === 'waiting'));
  return out;
}
const back = f => { f.net.online = true; f.net.mode = 'up'; return f.api.retryAll(); };

test('switch on: replies written offline go one at a time, in the order written, across chats, each once', async t => {
  const f = await fixture(t, { on: true });
  const out = await writeOffline(f);
  assert.ok(out.every(it => f.api.get(it.id).offlineQueued), 'marked as written offline');
  assert.ok(out.every(it => f.api.offlineWaiting(it.id)), 'each shown as waiting to send');
  assert.equal(back(f), 3);
  await until(() => out.every(it => f.api.get(it.id)?.state === 'sent'));
  assert.deepEqual(f.runs.map(r => r.input), ['one', 'two', 'three']);
  assert.equal(f.net.overlap, 0, 'never two at once');
});

test('switch off: nothing is marked, and the two chats send side by side as on main', async t => {
  const f = await fixture(t, { on: false });
  const out = await writeOffline(f);
  assert.ok(out.every(it => !f.api.get(it.id).offlineQueued));
  assert.ok(out.every(it => !f.api.offlineWaiting(it.id)));
  assert.equal(f.api.pause(out[0].id), false, 'no Edit hold with the switch off');
  back(f);
  await until(() => out.every(it => f.api.get(it.id)?.state === 'sent'));
  assert.equal(f.runs.length, 3);
});

test('switch on: the connection cut after the box took a reply: the retry carries the same key, no duplicate', async t => {
  const f = await fixture(t, { on: true });
  const out = await writeOffline(f);
  f.net.online = true; f.net.mode = 'lose'; f.api.retryAll();
  await until(() => f.runs.length >= 1 && f.net.mode === 'up');
  const first = f.api.get(out[0].id);
  await until(() => ['waiting', 'sent'].includes(f.api.get(out[0].id)?.state) && f.runs.length >= 1);
  if (first.state !== 'sent') assert.equal(first.postLeft, true, 'its request may have reached Wizard: no Edit for it');
  f.api.retryAll();
  await until(() => out.every(it => f.api.get(it.id)?.state === 'sent'), 6000);
  assert.deepEqual(f.runs.map(r => r.input), ['one', 'two', 'three'], 'each posted once');
});

test('switch on: an attempt begun with no connection never left, so its reply can still be edited', async t => {
  const f = await fixture(t, { on: true });
  const [one] = await writeOffline(f);
  assert.ok(!f.api.get(one.id).postLeft);
  assert.equal(f.api.pause(one.id), true, 'held for Edit');
  f.net.online = true; f.net.mode = 'up';
  assert.equal(f.api.retry(one.id), false, 'a held reply is not sent');
  await nap(150);
  assert.ok(!f.runs.some(r => r.input === 'one'));
  f.api.resume(one.id); f.api.retryAll();
  await until(() => f.api.get(one.id)?.state === 'sent');
  assert.equal(f.runs.filter(r => r.input === 'one').length, 1);
});

test('switch on: a box that keeps answering with an error ends Couldn’t send after the automatic tries; off keeps waiting', async t => {
  for (const on of [true, false]) {
    const row = { id: 'wos-err-' + on, kind: 'reply', intent: 'message', sessionId: 'chat-a', text: 'stuck', model: 'm', provider: 'p',
      createdAt: T0, updatedAt: T0, state: 'queued', nextAt: 0, attempts: 5, offlineQueued: on };
    const f = await fixture(t, { on, items: [row] });
    f.net.mode = 'error'; f.api.pump();
    await until(() => f.api.get(row.id)?.attempts >= 6 && f.api.get(row.id)?.state !== 'sending');
    assert.equal(f.api.get(row.id).state, on ? 'failed' : 'waiting');
    // Wizard answered (503): the run was not taken, so the Couldn't send row may offer Delete and Edit again.
    assert.ok(!f.api.get(row.id).postLeft);
  }
});

test('switch on: a voice note waiting for the box’s voice never holds the replies written after it', async t => {
  const voice = { id: 'wos-voice', kind: 'reply', intent: 'message', sessionId: 'chat-v', model: 'm', provider: 'p', createdAt: T0, updatedAt: T0,
    state: 'waiting', waitingFor: 'voice', nextAt: Date.now() + 60e3, attempts: 1, offlineQueued: true, audioType: 'audio/aac', audio: new Blob(['aa'], { type: 'audio/aac' }) };
  const text = { id: 'wos-text', kind: 'reply', intent: 'message', sessionId: 'chat-b', text: 'after the voice note', model: 'm', provider: 'p',
    createdAt: T0 + 1000, updatedAt: T0, state: 'waiting', nextAt: 0, attempts: 1, offlineQueued: true };
  const f = await fixture(t, { on: true, items: [voice, text] });
  f.api.pump();
  await until(() => f.api.get('wos-text')?.state === 'sent');
  assert.deepEqual(f.runs.map(r => r.input), ['after the voice note']);
});

test('switch on: a reply to a routed agent’s thread waits and goes back to that agent, in order with main-agent replies', async t => {
  const f = await fixture(t, { on: true });
  f.net.online = false; f.net.mode = 'offline';
  const main = await reply(f.api, 'chat-main', 'to the main agent'); await nap(5);
  const routed = await f.api.enqueue({ kind: 'reply', sessionId: 'chat-routed', agent: 'philosopher', text: 'to Philosopher', model: 'pm', provider: 'pp' });
  await until(() => [main, routed].every(it => f.api.get(it.id)?.state === 'waiting'));
  assert.ok(f.api.offlineWaiting(routed.id) && f.api.get(routed.id).offlineQueued);
  back(f);
  await until(() => [main, routed].every(it => f.api.get(it.id)?.state === 'sent'));
  assert.deepEqual(f.runs.map(r => r.input), ['to the main agent', 'to Philosopher']);
  const r = f.runs[1];
  assert.match(r.url, /[?&]agent=philosopher\b/, 'sent to the routed agent');
  assert.equal(r.agent, 'philosopher');
  assert.equal(r.model, 'pm', 'on the route it was written with');
  assert.equal(f.runs[0].agent, '');
});
