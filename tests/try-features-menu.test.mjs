// Try new features as its own item in the new Settings menu (humanitylabs-org/wizard-os#1202; its switch
// wizard/try-features-menu was folded into wizard/feature-groups, off by default, 2 Dec 2026). Miguel, 1 Dec 2026: "Try New Features should be its own menu item since
// there's so many of them". The new menu (wizard/settings-home, wizard-ux#2174) folded it into the end of Updates.
// On: Try new features is a page of its own, second under Appearance, its list moves there from Updates, its row says
// how many switches are on, and it has Pin to Home. Since wizard-ux issue 2308 this holds whenever the new menu is on,
// whatever wizard/feature-groups or wizard/home-widgets say (never folded into Updates). Runs the real core/settings.js and core/home-cards.js.
// Browser run on the real shells: tests/qa-try-features-menu.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const settingsSrc = withSettingsParts(read('web/core/settings.js'));
const ID = 'wizard/feature-groups', HOME = 'wizard/settings-home', WIDGETS = 'wizard/home-widgets';

function harness({ on = true, home = true, widgets = false, channel = 'latest' } = {}) {
  const tweaks = [
    { id: 'wizard/smart-inbox', name: 'Smart inbox', author: 'wizard', area: 'chats', on: true },
    { id: 'wizard/archive-hold', name: 'Archive stays archived', author: 'wizard', area: 'chats', on: false },
    { id: HOME, name: 'Settings pages and Home cards', author: 'wizard', area: 'settings', on: home || widgets },
    { id: WIDGETS, name: 'App cards and widgets on Home', author: 'wizard', area: 'home', on: widgets },
    { id: ID, name: 'Tidier Try new features', author: 'wizard', area: 'settings', on },
  ];
  const E = { installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'miguel', busy: false, error: '', channel, locked: channel === 'stable', tweaks, active: [], shell: 'phone' },
    toggle: async () => {} };
  const docEl = { dataset: { tweaks: tweaks.filter(t => t.on).map(t => t.id).join(' ') } };
  const pins = ['ai', 'storage'];
  const document = { activeElement: null, documentElement: docEl, body: { appendChild() {} }, baseURI: 'https://box.test/wizard-os-home/',
    createElement: () => ({}), addEventListener() {}, querySelectorAll: () => [], visibilityState: 'visible' };
  const s = { console, URL, Map, Set, Date, String, JSON, Promise, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: 'Desktop' }, document,
    location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' }, WizCore: {}, WosExperience: E,
    WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    WosHomeCards: { pins: () => pins.slice(), toggle(id) { const i = pins.indexOf(id); if (i < 0) pins.push(id); else pins.splice(i, 1); } },
    WosSchedules: { available: true }, WosBell: { routes: () => [] },
    localStorage: { getItem: () => 'decline', setItem() {} }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
  let observed = null;
  s.MutationObserver = class { constructor(fn) { observed = fn; } observe() {} };
  s.window = s;
  vm.runInNewContext(settingsSrc, s);
  s.WosSettings.register({ id: 'updates', html: () => '<p>update card</p>' });
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', live: { ok: true } });
  const names = () => [...root.innerHTML.matchAll(/class="st-category" data-st-page="([^"]+)"[^>]*><span class="st-tx"><b>([^<]+)<\/b><\/span><span class="st-val"[^>]*>([^<]*)</g)].map(m => [m[1], m[2], m[3]]);
  const open = id => { view.focus(id); return view.page === id ? root.innerHTML : ''; };
  return { s, root, view, names, open, pins, docEl, tweaks, get observed() { return observed; } };
}

test('switch on: Try new features is its own menu item, second under Appearance, with how many are on', () => {
  const h = harness();
  h.view.render(true);
  const rows = h.names();
  assert.deepEqual(rows.slice(0, 2).map(r => r[1]), ['Appearance', 'Try new features']);
  assert.deepEqual(rows[1], ['try-features', 'Try new features', '3 on'], 'Smart inbox, the new menu and this switch are on');
  assert.equal(rows.filter(r => r[1] === 'Try new features').length, 1, 'once');
  assert.equal(h.s.WosSettings.pageOf({ id: 'try-features', page: 'try-features' }), 'try-features');
  assert.ok(h.s.WosSettings.homePages().some(p => p.id === 'try-features' && p.title === 'Try new features'), 'can be pinned to Home');
});

test('switch on: the page holds the whole list (one tap from the menu) and Updates no longer does', () => {
  const h = harness();
  const page = h.open('try-features');
  assert.match(page, /data-try-features/);
  for (const n of ['Smart inbox', 'Archive stays archived', 'Settings pages and Home cards', 'Tidier Try new features']) assert.ok(page.includes(n), n);
  assert.match(page, /data-st-pin="try-features" aria-pressed="false">Pin to Home/);
  const updates = h.open('updates');
  assert.match(updates, /update card/);
  assert.doesNotMatch(updates, /data-try-features/);
});

test('wizard/feature-groups off with the new menu: Try new features is still its own item, second (wizard-ux issue 2308)', () => {
  const h = harness({ on: false });
  h.view.render(true);
  const rows = h.names();
  assert.deepEqual(rows.slice(0, 2).map(r => r[1]), ['Appearance', 'Try new features']);
  assert.equal(h.s.WosSettings.pageOf({ id: 'try-features', page: 'try-features' }), 'try-features');
  assert.match(h.open('try-features'), /data-try-features/);
  assert.doesNotMatch(h.open('updates'), /data-try-features/, 'never folded into Updates');
});

test('every combination of settings-home / home-widgets / feature-groups shows a Try new features item (wizard-ux issue 2308)', () => {
  for (const home of [false, true]) for (const widgets of [false, true]) for (const on of [false, true]) {
    const h = harness({ home, widgets, on });
    h.view.render(true);
    const rows = h.names(), at = `settings-home=${home} home-widgets=${widgets} feature-groups=${on}`;
    assert.equal(rows.filter(r => r[0] === 'try-features' && r[1] === 'Try new features').length, 1, `${at}: one Try new features item`);
    assert.deepEqual(rows.slice(0, 2).map(r => r[1]), ['Appearance', 'Try new features'], `${at}: second under Appearance`);
    assert.match(h.open('try-features'), /data-try-features/, `${at}: its page holds the switches`);
  }
});

test('switch off and on without the new menu: today\'s menu, untouched', () => {
  for (const on of [false, true]) {
    const h = harness({ on, home: false });
    h.view.render(true);
    const rows = h.names();
    assert.deepEqual(rows.slice(0, 3).map(r => r[1]), ['Appearance', 'Try new features', 'Chats & app screens'], `on=${on}`);
    assert.equal(rows[1][2], '', 'no count on the old menu');
  }
});

test('For everyone (no switches to try): no empty Try new features item', () => {
  const h = harness({ channel: 'stable' });
  h.view.render(true);
  assert.ok(!h.names().some(r => r[0] === 'try-features'));
});

test('turning the new menu on while Settings is open repaints it with Try new features (the tweak loader paints <html data-tweaks>)', () => {
  const h = harness({ on: false, home: false });
  h.view.render(true);
  assert.ok(!h.names().some(r => r[1] === 'Updates'), 'old menu');
  h.tweaks.find(t => t.id === HOME).on = true; h.docEl.dataset.tweaks += ' ' + HOME;
  assert.equal(typeof h.observed, 'function', 'settings.js watches data-tweaks');
  h.observed();
  assert.ok(h.names().some(r => r[1] === 'Updates'), 'the new menu shows without reopening Settings');
  assert.deepEqual(h.names().slice(0, 2).map(r => r[1]), ['Appearance', 'Try new features']);
});
