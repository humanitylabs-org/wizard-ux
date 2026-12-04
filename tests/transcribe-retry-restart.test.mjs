// A take that finishes while the Agent Service restarts rides the restart out (wizard-ux#2429): the real
// WizConfig.transcribe (web/core/config.js) retries 502/503/504 and a network error before any answer, within its
// retry budget, and the real dictation part (web/app-transcribe.js) then inserts the words once and never keeps the
// audio in Cancelled recordings. A refusal (4xx), the caller's abort and an outage longer than the budget still fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// The real config.js against a box whose transcriber answers from `answers` in turn (the last one repeats).
async function config(answers, budget = 5000) {
  const hits = [];
  const ctx = {
    console, Date, Intl, performance, FormData, AbortController, setTimeout, clearTimeout, CustomEvent: class {},
    document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    dispatchEvent() {}, location: new URL('https://wizard.example/wizard-os-home/'),
    fetch: async (url, init = {}) => {
      if (url === '/wizard/v1/bootstrap') return json({ bootstrap: 1, capabilities: { voice: true }, endpoints: { transcribe: '/wizard/voice/transcribe' }, settings: {} });
      if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      const a = answers[Math.min(hits.length, answers.length - 1)]; hits.push(a);
      if (a === 'drop') throw new TypeError('Failed to fetch');
      return typeof a === 'number' ? new Response('', { status: a }) : json({ text: a });
    },
  };
  ctx.window = ctx; vm.runInNewContext(read('web/core/config.js'), ctx); await ctx.WizConfig.ready;
  ctx.WizConfig.TRANSCRIBE_RETRY_MS = budget;
  return { C: ctx.WizConfig, hits };
}
const audio = () => new Blob(['x'.repeat(4000)], { type: 'audio/aac' });

// The phone shell's dictation part, with the real config's transcribe and a recording field.
function dictation(C) {
  const log = [], toasts = [], field = { value: '' };
  const window = { WizCore: {}, localStorage: { getItem: () => null, setItem() {} },
    WosCancelled: { retainWeb: async () => (log.push('retained'), true) }, WizConfig: C };
  vm.runInNewContext(read('web/app-transcribe.js'), { window, setTimeout, clearTimeout, AbortController, Blob, Promise, String, JSON, Object, Date });
  const V = { captureEpoch: 1, acc: 2400, field: null };
  const T = window.WizCore.appParts.transcribe({ V, OUTBOX: { TRANSCRIBE_TIMEOUT_MS: 10000, remove: async () => {} },
    FIELDS: { insert: (_, t) => { field.value += t; log.push('inserted'); return true; } },
    recDone: () => {}, setVoice: () => {}, showDictationCopy: () => log.push('copy'), toast: (_, t) => toasts.push(t), txHide() {} });
  return { log, toasts, field, take: id => { V.field = { release() {} }; return T.transcribeDictation([audio()], id); } };
}

test('502, 502, then 200: the words are inserted once and the audio is never kept as cancelled', async () => {
  const { C, hits } = await config([502, 502, 'See you at eight']);
  const d = dictation(C);
  await d.take('take-1');
  assert.equal(d.field.value, 'See you at eight');
  assert.deepEqual(d.log, ['inserted']);
  assert.equal(hits.length, 3);
  assert.deepEqual(d.toasts, []);
});

test('503, 504 and a dropped connection are retried too', async () => {
  const { C, hits } = await config([503, 'drop', 504, 'ok'], 8000);
  assert.equal((await C.transcribe(audio())).text, 'ok');
  assert.equal(hits.length, 4);
});

test('502 for longer than the budget still keeps the audio and shows the existing toast', async () => {
  const { C, hits } = await config([502], 2500);
  const d = dictation(C), t0 = Date.now();
  await d.take('take-2');
  assert.deepEqual(d.log, ['retained']);
  assert.equal(d.field.value, '');
  assert.match(d.toasts[0], /Cancelled recordings/);
  assert.ok(hits.length > 1 && Date.now() - t0 < 5000, `${hits.length} tries in ${Date.now() - t0} ms`);
});

test('a refusal (4xx) or another 5xx fails at once, with its status', async () => {
  for (const s of [400, 413, 500]) {
    const { C, hits } = await config([s, 'never']);
    await assert.rejects(C.transcribe(audio()), e => e.status === s);
    assert.equal(hits.length, 1, `HTTP ${s} is not retried`);
  }
});

test('the caller stopping the take ends the wait at once', async () => {
  const { C, hits } = await config([502], 20000);
  const ac = new AbortController(), t0 = Date.now();
  setTimeout(() => ac.abort(), 100);
  await assert.rejects(C.transcribe(audio(), { signal: ac.signal }), e => e.name === 'AbortError');
  assert.ok(Date.now() - t0 < 1500 && hits.length <= 2);
});
