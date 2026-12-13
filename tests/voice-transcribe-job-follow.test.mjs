import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { client } from './fixtures/outbox-client.mjs';

// wizard-agent-service#935: an 18-minute orb take took ~4 minutes to transcribe and every try was cut (gateway at
// 120 s, the box at 180 s, the outbox at 195 s). The box now runs it as a job: this page asks for one
// (Prefer: respond-async), follows it, and each "still transcribing" answer renews the outbox's no-progress deadline.
const source = readFileSync(new URL('../web/core/config.js', import.meta.url), 'utf8');
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

function shell(answer) {
  const calls = [];
  const ctx = {
    console, Date, Intl, performance, FormData, CustomEvent: class {}, setTimeout, clearTimeout,
    document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    dispatchEvent() {}, location: new URL('https://wizard.example/wizard-os-home/'),
    fetch: async (url, init = {}) => {
      calls.push({ url, init });
      if (url === '/wizard/v1/bootstrap') return json({ bootstrap: 1, capabilities: { voice: true }, endpoints: { transcribe: '/wizard/voice/transcribe' }, settings: {} });
      return answer(url, init, calls);
    },
  };
  ctx.window = ctx; vm.runInNewContext(source, ctx);
  return { ctx, calls };
}
const take = { type: 'audio/aac', size: 4, arrayBuffer: async () => Uint8Array.from([1, 2, 3, 4]).buffer };
const JOB = 'a'.repeat(32), POLL = `/wizard/voice/transcribe/jobs/${JOB}`;

test('a long take follows its job to the transcript, renewing the caller deadline on each still-transcribing answer', async () => {
  let polls = 0;
  const { ctx, calls } = shell((url) => {
    if (url === '/wizard/voice/transcribe') return json({ status: 'transcribing', job: JOB, poll: POLL, retry_after: 1 }, 202);
    if (url === POLL) return ++polls < 3 ? json({ status: 'transcribing', job: JOB, poll: POLL }, 202) : json({ text: 'the whole long take' });
    throw new Error('unexpected ' + url);
  });
  await ctx.WizConfig.ready;
  let alive = 0;
  const out = await ctx.WizConfig.transcribe(take, { alive: () => { alive += 1; } });
  assert.equal(out.text, 'the whole long take');
  assert.equal(calls.find((c) => c.url === '/wizard/voice/transcribe').init.headers.Prefer, 'respond-async');
  assert.equal(calls.filter((c) => c.url === '/wizard/voice/transcribe').length, 1, 'the take is uploaded once');
  assert.equal(polls, 3);
  assert.equal(alive, 2);
});

test('a job the box lost (it restarted) sends the take again once, never fails it for that', async () => {
  let posts = 0;
  const { ctx } = shell((url) => {
    if (url === '/wizard/voice/transcribe') return ++posts === 1 ? json({ status: 'transcribing', job: JOB, poll: POLL }, 202) : json({ text: 'read on the second job' });
    if (url === POLL) return json({ error: 'voice_job_not_found' }, 404);
    throw new Error('unexpected ' + url);
  });
  await ctx.WizConfig.ready;
  assert.equal((await ctx.WizConfig.transcribe(take)).text, 'read on the second job');
  assert.equal(posts, 2);
});

test('a slow poll that ends in a gateway blip is retried on the same job, not thrown at once', async () => {
  let polls = 0;
  const { ctx } = shell(async (url) => {
    if (url === '/wizard/voice/transcribe') return json({ status: 'transcribing', job: JOB, poll: POLL }, 202);
    if (url === POLL) {
      polls += 1;
      // The first poll waits longer than the whole outage budget, then the gateway answers 502.
      if (polls === 1) { await new Promise((r) => setTimeout(r, 600)); return json({ error: 'origin-unavailable' }, 502); }
      return json({ text: 'kept after the blip' });
    }
    throw new Error('unexpected ' + url);
  });
  await ctx.WizConfig.ready;
  ctx.WizConfig.TRANSCRIBE_RETRY_MS = 1500;
  assert.equal((await ctx.WizConfig.transcribe(take)).text, 'kept after the blip');
  assert.equal(polls, 2);
});

test('a short take still answers in the one request', async () => {
  const { ctx, calls } = shell(() => json({ text: 'short' }));
  await ctx.WizConfig.ready;
  assert.equal((await ctx.WizConfig.transcribe(take)).text, 'short');
  assert.equal(calls.filter((c) => c.url.includes('/jobs/')).length, 0);
});

test('outbox bounded(): alive() restarts the deadline, a stall still times out', async () => {
  const outbox = client();
  try {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // 5 x 40 ms of work at a 60 ms deadline: finishes because each step reports progress.
    assert.equal(await outbox.api.bounded(async (signal, alive) => { for (let i = 0; i < 5; i++) { await sleep(40); alive(); } return 'done'; }, 60), 'done');
    await assert.rejects(outbox.api.bounded(async () => { await sleep(200); return 'late'; }, 60), /Request timed out/);
  } finally { outbox.close(); }
});
