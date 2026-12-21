// Settings › Look with Looks on (switch wizard/looks, wizard-ux issue 3095): the Appearance page is titled Look and holds
// the Looks gallery alone; Classic's skins and colours, window glass, skin import, Text size and the desktop's layout
// switches move to Display instead of disappearing (an owner on Classic can still change his skin). With the switch off the page is Appearance exactly as before.
// Runs the real Settings renderer (web/core/settings.js with its parts).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';
const source = withSettingsParts(fs.readFileSync(new URL('../web/core/settings.js', import.meta.url), 'utf8'));

function harness({ looks = false, shell = 'desktop' } = {}) {
  const S = {
    current: 'nebula', list: ['nebula', 'grove'].map(id => ({ id, name: id, t: {} })), families: [{ id: 'wizard', name: 'Wizard', palettes: ['nebula', 'grove'] }],
    familyOf: () => 'wizard', lastIn: () => 'nebula', set(id) { this.current = id; }, setFamily() {},
    textSize: 'default', textSizes: [{ id: 'default', name: 'Default', scale: 1 }, { id: 'large', name: 'Large', scale: 1.15 }], setTextSize() {},
    glass: null, glassRange: { min: .6, max: 1 }, setGlass() {},
  };
  const tweaks = [{ id: 'wizard/bottom-bar', name: 'Bottom app bar', author: 'wizard', setting: 'appearance', on: false }];
  const E = { installedReady: true, installed: async () => [], defaults: async () => ({}), state: { owner: 'miguel', busy: false, error: '', channel: 'latest', locked: false, tweaks, active: [], shell }, toggle: async () => {} };
  const M = { recipes: [], active: null, previews: [], on() {}, update() {}, leave: () => Promise.resolve(), wear() {} };
  const s = { console, URL, setTimeout, CSS: { escape: String }, navigator: { userAgent: 'Desktop' }, document: { activeElement: null }, location: { host: 'example.test' },
    WizCore: {}, WosSkin: S, WosExperience: E, WosMySkin: M, WosLooks: { on: looks, chosenName: 'Pasture' } };
  s.window = s;
  vm.runInNewContext(source, s);
  // core/looks.js registers the gallery only while the switch is on.
  if (looks) s.WosSettings.register({ id: 'looks', page: 'appearance', available: () => true, html: () => '<div data-looks-gallery></div>' });
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell, live: { ok: true } });
  return { s, root, view };
}
const sections = html => [...html.matchAll(/<section data-settings-feature="([^"]+)"/g)].map(m => m[1]).filter(id => id !== 'updates');
const heading = html => /<header class="st-page-head">[^]*?<h3 tabindex="-1">([^<]*)<\/h3>/.exec(html)?.[1];

for (const shell of ['phone', 'desktop']) test(`${shell}: Looks on, the Appearance page is Look and holds the gallery alone`, () => {
  const h = harness({ looks: true, shell });
  h.view.focus('appearance');
  const html = h.root.innerHTML;
  assert.equal(heading(html), 'Look');
  assert.deepEqual(sections(html), ['looks']);
  assert.doesNotMatch(html, /data-skinpick|data-skinimport|wg-range/, 'skins, colours, glass and skin import leave the Look page');
  assert.match(html, /data-st-page="appearance"[^]*?<b>Look<\/b>[^]*?Pasture/, 'the Settings list says Look and names the worn Look');
  assert.match(html, /data-st-page="display"/, 'Display is listed');
  // A deep link to the skins section lands where the skins are now: Display.
  h.view.focus('look');
  assert.equal(heading(h.root.innerHTML), 'Display');
  // Skins and colours, Text size and the desktop's layout switches moved to Display, nothing deleted.
  h.view.focus('display');
  h.view.context.lookTab = 'window'; h.view.render(true);
  const display = h.root.innerHTML;
  assert.equal(heading(display), 'Display');
  const off = harness({ looks: false, shell }); off.view.focus('appearance');
  off.view.context.lookTab = 'window'; off.view.render(true);
  assert.deepEqual(sections(display).sort(), sections(off.root.innerHTML).sort(), 'Display holds every section Appearance had');
  off.view.destroy();
  h.view.context.lookTab = 'skins'; h.view.render(true);
  assert.match(h.root.innerHTML, /data-skinpick/, 'an owner on Classic can still pick his skin');
  h.view.context.lookTab = 'window'; h.view.render(true);
  assert.match(h.root.innerHTML, /data-tweak-toggle="wizard\/bottom-bar"/);
  h.view.destroy();
});

test('Looks off: Appearance exactly as before (skins, text size, desktop switches), no Display page', () => {
  const h = harness({ looks: false });
  h.view.focus('appearance');
  h.view.context.lookTab = 'window'; h.view.render(true);
  const html = h.root.innerHTML;
  assert.equal(heading(html), 'Appearance');
  const ids = sections(html);
  for (const id of ['look', 'text-size', 'owner-settings-appearance']) assert.ok(ids.includes(id), `${id} on Appearance ${ids}`);
  assert.ok(!ids.includes('looks'));
  assert.doesNotMatch(html, /data-st-page="display"/);
  h.view.destroy();
});
