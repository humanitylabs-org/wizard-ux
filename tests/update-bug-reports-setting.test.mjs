// Tell the team about failed updates is a permanent owner setting (wizard-ux issue 2051; James, 9 Dec 2026, umbrella
// wizard-ux issue 2665): out of Try new features, in Settings › About & updates under Updates (right under the update
// card), off by default, on both channels (For everyone never locks it), same id and look.json choice the App Manager
// reads. Runs the real switch list (core/experience.js on a fresh device) and the real Settings renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { freshDevice } from './fixtures/w1-experience.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const ID = 'wizard/update-bug-reports';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('the manifest names Settings › About & updates and the item it ships for', () => {
  const m = JSON.parse(read('web/tweaks/wizard/update-bug-reports/manifest.json'));
  assert.equal(m.setting, 'about');
  assert.ok(m.issues.includes('humanitylabs-org/wizard-ux#2051'));
  assert.ok(JSON.parse(read('web/tweaks/catalog.json')).tweaks.includes(ID), 'still in the catalog: the App Manager and the Tracker find it');
});

for (const channel of ['latest', 'stable']) {
  test(`${channel}: off on a fresh device, never locked, and turning it on wears it`, async () => {
    const d = freshDevice({ channel });
    const { row, running } = await d.listing(ID);
    assert.equal(row.setting, 'about');
    assert.equal(row.on, false, 'off by default');
    assert.ok(!row.locked, 'an owner setting works on For everyone too');
    assert.equal(running, false);
    await d.E.toggle(ID);
    assert.ok(d.active().includes(ID), 'on, the shell wears it (look.json choice the App Manager reads)');
    await d.E.toggle(ID);
    assert.ok(!d.active().includes(ID), 'off again');
  });
}

function settingsHarness(channel) {
  const toggled = [];
  const tweaks = [
    { id: 'miguel/snooze-someday', name: 'One-tap Snooze', author: 'miguel', on: false },
    { id: ID, name: 'Tell the team about failed updates', author: 'wizard', area: 'behind-the-scenes', setting: 'about', description: 'When an app or WizardOS update fails, your Wizard files a bug for the team', on: false },
  ].map(t => channel === 'stable' && !t.setting ? { ...t, on: false, locked: true } : t);
  const E = { installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'wizard', busy: false, error: '', channel, locked: channel === 'stable', tweaks, active: [], shell: 'phone' },
    toggle: async id => { toggled.push(id); const t = tweaks.find(x => x.id === id); t.on = !t.on; } };
  const document = { activeElement: null, documentElement: { dataset: {} }, body: { appendChild() {} }, baseURI: 'https://box.test/wizard-os-home/',
    createElement: () => ({}), addEventListener() {}, querySelectorAll: () => [] };
  const s = { console, URL, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: 'Android' }, document,
    location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' }, WizCore: {}, WosExperience: E,
    WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
  s.window = s;
  vm.runInNewContext(withSettingsParts(read('web/core/settings.js')), s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', live: { ok: true } });
  const page = id => { view.focus(id); return view.page === id ? root.innerHTML : ''; };
  const act = value => view.dispatch({ closest: sel => sel === '[data-settings-feature]'
    ? { dataset: { settingsFeature: 'owner-settings-about' } } : sel === '[data-tweak-toggle]' ? { dataset: { tweakToggle: value } } : null });
  return { page, act, toggled, tweaks };
}
const rowOf = html => html.match(/<button[^>]*data-tweak-toggle="wizard\/update-bug-reports"[^]*?<\/button>/)?.[0] || '';

test('Try new features leaves it out; the other switches stay', () => {
  const tryHtml = settingsHarness('latest').page('try-features');
  assert.match(tryHtml, /data-tweak-toggle="miguel\/snooze-someday"/);
  assert.doesNotMatch(tryHtml, /data-tweak-toggle="wizard\/update-bug-reports"/);
});

for (const channel of ['latest', 'stable']) {
  test(`${channel}: Settings › About & updates shows it under Updates, off, and one tap turns it on`, async () => {
    const h = settingsHarness(channel);
    const html = h.page('about');
    assert.match(html, /data-owner-settings="about"><h4>Updates<\/h4>/);
    const row = rowOf(html);
    assert.match(row, /<b>Tell the team about failed updates<\/b>/);
    assert.match(row, /aria-checked="false"/, 'off by default');
    assert.doesNotMatch(row, /disabled|by Wizard team|tw-by/, 'a plain setting, no author, not locked');
    assert.doesNotMatch(h.page('chats'), /data-tweak-toggle="wizard\/update-bug-reports"/, 'only on its own page');
    assert.equal(h.act(ID), true);
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(h.toggled, [ID]);
    assert.match(rowOf(h.page('about')), /aria-checked="true"/);
  });
}

test('About & updates puts it right under the update card, before Wizard for Mac and the rest', () => {
  const src = read('web/core/settings-view.js');
  const lead = src.match(/const lead = (f => [^;]+);/)?.[1];
  assert.ok(lead, 'settings-view.js orders About & updates with `lead`');
  const fn = vm.runInNewContext(lead);
  const order = ['box-source', 'mac-app-updates', 'owner-settings-about', 'updates'].map(id => ({ id })).sort((x, y) => fn(y) - fn(x)).map(f => f.id);
  assert.deepEqual(order, ['updates', 'owner-settings-about', 'mac-app-updates', 'box-source']);
});
