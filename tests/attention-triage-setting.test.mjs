// Inbox: the 3 things that matter now (wizard-agent-service issue 771 / wizard-ux issue 2195) and Smart inbox: only what
// needs you (wizard-ux issue 2409) are permanent owner settings (James, 9 Dec 2026, umbrella wizard-ux issue 2665): out of
// Try new features, in Settings › Chats & app screens › Inbox, off by default, on both channels (For everyone never locks
// them), same id and look.json choice the box reads.
// Runs the real switch list (core/experience.js on a fresh device) and the real Settings renderer (core/settings.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { freshDevice } from './fixtures/w1-experience.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const SETTINGS = [['wizard/attention-triage', 'Inbox: the 3 things that matter now'], ['wizard/smart-inbox', 'Smart inbox: only what needs you']];
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

for (const [ID] of SETTINGS) for (const channel of ['latest', 'stable']) {
  test(`${ID} ${channel}: off on a fresh device, never locked, and turning it on runs it`, async () => {
    const d = freshDevice({ channel });
    const { row, running } = await d.listing(ID);
    assert.equal(row.setting, 'chats');
    assert.equal(row.on, false, 'off by default');
    assert.ok(!row.locked, 'an owner setting works on For everyone too');
    assert.equal(running, false);
    await d.E.toggle(ID);
    assert.ok(d.active().includes(ID), 'on, it runs (the shell half loads)');
    await d.E.toggle(ID);
    assert.ok(!d.active().includes(ID), 'off again, it stops');
  });
}

test('stable still locks the ordinary Try new features switches', async () => {
  // (any switch that is not built in, a view or an owner setting: the sweep in umbrella issue 2665 keeps moving them)
  const d = freshDevice({ channel: 'stable' });
  await d.listing(SETTINGS[0][0]);
  const plain = d.E.state.tweaks.filter(t => !t.builtin && !t.view && !t.setting);
  assert.ok(plain.length > 0, 'some ordinary switch is left to lock');
  for (const t of plain) assert.equal(t.locked, true, t.id);
});

function settingsHarness(channel) {
  const toggled = [];
  const tweaks = [
    { id: 'miguel/snooze-someday', name: 'One-tap Snooze', author: 'miguel', on: false },
    ...SETTINGS.map(([id, name]) => ({ id, name, author: 'wizard', setting: 'chats', description: 'A lasting choice for this Wizard', on: false })),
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
    ? { dataset: { settingsFeature: 'owner-settings-chats' } } : sel === '[data-tweak-toggle]' ? { dataset: { tweakToggle: value } } : null });
  return { page, act, toggled, tweaks };
}
const rowOf = (html, id) => html.match(new RegExp(`<button[^>]*data-tweak-toggle="${id}"[^]*?</button>`))?.[0] || '';

test('Try new features leaves it out; the other switches stay', () => {
  const h = settingsHarness('latest');
  const tryHtml = h.page('try-features');
  assert.match(tryHtml, /data-tweak-toggle="miguel\/snooze-someday"/);
  for (const [id] of SETTINGS) assert.doesNotMatch(tryHtml, new RegExp(`data-tweak-toggle="${id}"`));
});

for (const [ID, NAME] of SETTINGS) for (const channel of ['latest', 'stable']) {
  test(`${ID} ${channel}: Settings › Chats & app screens shows it under Inbox, off, and one tap turns it on`, async () => {
    const h = settingsHarness(channel);
    const html = h.page('chats');
    assert.match(html, /data-owner-settings="chats"><h4>Inbox<\/h4>/);
    const row = rowOf(html, ID);
    assert.ok(row.includes(`<b>${NAME}</b>`), row);
    assert.match(row, /aria-checked="false"/, 'off by default');
    assert.doesNotMatch(row, /disabled|by James|tw-by/, 'a plain setting, no author, not locked');
    assert.equal(h.act(ID), true);
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(h.toggled, [ID]);
    assert.match(rowOf(h.page('chats'), ID), /aria-checked="true"/);
  });
}
