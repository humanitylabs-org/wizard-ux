// Try new features as its own item in the Settings menu (humanitylabs-org/wizard-os#1202; its switch
// wizard/try-features-menu was folded into wizard/feature-groups 2 Dec 2026, then on for everyone with it, 9 Dec
// 2026, wizard-ux#2073). Miguel, 1 Dec 2026: "Try New Features should be its own menu item since there's so many of
// them". Try new features is a page of its own, second under Appearance, its row says how many switches are on.
// Runs the real core/settings.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const settingsSrc = withSettingsParts(read('web/core/settings.js'));

function harness({ channel = 'latest' } = {}) {
  const tweaks = [
    { id: 'wizard/smart-inbox', name: 'Smart inbox', author: 'wizard', area: 'chats', on: true },
    { id: 'wizard/update-bug-reports', name: 'Zoom in on pictures', author: 'wizard', area: 'chats', on: false },
  ];
  const E = { installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'miguel', busy: false, error: '', channel, locked: channel === 'stable', tweaks, active: [], shell: 'phone' },
    toggle: async () => {} };
  const docEl = { dataset: { tweaks: tweaks.filter(t => t.on).map(t => t.id).join(' ') } };
  const document = { activeElement: null, documentElement: docEl, body: { appendChild() {} }, baseURI: 'https://box.test/wizard-os-home/',
    createElement: () => ({}), addEventListener() {}, querySelectorAll: () => [], visibilityState: 'visible' };
  const s = { console, URL, Map, Set, Date, String, JSON, Promise, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: 'Desktop' }, document,
    location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' }, WizCore: {}, WosExperience: E,
    WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    WosSchedules: { available: true }, WosBell: { routes: () => [] },
    localStorage: { getItem: () => 'decline', setItem() {} }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
  s.MutationObserver = class { constructor() {} observe() {} };
  s.window = s;
  vm.runInNewContext(settingsSrc, s);
  s.WosSettings.register({ id: 'updates', html: () => '<p>update card</p>' });
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', live: { ok: true } });
  const names = () => [...root.innerHTML.matchAll(/class="st-category cs-cat" data-st-page="([^"]+)"[^>]*>(?:<span class="cs-ic">[\s\S]*?<\/span>)?<span class="st-tx"><b>([^<]+)<\/b><\/span><span class="st-val"[^>]*>([^<]*)</g)].map(m => [m[1], m[2], m[3]]);
  const open = id => { view.focus(id); return view.page === id ? root.innerHTML : ''; };
  return { s, root, view, names, open, tweaks };
}

test('Try new features is its own menu item, with how many are on', () => {
  const h = harness();
  h.view.render(true);
  const rows = h.names();
  // Compact Settings (wizard-ux issue 3183): fixed section order (Preferences, System, Other); Try new features
  // sits under Other, not necessarily right after Appearance.
  assert.deepEqual(rows[0].slice(0, 2), ['appearance', 'Appearance']);
  const row = rows.find(r => r[1] === 'Try new features');
  assert.deepEqual(row, ['try-features', 'Try new features', ''], 'no count shown');
  assert.equal(rows.filter(r => r[1] === 'Try new features').length, 1, 'once');
  assert.equal(h.s.WosSettings.pageOf({ id: 'try-features', page: 'try-features' }), 'try-features');
});

test('the page holds the whole list (one tap from the menu) and About & updates no longer does', () => {
  const h = harness();
  const page = h.open('try-features');
  assert.match(page, /data-try-features/);
  for (const n of ['Smart inbox', 'Zoom in on pictures']) assert.ok(page.includes(n), n);
  const about = h.open('about');
  assert.match(about, /update card/);
  assert.doesNotMatch(about, /data-try-features/);
});

test('For everyone (no switches to try): no empty Try new features item', () => {
  const h = harness({ channel: 'stable' });
  h.view.render(true);
  assert.ok(!h.names().some(r => r[0] === 'try-features'));
});
