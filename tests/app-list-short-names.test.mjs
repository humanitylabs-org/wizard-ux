// wizard-ux issue 2621 (switch wizard/app-list-short-names, off by default): app lists and navigation show an app's
// own declared short name (wizard.md short_name), so Morning Report reads Morning and WizardOS Tracker reads Tracker.
// Apps without one keep their name; with the switch off nothing changes. Only the label changes: ids, the full name
// (titles, spoken names) and search on the full name stay. Runs the real core/apps.js, core/app-kinds.js and the
// layouts' search (layouts/apps/chrome.js) against a fake page. The browser run is tests/qa-app-list-short-names.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { matches } from '../web/layouts/apps/chrome.js';

const appsSrc = readFileSync(new URL('../web/core/apps.js', import.meta.url), 'utf8');
const kindsSrc = readFileSync(new URL('../web/core/app-kinds.js', import.meta.url), 'utf8');
const ID = 'wizard/app-list-short-names';

function page(apps, tweaks = '') {
  const store = new Map([['wux.apps.v1', JSON.stringify(apps.map(a => ({ url: `/${a.id}/`, source: 'apps.json', kind: 'wizard', ...a })))]]);
  const root = { dataset: { tweaks } }, events = [], observers = [];
  const win = {
    WizCore: {}, location: { origin: 'http://x', pathname: '/' }, document: { readyState: 'loading', documentElement: root },
    addEventListener() {}, removeEventListener() {}, dispatchEvent(e) { events.push(e); return true; },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  };
  class MutationObserver { constructor(fn) { this.fn = fn; observers.push(this); } observe(el, o) { this.el = el; this.o = o; } }
  const ctx = { window: win, document: { addEventListener() {}, hidden: false, documentElement: root }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    MutationObserver, localStorage: win.localStorage, location: win.location, addEventListener() {}, fetch: async () => ({ ok: false }), setTimeout, clearTimeout, console, JSON, Object, String };
  ctx.self = win; ctx.globalThis = ctx; win.window = win;
  vm.createContext(ctx); vm.runInContext(appsSrc, ctx); vm.runInContext(kindsSrc, ctx);
  const R = win.WizCore.apps('mobile');
  // flip the switch the way the shell does (data-tweaks on <html>), then let the observer see it
  const flip = on => { root.dataset.tweaks = on ? `wizard/unified-inbox ${ID}` : 'wizard/unified-inbox'; for (const o of observers) o.fn([]); };
  return { win, R, root, events, observers, flip };
}
const APPS = [
  { id: 'morning-report', name: 'Morning Report', short_name: 'Morning' },
  { id: 'wizardos-tracker', name: 'WizardOS Tracker', short_name: 'Tracker' },
  { id: 'messenger', name: 'Messenger' },
  { id: 'youtube-music', name: 'YouTube Music Library' },
];
const label = (P, id) => P.win.WizCore.listName(P.R.APP[id]);

test('switch off: every list label is the app name, as before', () => {
  const P = page(APPS);
  assert.deepEqual(APPS.map(a => label(P, a.id)), ['Morning Report', 'WizardOS Tracker', 'Messenger', 'YouTube Music Library']);
  // the bottom bar's short names (ux#2363, on for all) are not this switch
  assert.equal(P.win.WizCore.tightName(P.R.APP['wizardos-tracker']), 'Tracker');
});

test('switch on: the declared short name, never a guessed one; no short name keeps the name; nothing else moves', () => {
  const P = page(APPS, ID);
  assert.deepEqual(APPS.map(a => label(P, a.id)), ['Morning', 'Tracker', 'Messenger', 'YouTube Music Library']);
  const t = P.R.APP['morning-report'];
  assert.equal(t.id, 'morning-report'); assert.equal(t.name, 'Morning Report'); assert.equal(t.url, '/morning-report/');
  assert.equal(P.win.WizCore.listName(null), ''); assert.equal(P.win.WizCore.listName({ name: 'Plain' }), 'Plain');
});

test('the app kinds rows (Apps sheet, AI apps layouts) carry the short label and the full name', () => {
  const P = page(APPS, ID);
  const rows = P.win.WosAppKinds.rows(P.R.APPS, P.R.APP, () => '');
  const mr = rows.apps.find(r => r.id === 'morning-report');
  assert.equal(mr.name, 'Morning'); assert.equal(mr.fullName, 'Morning Report');
  assert.equal(rows.apps.find(r => r.id === 'messenger').name, 'Messenger');
  P.flip(false);
  assert.equal(P.win.WosAppKinds.rows(P.R.APPS, P.R.APP, () => '').apps.find(r => r.id === 'morning-report').name, 'Morning Report');
});

test('search still finds an app by its full name when the list shows the short one', () => {
  const row = { id: 'morning-report', name: 'Morning', fullName: 'Morning Report' };
  assert.ok(matches(row, 'report')); assert.ok(matches(row, 'morn')); assert.ok(!matches(row, 'tracker'));
  assert.ok(matches({ name: 'Notes', summary: 'Write things' }, 'write'), 'a Store app is still found by its summary');
});

test('flipping the switch after the lists painted tells every app list to paint again, once per change', () => {
  const P = page(APPS);
  const ob = P.observers.find(o => o.el === P.root);
  assert.ok(ob, 'it watches <html>'); assert.deepEqual([...ob.o.attributeFilter], ['data-tweaks']);
  const apps = () => P.events.filter(e => e.type === 'wizard:apps').length;
  const before = apps();
  P.flip(true); assert.equal(apps(), before + 1); assert.equal(label(P, 'morning-report'), 'Morning');
  P.flip(true); assert.equal(apps(), before + 1, 'an unrelated tweak change repaints nothing');
  P.flip(false); assert.equal(apps(), before + 2); assert.equal(label(P, 'morning-report'), 'Morning Report');
});
