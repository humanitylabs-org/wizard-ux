// ux#2106 (James, 29 Nov 2026, Galaxy S25 Ultra, phone app 0.10.80): with music on a Bluetooth speaker, an orb tap in a
// chat dropped the speaker to call quality and left the volume keys off the music until the app was swiped away. The
// take had gone through the page's own mic (getUserMedia in the WebView): the WebView then picks the Bluetooth
// headset as its "communication device" and, with echo cancellation off (ux#1705), never gives it back.
// In the phone app the orb and app capture record only natively: a refused native start says why and never opens a
// page mic. Browsers and the iPhone (no native recorder) keep their page mic. The Android side (CommRouteGuard and
// the version bump) is checked by the Java tests and the emulator scenario (android/app/src/*/CommRoute*).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { withShellParts } from './fixtures/shell-parts.mjs';
import { block, runRecording } from './fixtures/source-slice.mjs';

const phone = withShellParts(readFileSync(new URL('../web/app.js', import.meta.url), 'utf8'));
const section = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const sv = section(phone, '  async function startVoice(', '\n  function ');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function orbTap(dev) {
  const V = { state: 'idle', native: null, replyTo: null, admitting: false, admitReply: null, admitSend: false, stopAsked: false };
  const toasts = [];
  const ctx = runRecording(sv + '\nglobalThis.startVoice = startVoice;', { V, window: { WizAppCapture: { getState: () => null } }, parking: false, parkedReply: null,
    document: { activeElement: null }, performance, esc, toast: (...a) => toasts.push(a.join(' ')),
    DEV: () => dev, CHATS: { incognitoActive: () => false, modelRoute: () => ({ agent: 'hermes' }) }, sendSnap: () => ({ view: { id: 'w1', thread: 'thread-a' }, route: { agent: 'hermes' } }),
    generalVoiceSnap: () => null, store: { get: () => true, set() {} }, requestAnimationFrame: () => 1, setTimeout: () => 0, clearTimeout() {} });
  const named = n => ctx.calls.filter(c => c[0] === n);
  return { ctx, V, toasts, named };
}

test('phone app: a refused native start never opens the page mic, and says why', async () => {
  const why = 'The floating orb is listening. Finish that first.';
  const h = orbTap({ recActive: () => 'null', recStart: () => '', recStartWhy: () => why, recCancel() {} });
  await h.ctx.startVoice('auto', { replyTo: { wid: 'w1', sid: 'thread-a' } });
  assert.equal(h.named('openRec').length, 0, 'no getUserMedia: the page mic would put a Bluetooth speaker in call mode');
  assert.equal(h.named('micNeverOpened').length, 0);
  assert.equal(h.named('cancelVoice').length, 1, 'the take ends, nothing recorded');
  assert.deepEqual(h.toasts, ['🎙 ' + why + ' 5000'], 'the phone\'s own reason is on screen');
  assert.equal(h.V.native, null);
});

test('phone app before 0.10.89 (no recStartWhy) and a throwing start: still no page mic, a plain message', async () => {
  for (const dev of [{ recActive: () => 'null', recStart: () => '' }, { recActive: () => 'null', recStart: () => { throw new Error('bridge gone'); } }]) {
    const h = orbTap(dev);
    await h.ctx.startVoice('auto');
    assert.equal(h.named('openRec').length, 0);
    assert.equal(h.toasts.length, 1);
    assert.match(h.toasts[0], /recorder didn’t start/);
  }
});

test('phone app: a native take still starts natively', async () => {
  const h = orbTap({ recActive: () => 'null', recStart: () => 'take-1', recStartWhy: () => '' });
  await h.ctx.startVoice('auto');
  assert.equal(h.V.native, 'take-1');
  assert.equal(h.named('openRec').length, 0);
  assert.deepEqual(h.toasts, []);
});

test('browsers and the iPhone (no native recorder) keep the page mic', async () => {
  const h = orbTap(null);
  await h.ctx.startVoice('auto');
  assert.equal(h.named('openRec').length, 1, 'no native recorder: the page records as before');
});

test('app capture on the phone: no page-mic permission probe when the native start is refused', async () => {
  const c = readFileSync(new URL('../web/core/app-capture.js', import.meta.url), 'utf8');
  const asked = [];
  const nav = { userAgent: 'Mozilla/5.0 (Linux; Android 16; SM-S938B; wv) WizardOS-Android/0.10.80', maxTouchPoints: 5,
    mediaDevices: { getUserMedia: async a => { asked.push(a); return { getTracks: () => [{ stop() {} }] }; } } };
  const C = runRecording(`${block(c, '  function deviceAdapter(d) {')}\nthis.deviceAdapter = deviceAdapter;`, { W: { navigator: nav }, navigator: nav, JSON, Blob,
    fail: (code, m) => Object.assign(new Error(m), { code }) });
  const starts = [];
  const why = 'Allow the microphone for WizardOS, then tap the orb again';
  const err = await C.deviceAdapter({ recActive: () => 'null', recStart: k => { starts.push(k); return ''; }, recStartWhy: () => why }).start({ kind: 'app' }, {}, null).catch(e => e);
  assert.equal(err.code, 'native_start_failed');
  assert.equal(err.message, why);
  assert.deepEqual(asked, [], 'no getUserMedia in the phone app');
  assert.deepEqual(starts, ['app'], 'one native start, no retry behind a page-mic probe');
  const old = await C.deviceAdapter({ recActive: () => 'null', recStart: () => '' }).start({ kind: 'app' }, {}, null).catch(e => e);
  assert.equal(old.message, 'Native recording could not start.');
  assert.deepEqual(asked, []);
});

test('nothing in the phone app outside the call window sets the call mode, a communication device, SCO or a call volume stream', () => {
  // Lint-style rule: only call/CallAudio + call/CallActivity (a call window) may switch the phone's call audio, and
  // audio/CommRouteGuard only takes this app's route back. What runs is checked on the emulator (CommRouteScenario).
  const root = new URL('../android/app/src/main/java/ai/wizards/os/', import.meta.url);
  const files = [];
  const walk = (u, rel = '') => { for (const d of readdirSync(u, { withFileTypes: true })) { if (d.isDirectory()) walk(new URL(d.name + '/', u), rel + d.name + '/'); else if (d.name.endsWith('.java')) files.push(rel + d.name); } };
  walk(root);
  const call = new Set(['call/CallAudio.java', 'call/CallActivity.java']);
  for (const f of files) {
    if (call.has(f)) continue;
    const src = readFileSync(new URL(f, root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\\n])*"/g, '""').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(src, /\.(setMode|setCommunicationDevice|startBluetoothSco|setSpeakerphoneOn|setVolumeControlStream)\(|\.setBluetoothScoOn\((?!false\))/, f + ' changes the phone\'s call audio outside a call window');
  }
});
