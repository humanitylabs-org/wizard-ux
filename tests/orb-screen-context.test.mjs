// The orb knows what you're watching (humanitylabs-org/wizard-ux issue 2301), on for everyone: its switch
// wizard/orb-screen-context is gone. The real android-relay.js tells Android app 0.10.104 (which still keeps a copy of
// the switch) once that it is on, never from an app window and never off; the real settings.js always shows one line
// for notification access under the orb switch when the Android app can act on it; a saved choice for the switch is
// cleared. The native half (ScreenContext, MediaWatch) has JVM tests in android/app/src/test; the Agent Service
// resolves the packet (humanitylabs-org/wizard-agent-service server/screen-context.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, existsSync } from 'node:fs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/orb-screen-context';
const ORIGIN = 'https://wizard.example';

function relay({ native = true, session = '', method = true } = {}) {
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
  if (native) c.WizardOSNative = { appPushSwitch() {}, appNotifySwitch() {}, appPushQuietSwitch() {}, ...(method ? { orbScreenContextSwitch: v => sent.push(v) } : {}) };
  vm.createContext(c);
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), c);
  const set = ids => { root.dataset.tweaks = ['wizard/desktop-chats', ...ids].join(' '); for (const o of observers) o.fn([]); };
  const settle = () => { for (const t of timers.filter(t => t.ms === 5000)) t.fn(); };
  const experience = () => { for (const f of winListeners['wos:experience'] || []) f(); };
  return { sent, set, settle, experience };
}

test('the Android app is told on once at load, never off, whatever the page switches do', () => {
  const f = relay();
  assert.deepEqual(f.sent, [true], 'on at once, so Android app 0.10.104 captures at the tap');
  f.settle(); f.experience(); f.set(['wizard/swap-sides']); f.set([]); f.settle();
  assert.deepEqual(f.sent, [true], 'never again and never off');
});

test('a home-screen app window never calls it, and an Android app without the call is left alone', () => {
  const f = relay({ session: 'wizard-health' });
  f.settle(); f.experience();
  assert.deepEqual(f.sent, []);
  assert.doesNotThrow(() => { const g = relay({ native: false }); g.settle(); g.experience(); });
  assert.doesNotThrow(() => { const g = relay({ method: false }); g.settle(); g.set([]); });
});

test('no switch: a saved on/off is cleared and never requested; no package, no help line, listed as on for everyone', async () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  for (const k of ['tweaks', 'defaults', 'promotedDefaults']) assert.ok(!(cat[k] || []).includes(ID), k);
  assert.equal(existsSync(new URL('../web/tweaks/wizard/orb-screen-context', import.meta.url)), false);
  const help = JSON.parse(read('skill/help.json'));
  assert.ok(!Object.values(help).some(g => g && typeof g === 'object' && Object.hasOwn(g, ID)));
  assert.equal(help.retired['Orb sees what you watch'], 'on for everyone.');
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest'],
    ['wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix: { [ID]: true, 'miguel/send-and-go': true }, defaultsMigrated: true, machinesHomeMoved: true, miguelLayoutMoved: true })]]);
  let active = [];
  const window = { WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active; }, loadTweaks: async ids => { active = ids; } },
    addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(read('web/core/experience.js'), { window, setTimeout, document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} }, Event, URL, AbortSignal, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read('web/' + url.pathname.split('/wizard-os-home/')[1])) }) });
  await window.WosExperience.refresh();
  const now = JSON.parse(storage.get('wos.skin-tweaks.v1'));
  assert.equal(Object.hasOwn(now.mix, ID), false); assert.equal(now.mix['miguel/send-and-go'], true, 'other choices kept');
  assert.ok(!active.includes(ID));
  assert.ok(!window.WosExperience.state.tweaks.some(t => t.id === ID), 'not offered as a switch');
});

function settings({ media = false, bridge = true } = {}) {
  const calls = [];
  const s = { console, navigator: { userAgent: 'Android' }, location: { host: 'fixture.invalid' }, setTimeout, CSS: { escape: String },
    document: { activeElement: null, documentElement: { dataset: { tweaks: 'wizard/desktop-chats' } } } };
  s.window = s; s.WizCore = {}; s.WizBrand = { html: 'W' };
  s.WizardOSNative = { everywhere: () => '{"enabled":true,"overlay":true,"keyboard":true}', setEverywhere() {}, voiceTypingSettings() {},
    ...(bridge ? { orbScreenContext: () => JSON.stringify({ on: true, media, screen: true }), orbScreenContextSettings: () => calls.push('settings') } : {}) };
  vm.runInNewContext(withSettingsParts(read('web/core/settings.js')), s);
  const root = { innerHTML: '', scrollTop: 0, classList: { add() {} }, dataset: {}, contains: () => false, querySelector: () => null, addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', helpSub: '' });
  view.focus('assistant');
  return { root, view, calls };
}
const tapRow = st => ({ closest: sel => sel === '[data-st]' ? { dataset: { st } } : sel === '[data-settings-feature]' ? { dataset: { settingsFeature: 'assistant' } } : null });

test('Settings: an older Android app without the call shows no line it cannot act on', () => {
  assert.doesNotMatch(settings({ bridge: false }).root.innerHTML, /data-st="orb-context"/);
});

test('Settings: with no switch, one line under the orb switch says what notification access is for and opens it', () => {
  const h = settings({ media: false });
  const html = h.root.innerHTML;
  assert.equal((html.match(/data-st="orb-context"/g) || []).length, 1);
  assert.match(html, /What&#39;s playing|What's playing/);
  assert.match(html, /Allow notification access so the orb knows what is playing when you ask/);
  assert.ok(html.indexOf('data-st="everywhere"') < html.indexOf('data-st="orb-context"') && html.indexOf('data-st="orb-context"') < html.indexOf('data-st="side"'), 'next to the orb switch');
  h.view.dispatch(tapRow('orb-context'));
  assert.deepEqual(h.calls, ['settings']);
  assert.match(settings({ media: true }).root.innerHTML, /On · tap the orb over a video and it knows what you just heard/);
});
