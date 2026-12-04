import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// wizard-ux issue 2435 (4 Dec 2026): a voice note whose transcription the box refused the same way on every try
// (502 transcript_seam_unresolved) showed Sending… for 35+ minutes, re-uploaded 6 MB every minute or two, and offered
// no Retry. The real outbox (web/outbox.js) and the real WizConfig.transcribe (web/core/config.js) run here against a
// fake box that answers /wizard/voice/transcribe the way that box did.
const outboxSrc = readFileSync(new URL('../web/outbox.js', import.meta.url), 'utf8');
const configSrc = readFileSync(new URL('../web/core/config.js', import.meta.url), 'utf8');
const sessionId = 'wizard_voice_thread';
const BOOT = { bootstrap: 1, settings: {}, capabilities: { voice: true }, endpoints: { transcribe: '/wizard/voice/transcribe' } };

function client(origin, rows, { restart = null } = {}) {
  const timers = new Set(), on = {};
  const indexedDB = { open() {
    const r = {};
    queueMicrotask(() => {
      r.result = { close() {}, objectStoreNames: { contains: () => true }, transaction() {
        const tx = { objectStore() { return {
          getAll() { return { result: [...rows.values()].map(x => ({ ...x })) }; },
          put(value) { rows.set(value.id, { ...value }); return {}; },
          delete(id) { rows.delete(id); return {}; },
        }; } };
        setImmediate(() => tx.oncomplete?.()); return tx;
      } }; r.onsuccess();
    }); return r;
  } };
  const ctx = { console, Blob, AbortController, AbortSignal, indexedDB, crypto: { randomUUID }, performance, FormData, URL, Intl, Event, CustomEvent, dispatchEvent() {},
    document: { documentElement: { dataset: {} }, body: null, addEventListener() {} },
    // The box's bootstrap: voice goes to /wizard/voice/transcribe, as on the phone in the issue.
    localStorage: { getItem: k => k === 'wux.bootstrap.v1' ? JSON.stringify(BOOT) : null, removeItem() {}, setItem() {} },
    addEventListener(type, fn) { on[type] = fn; }, clearTimeout,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref?.(); timers.add(t); return t; },
    fetch: (path, init) => fetch(new URL(path, origin), init),
    location: { origin, pathname: '/', search: '' },
    WosModels: { snapshot: (_, route) => route, resolveRoute: async route => route },
    WizReach: { restart: () => restart?.() || null },
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.runInNewContext(configSrc, ctx);
  ctx.WizConfig.TRANSCRIBE_RETRY_MS = 0; // config.js's own restart ride-out is covered by transcribe-retry-restart.test.mjs
  vm.runInNewContext(outboxSrc, ctx);
  return { api: ctx.WosOutbox, wake: () => on.online?.(), close: () => { for (const t of timers) clearTimeout(t); } };
}
async function until(fn, tries = 600) {
  for (let i = 0; i < tries; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  throw new Error('condition not reached');
}
// answer(n): how the box answers the n-th transcription upload: [status, json body] or null for words.
async function box(t, answer) {
  const calls = [];
  const server = createServer(async (req, res) => {
    for await (const _ of req) {}
    calls.push(req.url);
    const json = (s, v) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(v === undefined ? '' : JSON.stringify(v)); };
    if (req.url === '/wizard/v1/bootstrap') return json(200, BOOT);
    if (req.url === '/wizard/files/upload') return json(200, { file: { id: 'wf_take', filename: 'wizard-voice.m4a', mime: 'audio/mp4', bytes: 4 } });
    if (req.url === '/wizard/voice/transcribe') {
      const a = answer(calls.filter(c => c === req.url).length);
      return a ? json(a[0], a[1]) : json(200, { text: 'the words at last' });
    }
    if (req.url.startsWith('/wizard/hermes/v1/runs')) return json(202, { run_id: 'wizardq_sent', status: 'running' });
    json(404, { error: 'not_found' });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  return { origin: `http://127.0.0.1:${server.address().port}`, calls, stt: () => calls.filter(c => c === '/wizard/voice/transcribe').length };
}
function take(extra = {}) {
  const id = 'wos-' + randomUUID();
  return [id, { id, kind: 'reply', sessionId, model: 'm', provider: 'p', intent: 'message', deliveryRequested: true, state: 'queued',
    attempts: 0, nextAt: 0, createdAt: Date.now(), updatedAt: Date.now(), audioType: 'audio/mp4',
    audio: new Blob(['aaaa'], { type: 'audio/mp4' }), text: '', typed: '', files: [], ...extra }];
}
// Each automatic try waits its backoff; the test skips the wait the way coming back online does.
async function triesUntil(page, f, n) { for (let i = 0; i < 40 && f.stt() < n; i++) { page.wake(); await new Promise(r => setTimeout(r, 20)); } }

const SEAM = [502, { error: 'transcript_seam_unresolved' }];

test('the same transcription refusal three times in a row ends Not sent with the reason, audio kept, no more uploads', async t => {
  const f = await box(t, () => SEAM);
  const rows = new Map([take()]); const [id] = [...rows.keys()];
  const page = client(f.origin, rows); t.after(page.close);
  await page.api.load();
  await triesUntil(page, f, 3);
  const it = await until(() => page.api.get(id)?.state === 'failed' && page.api.get(id));
  assert.equal(f.stt(), 3);
  assert.match(it.error, /transcript_seam_unresolved/);
  assert.match(it.error, /recording kept/);
  assert.ok(it.audio, 'the recording stays on the device');
  assert.equal(page.api.canRetry(id), true, 'the row offers Retry');
  // Nothing wakes it again: no fourth upload, coming back online or not.
  for (let i = 0; i < 5; i++) { page.wake(); await new Promise(r => setTimeout(r, 20)); }
  assert.equal(f.stt(), 3);
  assert.equal(f.calls.some(c => c.startsWith('/wizard/hermes/v1/runs')), false);
});

test('a reload does not revive it; Retry makes exactly one attempt', async t => {
  const f = await box(t, () => SEAM);
  const rows = new Map([take()]); const [id] = [...rows.keys()];
  const first = client(f.origin, rows); t.after(first.close);
  await first.api.load();
  await triesUntil(first, f, 3);
  await until(() => first.api.get(id)?.state === 'failed');
  first.close();
  // A new page reads the saved item (the phone reloading WizardOS).
  const again = client(f.origin, rows); t.after(again.close);
  await again.api.load();
  for (let i = 0; i < 5; i++) { again.wake(); await new Promise(r => setTimeout(r, 20)); }
  assert.equal(again.api.get(id).state, 'failed', 'still Not sent after a reload');
  assert.equal(f.stt(), 3, 'no upload after a reload');
  assert.equal(again.api.retry(id), true);
  await until(() => f.stt() === 4 && again.api.get(id)?.state === 'failed');
  for (let i = 0; i < 5; i++) { again.wake(); await new Promise(r => setTimeout(r, 20)); }
  assert.equal(f.stt(), 4, 'one Retry is one attempt');
});

test('Retry after the transcriber recovers sends the words', async t => {
  let healthy = false;
  const f = await box(t, () => healthy ? null : SEAM);
  const rows = new Map([take()]); const [id] = [...rows.keys()];
  const page = client(f.origin, rows); t.after(page.close);
  await page.api.load();
  await triesUntil(page, f, 3);
  await until(() => page.api.get(id)?.state === 'failed');
  healthy = true;
  page.api.retry(id);
  const sent = await until(() => page.api.get(id)?.state === 'sent' && page.api.get(id));
  assert.equal(sent.text, 'the words at last');
});

test('gateway 502s with no service answer (an Agent Service restart) keep retrying', async t => {
  const f = await box(t, () => [502, undefined]);
  const rows = new Map([take()]); const [id] = [...rows.keys()];
  const page = client(f.origin, rows); t.after(page.close);
  await page.api.load();
  await triesUntil(page, f, 5);
  assert.ok(f.stt() >= 5);
  assert.equal(page.api.get(id).state, 'waiting');
});

test('during a known Agent Service restart even a coded 502 keeps retrying', async t => {
  const f = await box(t, () => SEAM);
  const rows = new Map([take()]); const [id] = [...rows.keys()];
  const page = client(f.origin, rows, { restart: () => ({ phase: 'restarting' }) }); t.after(page.close);
  await page.api.load();
  await triesUntil(page, f, 5);
  assert.ok(f.stt() >= 5);
  assert.equal(page.api.get(id).state, 'waiting');
});

test('a blip between refusals (a drop, a bare gateway 502, a write-guard 429) neither counts nor resets', async t => {
  const blips = { 2: [429, { error: { code: 'write_paused', message: 'Wizard paused this write for 30 s' } }], 3: [502, undefined], 4: [504, undefined] };
  const f = await box(t, n => blips[n] || SEAM);
  const rows = new Map([take()]); const [id] = [...rows.keys()];
  const page = client(f.origin, rows); t.after(page.close);
  await page.api.load();
  await triesUntil(page, f, 6);
  const it = await until(() => page.api.get(id)?.state === 'failed' && page.api.get(id));
  assert.equal(f.stt(), 6, 'refused, three blips, refused, refused');
  assert.match(it.error, /transcript_seam_unresolved, 3 tries/);
});

test('different errors in a row are not the same failure: it keeps retrying', async t => {
  const f = await box(t, n => [502, { error: n % 2 ? 'transcript_seam_unresolved' : 'upstream_unavailable' }]);
  const rows = new Map([take()]); const [id] = [...rows.keys()];
  const page = client(f.origin, rows); t.after(page.close);
  await page.api.load();
  await triesUntil(page, f, 5);
  assert.ok(f.stt() >= 5);
  assert.equal(page.api.get(id).state, 'waiting');
});
