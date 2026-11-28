// Box-to-phone push for app notifications (wizard-ux issue 1618, on for everyone; switch wizard/phone-push removed).
// The real android-relay.js runs in a vm with a stand-in Android bridge: the main page tells the Android app it is on
// (older Android apps kept a copy of the switch), never off; an app window never does, and an older Android app
// without the bridge is left alone. The native half (the line to the box, AppPushPolicy) has JVM tests, and the box
// half is humanitylabs-org/notifications api/phone/inbox.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { experienceRuntime } from './fixtures/skin-palettes-harness.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/phone-push';
const ORIGIN = 'https://wizard.example';

function fixture({ on = [], native = true, session = '' } = {}) {
  const push = [], notify = [], timers = [], observers = [], winListeners = {};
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
  if (native) c.WizardOSNative = { appPushSwitch: v => push.push(v), appNotifySwitch: v => notify.push(v) };
  vm.createContext(c);
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), c);
  const set = ids => { root.dataset.tweaks = ['wizard/desktop-chats', ...ids].join(' '); for (const o of observers) o.fn([]); };
  const settle = () => { for (const t of timers.filter(t => t.ms === 5000)) t.fn(); };
  const experience = () => { for (const f of winListeners['wos:experience'] || []) f(); };
  return { push, notify, set, settle, experience };
}

test('the main page tells the Android app the push is on, once, and never sends off', () => {
  const f = fixture();
  assert.deepEqual(f.push, [true], 'on at once, with no switch on this device');
  assert.deepEqual(f.notify, [true], 'the per-app reader it builds on is on for everyone (wizard-ux issue 1567)');
  f.experience(); f.settle(); f.set([]); f.experience();
  assert.deepEqual(f.push, [true], 'switches settling or changing never send off');
});

test('changing other switches never turns the push off', () => {
  const f = fixture({ on: [] });
  f.set(['wizard/swap-sides']); f.settle();
  assert.ok(!f.push.includes(false));
  assert.deepEqual(f.push, [true]);
});

test('a home-screen app window never calls it, and an older Android app without the bridge is left alone', () => {
  const f = fixture({ session: 'wizard-health' });
  f.settle(); f.experience();
  assert.deepEqual(f.push, []);
  assert.doesNotThrow(() => { const g = fixture({ native: false }); g.settle(); g.experience(); });
});

test('the switch is gone: not in the catalog, no default, and a saved choice for it is cleared', async () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  const ids = JSON.stringify(catalog);
  assert.ok(!ids.includes(SWITCH), 'not in the catalog');
  const { E, active } = experienceRuntime(); await E.refresh();
  assert.ok(!E.state.tweaks.some(t => t.id === SWITCH), 'not listed in Try new features');
  assert.equal((await E.defaults())[SWITCH], undefined); assert.ok(!active().includes(SWITCH), 'not loaded');
});
