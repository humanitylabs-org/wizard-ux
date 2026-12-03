// The orb knows what you're watching (humanitylabs-org/wizard-ux issue 2301, switch wizard/orb-screen-context, off by
// default). The real android-relay.js copies the switch to the Android app as it flips (on at once, off only once the
// page's switches have settled, never twice the same; never from an app window; older apps left alone), and the real
// settings.js shows one line for notification access under the orb switch only while the switch is on. The native
// half (ScreenContext, MediaWatch) has JVM tests in android/app/src/test; the Agent Service resolves the packet
// (humanitylabs-org/wizard-agent-service server/screen-context.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { experienceRuntime } from './fixtures/skin-palettes-harness.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/orb-screen-context';
const ORIGIN = 'https://wizard.example';

function relay({ on = [], native = true, session = '', method = true } = {}) {
  const sent = [], timers = [], observers = [], winListeners = {};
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
  if (native) c.WizardOSNative = { appPushSwitch() {}, appNotifySwitch() {}, appPushQuietSwitch() {}, ...(method ? { orbScreenContextSwitch: v => sent.push(v) } : {}) };
  vm.createContext(c);
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), c);
  const set = ids => { root.dataset.tweaks = ['wizard/desktop-chats', ...ids].join(' '); for (const o of observers) o.fn([]); };
  const settle = () => { for (const t of timers.filter(t => t.ms === 5000)) t.fn(); };
  const experience = () => { for (const f of winListeners['wos:experience'] || []) f(); };
  return { sent, set, settle, experience };
}

test('switch off (the default): the phone is told off once, after the switches settle, and never on', () => {
  const f = relay();
  assert.deepEqual(f.sent, [], 'no early off');
  f.experience();
  assert.deepEqual(f.sent, []);
  f.settle();
  assert.deepEqual(f.sent, [false], 'off once settled, so a phone that had it on stops capturing');
  f.experience(); f.set(['wizard/swap-sides']); f.settle();
  assert.deepEqual(f.sent, [false], 'never sent twice the same');
});

test('switch on: on at once, and the phone follows each flip without a reload', () => {
  const f = relay({ on: [SWITCH] });
  assert.deepEqual(f.sent, [true]);
  f.settle(); f.experience();
  assert.deepEqual(f.sent, [true]);
  f.set([]);
  assert.deepEqual(f.sent, [true, false]);
  f.set([SWITCH]);
  assert.deepEqual(f.sent, [true, false, true]);
});

test('a home-screen app window never calls it, and an Android app without the call is left alone', () => {
  const f = relay({ session: 'wizard-health', on: [SWITCH] });
  f.settle(); f.experience(); f.set([]);
  assert.deepEqual(f.sent, []);
  assert.doesNotThrow(() => { const g = relay({ native: false, on: [SWITCH] }); g.settle(); g.experience(); });
  assert.doesNotThrow(() => { const g = relay({ method: false, on: [SWITCH] }); g.settle(); g.set([]); });
});

test('the switch is listed, off by default, linked to its issue, in the phone area', async () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(catalog.tweaks.includes(SWITCH));
  assert.ok(!catalog.defaults.includes(SWITCH));
  const m = JSON.parse(read('web/tweaks/wizard/orb-screen-context/manifest.json'));
  assert.equal(m.id, SWITCH);
  assert.equal(m.area, 'phone');
  assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2301']);
  const { E, active } = experienceRuntime(); await E.refresh();
  assert.ok(E.state.tweaks.some(t => t.id === SWITCH), 'listed in Try new features');
  assert.ok(!(await E.defaults())[SWITCH], 'off by default');
  assert.ok(!active().includes(SWITCH), 'not on for anyone until turned on');
});

function settings({ on = false, media = false, bridge = true } = {}) {
  const calls = [];
  const s = { console, navigator: { userAgent: 'Android' }, location: { host: 'fixture.invalid' }, setTimeout, CSS: { escape: String },
    document: { activeElement: null, documentElement: { dataset: { tweaks: on ? `wizard/desktop-chats ${SWITCH}` : 'wizard/desktop-chats' } } } };
  s.window = s; s.WizCore = {}; s.WizBrand = { html: 'W' };
  s.WizardOSNative = { everywhere: () => '{"enabled":true,"overlay":true,"keyboard":true}', setEverywhere() {}, voiceTypingSettings() {},
    ...(bridge ? { orbScreenContext: () => JSON.stringify({ on, media, screen: true }), orbScreenContextSettings: () => calls.push('settings') } : {}) };
  vm.runInNewContext(withSettingsParts(read('web/core/settings.js')), s);
  const root = { innerHTML: '', scrollTop: 0, classList: { add() {} }, dataset: {}, contains: () => false, querySelector: () => null, addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', helpSub: '' });
  view.focus('assistant');
  return { root, view, calls };
}
const tapRow = st => ({ closest: sel => sel === '[data-st]' ? { dataset: { st } } : sel === '[data-settings-feature]' ? { dataset: { settingsFeature: 'assistant' } } : null });

test('Settings: with the switch off the Assistant page is exactly as before', () => {
  const off = settings({ on: false });
  assert.doesNotMatch(off.root.innerHTML, /data-st="orb-context"/);
  assert.doesNotMatch(settings({ on: true, bridge: false }).root.innerHTML, /data-st="orb-context"/, 'an older Android app shows no line it cannot act on');
});

test('Settings: switch on, one line under the orb switch says what notification access is for and opens it', () => {
  const h = settings({ on: true, media: false });
  const html = h.root.innerHTML;
  assert.equal((html.match(/data-st="orb-context"/g) || []).length, 1);
  assert.match(html, /What&#39;s playing|What's playing/);
  assert.match(html, /Allow notification access so the orb knows what is playing when you ask/);
  assert.ok(html.indexOf('data-st="everywhere"') < html.indexOf('data-st="orb-context"') && html.indexOf('data-st="orb-context"') < html.indexOf('data-st="side"'), 'next to the orb switch');
  h.view.dispatch(tapRow('orb-context'));
  assert.deepEqual(h.calls, ['settings']);
  assert.match(settings({ on: true, media: true }).root.innerHTML, /On · tap the orb over a video and it knows what you just heard/);
});
