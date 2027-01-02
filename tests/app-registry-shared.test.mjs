// James, 26 Oct 2026: "App is really buggy, crashing and messages not sending." WizCore.apps(shell) built a new
// registry per call; each build fired 'wizard:apps' and stayed subscribed, so the home-screen icon refresh
// (which calls apps('mobile') on every 'wizard:apps') looped ~10x/s, leaked listeners until Android killed the
// app, and dragged the Notifications count poll to ~50 req/s. Each shell gets one shared registry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/apps.js', import.meta.url), 'utf8');

function boot(onEvent = () => {}, installed = []) {
  let events = 0;
  const store = new Map([['wux.apps.v1', JSON.stringify(installed)]]);
  const win = {
    WizCore: {}, location: { origin: 'http://x', pathname: '/' },
    addEventListener() {}, removeEventListener() {},
    dispatchEvent(e) { if (e.type === 'wizard:apps') { events++; onEvent(win); } return true; },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  };
  const ctx = { window: win, document: { addEventListener() {}, hidden: false }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    localStorage: win.localStorage, location: win.location, addEventListener() {}, fetch: async () => ({ ok: false }), setTimeout, clearTimeout, console };
  ctx.self = win; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { win, events: () => events };
}

test('apps(shell) returns one shared registry and does not re-announce on lookup', () => {
  const { win, events } = boot();
  const a = win.WizCore.apps('mobile');
  const after = events();
  for (let i = 0; i < 50; i++) assert.equal(win.WizCore.apps('mobile'), a);
  assert.equal(events(), after, 'looking up the registry must not dispatch wizard:apps');
  assert.notEqual(win.WizCore.apps('desktop'), a);
});

test('cold app-registry creation is safe when a wizard:apps listener immediately asks for it', () => {
  let observed;
  const { win, events } = boot(w => { observed = w.WizCore.apps('mobile'); });
  const registry = win.WizCore.apps('mobile');
  assert.equal(observed, registry); assert.equal(events(), 1);
  assert.ok(registry.APP.setup); assert.ok(registry.APP.troubleshooter);
});

// wizard-ux issue 3474 (Robert's #981): beside the Files app, Wizard Files is a second Files; without it, it is the only one.
test('Wizard Files leaves Apps only while the Files app is installed, and stays reachable', () => {
  const app = (id, name) => ({ id, name, url: `/${id}/`, source: 'apps.json' }), inner = app('wizard-files', 'Wizard Files');
  for (const [installed, hidden] of [[[app('files', 'Files'), inner], true], [[inner], false]]) {
    const { win } = boot(undefined, installed);
    for (const shell of ['mobile', 'desktop']) {
      const { APP } = win.WizCore.apps(shell);
      assert.equal(APP['wizard-files'].url, '/wizard-files/'); assert.equal(win.WizCore.isMaintenanceApp(APP['wizard-files']), hidden, shell);
      if (APP.files) assert.equal(win.WizCore.isMaintenanceApp(APP.files), false);
    }
  }
});
