// Every mic entry point borrows a Recorder meeting that records in another Wizard window (wizard-ux#2498).
// On the phone every app opens in its own Android window (wizard-os#650), so Recorder's meeting runs in the Android
// meeting service for Recorder's window while Chats (or another app) is a page that never started it. The in-shell orb
// there called the ordinary native recorder, which refuses a live meeting ("A meeting is recording. Pause or stop it
// first."), or refused with "This recorder cannot hand off its microphone." when the page had opened during the meeting.
// These tests run the real code (app.js startVoice, core/orb-handoff.js, core/app-capture.js) against a fake Android
// meeting service (DeviceBridge handoff ABI v1). Browser run of the whole path: qa/scripts/qa-orb-meeting-elsewhere.cjs.
// The floating Everywhere orb and the side button borrow natively whatever window the meeting is in (MicLoan.acquire:
// MicLoanTest.meetingLendsTheMicToTheFloatingOrbAndGetsItBack, sideButtonGetsTheSameContract).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withShellParts } from './fixtures/shell-parts.mjs';
import { runRecording } from './fixtures/source-slice.mjs';

const read = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');
const section = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, 'section ' + a); return s.slice(i, j); };
const capture = read('core/app-capture.js');
const fail = (code, message, extra) => Object.assign(new Error(message), { code }, extra);

// --- core/app-capture.js: the loan from the Android meeting service ---------------------------------------------------
function service({ recording = true, abi = 1, status = null } = {}) {
  const N = { meetingId: 'recorder-window', recording, paused: false, borrow: null, calls: [] };
  const device = {
    recHandoffBegin(id, mid) { N.calls.push('begin'); if (!N.recording || mid !== N.meetingId || N.borrow?.open) return 'null'; N.borrow = { id, meetingId: mid, open: true, pausedByHandoff: true }; N.paused = true; return JSON.stringify({ ...N.borrow, status: 'paused' }); },
    recHandoffEnd(id) { N.calls.push('end'); if (N.borrow?.id !== id) return 'null'; N.borrow.open = false; N.paused = false; return JSON.stringify({ ...N.borrow, status: 'recording' }); },
    recStartBorrowed: () => 'take-1' };
  if (abi) device.recHandoffVersion = () => abi;
  const ctx = { W: { WizardOSDevice: device }, active: null, appLoan: null, fail, changed() {}, loanName: id => id,
    meetingBridge: () => ({ status: status || (async () => ({ recording: N.recording, meetingId: N.recording ? N.meetingId : null })) }),
    bounded: (p, ms, code) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(fail(code, 'timeout')), Math.min(ms, 50)))]),
    setTimeout, clearTimeout, Promise, JSON, Date, Error, String, Object };
  vm.createContext(ctx);
  vm.runInContext(section(capture, '  function beginVoiceBorrow(eventId', '  function deviceAdapter(d)') + '\nthis.api = { beginVoiceBorrow, endVoiceBorrow, meetingElsewhere };', ctx);
  return { api: ctx.api, ctx, N };
}

test('a meeting in another window is found; none (or a desktop with no meeting service) costs no wait', async () => {
  const h = service();
  assert.deepEqual({ ...(await h.api.meetingElsewhere()) }, { meetingId: 'recorder-window', captureId: 'native-recorder-window', native: true });
  assert.equal(await service({ recording: false }).api.meetingElsewhere(), null);
  const desk = service(); delete desk.ctx.W.WizardOSDevice;
  assert.equal(desk.api.meetingElsewhere(), null, 'a desktop browser: no promise, nothing awaited');
  const own = service(); own.ctx.active = { row: { kind: 'meeting' } };
  assert.equal(own.api.meetingElsewhere(), null, 'this page owns the meeting: the in-page loan handles it');
  assert.equal(await service({ status: () => new Promise(() => {}) }).api.meetingElsewhere(), null, 'a silent service never blocks the orb');
});

test('the orb borrows the other window\'s meeting and hands it back', async () => {
  const h = service();
  const r = await h.api.beginVoiceBorrow('orb-0000-1111', { meetingId: 'recorder-window' });
  assert.equal(r.status, 'paused'); assert.equal(r.micReleased, true); assert.equal(r.meetingId, 'recorder-window');
  assert.equal(h.N.paused, true, 'the meeting paused for the take');
  const back = await h.api.endVoiceBorrow('orb-0000-1111', { status: 'captured' });
  assert.equal(back.open, false); assert.ok(back.endedAt); assert.equal(h.N.paused, false, 'the meeting records again');
  // Found on its own when the caller did not say which meeting.
  const g = service(); await g.api.beginVoiceBorrow('orb-2222-3333'); assert.deepEqual(g.N.calls, ['begin']);
});

test('refusals say why and change nothing', async () => {
  await assert.rejects(service({ recording: false }).api.beginVoiceBorrow('orb-0000-1111'), /cannot hand off/);
  const old = service({ abi: 0 }); await assert.rejects(old.api.beginVoiceBorrow('orb-0000-1111', { meetingId: 'recorder-window' }), /Update the Wizard app/); assert.deepEqual(old.N.calls, []);
  const app = service(); app.ctx.appLoan = { appId: 'Search' }; await assert.rejects(app.api.beginVoiceBorrow('orb-0000-1111', { meetingId: 'recorder-window' }), /Search is using/);
  const two = service(); await two.api.beginVoiceBorrow('orb-0000-1111', { meetingId: 'recorder-window' });
  await assert.rejects(two.api.beginVoiceBorrow('orb-4444-5555', { meetingId: 'recorder-window' }), /did not hand over/);
  assert.equal(two.N.borrow.id, 'orb-0000-1111', 'the first loan is untouched');
  // A take recovered after a reload: the service's receipt settles it; an unknown loan is stale (orb-handoff ignores it).
  const re = service(); re.N.borrow = { id: 'orb-6666-7777', meetingId: 'recorder-window', open: true };
  assert.equal((await re.api.endVoiceBorrow('orb-6666-7777', {})).open, false);
  await assert.rejects(re.api.endVoiceBorrow('orb-8888-9999', {}), e => e.code === 'stale_handoff');
});

// --- core/orb-handoff.js: the meeting's journal row names the other window's meeting ----------------------------------
test('the orb\'s loan is journalled against the other window\'s meeting, and its take is native', async () => {
  const store = new Map(), borrowed = [];
  const window = { WizAppCapture: { getState: () => ({ active: false, recording: false, meetingId: null, id: null, native: false }),
    beginVoiceBorrow: async (id, o) => { borrowed.push(o); return { id, meetingId: o.meetingId, status: 'paused', open: true, micReleased: true }; }, endVoiceBorrow: async () => ({}) } };
  const ctx = { window, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, crypto: { randomUUID: () => 'u1' },
    fetch: async () => { throw Error('offline'); }, addEventListener() {}, setInterval() {}, AbortSignal: { timeout: () => null }, console, JSON, Object, Date, Error };
  vm.createContext(ctx); vm.runInContext(read('core/orb-handoff.js'), ctx);
  const loan = await window.WosOrbHandoff.begin({ meetingId: 'recorder-window', captureId: 'native-recorder-window', native: true });
  assert.equal(loan.native, true, 'the take starts with recStartBorrowed'); assert.equal(loan.captureId, 'native-recorder-window');
  assert.deepEqual({ ...borrowed[0] }, { meetingId: 'recorder-window' });
  const row = window.WosOrbHandoff.read()['orb-u1'];
  assert.equal(row.meetingId, 'recorder-window'); assert.equal(row.status, 'paused');
  await assert.rejects(window.WosOrbHandoff.begin(null), /held by another app/, 'no meeting anywhere: today\'s answer');
});

// --- app.js startVoice: the in-shell orb on Chats (and the composer mic, which hands its pin to startVoice) -----------
const phone = withShellParts(read('app.js'));
const sv = section(phone, '  async function startVoice(', '\n  function ');
function orb({ elsewhere }) {
  const calls = { begin: [], start: [], borrowed: [] };
  const V = { state: 'idle', native: null, replyTo: null, admitting: false, admitReply: null, admitSend: false, stopAsked: false };
  const window = { WizAppCapture: { getState: () => ({ active: false, recording: false, hold: false }), meetingElsewhere: () => elsewhere },
    WosOrbHandoff: { begin: async m => { calls.begin.push(m); return { id: 'orb-1', native: true }; }, end: async () => {}, bind() {} } };
  const dev = { recActive: () => 'null', recStart: k => { calls.start.push(k); return ''; }, recStartBorrowed: (k, id) => { calls.borrowed.push([k, id]); return 'take-1'; }, recCancel() {}, recStartWhy: () => 'A meeting is recording. Pause or stop it first.' };
  const ctx = runRecording(sv + '\nglobalThis.startVoice = startVoice;', { V, window, parking: false, parkedReply: null, document: { activeElement: null }, performance,
    DEV: () => dev, CHATS: { incognitoActive: () => false, modelRoute: () => ({ agent: 'hermes' }) }, sendSnap: () => ({ view: { id: 'w1', thread: 'thread-a' }, route: { agent: 'hermes' } }),
    generalVoiceSnap: () => null, store: { get: () => true, set() {} }, requestAnimationFrame: () => 1, setTimeout: () => 0, clearTimeout() {} });
  return { ctx, V, calls };
}

test('orb on Chats while Recorder records in its own window: borrows, records natively, no refusal', async () => {
  const h = orb({ elsewhere: Promise.resolve({ meetingId: 'recorder-window', captureId: 'native-recorder-window', native: true }) });
  await h.ctx.startVoice('auto');
  assert.equal(h.calls.begin.length, 1); assert.equal(h.calls.begin[0].meetingId, 'recorder-window');
  assert.deepEqual(h.calls.borrowed, [['auto', 'orb-1']]); assert.deepEqual(h.calls.start, [], 'never the ordinary start the meeting refuses');
  assert.equal(h.V.native, 'take-1'); assert.equal(h.V.meetingLoan.id, 'orb-1');
  assert.ok(!h.ctx.calls.some(c => c[0] === 'toast'), 'no refusal message');
});
test('composer mic (a reply pin) while Recorder records elsewhere: the same loan, pinned to its thread', async () => {
  const h = orb({ elsewhere: Promise.resolve({ meetingId: 'recorder-window', captureId: 'native-recorder-window', native: true }) });
  const pin = { wid: 'w1', sid: 'thread-a', steerRunId: '' };
  await h.ctx.startVoice('auto', { replyTo: pin });
  assert.deepEqual(h.calls.borrowed, [['auto', 'orb-1']]); assert.deepEqual({ ...h.V.replyTo }, pin);
});
test('no meeting anywhere: the orb starts exactly as before', async () => {
  for (const elsewhere of [null, Promise.resolve(null)]) {
    const h = orb({ elsewhere });
    await h.ctx.startVoice('auto');
    assert.deepEqual(h.calls.begin, []); assert.deepEqual(h.calls.start, ['auto']); assert.deepEqual(h.calls.borrowed, []);
  }
});

// --- An app's own window (home-screen icon / app link): its agent orb, its dictation orb and its Chats composer mic --
const loanBlock = section(capture, '  /* An app borrows the meeting', '  // Host-only adapter seam.');
function lend(opts, phone = false) {
  const N = { begin: 0, end: 0 };
  const device = { recHandoffVersion: () => 1, recHandoffBegin: (id, mid) => { N.begin++; return JSON.stringify({ id, meetingId: mid, status: 'paused', open: true }); },
    recHandoffEnd: id => { N.end++; return JSON.stringify({ id, open: false, status: 'recording' }); } };
  class MediaRecorder {
    constructor(st, o) { this.state = 'inactive'; this.mimeType = o?.mimeType || 'audio/webm'; this.l = {}; }
    static isTypeSupported(t) { return t === 'audio/webm'; }
    addEventListener(k, fn) { (this.l[k] ||= []).push(fn); }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: { size: 900 } }); for (const fn of this.l.stop || []) fn(); this.onstop?.(); } }
  const track = { stop() {}, addEventListener() {} };
  const ctx = { W: { WizardOSDevice: device, MediaRecorder }, globalThis: {}, active: null, appLoan: null, MEETING_APP: 'mizel', EXTERNAL_MIC: 'x', crypto: { randomUUID: () => 'r1-0000-0000-0000-000000000000' },
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) } }, Blob: class { constructor(parts, o) { this.size = parts.reduce((n, p) => n + (p.size ?? p.byteLength ?? 0), 0); this.type = o?.type; } },
    fail, safeCall: (fn, ...a) => { try { fn?.(...a); } catch (_) {} }, changed() {}, micAudio: a => a || {}, externalMic: async () => false, validate: (a, o) => ({ ...(o.meta || {}) }), discardPrepared() {},
    start: async () => { throw fail('busy', 'A meeting is recording. Pause or stop it first.', { appId: 'mizel' }); },
    meetingBridge: () => ({ status: async () => ({ recording: true, meetingId: 'recorder-window' }) }), bounded: p => p,
    beginVoiceBorrow: async () => { throw Error('not this page'); }, endVoiceBorrow: async () => { throw Error('not this page'); }, softStore: (s, fn) => fn(), put: async () => {},
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 20)), clearTimeout, setInterval, clearInterval, Promise, JSON, Math, Date, String, Number, Object, Map, Set, Error };
  if (phone) Object.assign(device, { recActive: () => JSON.stringify(N.take ? { id: N.take } : null), recLevel: () => 40,
    recStart: () => { N.plain = (N.plain || 0) + 1; return ''; }, recStartBorrowed: (kind, ev) => { N.borrowed = [kind, ev]; N.take = 'native-1'; return N.take; },
    recStop: id => { N.take = null; N.stopped = id; return JSON.stringify({ id, ms: 1500, bytes: 4 }); }, recClaim: () => 'null',
    recRead: () => JSON.stringify({ b64: Buffer.from('aacd').toString('base64'), next: -1 }), recCancel: id => { N.take = null; N.cancelled = id; }, recDone: id => { N.done = id; } });
  Object.assign(ctx, { atob: b => Buffer.from(b, 'base64').toString('binary'), Uint8Array, setInterval: (fn, ms) => setInterval(fn, Math.max(ms, 20)), clearInterval,
    navigator: phone ? { mediaDevices: { getUserMedia: async () => { N.pageMic = true; throw Error('page mic on the phone'); } } } : ctx.navigator });
  vm.createContext(ctx); vm.runInContext(section(capture, '  const NATIVE_LOAN = Symbol', '  const MEETING_PCM_MS') + loanBlock + '\nthis.lendOrStart = lendOrStart;', ctx);
  return { go: () => ctx.lendOrStart('owner', opts), N, ctx };
}
for (const [where, file, owner] of [['agent orb in an app\'s own window', 'core/app-chats.js', 'ORB_OWNER'], ['dictation orb in an app\'s own window', 'core/single-app-session.js', 'DICT_OWNER'],
  ['composer mic in a Chats window', 'core/chats-view.js', 'owner']]) {
  test(where + ' borrows the meeting instead of refusing', async () => {
    const m = read(file).match(new RegExp('\\.start\\(' + owner + ', *\\{ *kind: *\'audio\', *borrow: *\'meeting\', *maxMs: *([0-9 *]+),'));
    assert.ok(m, file + ' asks for a borrowed take');
    const maxMs = Function('return ' + m[1])();
    assert.ok(maxMs >= 60000 && maxMs <= 5 * 60000, 'a voice message gets the longest loan');
    const h = lend({ kind: 'audio', borrow: 'meeting', maxMs });
    const s = await h.go(); assert.equal(s.meetingLoan, true); assert.equal(h.N.begin, 1);
    const row = await s.stop(); assert.ok(row.blob.size > 0); assert.equal(h.N.end, 1, 'the meeting has its microphone back');
  });
}

test('on the phone a borrowed app-window take records natively on the meeting\'s loan, never with the page mic', async () => {
  const h = lend({ kind: 'audio', borrow: 'meeting', maxMs: 5 * 60000 }, true);
  const s = await h.go();
  assert.equal(s.meetingLoan, true); assert.equal(h.N.begin, 1);
  assert.deepEqual(h.N.borrowed, ['audio', 'app-r1-0000-0000-0000-000000000000'], 'recStartBorrowed with the loan id');
  assert.equal(h.N.plain, undefined, 'never the ordinary start'); assert.equal(h.N.pageMic, undefined, 'never the page microphone (ux#2106)');
  const row = await s.stop();
  assert.equal(h.N.stopped, 'native-1'); assert.ok(row.blob.size > 0); assert.equal(row.mime, 'audio/aac'); assert.equal(h.N.end, 1, 'the meeting has its microphone back');
  // Cancel: the native take stops first, then the loan ends.
  const c = lend({ kind: 'audio', borrow: 'meeting', maxMs: 60000 }, true); const t = await c.go();
  await t.cancel(); assert.equal(c.N.cancelled, 'native-1'); assert.equal(c.N.end, 1);
});
