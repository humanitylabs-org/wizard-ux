// Chats and Messenger as a matched pair (wizard-ux issue 2088): on for everyone since 9 Dec 2026 (James said yes).
// The switch is gone; the thread's TG bubbles (Messenger's thread uses the same sizes) are core, not tg-sizing's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/matched-chats';

test('the switch is gone: not offered, no bundle, no package, no help row; a saved choice is cleared', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!cat.tweaks.includes(ID) && !cat.defaults.includes(ID) && !cat.promotedDefaults.includes(ID));
  assert.equal(cat.bundles[ID], undefined);
  assert.ok(!existsSync(new URL('../web/tweaks/wizard/matched-chats/manifest.json', import.meta.url)));
  assert.equal(JSON.parse(read('skill/help.json')).switches?.[ID], undefined);
  assert.match(read('web/core/experience.js'), /const GONE = \[[^\]]*'wizard\/matched-chats'/);
  assert.doesNotMatch(read('web/tweaks/wizard/phone-bottom-tabs/tweak.css'), /matched-chats/);
});

test('the open thread wears the TG bubbles for everyone (core), the same size as Messenger\'s', () => {
  const css = read('web/core/chats.css');
  assert.match(css, /html:root:root \.ch-msgs \.msg \.bub \{[^}]*border-radius: 15px; font-size: 0\.96875rem;/, '15.5 px text, 15 px corners');
  assert.match(css, /html:root:root \.ch-msgs \.msg\.u \.bub \{[^}]*border-bottom-right-radius: 4px;/, 'own tail corner');
  assert.match(css, /html:root:root \.ch-msgs \.msg\.a \.bub \{[^}]*border-bottom-left-radius: 4px;/, 'reply tail corner');
  assert.doesNotMatch(read('web/tweaks/wizard/tg-sizing/tweak.css'), /\.ch-msgs/, 'tg-sizing keeps only its list half');
});
