// iPhone home-screen app (wizard-ux#2274): iOS asks for the microphone again on every getUserMedia() of a home-screen
// web app once the last capture ended, so the orb must keep the stream it opened for the rest of the launch (track
// switched off between takes) instead of opening a fresh one per tap. A Safari tab, Android and desktop still release
// the microphone after every take. Browser proof: tests/qa-ios-home-screen-mic.cjs (three orb taps -> one request).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withAppParts } from './fixtures/app-parts.mjs';

const app = withAppParts(readFileSync(new URL('../web/app.js', import.meta.url), 'utf8'));
const between = (a, b) => { const i = app.indexOf(a), j = app.indexOf(b, i + 1); assert.ok(i >= 0 && j > i, a); return app.slice(i, j); };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

function world({ ua = IPHONE, standalone = true, store = {} } = {}) {
  const log = [], toasts = [], tracks = [];
  let n = 0;
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const ctx = vm.createContext({
    V: { state: 'idle' }, DEV: () => null, log, toast: (i, t) => toasts.push(t), localStorage: ls,
    window: { MediaRecorder: function () {}, WizAppCapture: { getState: () => null } },
    navigator: {
      userAgent: ua, standalone, maxTouchPoints: 5,
      mediaDevices: { getUserMedia: async () => { const id = ++n; log.push('gum:' + id); const t = { id, enabled: true, readyState: 'live', stop() { this.readyState = 'ended'; log.push('stop:' + id); } }; tracks.push(t); return { id, getTracks: () => [t], getAudioTracks: () => [t] }; } },
    },
    browserMicIsExternal: async () => false, Promise, Error,
  });
  vm.runInContext(between('  async function openMic() {', '  async function openRec(').replace(/try \{ navigator\.permissions[^\n]*\n/, '') + '\nthis.api = { openMic, releaseMic };', ctx);
  return { api: ctx.api, log, toasts, tracks, store };
}
// One take as the orb does it: open the mic, record, then end the take (stopStream / dropWarm release it).
async function take(w) { const s = await w.api.openMic(); const on = s.getAudioTracks()[0].enabled; w.api.releaseMic(s); return on; }

test('home-screen iPhone app: three takes ask for the microphone once, and every take records from an enabled track', async () => {
  const w = world();
  const enabled = [await take(w), await take(w), await take(w)];
  assert.deepEqual(w.log, ['gum:1'], 'one request for three takes (main asked three times)');
  assert.deepEqual(enabled, [true, true, true], 'each take records sound');
  assert.equal(w.tracks[0].enabled, false, 'between takes the kept track is switched off: nothing is recorded');
  assert.equal(w.tracks[0].readyState, 'live');
});

test('a microphone iOS ended (background, a call) is opened again on the next take', async () => {
  const w = world();
  await take(w); w.tracks[0].stop();
  assert.equal(await take(w), true);
  assert.deepEqual(w.log.filter(x => x.startsWith('gum')), ['gum:1', 'gum:2']);
});

test('a later launch: iOS asks once more and Wizard says so once ever, in plain words', async () => {
  const first = world();
  await take(first); await take(first);
  assert.deepEqual(first.toasts, [], 'the very first launch shows no note');
  const second = world({ store: first.store });
  await take(second); await take(second);
  assert.equal(second.toasts.length, 1);
  assert.match(second.toasts[0], /iPhone asks for the microphone again each time Wizard opens from the home screen/);
  const third = world({ store: second.store });
  await take(third);
  assert.deepEqual(third.toasts, [], 'never a second time');
});

for (const [label, opts] of [['Safari tab on iPhone', { standalone: false }], ['Android', { ua: ANDROID, standalone: undefined }]]) {
  test(`${label}: unchanged, the microphone is released after every take`, async () => {
    const w = world(opts);
    await take(w); await take(w);
    assert.deepEqual(w.log, ['gum:1', 'stop:1', 'gum:2', 'stop:2']);
    assert.deepEqual(w.toasts, []);
  });
}
