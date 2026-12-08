import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// wizard-ux issue 2592 (8 Dec 2026): with the box's Transcriber down (/wizard/voice/status 503 {ready:false}) and
// Wizard itself reachable, a voice note waited under "Reconnecting… · Retry now · Open Troubleshooter" (thread and
// Inbox card), then ended Not sent after three tries and never sent once voice came back. The real outbox
// (web/outbox.js), WizConfig.transcribe (web/core/config.js) and voice status (web/core/voice-status.js) run here
// against a fake box; the real bubble and Inbox card renderers (web/core/chats-outbox.js, chats-drafts.js) draw them.
const outboxSrc = readFileSync(new URL('../web/outbox.js', import.meta.url), 'utf8');
const configSrc = readFileSync(new URL('../web/core/config.js', import.meta.url), 'utf8');
const voiceSrc = readFileSync(new URL('../web/core/voice-status.js', import.meta.url), 'utf8');
const sessionId = 'wizard_voice_thread';
const BOOT = { bootstrap: 1, settings: {}, capabilities: { voice: true }, endpoints: { transcribe: '/wizard/voice/transcribe' } };

function client(origin, rows) {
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
    localStorage: { getItem: k => k === 'wux.bootstrap.v1' ? JSON.stringify(BOOT) : null, removeItem() {}, setItem() {} },
    addEventListener(type, fn) { on[type] = fn; }, clearTimeout,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref?.(); timers.add(t); return t; },
    fetch: (path, init) => fetch(new URL(path, origin), init),
    location: { origin, pathname: '/', search: '' },
    WosModels: { snapshot: (_, route) => route, resolveRoute: async route => route },
    WizReach: { restart: () => null },
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.runInNewContext(configSrc, ctx);
  ctx.WizConfig.TRANSCRIBE_RETRY_MS = 0; // config.js's own restart ride-out is covered by transcribe-retry-restart.test.mjs
  vm.runInNewContext(outboxSrc, ctx);
  vm.runInNewContext(voiceSrc, ctx);
  return { api: ctx.WosOutbox, voice: ctx.WizCore.voiceStatus, wake: () => on.online?.(), close: () => { for (const t of timers) clearTimeout(t); } };
}
async function until(fn, tries = 600) {
  for (let i = 0; i < tries; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 5)); }
  throw new Error('condition not reached');
}
// status(): [code, body] for /wizard/voice/status; voiceUp(): whether transcription answers with words.
async function box(t, { status, voiceUp }) {
  const calls = [], runs = [];
  const server = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += req.url.startsWith('/wizard/hermes/v1/runs') ? c : '';
    calls.push(req.url);
    const json = (s, v) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(v === undefined ? '' : JSON.stringify(v)); };
    if (req.url === '/wizard/v1/bootstrap') return json(200, BOOT);
    if (req.url === '/wizard/voice/status') return json(...status());
    if (req.url === '/wizard/files/upload') return json(200, { file: { id: 'wf_take', filename: 'wizard-voice.m4a', mime: 'audio/mp4', bytes: 4 } });
    // What the Agent Service answers when its voice engine is down (server/service.mjs: transcription_failed).
    if (req.url === '/wizard/voice/transcribe') return voiceUp() ? json(200, { text: 'the words at last' }) : json(502, { error: 'transcription_failed' });
    if (req.url.startsWith('/wizard/hermes/v1/runs')) { runs.push(JSON.parse(body || '{}')); return json(202, { run_id: 'wizardq_sent', status: 'running' }); }
    json(404, { error: 'not_found' });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const n = u => calls.filter(c => c === u).length;
  return { origin: `http://127.0.0.1:${server.address().port}`, calls, runs, stt: () => n('/wizard/voice/transcribe'), statusReads: () => n('/wizard/voice/status') };
}
function take(extra = {}) {
  const id = 'wos-' + randomUUID();
  return [id, { id, kind: 'reply', sessionId, model: 'm', provider: 'p', intent: 'message', deliveryRequested: true, state: 'queued',
    attempts: 0, nextAt: 0, createdAt: Date.now(), updatedAt: Date.now(), audioType: 'audio/mp4',
    audio: new Blob(['aaaa'], { type: 'audio/mp4' }), text: '', typed: '', files: [], ...extra }];
}
async function attempts(page, id, n) { for (let i = 0; i < 80 && !((page.api.get(id)?.attempts || 0) >= n && page.api.get(id)?.state !== 'sending'); i++) { page.wake(); await new Promise(r => setTimeout(r, 20)); } }

const DOWN = [503, { ready: false, provider: '', name: 'Voice unavailable' }], UP = [200, { ready: true, provider: 'local', name: 'Transcriber', model: 'w' }];

// The real renderers: the note's status line (chats-outbox.js pendingState) and the Inbox card (chats-drafts.js sendPill).
function slice(file, from, to) { const s = readFileSync(new URL(`../web/core/${file}`, import.meta.url), 'utf8'); const a = s.indexOf(from), b = s.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return s.slice(a, b); }
const pendingSrc = slice('chats-outbox.js', '  function pendingState(p, s) {', '  function pendingHtml(');
const pillSrc = slice('chats-drafts.js', '  function sendPill(items, w) {', '\n  // Rotate one storage write:');
function draw(OUTBOX, items) {
  const ctx = { OUTBOX, H: {}, esc: s => String(s), clip: s => s, CHECK_SVG: '', setTimeout, clearTimeout, window: { WizConfig: { agent: () => 'Wizard' } },
    ch: () => ({}), LIVE: { ok: true, session: () => ({ title: 'Synthetic chat' }) }, PEND: null,
    reachLabel: () => 'Reconnecting…', troubleshoot: '<button data-chtroubleshoot>Open Troubleshooter</button>' };
  vm.runInNewContext(pendingSrc + pillSrc + '\nthis.state = pendingState; this.pill = sendPill;', ctx);
  return { bubble: ctx.state(items[0], null), pill: ctx.pill(items, { id: 'w' }) };
}

// The main agent's thread and a routed agent's thread (a synthetic, disposable one) wait and recover the same way.
for (const [where, extra] of [['main thread', {}], ['routed agent thread', { agent: 'qa-routed-agent', sessionId: 'qa_routed_thread' }]])
test(`${where}: voice down, Wizard up: the note waits for voice (no Reconnecting, no Troubleshooter), uploads once, and sends by itself when voice is back`, async t => {
  let up = false;
  const f = await box(t, { status: () => up ? UP : DOWN, voiceUp: () => up });
  const rows = new Map([take(extra)]); const [id] = [...rows.keys()];
  const page = client(f.origin, rows); t.after(page.close);
  await page.api.load();
  await attempts(page, id, 5);
  const it = page.api.get(id);
  assert.equal(it.state, 'waiting', 'more tries than a refusal gets (#2435), still waiting, never Not sent');
  assert.equal(it.attempts >= 5, true);
  assert.equal(it.waitingFor, 'voice');
  assert.equal(page.api.voiceWait(id), 'Waiting for voice · sends when it’s ready');
  assert.equal(f.stt(), 1, 'later tries read the voice status instead of uploading the recording again');
  assert.ok(f.statusReads() >= 5);
  const { bubble, pill } = draw(page.api, [it]);
  assert.match(bubble, /Waiting for voice · sends when it’s ready/);
  assert.match(bubble, /data-obretry=/, 'Retry now stays');
  assert.doesNotMatch(bubble + pill, /Reconnecting|data-chtroubleshoot/);
  assert.match(pill, /Waiting for voice/);
  // Voice comes back. Settings (or any page) reading the status is enough to send it at once, no tap.
  up = true;
  await page.voice.load();
  const sent = await until(() => page.api.get(id)?.state === 'sent' && page.api.get(id));
  assert.equal(sent.text, 'the words at last');
  assert.equal(sent.waitingFor, undefined);
  await until(() => f.runs.length);
  assert.equal(f.runs[0].session_id, extra.sessionId || sessionId, 'sent into its own thread');
  assert.equal(JSON.stringify(f.runs[0]).includes('qa-routed-agent'), !!extra.agent, 'routed to its own agent, the main one to none');
});

test('an unreadable voice status is no evidence: the connection wording stays', async t => {
  const f = await box(t, { status: () => [500, undefined], voiceUp: () => false });
  const rows = new Map([take()]); const [id] = [...rows.keys()];
  const page = client(f.origin, rows); t.after(page.close);
  await page.api.load();
  await attempts(page, id, 1);
  const it = page.api.get(id);
  assert.equal(it.waitingFor, undefined);
  assert.equal(page.api.voiceWait(id), '');
  assert.equal(it.state, 'waiting');
  const { bubble, pill } = draw(page.api, [it]);
  assert.match(bubble, /Reconnecting…/); assert.match(bubble, /data-chtroubleshoot/); assert.match(pill, /Reconnecting…/);
});

test('a plain waiting send still reads as a connection problem; a voice wait beside it does not hide it', () => {
  const api = { canRetry: () => true, quarantined: () => false, voiceWait: x => x.waitingFor === 'voice' && x.state === 'waiting' ? 'Waiting for voice · sends when it’s ready' : '' };
  const plain = { id: 'a', kind: 'reply', state: 'waiting' }, voice = { id: 'b', kind: 'reply', state: 'waiting', waitingFor: 'voice' };
  const one = draw(api, [plain]);
  assert.match(one.bubble, /Reconnecting…/); assert.match(one.pill, /Reconnecting…/); assert.match(one.pill, /data-chtroubleshoot/);
  const both = draw(api, [plain, voice]);
  assert.match(both.pill, /Reconnecting…/);
  const two = draw(api, [voice, { ...voice, id: 'c' }]);
  assert.match(two.pill, />2 voice notes waiting for voice</); assert.doesNotMatch(two.pill, /data-chtroubleshoot/);
});
