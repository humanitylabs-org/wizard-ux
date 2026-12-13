// App icons open the main Wizard (wizard-ux issue 2713, on for everyone).
// The real home-screen-policy.js, deeplink.js and android-relay.js run in a vm: an app's icon page (?app-session=<id>)
// moves to the shell's own ?open=<id> link in a browser, hands the app to the main Wizard in an Android app that has
// openAppInWizard, and keeps its window in an older Android app. The native rule is a JVM test (AppWindowsPolicyTest
// appIconOpensTheMainWizardAtTheShellLink); the browser run is tests/qa-app-icons-open-wizard.cjs. The separate
// app-window mechanism (wizard-os issue 650: a link inside an app's own window, or a notification's Open) is
// unaffected by this feature and stays covered by tests/app-windows.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ORIGIN = 'https://wizard.example';
const APPS = [{ id: 'wizard-music', name: 'Music', kind: 'wizard', url: '/wizard-music/' }];

function fixture({ session = 'wizard-music', path = '', native = null, mac = false } = {}) {
  const replaced = [], handed = [], opened = [];
  let stopped = 0;
  const root = { dataset: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const qs = session !== null ? '?app-session=' + session + (path ? '&app-path=' + encodeURIComponent(path) : '') : '';
  const location = new URL(ORIGIN + '/wizard-os-home/index.html' + qs);
  location.replace = u => replaced.push(u);
  const c = { URL, URLSearchParams, console, JSON, Date, Proxy, Reflect, location,
    document: { readyState: 'complete', hidden: false, documentElement: root, body: { appendChild() {} }, querySelectorAll: () => [],
      createElement: () => ({}), getElementById: () => null, addEventListener() {} },
    MutationObserver: class { observe() {} }, navigator: {}, dispatchEvent() {}, CustomEvent: class {},
    localStorage: { getItem: () => null, setItem() {} },
    setInterval() {}, setTimeout() { return 0; }, clearTimeout() {}, addEventListener() {}, stop: () => { stopped++; } };
  c.window = c;
  // The Mac app window's own document-start marker (try-wizard WizardAppWindow, read-only).
  if (mac) Object.defineProperty(c, 'wizardMacAppWindow', { value: mac, writable: false, configurable: false });
  c.WizCore = { apps: () => ({ APPS, APP: Object.fromEntries(APPS.map(a => [a.id, a])) }) };
  if (native) {
    c.WizardOSNative = { openAppWindow: id => { opened.push(id); return true; } };
    if (native === 'new' || native === 'refuse') c.WizardOSNative.openAppInWizard = id => { handed.push(id); return native === 'new'; };
  }
  vm.createContext(c);
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), c);
  return { ctx: c, P: c.WizHomeScreenPolicy, R: c.WizAndroidRelay, root, replaced, handed, opened, stopped: () => stopped };
}

test('in a browser: the icon page moves to the shell with the app open, nothing is mounted', () => {
  const f = fixture();
  assert.deepEqual(f.replaced, [ORIGIN + '/wizard-os-home/?open=wizard-music&iw=1'], 'the shell\'s own ?open= link, marked iw=1 so it never asks for the app\'s own window either');
  assert.equal(f.stopped(), 1, 'the one-app page stops loading');
  assert.equal(f.P.handedOff, true); assert.equal(f.P.mode, true, 'still never the workspace on this page');
  assert.equal(f.P.appsInWizard(), true);
  assert.equal(f.root.dataset.leaving, '1');
});

test('ids the shell link would not take stay on the one-app page (never a crafted ?open=)', () => {
  for (const session of ['', 'a_b', 'x'.repeat(65), '../x']) {
    const f = fixture({ session });
    assert.deepEqual(f.replaced, [], session); assert.equal(f.P.handedOff, false);
  }
  assert.deepEqual(fixture({ session: null }).replaced, [], 'the shell itself is never moved');
});

test('in the Android app: the icon hands the app to the main Wizard; an older app keeps its window', () => {
  const f = fixture({ native: 'new' });
  assert.deepEqual(f.handed, ['wizard-music']); assert.deepEqual(f.replaced, [], 'the Android app moves it, not the page');
  assert.equal(f.P.handedOff, true);
  const old = fixture({ native: 'old' });
  assert.deepEqual(old.replaced, [], 'an older Android app refuses other pages in an app window: stay');
  assert.equal(old.P.handedOff, false); assert.equal(old.P.mode, true);
  const refused = fixture({ native: 'refuse' });
  assert.deepEqual(refused.handed, ['wizard-music']); assert.equal(refused.P.handedOff, false, 'the Android app said no: the window stays');
});

test('the Android app routes an icon\'s link into an open Wizard only once the shell has registered its link handlers', () => {
  const D = fixture({ session: null }).ctx.WizCore.deeplink, apps = [];
  assert.equal(D.ready, false, 'still loading: the Android app loads the link instead');
  D.handle({ app: (id, src, outside) => apps.push([id, outside]) });
  assert.equal(D.ready, true);
  assert.equal(D.route(ORIGIN + '/wizard-os-home/?open=wizard-music'), true);
  assert.deepEqual(apps, [['wizard-music', false]], 'opened inside Wizard by its own handler');
});

test('a link to a page of this app (its own window asked for a destination) keeps that window: it is not handed off', () => {
  const f = fixture({ path: '/wizard-music/album/9' });
  assert.deepEqual(f.replaced, [], 'the page is not moved to ?open=');
  assert.equal(f.P.handedOff, false); assert.equal(f.P.mode, true, 'still an app session, its own window');
  const native = fixture({ path: '/wizard-music/album/9', native: 'new' });
  assert.deepEqual(native.handed, [], 'the Android app is not asked to hand it to the main Wizard either');
  assert.equal(native.P.handedOff, false);
  // A plain icon tap (no destination) still hands off as before.
  assert.equal(fixture({ path: '' }).P.handedOff, true);
});

test('in the Mac app window (its Dock icon, try-wizard#416): the one-app page stays, nothing is handed to the main Wizard', () => {
  const f = fixture({ mac: true });
  assert.deepEqual(f.replaced, [], 'the page is not moved to the shell\'s ?open= link');
  assert.equal(f.stopped(), 0, 'the one-app page keeps loading');
  assert.equal(f.P.appsInWizard(), false);
  assert.equal(f.P.handedOff, false); assert.equal(f.P.mode, true, 'the one-app page mounts');
  assert.equal(f.root.dataset.leaving, undefined, 'never marked as leaving');
  assert.equal(f.root.attrs['data-app-session'], 'wizard-music');
  // Only the exact read-only marker counts: anything else is a phone or a web app and still hands off.
  for (const mac of ['1', 'true', 1]) assert.equal(fixture({ mac }).P.handedOff, true, String(mac));
  assert.equal(fixture().P.handedOff, true, 'a browser / installed web app icon still opens the main Wizard');
});

test('a cold boot at the icon\'s own ?open=<id>&iw=1 link never asks the Android app for a separate window', () => {
  // The exact scenario Codex flagged: Android evicted MainActivity's task from Recents, so an icon's
  // openAppInWizard hand-off boots a fresh MainActivity at ?open=<id>&iw=1 instead of reusing an open one
  // (onNewIntent). That boot's own deeplink.consume() must not also ask for the app's own window.
  const opened = [];
  const root = { dataset: {}, setAttribute() {} };
  const location = new URL(ORIGIN + '/wizard-os-home/?open=wizard-music&iw=1');
  const c = { URL, URLSearchParams, console, JSON, Date, Proxy, Reflect, location,
    document: { readyState: 'complete', hidden: false, documentElement: root, body: { appendChild() {} }, querySelectorAll: () => [],
      createElement: () => ({}), getElementById: () => null, addEventListener() {} },
    MutationObserver: class { observe() {} }, navigator: {}, dispatchEvent() {}, CustomEvent: class {},
    localStorage: { getItem: () => null, setItem() {} }, history: { state: null, replaceState() {} },
    setInterval() {}, setTimeout() { return 0; }, clearTimeout() {}, addEventListener() {}, stop() {} };
  c.window = c;
  c.WizCore = { apps: () => ({ APPS, APP: Object.fromEntries(APPS.map(a => [a.id, a])) }) };
  c.WizardOSNative = { openAppWindow: id => { opened.push(id); return true; } }; // no openAppInWizard: a cold boot, not the icon's own window
  vm.createContext(c);
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), c);
  const asked = [];
  // The real web/app-boot.js app(id, srcEl, outside) handler: asks the Android bridge for an app window first.
  c.WizCore.deeplink.handle({ app: (id, src, outside) => { asked.push([id, outside]); c.WizAndroidRelay.openAppWindow(id, '', { outside }); } });
  c.WizCore.deeplink.consume();
  assert.deepEqual(asked, [['wizard-music', false]], 'outside is forced false for an iw=1 link: never asks for a window');
  assert.deepEqual(opened, [], 'openAppWindow was never actually called: the icon hand-off lands in the shell, not a second window');
});
