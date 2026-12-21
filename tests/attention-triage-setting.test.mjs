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

// Same decision (umbrella 2665): Short answer first (Chats › Replies), Chats left, Apps right and Send and go (Appearance ›
// Desktop), Private first setup (AI › Setup). [id, name, page, heading on that page, manifest settingGroup]
const SETTINGS = [['wizard/attention-triage', 'Inbox: the 3 things that matter now', 'chats', 'Inbox'], ['wizard/smart-inbox', 'Smart inbox: only what needs you', 'chats', 'Inbox'],
  ['miguel/reply-summary', 'Short answer first', 'chats', 'Replies', 'Replies'], ['wizard/two-sidebars', 'Chats left, Apps right', 'appearance', 'Desktop'],
  ['miguel/send-and-go', 'Send and go', 'appearance', 'Desktop'], ['wizard/private-first-setup', 'Private first setup', 'ai', 'Setup']];
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

for (const [ID, , PAGE, , GROUP = ''] of SETTINGS) for (const channel of ['latest', 'stable']) {
  test(`${ID} ${channel}: off on a fresh device, never locked, and turning it on runs it`, async () => {
    const d = freshDevice({ channel });
    const { row, running } = await d.listing(ID);
    assert.equal(row.setting, PAGE);
    assert.equal(row.settingGroup, GROUP);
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
    { id: 'miguel/sample-switch', name: 'One-tap Snooze', author: 'miguel', on: false },
    ...SETTINGS.map(([id, name, setting, , settingGroup = '']) => ({ id, name, author: 'wizard', setting, settingGroup, description: 'A lasting choice for this Wizard', on: false })),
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
  const page = id => { view.focus(id); if (view.context) { view.context.lookTab = 'window'; view.render(true); } return view.page === id ? root.innerHTML : ''; };
  const act = (value, page = 'chats') => view.dispatch({ closest: sel => sel === '[data-settings-feature]'
    ? { dataset: { settingsFeature: 'owner-settings-' + page } } : sel === '[data-tweak-toggle]' ? { dataset: { tweakToggle: value } } : null });
  return { page, act, toggled, tweaks, W: s.WosSettings };
}
const rowOf = (html, id) => html.match(new RegExp(`<button[^>]*data-tweak-toggle="${id}"[^]*?</button>`))?.[0] || '';

test('Try new features leaves it out; the other switches stay', () => {
  const h = settingsHarness('latest');
  const tryHtml = h.page('try-features');
  assert.match(tryHtml, /data-tweak-toggle="miguel\/sample-switch"/);
  for (const [id] of SETTINGS) assert.doesNotMatch(tryHtml, new RegExp(`data-tweak-toggle="${id}"`));
});

for (const [ID, NAME, PAGE, HEADING] of SETTINGS) for (const channel of ['latest', 'stable']) {
  test(`${ID} ${channel}: Settings › ${PAGE} shows it under ${HEADING}, off, and one tap turns it on`, async () => {
    const h = settingsHarness(channel);
    const html = h.page(PAGE);
    const group = html.match(new RegExp(`data-owner-settings="${PAGE}"><h4>${HEADING}</h4>[^]*?</div>`))?.[0] || '';
    const row = rowOf(group, ID);
    assert.ok(row.includes(`<b>${NAME}</b>`), row);
    assert.match(row, /aria-checked="false"/, 'off by default');
    assert.doesNotMatch(row, /disabled|by James|tw-by/, 'a plain setting, no author, not locked');
    assert.equal(h.act(ID, PAGE), true);
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(h.toggled, [ID]);
    assert.match(rowOf(h.page(PAGE), ID), /aria-checked="true"/);
  });
}

test('wizard/try-feature-counts: an owner setting (Settings › Privacy › Feature counts), never locked on For everyone', async () => {
  for (const channel of ['latest', 'stable']) {
    const { row } = await freshDevice({ channel }).listing('wizard/try-feature-counts');
    assert.equal(row.setting, 'privacy', channel);
    assert.equal(row.on, false, 'off by default');
    assert.ok(!row.locked, `${channel}: the Privacy row works on For everyone too`);
  }
});

test('miguel/reply-summary: its own options (start, length) sit under its row in Chats › Replies while it is on', () => {
  const h = settingsHarness('latest');
  const node = { parentNode: null, append() {} };
  h.W.tweakOptions('miguel/reply-summary', node);
  assert.doesNotMatch(h.page('chats'), /data-tweak-opts="miguel\/reply-summary"/, 'off: no options');
  h.tweaks.find(t => t.id === 'miguel/reply-summary').on = true;
  const html = h.page('chats');
  const group = html.match(/data-owner-settings="chats"><h4>Replies<\/h4>[^]*?<\/div><\/div>/)?.[0] || '';
  assert.match(group, /data-tweak-toggle="miguel\/reply-summary"[^]*<div class="tw-opts" data-tweak-opts="miguel\/reply-summary"><\/div>/, 'on: the options slot right under the switch');
});
