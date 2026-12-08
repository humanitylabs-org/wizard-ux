// wizard-ux issue 2631 (switch wizard/apps-menu-store, off by default): the Apps menu ends in one fixed row, View all
// apps on the left (installed apps only: no Available, no Get) and an App Store text button on the right that opens the
// Store the normal way, in the slot whose menu it is, never the slide-up panel (issue 2234). The real
// web/app-appspanel.js runs in node:vm (tests/fixtures/apps-panel.mjs); the real web/app-opening.js tapOpen too.
// tests/qa-apps-menu-store.cjs is the browser proof (320 and 393 px, two skins, switch off and on).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import { harness } from './fixtures/apps-panel.mjs';

const ON = 'wizard/apps-menu-store';
const body = h => h.panel.querySelector('[data-apbody]').innerHTML;
const foot = h => h.panel.querySelector('[data-apfoot]');
const listing = [['notes', 'Notes'], ['photos', 'Photos']].map(([id, name]) => ({ id, name, type: 'view', repo: 'humanitylabs-org/wizard-' + id, commit: 'a'.repeat(40), source: 'index', category: 'x' }));
const storeFetch = async () => ({ ok: true, json: async () => ({ apps: listing, next_offset: null }) });
const nap = () => new Promise(r => setTimeout(r, 0));

test('switch off: nothing changes (View all apps ends Pinned, no bottom row, All apps keeps Available, the App Store row goes through the panel path)', async () => {
  const h = harness({ favs: ['calendar'], fetch: storeFetch });
  h.api.appsPanelOpen();
  assert.match(body(h), /<button class="ap-viewall" type="button" data-apall>View all apps<\/button>/);
  assert.equal(foot(h).hidden, true); assert.equal(foot(h).innerHTML, '');
  h.click({ apall: '' }); await nap(); await nap(); h.click({ apall: '' });
  assert.match(body(h), />Available</); assert.match(body(h), /data-apget-app="photos"/);
  h.click({ apopen: 'app-store' });
  assert.deepEqual(h.opened, ['tap:app-store'], 'no direct flag: tapOpen keeps the 2234 panel');
});

test('switch on: one bottom row, View all apps left and App Store right; not under Pinned, not while editing', () => {
  const h = harness({ favs: ['calendar'], tweaks: ON });
  h.api.appsPanelOpen();
  assert.ok(!/ap-viewall/.test(body(h)), 'View all apps moved out of Pinned');
  assert.equal(foot(h).hidden, false);
  assert.equal(foot(h).innerHTML, '<button class="ap-viewall" type="button" data-apall>View all apps</button><button class="ap-storeb" type="button" data-apstore>App Store</button>');
  assert.deepEqual(h.rows(), ['h:Pinned', 'calendar', 'h:Recent', 'x:notes', 'x:music', 'x:podcasts', 'x:maps'], 'Pinned and Recent unchanged');
  h.click({ apedit: '' }); assert.equal(foot(h).hidden, true, 'editing Pinned hides the row');
  h.click({ apdone: '' }); assert.equal(foot(h).hidden, false);
  h.click({ apadd: '' }); assert.equal(foot(h).hidden, true, 'Pin apps hides the row');
  // No App Store on this Wizard: View all apps alone.
  const n = harness({ tweaks: ON, without: ['app-store'] }); n.api.appsPanelOpen();
  assert.equal(foot(n).innerHTML, '<button class="ap-viewall" type="button" data-apall>View all apps</button>');
});

test('switch on: View all apps lists installed apps only (App Store a row), no Available and no Get', async () => {
  let reads = 0;
  const h = harness({ tweaks: ON, fetch: async (...a) => { reads++; return storeFetch(...a); } });
  h.api.appsPanelOpen(); await nap(); await nap();
  h.click({ apall: '' });
  const html = body(h);
  assert.match(html, />Installed</); assert.match(html, /data-apopen="app-store"/); assert.match(html, /data-apopen="notes"/);
  assert.ok(!/Available|data-apget|ap-avail|>Get</.test(html), 'no discovery section or Get');
  assert.match(foot(h).innerHTML, /data-apall aria-current="page">View all apps/, 'the row stays, View all apps marked as the page you are on');
  assert.ok(reads >= 1, 'the store listing is still read ahead for the Messenger slot offer');
  // Searching: the row stays, and View all apps clears the search and shows the list.
  h.click({ apback: '' }); h.q('zzz');
  assert.match(body(h), /No app matches/); assert.equal(foot(h).hidden, false);
  h.click({ apall: '' });
  assert.match(body(h), />Installed</); assert.equal(h.panel.querySelector('[data-apq]').value, '');
});

test('switch on: App Store opens through the normal path in the Apps slot (direct, not the panel); its row does the same', () => {
  const h = harness({ tweaks: ON });
  h.api.appsPanelOpen();
  h.click({ apstore: '' });
  assert.deepEqual(h.opened, ['tap:app-store:direct']); assert.equal(h.A.isOpen(), false, 'the menu closes');
  h.api.appsPanelOpen(); h.click({ apall: '' }); h.click({ apopen: 'app-store' });
  assert.deepEqual(h.opened, ['tap:app-store:direct', 'tap:app-store:direct']);
  h.api.appsPanelOpen(); h.click({ apopen: 'notes' });
  assert.equal(h.opened.at(-1), 'tap:notes', 'other apps open as before');
});

test('switch on: in the Messenger slot\'s menu App Store goes in that slot; pinning it works like any app', () => {
  const h = harness({ tweaks: ON }), pinned = [];
  h.ctx.window.WizCore.phoneSections.pin = id => pinned.push(id);
  h.A.openFor('slot', 'tap');
  assert.match(foot(h).innerHTML, /data-apstore>App Store/);
  h.click({ apstore: '' });
  assert.deepEqual(pinned, ['app-store']); assert.deepEqual(h.opened, [], 'the Apps slot is left alone');
  h.api.appsPanelOpen(); h.click({ apall: '' }); h.click({ apall: '' });
  h.api.appsPanelOpen(); h.click({ apadd: '' }); h.click({ apstar: 'app-store' });
  assert.deepEqual(h.A.favorites(), ['app-store']);
});

function opening(panelOpens) {
  const src = readFileSync(new URL('../web/app-opening.js', import.meta.url), 'utf8'), panel = [], opened = [];
  const ctx = { window: { WizCore: { appParts: {}, storePanel: { open: k => { panel.push(k); return panelOpens; } } } }, requestAnimationFrame: f => f(), setTimeout, clearTimeout, Date };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(src, ctx);
  const store = new Map();
  const o = ctx.window.WizCore.appParts.opening({ closeSheets() {}, openApp: a => opened.push(a.id), save() {}, store: { get: (k, d) => store.get(k) ?? d, set: (k, v) => store.set(k, v) }, vib() {}, winApp() {}, winEl() {} });
  return { o, panel, opened };
}

test('tapOpen: the App Store goes to the panel unless direct (the switch-on menu path); on the desktop (no panel) it opens as a window', () => {
  const s = { id: 'app-store', name: 'App Store', kind: 'wizard', url: '/s/' };
  let t = opening(true); t.o.tapOpen(s, null, false);
  assert.deepEqual([t.panel, t.opened], [['apps'], []], 'off: the 2234 panel');
  t = opening(true); t.o.tapOpen(s, null, false, true);
  assert.deepEqual([t.panel, t.opened], [[], ['app-store']], 'direct: opened like any app');
  t = opening(false); t.o.tapOpen(s, null, false);
  assert.deepEqual(t.opened, ['app-store'], 'desktop: the panel refuses, a normal window');
});
