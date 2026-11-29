// Apps borrow the meeting's microphone for a short take (wizard-ux#2107, switch wizard/app-mic-loan, off by default).
// Runs the real loan code from core/app-capture.js against a fake Android meeting service in another Wizard window
// (DeviceBridge handoff ABI v1), a fake MediaRecorder and the shell's meeting journal. Browser QA of the whole path
// with the real Search page: wizard-search qa/mic-loan-browser.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/app-capture.js', import.meta.url), 'utf8');
const SWITCH = 'wizard/app-mic-loan';
const block = (() => { const a = src.indexOf('  /* An app borrows the meeting'), b = src.indexOf('  // Host-only adapter seam.', a); assert.ok(a > 0 && b > a); return src.slice(a, b); })();

function harness({ on = true, recording = true, abi = 1, recorderStops = true, startError = null, endRefusals = 0 } = {}) {
  const calls = { start: [], begin: [], end: [], journal: [], timers: [] };
  const N = { borrow: null, paused: false };
  const device = { recActive: () => 'null', recHandoffEvents: () => '{}',
    recHandoffBegin(id, mid) { calls.begin.push(id); if (N.borrow) return 'null'; N.paused = true; N.borrow = { id, meetingId: mid, open: true, atMediaMs: 4200, pausedAt: 1, pausedByHandoff: true }; return JSON.stringify({ ...N.borrow, status: 'paused' }); },
    recHandoffEnd(id) { calls.end.push(id); if (calls.end.length <= endRefusals || N.borrow?.id !== id) return 'null'; const b = N.borrow; N.borrow = null; N.paused = false; return JSON.stringify({ ...b, open: false, status: 'recording' }); } };
  if (abi) device.recHandoffVersion = () => abi;
  class MediaRecorder {
    constructor(stream, o) { this.state = 'inactive'; this.mimeType = o?.mimeType || 'audio/webm'; this.l = {}; MediaRecorder.last = this; }
    static isTypeSupported(t) { return t === 'audio/webm'; }
    addEventListener(k, fn) { (this.l[k] ||= []).push(fn); }
    start() { this.state = 'recording'; }
    stop() { if (!recorderStops) return; this.state = 'inactive'; this.ondataavailable?.({ data: { size: 900 } }); for (const fn of this.l.stop || []) fn(); }
  }
  const track = { stopped: 0, stop() { this.stopped++; }, addEventListener() {} };
  const W = { document: { documentElement: { dataset: { tweaks: on ? 'wizard/other ' + SWITCH : 'wizard/other' } } }, WizardOSDevice: device, MediaRecorder,
    WosOrbHandoff: { update: (id, patch) => calls.journal.push({ id, ...patch }) } };
  const fail = (code, message, extra) => Object.assign(new Error(message), { code }, extra);
  const ctx = { W, globalThis: {}, active: null, appLoan: null, MEETING_APP: 'mizel', EXTERNAL_MIC: 'external', crypto: { randomUUID: () => 'r' + (calls.begin.length + 1) + '-0000-0000-0000-000000000000' },
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) } },
    Blob: class { constructor(parts, o) { this.size = parts.reduce((n, p) => n + p.size, 0); this.type = o?.type; } },
    fail, safeCall: (fn, ...a) => { try { fn?.(...a); } catch (_) {} }, changed() {}, micAudio: a => a || {}, externalMic: async () => false,
    validate: (appId, opts) => ({ ...(opts.meta || {}) }), discardPrepared() {},
    start: async (appId, opts) => { calls.start.push([appId, opts]); if (startError) throw startError; return { id: 'plain', plain: true }; },
    meetingBridge: () => ({ status: async () => ({ recording, meetingId: recording ? 'meet-1' : null }) }),
    bounded: (p, ms) => ms === 4000 && !recorderStops ? new Promise(() => {}) : p,
    beginVoiceBorrow: async () => { throw new Error('not this page'); }, endVoiceBorrow: async () => { throw new Error('not this page'); },
    softStore: (s, fn) => fn(), put: async () => {},
    setTimeout: (fn, ms) => { calls.timers.push(ms); return setTimeout(fn, Math.min(ms, 30)); }, clearTimeout, setInterval: (fn, ms) => setInterval(fn, Math.min(ms, 30)), clearInterval, Promise, JSON, Math, Date, String, Number, Object, Map, Set, Error };
  vm.createContext(ctx); vm.runInContext(block + '\nthis.api = { lendOrStart, loanTakes, loanSwitchOn };', ctx);
  return { ctx, api: ctx.api, calls, N, track };
}
const ASK = { kind: 'audio', borrow: 'meeting', maxMs: 35000, meta: { purpose: 'search-query' } };
const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));

test('switch off: borrow is ignored and the take starts exactly as before (the plain path decides)', async () => {
  const h = harness({ on: false });
  const s = await h.api.lendOrStart('wizard-search', ASK);
  assert.equal(s.plain, true); assert.equal(h.calls.begin.length, 0); assert.equal(h.calls.start.length, 1);
});

test('no meeting recording: the take starts exactly as without the opt-in', async () => {
  const h = harness({ recording: false });
  assert.equal((await h.api.lendOrStart('wizard-search', ASK)).plain, true);
  assert.equal(h.calls.begin.length, 0);
});

test('without the opt-in nothing is lent, even with the switch on and a meeting recording', async () => {
  const h = harness();
  assert.equal((await h.api.lendOrStart('wizard-search', { kind: 'audio' })).plain, true);
  assert.equal(h.calls.begin.length, 0);
});

test('a meeting in another Wizard window lends its mic: paused for the take, back before stop() returns, gap noted', async () => {
  const h = harness();
  const s = await h.api.lendOrStart('wizard-search', ASK);
  assert.equal(s.meetingLoan, true); assert.equal(h.N.paused, true);
  assert.equal(s.getInfo().micLoan.meetingId, 'meet-1');
  assert.equal(h.ctx.appLoan.appId, 'wizard-search');
  assert.deepEqual(h.calls.timers.filter(ms => ms > 1000).sort((a, b) => a - b), [35000, 40000], 'the take stops at maxMs; the watchdog returns the mic at maxMs + 5 s');
  const paused = h.calls.journal.at(-1);
  assert.equal(paused.status, 'paused'); assert.equal(paused.captureId, 'native-meet-1'); assert.equal(paused.atMediaMs, 4200); assert.equal(paused.kind, 'app-take'); assert.equal(paused.source, 'wizard-search');
  await tick(5);
  const take = await s.stop();
  assert.equal(h.N.paused, false, 'the meeting records again'); assert.equal(h.calls.end.length, 1);
  assert.equal(h.ctx.appLoan, null);
  assert.equal(take.blob.size, 900); assert.equal(take.meta.purpose, 'search-query'); assert.equal(take.meta.micLoan.meetingId, 'meet-1');
  const done = h.calls.journal.at(-1);
  assert.equal(done.status, 'local'); assert.match(done.question, /^Mic lent to Search · \d+ s$/); assert.ok(done.endedAt > 0);
  assert.equal(h.api.loanTakes.get(take.id), 'wizard-search', 'held in memory until the app acknowledges it');
});

test('cancel gives the mic back and nothing is kept', async () => {
  const h = harness();
  const s = await h.api.lendOrStart('wizard-search', ASK);
  await s.cancel();
  assert.equal(h.N.paused, false); assert.equal(h.ctx.appLoan, null); assert.equal(h.track.stopped, 1);
  await assert.rejects(s.stop(), e => e.code === 'cancelled');
  assert.match(h.calls.journal.at(-1).question, /cancelled$/);
});

test('a take that never gives the mic back loses it at maxMs + 5 s (the meeting is never left paused)', async () => {
  const h = harness({ recorderStops: false });
  const s = await h.api.lendOrStart('wizard-search', { ...ASK, maxMs: 1500 });
  assert.ok(h.calls.timers.includes(6500));
  void s.stop().catch(() => {}); // hangs: the recorder never says it stopped
  await tick(120);
  assert.equal(h.N.paused, false, 'the watchdog handed the mic back'); assert.equal(h.ctx.appLoan, null);
});

test('an old Android app and a second loan get clear codes, never a generic busy', async () => {
  const old = harness({ abi: 0 });
  await assert.rejects(old.api.lendOrStart('wizard-search', ASK), e => e.code === 'handoff_unavailable' && /Update the Wizard app/.test(e.message));
  assert.equal(old.N.paused, false);
  const h = harness();
  await h.api.lendOrStart('wizard-search', ASK);
  await assert.rejects(h.api.lendOrStart('wizard-notes', ASK), e => e.code === 'mic_borrowed' && /^Search is using the meeting/.test(e.message));
  assert.equal(h.calls.begin.length, 1);
});

test('only a short compressed voice take may borrow', async () => {
  const h = harness();
  await assert.rejects(h.api.lendOrStart('wizard-search', { ...ASK, pcm: true }), e => e.code === 'handoff_unavailable');
  await assert.rejects(h.api.lendOrStart('wizard-search', { ...ASK, kind: 'meeting' }), e => e.code === 'handoff_unavailable');
  assert.equal(h.N.paused, false);
});

test('a meeting this page cannot reach (another browser tab) answers handoff_unavailable in plain words', async () => {
  const h = harness({ recording: false, startError: Object.assign(new Error('Microphone held by mizel'), { code: 'busy', appId: 'mizel' }) });
  await assert.rejects(h.api.lendOrStart('wizard-search', ASK), e => e.code === 'handoff_unavailable' && /Recorder is recording in another window/.test(e.message));
  const other = harness({ recording: false, startError: Object.assign(new Error('Microphone held by Wizard voice'), { code: 'busy', appId: 'wizard-voice' }) });
  await assert.rejects(other.api.lendOrStart('wizard-search', ASK), e => e.code === 'busy', 'a non-meeting holder keeps its own answer');
});

test('a return the meeting does not confirm keeps the loan (reload waits, pagehide retries) and is retried until it is', async () => {
  const h = harness({ endRefusals: 25 });
  const s = await h.api.lendOrStart('wizard-search', ASK);
  const take = await s.stop();
  assert.equal(take.blob.size, 900, 'the take itself is fine');
  assert.equal(h.N.paused, true); assert.equal(h.ctx.appLoan?.returnPending, true, 'the loan is kept while the meeting is still paused');
  for (let i = 0; i < 50 && h.ctx.appLoan; i++) await tick(20);
  assert.equal(h.N.paused, false, 'a later retry handed the mic back'); assert.equal(h.ctx.appLoan, null);
  assert.ok(h.calls.end.length > 25);
});

test('prepare() admits a take that will borrow a recording meeting\'s mic, and only that one', () => {
  const a = src.indexOf('  function prepare(appId'), b = src.indexOf('  function discardPrepared(', a);
  const run = (opts, on = true) => {
    const ctx = { W: {}, active: null, MEETING_APP: 'mizel', preparations: new Map(), crypto: { randomUUID: () => 'p1' }, changed() {}, adapter: () => ({ name: 'wizard-device' }),
      validate() {}, discardPrepared() {}, loanSwitchOn: () => on, state: () => ({ hold: true, appId: 'mizel', meetingId: 'meet-1' }),
      fail: (code, message) => Object.assign(new Error(message), { code }), JSON, Object };
    vm.createContext(ctx); vm.runInContext(src.slice(a, b) + '\nthis.prepare = prepare;', ctx);
    try { return ctx.prepare('wizard-search', opts).id; } catch (e) { return e.code; }
  };
  assert.equal(run({ kind: 'audio', borrow: 'meeting' }), 'p1');
  assert.equal(run({ kind: 'audio' }), 'busy', 'without the opt-in: busy as before');
  assert.equal(run({ kind: 'audio', borrow: 'meeting' }, false), 'busy', 'switch off: busy as before');
});
