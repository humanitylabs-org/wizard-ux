// wizard-ux#2883: on the phone an orb voice take during a meeting shares the meeting's running stream (the meeting
// does not pause), and every stop tells the phone's meeting service where it came from, so Recorder can log it.
// These run the real code from web/core/app-capture.js against a fake native bridge.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { between } from './fixtures/source-slice.mjs';

const src = readFileSync(new URL('../web/core/app-capture.js', import.meta.url), 'utf8');
const fail = (code, message) => Object.assign(Error(message), { code });
const safeCall = (fn, ...a) => { try { return fn?.(...a); } catch (_) { return undefined; } };
const run = (code, ctx) => { vm.runInNewContext(code, ctx); return ctx; };

test('the stop command carries its source to the phone; a stop without one sends none', async () => {
  const sent = [];
  const ctx = run(between(src, '  let rawMeetingBridge;', "  // James's contract"), {
    fail, safeCall, setTimeout, clearTimeout, atob, Uint8Array,
    W: { wizardMizelPort: { postMessage(m) {
      const msg = JSON.parse(m); sent.push(msg);
      queueMicrotask(() => ctx.W.wizardMizelPort.onmessage({ data: JSON.stringify({ id: msg.id, ok: true, status: { recording: false } }) }));
    } } }
  });
  const bridge = ctx.nativeMeetingPort();
  await bridge.stop('app_closed');
  await bridge.stop('user_button');
  await bridge.stop();
  assert.deepEqual(sent.map(m => [m.cmd, m.source]), [['stop', 'app_closed'], ['stop', 'user_button'], ['stop', undefined]]);
});

test('a native meeting take hands the stop source to the bridge', async () => {
  const stops = [];
  const ctx = run(between(src, '  const MEETING_PCM_MS', '  let rawMeetingBridge;'), { fail, safeCall, bounded: p => p, navigator: {}, micAudio: () => ({}) });
  const b = {
    status: async () => ({ recording: true, meetingId: 'mt_1' }),
    start: async () => ({ recording: true, meetingId: 'mt_1' }),
    stop: async source => { stops.push(source); return { recording: false, mediaMs: 5000 }; }
  };
  const take = await ctx.meetingAdapter(b).start({ meta: { meetingId: 'mt_1' } }, { stage() {}, level() {}, chunk() {} });
  const out = await take.stop('user_button');
  assert.deepEqual(stops, ['user_button']);
  assert.equal(out.durationMs, 5000);
});

test('which stop it was: closing the app wins, then the app\'s own Stop, else the page', () => {
  const ctx = run(between(src, '  function stopSource(s)', '  function finish('), {});
  assert.equal(ctx.stopSource({ closeRequested: true, stopSource: 'user_button' }), 'app_closed');
  assert.equal(ctx.stopSource({ stopSource: 'user_button' }), 'user_button');
  assert.equal(ctx.stopSource({}), 'page');
});

for (const teed of [true, false]) {
  test(`an orb loan on a native meeting ${teed ? 'that shares the stream keeps it recording' : 'that pauses it shows the hand-off'}`, async () => {
    const s = { row: { kind: 'meeting', native: 'wizard-meetings', pcm: true, meta: { meetingId: 'mt_1' } }, phase: 'recording' };
    const ctx = run(between(src, '  async function beginVoiceBorrowImpl(eventId) {', '  async function reopenBorrowedEngine(s) {'), {
      active: s, fail, changed() {}, put: async () => {}, softStore: async (_s, fn) => fn(),
      W: { WizardOSDevice: {
        recHandoffVersion: () => 1, recStartBorrowed() {}, recHandoffEnd() {},
        recHandoffBegin: (id, meetingId) => JSON.stringify({ id, meetingId, status: 'paused', open: true, teed, pausedByHandoff: !teed })
      } }
    });
    const receipt = await ctx.beginVoiceBorrowImpl('orb-12345678');
    assert.equal(receipt.teed, teed);
    assert.equal(s.phase, teed ? 'recording' : 'handoff');
    assert.equal(s.borrow.id, 'orb-12345678');
    assert.equal(s.row.meta.handoffs[0].pausedByHandoff, !teed);
  });
}

for (const teed of [true, false]) {
  test(`closing Recorder during an orb take ${teed ? 'stops a meeting that kept recording at once' : 'waits for the take when the meeting is paused for it'}`, async () => {
    const s = { row: { id: 'row-1', appId: 'mizel' }, phase: teed ? 'recording' : 'handoff', borrow: { id: 'orb-12345678', teed } };
    const finished = [];
    const ctx = run(between(src, '  function closeApp(appId) {', '  /* Shell reload'), {
      active: s, appLoan: null, preparations: new Map(), validate() {}, discardPrepared() {}, changed() {},
      finish: x => { finished.push(x); return Promise.resolve(); }
    });
    const out = await ctx.closeApp('mizel');
    assert.equal(s.closeRequested, true);
    assert.deepEqual(finished, teed ? [s] : []);
    assert.deepEqual({ ...out }, teed ? { id: 'row-1', saved: true } : { id: 'row-1', deferred: true });
  });
}
