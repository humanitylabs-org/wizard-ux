// App icons open the main Wizard (wizard-ux issue 2713, switch wizard/app-icons-open-wizard, off by default).
// The real home-screen-policy.js, deeplink.js and android-relay.js run in a vm: with the switch on, an app's icon page
// (?app-session=<id>) moves to the shell's own ?open=<id> link in a browser, hands the app to the main Wizard in an
// Android app that has openAppInWizard, keeps its window in an older Android app, and the shell never opens an app's
// own window. With the switch off nothing changes. The native rule is a JVM test (AppWindowsPolicyTest
// appIconOpensTheMainWizardAtTheShellLink); the browser run is tests/qa-app-icons-open-wizard.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ORIGIN = 'https://wizard.example', ID = 'wizard/app-icons-open-wizard';
const APPS = [{ id: 'wizard-music', name: 'Music', kind: 'wizard', url: '/wizard-music/' }];

function fixture({ session = 'wizard-music', worn = [], tweaks = '', native = null } = {}) {
  const replaced = [], handed = [], opened = [];
  let stopped = 0;
  const root = { dataset: tweaks ? { tweaks } : {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const location = new URL(ORIGIN + '/wizard-os-home/index.html' + (session !== null ? '?app-session=' + session : ''));
  location.replace = u => replaced.push(u);
  const store = { 'wos.tweaks.expect': JSON.stringify(worn) };
  const c = { URL, URLSearchParams, console, JSON, Date, Proxy, Reflect, location,
    document: { readyState: 'complete', hidden: false, documentElement: root, body: { appendChild() {} }, querySelectorAll: () => [],
      createElement: () => ({}), getElementById: () => null, addEventListener() {} },
    MutationObserver: class { observe() {} }, navigator: {}, dispatchEvent() {}, CustomEvent: class {},
    localStorage: { getItem: k => store[k] ?? null, setItem() {} },
    setInterval() {}, setTimeout() { return 0; }, clearTimeout() {}, addEventListener() {}, stop: () => { stopped++; } };
  c.window = c;
  c.WizCore = { apps: () => ({ APPS, APP: Object.fromEntries(APPS.map(a => [a.id, a])) }) };
  if (native) {
    c.WizardOSNative = { openAppWindow: id => { opened.push(id); return true; } };
    if (native === 'new' || native === 'refuse') c.WizardOSNative.openAppInWizard = id => { handed.push(id); return native === 'new'; };
  }
  vm.createContext(c);
  for (const f of ['web/core/home-screen-policy.js', 'web/core/deeplink.js', 'web/core/android-relay.js']) vm.runInContext(read(f), c);
  return { ctx: c, P: c.WizHomeScreenPolicy, R: c.WizAndroidRelay, root, replaced, handed, opened, stopped: () => stopped };
}

test('switch off: an app icon still opens its own one-app page, and Android links still open app windows', () => {
  for (const native of [null, 'new']) {
    const f = fixture({ native });
    assert.equal(f.P.mode, true); assert.equal(f.P.handedOff, false); assert.equal(f.P.appsInWizard(), false);
    assert.deepEqual(f.replaced, []); assert.deepEqual(f.handed, []); assert.equal(f.root.dataset.leaving, undefined);
  }
  const shell = fixture({ session: null, native: 'new' });
  assert.equal(shell.R.openAppWindow('wizard-music', '', { outside: true }), true, 'a notification link opens the app window, as today');
});

test('switch on in a browser: the icon page moves to the shell with the app open, nothing is mounted', () => {
  for (const on of [{ worn: [ID] }, { tweaks: 'wizard/text-size ' + ID }]) {
    const f = fixture(on);
    assert.deepEqual(f.replaced, [ORIGIN + '/wizard-os-home/?open=wizard-music'], 'the shell\'s own ?open= link, nothing else carried');
    assert.equal(f.stopped(), 1, 'the one-app page stops loading');
    assert.equal(f.P.handedOff, true); assert.equal(f.P.mode, true, 'still never the workspace on this page');
    assert.equal(f.root.dataset.leaving, '1');
  }
});

test('switch on: ids the shell link would not take stay on the one-app page (never a crafted ?open=)', () => {
  for (const session of ['', 'a_b', 'x'.repeat(65), '../x']) {
    const f = fixture({ session, worn: [ID] });
    assert.deepEqual(f.replaced, [], session); assert.equal(f.P.handedOff, false);
  }
  assert.deepEqual(fixture({ session: null, worn: [ID] }).replaced, [], 'the shell itself is never moved');
});

test('switch on in the Android app: the icon hands the app to the main Wizard; an older app keeps its window', () => {
  const f = fixture({ worn: [ID], native: 'new' });
  assert.deepEqual(f.handed, ['wizard-music']); assert.deepEqual(f.replaced, [], 'the Android app moves it, not the page');
  assert.equal(f.P.handedOff, true);
  const old = fixture({ worn: [ID], native: 'old' });
  assert.deepEqual(old.replaced, [], 'an older Android app refuses other pages in an app window: stay');
  assert.equal(old.P.handedOff, false); assert.equal(old.P.mode, true);
  const refused = fixture({ worn: [ID], native: 'refuse' });
  assert.deepEqual(refused.handed, ['wizard-music']); assert.equal(refused.P.handedOff, false, 'the Android app said no: the window stays');
});

test('switch on: the shell opened with ?open= never asks the Android app for an app\'s own window', () => {
  const f = fixture({ session: null, worn: [ID], native: 'new' });
  assert.equal(f.R.openAppWindow('wizard-music', '', { outside: true }), false);
  assert.equal(f.R.appLink(ORIGIN + '/wizard-music/x'), false);
  assert.deepEqual(f.opened, []);
});

test('the Android app routes an icon\'s link into an open Wizard only once the shell has registered its link handlers', () => {
  const D = fixture({ session: null, worn: [ID] }).ctx.WizCore.deeplink, apps = [];
  assert.equal(D.ready, false, 'still loading: the Android app loads the link instead');
  D.handle({ app: (id, src, outside) => apps.push([id, outside]) });
  assert.equal(D.ready, true);
  assert.equal(D.route(ORIGIN + '/wizard-os-home/?open=wizard-music'), true);
  assert.deepEqual(apps, [['wizard-music', false]], 'opened inside Wizard by its own handler');
  const java = read('android/app/src/main/java/ai/wizards/os/MainActivity.java');
  assert.match(java, /WizCore\.deeplink\.ready&&WizCore\.deeplink\.route\(/, 'MainActivity asks ready before route');
});
