// One quiet phone notification (humanitylabs-org/notifications issue 34, switch wizard/phone-quiet-push, off by
// default). The real android-relay.js runs in a vm with a stand-in Android bridge: the main page copies the switch to
// the Android app as it flips (on at once, off only once the page's switches have settled, never twice the same), an
// app window never does, and an older Android app without the call is left alone. The native half (QuietPushPolicy)
// has JVM tests, and the emulator test QuietPushScenario reads the phone's shade with the switch off and on.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { experienceRuntime } from './fixtures/skin-palettes-harness.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/phone-quiet-push';
const ORIGIN = 'https://wizard.example';

function fixture({ on = [], native = true, session = '', method = true } = {}) {
  const quiet = [], timers = [], observers = [], winListeners = {};
  const root = { dataset: { tweaks: ['wizard/desktop-chats', ...on].join(' ') }, setAttribute() {} };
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
  if (native) c.WizardOSNative = { appPushSwitch() {}, appNotifySwitch() {}, ...(method ? { appPushQuietSwitch: v => quiet.push(v) } : {}) };
  vm.createContext(c);
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), c);
  const set = ids => { root.dataset.tweaks = ['wizard/desktop-chats', ...ids].join(' '); for (const o of observers) o.fn([]); };
  const settle = () => { for (const t of timers.filter(t => t.ms === 5000)) t.fn(); };
  const experience = () => { for (const f of winListeners['wos:experience'] || []) f(); };
  return { quiet, set, settle, experience };
}

test('switch off (the default): nothing is sent before the switches settle, then off once', () => {
  const f = fixture();
  assert.deepEqual(f.quiet, [], 'no early off: a start never flips the phone line off and on again');
  f.experience();
  assert.deepEqual(f.quiet, []);
  f.settle();
  assert.deepEqual(f.quiet, [false], 'off once settled, so a phone that had it on goes back to the Ready line');
  f.experience(); f.set(['wizard/swap-sides']); f.settle();
  assert.deepEqual(f.quiet, [false], 'never sent twice the same');
});

test('switch on: on at once, and the phone follows each flip', () => {
  const f = fixture({ on: [SWITCH] });
  assert.deepEqual(f.quiet, [true]);
  f.settle(); f.experience();
  assert.deepEqual(f.quiet, [true]);
  f.set([]);
  assert.deepEqual(f.quiet, [true, false]);
  f.set([SWITCH]);
  assert.deepEqual(f.quiet, [true, false, true]);
});

test('turned on after load: the change reaches the phone without a reload', () => {
  const f = fixture();
  f.set([SWITCH]);
  assert.deepEqual(f.quiet, [true]);
});

test('a home-screen app window never calls it, and older Android apps are left alone', () => {
  const f = fixture({ session: 'wizard-health', on: [SWITCH] });
  f.settle(); f.experience(); f.set([]);
  assert.deepEqual(f.quiet, []);
  assert.doesNotThrow(() => { const g = fixture({ native: false, on: [SWITCH] }); g.settle(); g.experience(); });
  assert.doesNotThrow(() => { const g = fixture({ method: false, on: [SWITCH] }); g.settle(); g.set([]); });
});

test('the switch is listed, off by default, linked to its issue, and in the phone area', async () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(catalog.tweaks.includes(SWITCH));
  assert.ok(!catalog.defaults.includes(SWITCH));
  const m = JSON.parse(read('web/tweaks/wizard/phone-quiet-push/manifest.json'));
  assert.equal(m.id, SWITCH);
  assert.equal(m.area, 'phone');
  assert.deepEqual(m.issues, ['humanitylabs-org/notifications#34']);
  const { E, active } = experienceRuntime(); await E.refresh();
  assert.ok(E.state.tweaks.some(t => t.id === SWITCH), 'listed in Try new features');
  assert.ok(!(await E.defaults())[SWITCH], 'off by default');
  assert.ok(!active().includes(SWITCH), 'not on for anyone until turned on');
});
