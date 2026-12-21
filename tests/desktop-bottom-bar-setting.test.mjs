// Bottom app bar on desktop is a permanent owner setting (wizard-ux issue 1692; James with Miguel, 9 Dec 2026, umbrella
// wizard-ux issue 2665): out of Try new features, in Settings › Appearance under Desktop, off by default, on both
// channels (For everyone never locks it), same id the AI apps desktop reads (tests/desktop-bottom-bar.test.mjs).
// Runs the real switch list (core/experience.js on a fresh device) and the real Settings renderer (core/settings.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { freshDevice } from './fixtures/w1-experience.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const ID = 'wizard/desktop-bottom-bar';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

for (const channel of ['latest', 'stable']) {
  test(`${channel}: off on a fresh device, never locked, and turning it on runs it`, async () => {
    const d = freshDevice({ channel });
    const { row, running } = await d.listing(ID);
    assert.equal(row.setting, 'appearance');
    assert.equal(row.on, false, 'off by default');
    assert.ok(!row.locked, 'an owner setting works on For everyone too');
    assert.equal(running, false);
    await d.E.toggle(ID);
    assert.ok(d.active().includes(ID), 'on, the desktop wears it');
    await d.E.toggle(ID);
    assert.ok(!d.active().includes(ID), 'off again, it stops');
  });
}

function settingsHarness(channel, shell) {
  const toggled = [];
  const tweaks = [
    { id: 'miguel/sample-switch', name: 'One-tap Snooze', author: 'miguel', on: false },
    { id: ID, name: 'Bottom app bar on desktop', author: 'wizard', setting: 'appearance', area: 'desktop', description: 'One thing in front and the bar at the bottom', on: false },
  ].map(t => channel === 'stable' && !t.setting ? { ...t, on: false, locked: true } : t);
  const E = { installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'wizard', busy: false, error: '', channel, locked: channel === 'stable', tweaks, active: [], shell },
    toggle: async id => { toggled.push(id); const t = tweaks.find(x => x.id === id); t.on = !t.on; } };
  const document = { activeElement: null, documentElement: { dataset: {} }, body: { appendChild() {} }, baseURI: 'https://box.test/wizard-os-home/',
    createElement: () => ({}), addEventListener() {}, querySelectorAll: () => [] };
  const s = { console, URL, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: shell === 'phone' ? 'Android' : 'Mozilla/5.0 (Macintosh)' }, document,
    location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' }, WizCore: {}, WosExperience: E,
    WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
  s.window = s;
  vm.runInNewContext(withSettingsParts(read('web/core/settings.js')), s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell, live: { ok: true } });
  const page = id => { view.focus(id); if (view.context) { view.context.lookTab = 'window'; view.render(true); } return view.page === id ? root.innerHTML : ''; };
  const act = value => view.dispatch({ closest: sel => sel === '[data-settings-feature]'
    ? { dataset: { settingsFeature: 'owner-settings-appearance' } } : sel === '[data-tweak-toggle]' ? { dataset: { tweakToggle: value } } : null });
  return { page, act, toggled, tweaks };
}
const rowOf = html => html.match(/<button[^>]*data-tweak-toggle="wizard\/desktop-bottom-bar"[^]*?<\/button>/)?.[0] || '';

test('Try new features leaves it out; the other switches stay', () => {
  const h = settingsHarness('latest', 'desktop');
  const tryHtml = h.page('try-features');
  assert.match(tryHtml, /data-tweak-toggle="miguel\/sample-switch"/);
  assert.doesNotMatch(tryHtml, /data-tweak-toggle="wizard\/desktop-bottom-bar"/);
});

for (const channel of ['latest', 'stable']) {
  test(`${channel}: Settings › Appearance shows it under Desktop, off, and one tap turns it on`, async () => {
    const h = settingsHarness(channel, 'desktop');
    const html = h.page('appearance');
    assert.match(html, /data-owner-settings="appearance"><h4>Desktop<\/h4>/);
    const row = rowOf(html);
    assert.match(row, /<b>Bottom app bar on desktop<\/b>/);
    assert.match(row, /aria-checked="false"/, 'off by default');
    assert.doesNotMatch(row, /disabled|by Wizard|tw-by/, 'a plain setting, no author, not locked');
    assert.equal(h.act(ID), true);
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(h.toggled, [ID]);
    assert.match(rowOf(h.page('appearance')), /aria-checked="true"/);
  });
}
