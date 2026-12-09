// One quiet phone notification (humanitylabs-org/notifications issue 34, on for everyone; switch
// wizard/phone-quiet-push removed). The real android-relay.js runs in a vm with a stand-in Android bridge: the main
// page tells the Android app it is on (older Android apps kept a copy of the switch), never off; an app window
// never does, and an older Android app without the bridge is left alone. The native half (QuietPushPolicy) has JVM
// tests, and the emulator test QuietPushScenario reads the phone's shade.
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

test('the main page tells the Android app the quiet notification is on, once, and never sends off', () => {
  const f = fixture();
  assert.deepEqual(f.quiet, [true], 'on at once, with no switch on this device');
  f.experience(); f.settle(); f.set([]); f.experience();
  assert.deepEqual(f.quiet, [true], 'switches settling or changing never send off');
});

test('changing other switches never turns the quiet notification off', () => {
  const f = fixture({ on: [] });
  f.set(['wizard/swap-sides']); f.settle();
  assert.ok(!f.quiet.includes(false));
  assert.deepEqual(f.quiet, [true]);
});

test('a home-screen app window never calls it, and an older Android app without the bridge is left alone', () => {
  const f = fixture({ session: 'wizard-health' });
  f.settle(); f.experience();
  assert.deepEqual(f.quiet, []);
  assert.doesNotThrow(() => { const g = fixture({ native: false }); g.settle(); g.experience(); });
  assert.doesNotThrow(() => { const g = fixture({ method: false }); g.settle(); g.set([]); });
});

test('the switch is gone: not in the catalog, no default, and a saved choice for it is cleared', async () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  const ids = JSON.stringify(catalog);
  assert.ok(!ids.includes(SWITCH), 'not in the catalog');
  const { E, active } = experienceRuntime(); await E.refresh();
  assert.ok(!E.state.tweaks.some(t => t.id === SWITCH), 'not listed in Try new features');
  assert.equal((await E.defaults())[SWITCH], undefined); assert.ok(!active().includes(SWITCH), 'not loaded');
});
