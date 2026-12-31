import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

// Synthetic browser custody, not inference. The real affected thread's content-free metadata
// is model=gpt-6.1-sol, provider=null; the chip can resolve that while a saved row cannot.
const read = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');
function fixture() {
  const rows = new Map(), calls = [], timers = new Set();
  const session = { id: 'synthetic-model-only', model: 'gpt-6.1-sol', provider: '' };
  let rejecting = false;
  const f = {}; // f.options: the box's model/options answer (null = 503); unset = not part of the test
  const indexedDB = { open() {
    const r = {};
    queueMicrotask(() => {
      r.result = { close() {}, objectStoreNames: { contains: () => true }, transaction() {
        const tx = { objectStore: () => ({
          getAll: () => ({ result: [...rows.values()].map(value => structuredClone(value)) }),
          put: value => { rows.set(value.id, structuredClone(value)); return {}; },
          delete: id => { rows.delete(id); return {}; }
        }) }; setImmediate(() => tx.oncomplete?.()); return tx;
      } }; r.onsuccess();
    }); return r;
  } };
  const c = { console, Blob, AbortController, AbortSignal, indexedDB, crypto: { randomUUID },
    document: { documentElement: { dataset: {} }, body: null, addEventListener() {} },
    localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
    addEventListener() {}, clearTimeout,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref(); timers.add(t); return t; },
    WizLive: { session: id => id === session.id ? session : null, agentOf: () => '' },
    async fetch(url, init = {}) {
      if (/\/wizard\/v1\/model-guidance$|model-guidance\.json$/.test(String(url))) throw Error('Synthetic: no guidance feed in this fixture');
      if (url.endsWith('/api/model/options') && f.options !== undefined) {
        if (!f.options) return { ok: false, status: 503, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => f.options };
      }
      if (f.options !== undefined && /\/api\/(status|accounts)$/.test(url)) return { ok: false, status: 404, json: async () => ({}) };
      if (f.options !== undefined && /\/api\/sessions(\?|$)/.test(url)) return { ok: true, status: 200, json: async () => ({ ok: true }) };
      calls.push({ url, method: init.method || 'GET', body: init.body, key: init.headers?.['Idempotency-Key'] });
      if (!/\/v1\/runs(\?|$)/.test(url)) throw Error('Unexpected network: ' + url);
      return { ok: !rejecting, status: rejecting ? 400 : 202, json: async () => rejecting ? { error: 'Synthetic pre-admission rejection' } : { run_id: 'synthetic-run', status: 'queued' } };
    }
  }; c.window = c; vm.createContext(c);
  vm.runInContext(read('core/chat-models.js'), c);
  const m = c.WosModels; m.ready = true; m.at = Date.now();
  m.options = [
    { value: 'gpt-6.1-sol', provider: 'openai-codex', isGlobalDefault: true },
    { value: 'unique-model', provider: 'unique-provider' },
    { value: 'ambiguous-model', provider: 'provider-a' },
    { value: 'ambiguous-model', provider: 'provider-b' },
    { value: 'other-model', provider: 'other-provider' },
  ];
  vm.runInContext(read('outbox.js'), c);
  return Object.assign(f, { c, session, rows, calls, reject: v => { rejecting = v; }, close: () => timers.forEach(clearTimeout) });
}
const pause = () => new Promise(r => setTimeout(r, 10));
async function settled(f, id) {
  for (let i = 0; i < 100; i++) { const it = f.c.WosOutbox.get(id); if (['sent', 'failed'].includes(it?.state)) return it; await pause(); }
  throw Error('Synthetic send did not settle');
}
async function failedRow(f, extra = {}) {
  await f.c.WosOutbox.load();
  const it = { id: 'wos-' + randomUUID(), kind: 'reply', sessionId: f.session.id, text: 'Synthetic typed reply',
    state: 'failed', error: 'No confirmed model route · choose a model before retrying',
    model: f.session.model, provider: '', createdAt: Date.now(), attempts: 1, durable: true, ...extra };
  f.c.WosOutbox._items.set(it.id, it); return it;
}

test('typed model-only reply already captures the chip route in the shared enqueue owner', async t => {
  const f = fixture(); t.after(f.close);
  const chip = f.c.WosModels.snapshot(f.session.id);
  const it = await f.c.WosOutbox.enqueue({ kind: 'reply', sessionId: f.session.id, text: 'Synthetic fresh typed reply' });
  assert.equal((await settled(f, it.id)).state, 'sent');
  const wire = JSON.parse(f.calls.at(-1).body);
  assert.equal(wire.model, chip.model); assert.equal(wire.provider, chip.provider);
  assert.equal(wire.require_model_lock, true); assert.equal(wire.session_id, f.session.id);
});

test('Retry repairs an unfrozen saved model-only typed reply using the chip owner, preserving identity/text', async t => {
  const f = fixture(); t.after(f.close); const it = await failedRow(f);
  const before = { id: it.id, text: it.text, sessionId: it.sessionId };
  assert.equal(f.c.WosModels.snapshot(it.sessionId).provider, 'openai-codex');
  assert.equal(f.c.WosOutbox.retry(it.id), true);
  assert.equal((await settled(f, it.id)).state, 'sent');
  const wire = JSON.parse(f.calls.at(-1).body);
  assert.equal(wire.model, 'gpt-6.1-sol'); assert.equal(wire.provider, 'openai-codex');
  assert.equal(wire.input, before.text); assert.equal(wire.session_id, before.sessionId);
  assert.equal(f.calls.at(-1).key, before.id); assert.equal(f.calls.length, 1);
});

test('Retry resolves only the saved model, never the newer chip or global default', async t => {
  const f = fixture(); t.after(f.close); const it = await failedRow(f, { model: 'unique-model' });
  f.c.WosModels.selections.set(it.sessionId, { model: 'other-model', provider: 'other-provider', version: 27 });
  assert.equal(f.c.WosOutbox.retry(it.id), true); assert.equal((await settled(f, it.id)).state, 'sent');
  const wire = JSON.parse(f.calls.at(-1).body);
  assert.equal(wire.model, 'unique-model'); assert.equal(wire.provider, 'unique-provider');
});

for (const extra of [
  { model: '' }, { model: 'ambiguous-model' }, { model: 'unlisted-model' },
  { body: JSON.stringify({ session_id: 'synthetic-model-only', input: 'Frozen original' }) },
  { steerBody: '{"input":"Frozen steer original"}' }, { agent: 'private-fixture' },
]) test('unverifiable/frozen/routed saved message stays unsent: ' + JSON.stringify(extra), async t => {
  const f = fixture(); t.after(f.close); const it = await failedRow(f, extra);
  const original = { model: it.model, provider: it.provider, body: it.body, steerBody: it.steerBody };
  f.c.WosOutbox.retry(it.id); await settled(f, it.id);
  assert.equal(it.state, 'failed'); assert.equal(f.calls.length, 0);
  assert.deepEqual({ model: it.model, provider: it.provider, body: it.body, steerBody: it.steerBody }, original);
});

test('pending picker acknowledgement cannot supply the missing provider', async t => {
  const f = fixture(); t.after(f.close); const it = await failedRow(f);
  f.c.WosModels.pending.set(it.sessionId, Promise.resolve());
  f.c.WosOutbox.retry(it.id); await settled(f, it.id);
  assert.equal(it.state, 'failed'); assert.equal(it.provider, ''); assert.equal(f.calls.length, 0);
});

test('once frozen, rejection/retry retains exact route, body bytes and idempotency key', async t => {
  const f = fixture(); t.after(f.close); f.reject(true); const it = await failedRow(f);
  f.c.WosOutbox.retry(it.id); await settled(f, it.id);
  assert.equal(it.state, 'failed'); assert.equal(f.calls.length, 1); const first = f.calls[0];
  f.session.model = 'other-model'; f.session.provider = 'other-provider'; f.reject(false);
  f.c.WosOutbox.retry(it.id); assert.equal((await settled(f, it.id)).state, 'sent');
  assert.equal(f.calls[1].body, first.body); assert.equal(f.calls[1].key, first.key);
});

// wizard-ux issue 1973: a reply in a thread whose model this phone can't route (the model list failed, or the model is
// not in it) goes with no model and provider, and the Agent Service runs it on the thread's saved route (model lock).
test('a reply the phone cannot route goes on the thread\'s saved route, and Retry resends the same bytes', async t => {
  const f = fixture(); t.after(f.close);
  f.session.model = 'lock-only-model'; // the thread's saved model, not in this phone's list
  const it = await f.c.WosOutbox.enqueue({ kind: 'reply', sessionId: f.session.id, text: 'Tapped Done · Workout' });
  assert.equal((await settled(f, it.id)).state, 'sent');
  const wire = JSON.parse(f.calls.at(-1).body);
  assert.ok(!('model' in wire) && !('provider' in wire), 'no route on the wire');
  assert.equal(wire.require_model_lock, true); assert.equal(wire.session_id, f.session.id);
  // A box with no saved route refuses it (400): the thread says what to do; Retry sends the same bytes once one exists.
  const g = fixture(); t.after(g.close); g.session.model = 'lock-only-model'; g.reject(true);
  const failed = await g.c.WosOutbox.enqueue({ kind: 'reply', sessionId: g.session.id, text: 'Tapped Done · Read' });
  assert.equal((await settled(g, failed.id)).state, 'failed');
  assert.match(failed.error, /tap the model name, pick one, then Retry/);
  g.reject(false); g.c.WosOutbox.retry(failed.id);
  assert.equal((await settled(g, failed.id)).state, 'sent');
  assert.equal(g.calls.at(-1).body, g.calls[0].body); assert.equal(g.calls.at(-1).key, g.calls[0].key);
});

// wizard-ux issue 3281: a new chat saved while the box couldn't give its model list has no model and provider. Retry
// takes the box's default route once the list can be read; until then the message waits and goes by itself.
const OPTIONS = { model: 'gpt-6.1-sol', provider: 'openai-codex', providers: [
  { slug: 'openai-codex', authenticated: true, models: ['gpt-6.1-sol', 'gpt-6.3-astra'] }] };
const WAITING = 'Waiting for your Wizard · sends by itself';
function stalled(t, options = null) {
  const f = fixture(); t.after(f.close); f.options = options;
  Object.assign(f.c.WosModels, { ready: false, at: 0, options: [] });
  return f;
}
async function state(f, id, want) {
  for (let i = 0; i < 600; i++) { const it = f.c.WosOutbox.get(id); if (it?.state === want) return it; await pause(); }
  throw Error(`Never ${want}: ` + JSON.stringify(f.c.WosOutbox.get(id)));
}
const newRow = (f, extra) => failedRow(f, { kind: 'new', sessionId: 'synthetic-new', text: 'Synthetic new chat', model: '', attempts: 0, ...extra });

test('Retry on a held new chat takes the current default route, saves it and delivers', async t => {
  const f = stalled(t, OPTIONS), it = await newRow(f);
  assert.equal(f.c.WosOutbox.retry(it.id), true);
  await state(f, it.id, 'sent');
  const wire = JSON.parse(f.calls.at(-1).body);
  assert.equal(wire.model, 'gpt-6.1-sol'); assert.equal(wire.provider, 'openai-codex');
  assert.equal(wire.input, 'Synthetic new chat'); assert.equal(wire.session_id, 'synthetic-new');
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].key, it.id);
});

test('a held new chat stays queued while the model list is unavailable, and goes by itself once it loads', async t => {
  const f = stalled(t), it = await newRow(f);
  f.c.WosOutbox.retry(it.id);
  const waiting = await state(f, it.id, 'waiting');
  assert.equal(waiting.error, WAITING); assert.equal(f.c.WosOutbox.routeWait(waiting), WAITING);
  assert.equal(waiting.text, 'Synthetic new chat'); assert.equal(f.rows.get(it.id).state, 'waiting');
  assert.equal(f.calls.length, 0); assert.equal(f.c.WosOutbox.canRetry(it.id), true);
  f.options = OPTIONS; // the box is back; nobody taps anything
  await state(f, it.id, 'sent');
  assert.equal(JSON.parse(f.calls.at(-1).body).model, 'gpt-6.1-sol');
  assert.equal(f.c.WosOutbox.routeWait(it), '');
});

test('a new chat first sent while the model list is unavailable waits instead of failing', async t => {
  const f = stalled(t);
  const it = await f.c.WosOutbox.enqueue({ kind: 'new', text: 'Synthetic fresh new chat' });
  assert.equal((await state(f, it.id, 'waiting')).error, WAITING); assert.equal(f.calls.length, 0);
  f.options = OPTIONS; f.c.WosOutbox.retry(it.id); await state(f, it.id, 'sent');
  assert.equal(JSON.parse(f.calls.at(-1).body).provider, 'openai-codex');
});

test('a held new chat keeps the model it was written for, never the default', async t => {
  const f = stalled(t, OPTIONS), it = await newRow(f, { model: 'gpt-6.3-astra' });
  f.c.WosOutbox.retry(it.id); await state(f, it.id, 'sent');
  assert.equal(JSON.parse(f.calls.at(-1).body).model, 'gpt-6.3-astra');
});

test('a held new chat whose own model is gone, or belongs to another agent, is not sent on a different one', async t => {
  const f = stalled(t, OPTIONS), it = await newRow(f, { model: 'unlisted-model' });
  f.c.WosOutbox.retry(it.id); await state(f, it.id, 'failed');
  assert.match(it.error, /Edit it to send it again/); assert.equal(it.model, 'unlisted-model'); assert.equal(f.calls.length, 0);
  const g = stalled(t, OPTIONS), row = await newRow(g, { model: 'gpt-6.3-astra' });
  const agent = { id: 'private-fixture', label: 'Private', model: { model: 'private-model', provider: 'private-provider' } };
  g.c.WosAgents = { list: [agent], ready: true, error: '', async load() {}, isOther: id => id === agent.id, get: id => id === agent.id ? agent : null,
    mainRoute: () => agent, allows: (a, m) => m === a.model.model, route: a => ({ ...a.model, agent: a.id }) };
  g.c.WosOutbox.retry(row.id); await state(g, row.id, 'failed');
  assert.equal(row.model, 'gpt-6.3-astra'); assert.equal(row.agent || '', ''); assert.equal(g.calls.length, 0);
});

test('a box with a model list but no default fails in words the owner can act on', async t => {
  const f = stalled(t, { providers: [] }), it = await newRow(f);
  f.c.WosOutbox.retry(it.id); await state(f, it.id, 'failed');
  assert.match(it.error, /connect an AI, then Retry/); assert.equal(f.calls.length, 0);
  f.options = OPTIONS; f.c.WosOutbox.retry(it.id); await state(f, it.id, 'sent');
});

test('a held new chat goes to the private default agent, and waits while the agent list is unknown', async t => {
  const f = stalled(t, OPTIONS), it = await newRow(f);
  const agent = { id: 'private-fixture', label: 'Private', model: { model: 'private-model', provider: 'private-provider' } };
  const AG = f.c.WosAgents = { list: [], ready: true, error: 'Agents unavailable (503)', async load() {}, isOther: id => !!id && id !== 'hermes',
    get: id => AG.list.find(a => a.id === id) || null, mainRoute: () => AG.list[0] || null, allows: (a, m) => m === a.model.model,
    route: a => ({ ...a.model, agent: a.id }) };
  f.c.WosOutbox.retry(it.id); await state(f, it.id, 'waiting'); assert.equal(f.calls.length, 0);
  AG.list = [agent]; AG.error = ''; f.c.WosOutbox.retry(it.id); await state(f, it.id, 'sent');
  const wire = JSON.parse(f.calls.at(-1).body);
  assert.equal(wire.model, 'private-model'); assert.equal(wire.agent, 'private-fixture');
});
