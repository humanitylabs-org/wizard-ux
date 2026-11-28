// Phone recovery mode (wizard-ux issue 1775, on for everyone; the switch wizard/phone-recovery-mode was removed).
// The real android-relay.js runs in a vm with a stand-in Android bridge: the main page tells Android apps 0.10.71 to
// 0.10.86 (which kept a copy of the old switch) that it is on, once; an app window never does, and an older Android
// app without the bridge is left alone. The start rules (when a start opens in recovery mode, what the card says) have
// JVM tests in android/app/src/test/java/ai/wizards/os/StartPolicyTest.java; the card is drawn in HomeScreenIconTest.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { experienceRuntime } from './fixtures/skin-palettes-harness.mjs';
import { java, method } from './fixtures/s1-java-slice.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/phone-recovery-mode';
const ORIGIN = 'https://wizard.example';

function fixture({ native = true, session = '' } = {}) {
  const sent = [], timers = [], observers = [], winListeners = {};
  const root = { dataset: { tweaks: 'wizard/desktop-chats' }, setAttribute() {} };
  const href = ORIGIN + '/wizard-os-home/' + (session ? '?app-session=' + session : '');
  const c = { URL, URLSearchParams, console, JSON, Date, Proxy, Reflect, location: new URL(href),
    document: { readyState: 'complete', hidden: false, documentElement: root, body: { appendChild() {} }, querySelectorAll: () => [],
      createElement: () => ({}), getElementById: () => null, addEventListener() {} },
    MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} },
    navigator: {}, dispatchEvent() {}, CustomEvent: class {}, localStorage: { getItem: () => null, setItem() {} },
    setInterval() {}, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
    addEventListener: (n, f) => (winListeners[n] ||= []).push(f) };
  c.window = c;
  c.WizCore = { apps: () => ({ APPS: [], APP: {} }) };
  if (native) c.WizardOSNative = { recoveryModeSwitch: v => sent.push(v) };
  vm.createContext(c);
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), c);
  const settle = () => { for (const t of timers.filter(t => t.ms === 5000)) t.fn(); };
  const experience = () => { for (const f of winListeners['wos:experience'] || []) f(); };
  const tweaks = ids => { root.dataset.tweaks = ids.join(' '); for (const o of observers) o.fn([]); };
  return { sent, settle, experience, tweaks };
}

test('the main page tells an Android app that kept the old switch that recovery mode is on, once, whatever the tweaks say', () => {
  const f = fixture();
  assert.deepEqual(f.sent, [true], 'on at once, no wait for the switches');
  f.tweaks([]); f.settle(); f.experience(); f.tweaks([SWITCH]); f.tweaks([]);
  assert.deepEqual(f.sent, [true], 'never off, never again');
});

test('a home-screen app window never calls it, and an older Android app without the bridge is left alone', () => {
  const f = fixture({ session: 'messenger' });
  f.settle(); f.experience();
  assert.deepEqual(f.sent, []);
  assert.doesNotThrow(() => { const g = fixture({ native: false }); g.settle(); g.experience(); });
});

test('the switch is gone: not offered, and a saved choice for it is not loaded', async () => {
  const { E, active } = experienceRuntime(); await E.refresh();
  assert.ok(!E.state.tweaks.some(t => t.id === SWITCH), 'not in Try new features');
  assert.ok(!(SWITCH in (await E.defaults())), 'no default');
  assert.ok(!active().includes(SWITCH), 'not loaded');
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!catalog.tweaks.includes(SWITCH), 'not in the catalog');
});

test('the real MainActivity.onStart holds the outbox and the meeting recovery back only on a recovery start', () => {
  class AppSessionActivity {}
  const run = paused => {
    const did = [];
    const ai = { wizards: { os: { AppSessionActivity, StartGuard: { paused: () => paused },
      device: { AppState: { shellFront: () => true } },
      everywhere: { EverywhereService: { setAppInFront: () => did.push('front') }, EverywhereOutbox: { get: () => ({ pump: () => did.push('pump') }) } },
      mizel: { MeetingRecorderService: { recoverFromActivity: () => did.push('recover') } } } } };
    method(java('MainActivity.java'), 'protected void onStart()', { scope: { ai, AppSessionActivity, device: { onStart: () => did.push('device') } }, base: class { onStart() {} } });
    return did;
  };
  assert.deepEqual(run(false), ['device', 'front', 'pump', 'recover'], 'a normal start runs the outbox and the meeting recovery');
  assert.deepEqual(run(true), ['device', 'front'], 'recovery mode: the shell is told, the background work waits for Start normally');
});
