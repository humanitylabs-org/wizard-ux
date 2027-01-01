import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// James, 22 Oct 2026: Reload waited 5-10 s behind a six-minute voice note's upload + transcription. A tap take whose
// destination is fixed is handed to the outbox; a reload mid-send must finish that SAME send on the new page, once.
const source = readFileSync(new URL('../web/outbox.js', import.meta.url), 'utf8');
const kit = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
const sessionId = 'wizard_philosopher', TASK = '11111111-1111-4111-8111-111111111111';

function client(origin, rows = new Map(), transcribe = async () => ({ text: 'six minutes of philosophy' })) {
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
    localStorage: { getItem: () => null, removeItem() {}, setItem() {} },
    addEventListener() {}, clearTimeout,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref(); timers.add(t); return t; },
    fetch: (path, init) => fetch(origin + path, init),
    WosModels: { snapshot: (_, route) => route, resolveRoute: async route => route },
    WizConfig: { transcribe, voicePrompt: () => '' },
  };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(kit, ctx); vm.runInContext(source, ctx);
  return { api: ctx.WosOutbox, rows, close: () => { for (const t of timers) clearTimeout(t); } };
}
async function until(fn) {
  for (let i = 0; i < 400; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  throw new Error('condition not reached');
}
async function fixture(t, links = () => [200, { tasks: [{ id: TASK }] }], runLost = () => false) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    calls.push({ path: req.url, key: req.headers['idempotency-key'], body: Buffer.concat(chunks).toString() });
    const json = (s, v) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (req.url === '/wizard/files/upload') return json(200, { file: { id: 'drop_voice', filename: 'wizard-voice.aac', mime: 'audio/aac', bytes: 4 } });
    if (req.url === '/wizard/hermes/v1/runs' && runLost()) return json(502, {}); if (req.url === '/wizard/hermes/v1/runs') return json(202, { run_id: 'wizardq_new', status: 'running' });
    if (req.url.startsWith('/tasks/api/tasks/links?')) return json(...links(new URL(req.url, 'http://x').searchParams));
    json(500, { error: 'unexpected' });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  return { origin, calls };
}
const stageTake = (api, extra = {}) => api.stage({ kind: 'reply', sessionId, model: 'm', provider: 'p', audio: new Blob(['aaaa'], { type: 'audio/aac' }),
  intent: 'auto', instructions: 'voice, aimed at this thread', source: 'orb', ...extra });

test('a handed-off voice take survives a reload mid-transcription and is sent exactly once', async t => {
  const f = await fixture(t);
  const page1 = client(f.origin, new Map(), () => new Promise(() => {})); // transcription still running at reload
  const it = await stageTake(page1.api);
  assert.equal(it.state, 'processing');
  assert.equal(await page1.api.handOff(it.id), true);
  assert.equal(page1.api.handedOff(it.id), true);
  page1.close(); // reload

  const page2 = client(f.origin, page1.rows); t.after(page2.close);
  await page2.api.load();
  const sent = await until(() => page2.api.get(it.id)?.state === 'sent' && page2.api.get(it.id));
  assert.equal(sent.text, 'six minutes of philosophy');
  const runs = f.calls.filter(c => c.path === '/wizard/hermes/v1/runs');
  assert.equal(runs.length, 1);
  assert.equal(runs[0].key, it.id);
  const body = JSON.parse(runs[0].body);
  assert.equal(body.session_id, sessionId);
  assert.deepEqual(body.wizard_file_ids, ['drop_voice']);
});

test('a transcript the old page already heard is reused, not transcribed again', async t => {
  const f = await fixture(t);
  const page1 = client(f.origin);
  const it = await stageTake(page1.api);
  await page1.api.handOff(it.id);
  await page1.api.keepTranscript(it.id, 'already heard');
  page1.close();
  let stt = 0;
  const page2 = client(f.origin, page1.rows, async () => { stt++; return { text: 'again' }; }); t.after(page2.close);
  await page2.api.load();
  const sent = await until(() => page2.api.get(it.id)?.state === 'sent' && page2.api.get(it.id));
  assert.equal(sent.text, 'already heard');
  assert.equal(stt, 0);
});

test('an explicit retry after a timeout drops the stale 408, so a reload mid-retry finishes the send', async t => {
  const f = await fixture(t);
  const page1 = client(f.origin, new Map(), () => new Promise(() => {})); // the retried transcription is still running
  const it = await stageTake(page1.api);
  await page1.api.handOff(it.id);
  const row = page1.rows.get(it.id);
  Object.assign(row, { state: 'failed', deliveryRequested: true, attempts: 1, errorStatus: 408, error: 'Transcription timed out · original recording kept. Retry when ready.',
    audioFile: { id: 'drop_voice', name: 'voice.aac', mime: 'audio/aac', bytes: 4 } });
  page1.rows.set(it.id, row); await page1.api.load();
  page1.api.get(it.id) && Object.assign(page1.api.get(it.id), structuredClone(row));
  assert.equal(page1.api.retry(it.id), true);
  const sending = await until(() => page1.rows.get(it.id)?.state === 'sending' && page1.rows.get(it.id));
  assert.equal(sending.errorStatus, 0); assert.equal(sending.error, '');
  page1.close(); // reload while the retry is transcribing

  const page2 = client(f.origin, page1.rows); t.after(page2.close);
  await page2.api.load();
  const sent = await until(() => page2.api.get(it.id)?.state === 'sent' && page2.api.get(it.id));
  assert.equal(sent.text, 'six minutes of philosophy');
});

test('a recovered timed-out transcription releases Working and keeps its original recording', async t => {
  const f = await fixture(t);
  const page1 = client(f.origin); t.after(page1.close);
  const it = await stageTake(page1.api);
  await page1.api.handOff(it.id);
  const row = page1.rows.get(it.id);
  Object.assign(row, {
    state: 'sending', deliveryRequested: true, attempts: 2, errorStatus: 408, error: 'HTTP 408',
    lastAttemptAt: Date.now() - 1000, audioFile: { id: 'drop_voice', name: 'voice.aac', mime: 'audio/aac', bytes: 4 },
  });
  page1.rows.set(it.id, row); page1.close();

  const page2 = client(f.origin, page1.rows, async () => { throw new Error('must not auto retry'); }); t.after(page2.close);
  await page2.api.load();
  const recovered = page2.api.get(it.id);
  assert.equal(recovered.state, 'failed');
  assert.match(recovered.error, /Transcription timed out/);
  assert.equal(recovered.audio.size, 4);
  await new Promise(r => setTimeout(r, 50));
  assert.equal(f.calls.filter(c => c.path === '/wizard/hermes/v1/runs').length, 0);
});

test('held commands and takes never handed off keep the old interrupted-and-kept behaviour', async t => {
  const f = await fixture(t);
  const page1 = client(f.origin);
  const cmd = await stageTake(page1.api, { intent: 'command' });
  assert.equal(await page1.api.handOff(cmd.id), false);
  const plain = await stageTake(page1.api);
  page1.close();
  const page2 = client(f.origin, page1.rows); t.after(page2.close);
  await page2.api.load();
  assert.equal(page2.api.get(cmd.id).state, 'held');
  assert.equal(page2.api.get(plain.id).state, 'failed');
  await new Promise(r => setTimeout(r, 50));
  assert.equal(f.calls.filter(c => c.path === '/wizard/hermes/v1/runs').length, 0);
});

test('a take with no confirmed model route is never handed off', async t => {
  const f = await fixture(t);
  const page1 = client(f.origin); t.after(page1.close);
  const it = await stageTake(page1.api, { model: '', provider: '' });
  assert.equal(await page1.api.handOff(it.id), false);
  assert.equal(page1.api.handedOff(it.id), false);
});

// Reply to one linked task (wizard-ux issue 3378): the run going on may be another task's.
test('a reply to one linked task never steers the running run, typed or as a take a reload finishes; other replies do', async t => {
  const steerRunId = 'wizardq_live', one = TASK, paths = f => f.calls.map(c => c.path.split('?')[0]).filter(x => /\/v1\/runs/.test(x));
  for (const [key, steers] of [['task:' + one, false], ['tasks:' + one, true]]) {
    const reply = { key, label: 'Task', title: 'Welcome line', text: 'Which line?' };
    const typed = await fixture(t), page = client(typed.origin); t.after(page.close);
    await page.api.enqueue({ kind: 'reply', sessionId, model: 'm', provider: 'p', text: 'Keep 2', steerRunId, reply });
    const first = await until(() => paths(typed)[0]);
    assert.equal(/\/steer$/.test(first), steers, `typed ${key}: ${first}`);

    const f = await fixture(t), page1 = client(f.origin, new Map(), () => new Promise(() => {}));
    const it = await stageTake(page1.api, { steerRunId, reply }); await page1.api.handOff(it.id); page1.close(); // reload
    const page2 = client(f.origin, page1.rows); t.after(page2.close); await page2.api.load();
    const then = await until(() => paths(f)[0]);
    assert.equal(/\/steer$/.test(then), steers, `take ${key}: ${then}`);
  }
});

// The one check every sender passes, so none can forget it: typed, said, or a recording a new page recovers.
test('a message for one task leaves only while Tasks still links that task to this chat; else it is kept, never sent to the chat', async t => {
  const reply = { key: 'task:' + TASK, title: 'Welcome line', message: `Ready for review\nTask id: ${TASK}`, task: true }, runs = f => f.calls.filter(c => c.path.startsWith('/wizard/hermes'));
  const senders = {
    typed: async f => { const p = client(f.origin); t.after(p.close); return [p, (await p.api.enqueue({ kind: 'reply', sessionId, model: 'm', provider: 'p', text: 'Keep 2', reply })).id]; },
    'a recording that ended outside the page': async f => { const p = client(f.origin); t.after(p.close); return [p, (await p.api.enqueue({ nativeId: 't1', kind: 'reply', sessionId, model: 'm', provider: 'p', text: '', audio: new Blob(['aaaa'], { type: 'audio/aac' }), reply })).id]; },
    'a take a reload finishes': async f => { const one = client(f.origin, new Map(), () => new Promise(() => {})), it = await stageTake(one.api, { reply }); await one.api.handOff(it.id); one.close(); const p = client(f.origin, one.rows); t.after(p.close); await p.api.load(); return [p, it.id]; },
  };
  for (const [name, send] of Object.entries(senders)) for (const gone of [[200, { tasks: [{ id: TASK.replaceAll('1', '2') }] }], [403, { error: 'no' }], [404, {}]]) {
    let answer = gone; const f = await fixture(t, q => { assert.equal(q.get('chat'), sessionId); return answer; }), [p, id] = await send(f), what = `${name}, ${gone[0]}`;
    const it = await until(() => p.api.get(id)?.state === 'failed' && p.api.get(id));
    assert.match(it.error, /no longer available/, what); assert.equal(runs(f).length, 0, what); assert.ok(it.text, what); if (name !== 'typed') assert.equal(it.audio.size, 4, what);
    assert.ok(!JSON.stringify([it.reply, it.body]).includes('Welcome'), what); assert.ok(!it.body, what + ': Edit stays possible'); assert.equal(p.api.canRetry(id), true, what);
    answer = [200, { tasks: [{ id: TASK }] }]; p.api.retry(id); // his to read again
    await until(() => p.api.get(id)?.state === 'sent'); assert.equal(runs(f).length, 1, what); assert.equal(runs(f)[0].key, id, what);
  }
  // Tasks does not answer, or not with its list: the message waits and is tried again.
  for (const no of [[502, {}], [200, { ok: true }]]) {
    let answer = no; const f = await fixture(t, () => answer), [p, id] = await senders.typed(f);
    const it = await until(() => p.api.get(id)?.state === 'waiting' && p.api.get(id)); assert.match(it.error, /Waiting for Tasks/); assert.ok(it.nextAt > Date.now(), 'tried again by itself'); assert.equal(runs(f).length, 0);
    answer = [200, { tasks: [{ id: TASK }] }]; p.api.retry(id); await until(() => p.api.get(id)?.state === 'sent'); assert.equal(runs(f).length, 1);
  }
  // Signed out is not "gone": it says so, and the quote of the task stays for the retry.
  { let answer = [401, {}]; const f = await fixture(t, () => answer), [p, id] = await senders.typed(f);
    const it = await until(() => p.api.get(id)?.state === 'failed' && p.api.get(id)); assert.match(it.error, /sign-in needed/); assert.ok(it.reply.title === 'Welcome line'); assert.equal(runs(f).length, 0);
    answer = [200, { tasks: [{ id: TASK }] }]; p.api.retry(id); await until(() => p.api.get(id)?.state === 'sent'); assert.equal(runs(f).length, 1); }
  // An earlier try whose answer was lost may have arrived: the message is held without claiming it was not sent, and a
  // retry is the same message under the same key.
  { let answer = [200, { tasks: [{ id: TASK }] }], lost = true; const f = await fixture(t, () => answer, () => lost), [p, id] = await senders.typed(f);
    await until(() => p.api.get(id)?.state === 'waiting'); assert.equal(runs(f).length, 1); const body = p.api.get(id).body; lost = false;
    answer = [200, { tasks: [] }]; p.api.retry(id); const it = await until(() => p.api.get(id)?.state === 'failed' && p.api.get(id)); assert.match(it.error, /may already have arrived/); assert.equal(runs(f).length, 1);
    answer = [200, { tasks: [{ id: TASK }] }]; p.api.retry(id); await until(() => p.api.get(id)?.state === 'sent'); assert.equal(runs(f).length, 2); assert.equal(runs(f)[1].key, id); assert.equal(p.api.get(id).body, body); }
  // Any other message asks Tasks nothing.
  const f = await fixture(t), p = client(f.origin); t.after(p.close); const it = await p.api.enqueue({ kind: 'reply', sessionId, model: 'm', provider: 'p', text: 'Hi', reply: { key: 'tasks:' + TASK, title: 'x' } });
  await until(() => p.api.get(it.id)?.state === 'sent'); assert.ok(!f.calls.some(c => c.path.startsWith('/tasks/')));
});
