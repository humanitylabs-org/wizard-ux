// Settings › Look with Looks on (switch wizard/looks, wizard-ux issues 3095 and 3192): one Look page, no Display page. It
// holds the Looks gallery (Classic's colours ride on its card) and Text size last; the desktop's layout switches move to
// Chats & app screens; Classic's skins section, window opacity and Import skin JSON are retired while Looks is on, and
// links to them (or to Display) open Look. With the switch off the page is Appearance exactly as before.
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

for (const shell of ['phone', 'desktop']) test(`${shell}: Looks on, one Look page: the gallery, then Text size; the desktop switches on Chats`, () => {
  const h = harness({ looks: true, shell });
  h.view.focus('appearance');
  const html = h.root.innerHTML;
  assert.equal(heading(html), 'Look');
  assert.deepEqual(sections(html), ['looks', 'text-size'], 'the Looks gallery, then Text size, nothing else');
  assert.doesNotMatch(html, /data-skinpick|data-skinimport|wg-range|data-skinmode|data-bgpick/, 'Classic skins section, glass and skin import are not on Look');
  assert.match(html, /data-st-page="appearance"[^]*?<b>Look<\/b>[^]*?Pasture/, 'the Settings list says Look and names the worn Look');
  assert.doesNotMatch(html, /data-st-page="display"/, 'no Display page');
  // Links to the old Display items open Look; the desktop switches open Chats & app screens.
  for (const id of ['display', 'look', 'skin', 'window-glass', 'skin-frame', 'text-size']) { h.view.focus(id); assert.equal(heading(h.root.innerHTML), 'Look', id); }
  for (const id of ['desktop-layout', 'send-and-go', 'owner-settings-appearance']) { h.view.focus(id); assert.equal(heading(h.root.innerHTML), 'Chats & app screens', id); }
  assert.match(h.root.innerHTML, /data-tweak-toggle="wizard\/bottom-bar"/, 'Bottom app bar is on Chats & app screens');
  // Classic's colours for its card: every built-in colour, the worn one pressed; a tap wears it.
  const dots = h.s.WosSettings.classicColoursHtml();
  assert.deepEqual([...dots.matchAll(/data-classic-colour="([^"]+)" aria-pressed="(true|false)"/g)].map(m => m.slice(1)), [['nebula', 'true'], ['grove', 'false']]);
  h.view.destroy();
});

test('Looks off: Appearance exactly as before (skins, text size, desktop switches), no Display page', () => {
  const h = harness({ looks: false });
  h.view.focus('appearance');
  const html = h.root.innerHTML;
  assert.equal(heading(html), 'Appearance');
  const ids = sections(html);
  for (const id of ['look', 'text-size', 'owner-settings-appearance']) assert.ok(ids.includes(id), `${id} on Appearance ${ids}`);
  assert.ok(!ids.includes('looks'));
  assert.doesNotMatch(html, /data-st-page="display"/);
  h.view.focus('chats');
  assert.doesNotMatch(h.root.innerHTML, /data-tweak-toggle="wizard\/bottom-bar"/, 'the desktop switches stay on Appearance');
  h.view.destroy();
});
