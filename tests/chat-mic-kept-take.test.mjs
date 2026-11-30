import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withShellParts } from './fixtures/shell-parts.mjs';
// wizard-ux issue 2175: on the Android app the chat's own mic stopped early. Two shell halves, run from their real source
// for a thread of every agent kind (main, host-profile, container, restricted): a ghost second tap right after the start
// is not a Send, and a take Android ends on its own (RecorderService `stopped`: mic lost, the notification's Stop) stays
// on the orb, paused and kept, still pinned to the thread it was recorded in. tests/qa-thread-record-composer.cjs runs
// both in a real browser with a stand-in recorder bridge, through to the reply it sends and its upload's name.
const src = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');
const section = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); return s.slice(i, s.indexOf(b, i)); };
const KINDS = [['main', 'hermes', 'thread-main'], ['host-profile', 'host-ops', 'thread-host'], ['container', 'box', 'thread-box'], ['restricted', 'locked', 'thread-locked']];

const reply = section(withShellParts(src('app.js')), '  function recordReply(', '  async function startVoice(');
function mic(V) {
  const calls = { sent: 0, starts: [] };
  const c = { V, calls, shock() {}, finishVoice() { calls.sent++; }, startVoice: (kind, opt) => { calls.starts.push(opt); V.state = 'listen'; V.replyTo = opt.replyTo; },
    CHATS: { isWorking: () => false }, LIVE: { session: () => null }, Date };
  vm.createContext(c); vm.runInContext(reply + ';this.recordReply=recordReply;', c);
  return c;
}
for (const [kind, agent, sid] of KINDS) {
  test(`${kind} thread: a second chat-mic tap right after the start keeps recording; a later tap sends`, () => {
    const V = { state: 'idle', native: null, replyTo: null };
    const c = mic(V), wid = 'w-' + agent;
    assert.equal(c.recordReply(wid, sid), 'recording');
    assert.equal(V.replyTo.sid, sid);
    assert.equal(c.recordReply(wid, sid), 'recording', 'ghost tap inside 600 ms');
    assert.equal(c.calls.sent, 0, 'nothing sent by the ghost tap');
    V.replyAt = Date.now() - 700;
    assert.equal(c.recordReply(wid, sid), 'sent', 'a deliberate tap after 600 ms sends');
    assert.equal(c.calls.sent, 1);
  });
}

const kept = section(src('device.js'), '  function keepInterrupted(', '  function onRec(');
function device(V, via) {
  const toasts = [], txt = { textContent: '' };
  const c = { toasts, txt, performance: { now: () => 10_000 }, log() {}, J: s => JSON.parse(s),
    DEV: () => ({ recPending: () => JSON.stringify([{ id: V.native, state: 'stopped', via, ms: 4200, bytes: 9000 }]) }),
    toast: (...a) => toasts.push(a.join(' ')), document: { getElementById: id => (id === 'txRouteText' ? txt : null) } };
  vm.createContext(c); vm.runInContext(kept + ';this.keepInterrupted=keepInterrupted;', c);
  return c;
}
for (const [kind, agent, sid] of KINDS) {
  test(`${kind} thread: Android ending the live take keeps it paused and kept, pinned to its thread`, () => {
    const pin = { wid: 'w-' + agent, sid, steerRunId: '' };
    const V = { native: 'rec-1', state: 'listen', kind: 'auto', replyTo: { ...pin }, acc: 1000, t0: 6000, cancelled: false };
    const w = { V, setVoice: s => { V.state = s; } };
    const c = device(V, 'mic-lost');
    assert.equal(c.keepInterrupted(w, 'rec-1'), true);
    assert.equal(V.state, 'paused', 'paused, never idle');
    assert.equal(V.native, 'rec-1', 'the closed take stays on the orb');
    assert.equal(V.nativeStopped, 'rec-1');
    assert.equal(V.resumeBlocked, true, 'a tap on the orb sends what was kept');
    assert.equal(V.acc, 5000, 'the time recorded so far is kept');
    assert.deepEqual(V.replyTo, pin, 'still the thread it was recorded in');
    assert.match(c.txt.textContent, /^Mic interrupted · kept · tap the orb to send$/);
    assert.match(c.toasts.join('|'), /Mic interrupted · your recording is kept/);
  });
}
test('the notification\'s Stop says so; a take of another id, a cancelled one or a held command is left alone', () => {
  const V = { native: 'rec-1', state: 'paused', kind: 'auto', replyTo: null, acc: 3000, t0: 0, cancelled: false };
  const c = device(V, 'notification-stop');
  assert.equal(c.keepInterrupted({ V, setVoice: s => { V.state = s; } }, 'rec-1'), true);
  assert.equal(V.acc, 3000, 'paused time is not counted twice');
  assert.match(c.txt.textContent, /^Stopped from the notification · kept/);
  for (const v of [{ native: 'rec-2' }, { cancelled: true }, { kind: 'command' }, { state: 'idle' }]) {
    const X = { native: 'rec-1', state: 'listen', kind: 'auto', acc: 0, t0: 0, cancelled: false, ...v };
    assert.equal(device(X, 'mic-lost').keepInterrupted({ V: X, setVoice: s => { X.state = s; } }, 'rec-1'), false, JSON.stringify(v));
    assert.equal(X.nativeStopped, undefined);
  }
});
test('sending, Resume and Cancel know the take is already closed', () => {
  const app = src('app.js');
  assert.match(section(app, '  function finishVoice(', '  async function cancelVoice('), /return nativeFinish\(V\.native, V\.nativeStopped === V\.native\);/, 'Send reads the closed take from the phone\'s recordings');
  assert.match(src('app-voicesend.js'), /if \(V\.native\) return nativeFinish\(V\.native, V\.nativeStopped === V\.native\);/, 'dictation too');
  assert.match(src('app-arc.js'), /V\.state === 'paused' && V\.native && V\.nativeStopped === V\.native\) \{ toast\('⏸', 'The microphone stopped · tap the orb to send what you have'\); return; \}/, 'Resume does not pretend to record');
  assert.match(section(app, '  async function cancelVoice(', '  async function joinVoiceAudio('), /const closedNative = !!V\.native && V\.nativeStopped === V\.native;\n\s+if \(closedNative\) \{ if \(!long\) recDone\(V\.native\); V\.native = null; \}/, 'Cancel lets a short closed take go');
  // Coming back to the app with the take kept does not end it (syncRecorder sees no live recorder for it, by design).
  assert.match(src('device.js'), /if \(w\.V\.native && w\.V\.nativeStopped !== w\.V\.native && \(!a \|\| a\.id !== w\.V\.native\)\) \{/);
});
