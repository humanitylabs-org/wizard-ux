// Classic's Settings with Looks on (wizard-messenger issue 905, switch wizard/looks): every Look keeps Settings in the
// phone's bottom right corner, so Classic's bar adds a Settings tile after Apps there and Home's top right gear steps
// aside (one Settings). Switch off: the bar is the four tabs as before. The browser run is tests/qa-looks.cjs (phone).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function phoneBar() {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: {} } }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(read('web/core/phone-bar.js'), ctx);
  const PB = ctx.window.WizCore.phoneBar;
  return { PB, t: PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' }, slotApp: { id: 'messenger', name: 'Messenger', url: '/messenger/' } }) };
}
const secs = m => [...m.matchAll(/data-sec="(\w+)"/g)].map(x => x[1]);

test('without a cog the bar is the four tabs as before', () => {
  const { PB, t } = phoneBar();
  const m = PB.html(t, { here: 'home' });
  assert.deepEqual([...secs(m.left), ...secs(m.right)], ['home', 'chats', 'slot', 'apps']);
  assert.equal(m.right.includes('sec-cog'), false);
  assert.deepEqual(PB.html(t, { here: 'home', cog: null }), m);
});

test('with a cog, Settings is the last tile on the right, with the gear\'s icon, words and count', () => {
  const { PB, t } = phoneBar();
  const m = PB.html(t, { here: 'home', cog: { n: 2, label: 'Settings, 2 unsent', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/></svg>' } });
  assert.deepEqual(secs(m.left), ['home', 'chats']);
  assert.deepEqual(secs(m.right), ['slot', 'apps', 'settings']);
  assert.match(m.right, /<button class="sec-tile sec-cog" type="button" data-sec="settings" aria-label="Settings, 2 unsent">/);
  assert.match(m.right, /data-pbf="settings"[^>]*><svg viewBox="0 0 24 24"><circle/);
  assert.match(m.right, /<span class="sec-nm">Settings<\/span><b class="sec-bg">2<\/b><\/button>$/);
  assert.equal(PB.html(t, { cog: { n: 0, label: 'Settings', icon: '' } }).right.includes('sec-bg'), false, 'no count, no badge');
});

test('the shell draws the tile only while Looks are on, opens Settings from it, and hides the second gear', () => {
  const sections = read('web/app-sections.js'), css = read('web/core/looks.css'), unsent = read('web/app-unsent.js');
  assert.match(sections, /const secCog = \(\) => window\.WosLooks\?\.on \? gearState\(\) : null;/);
  assert.match(sections, /secBar\(\)\.html\(t, \{ here, menu, esc, cog: secCog\(\) \}\)/);
  assert.match(sections, /if \(b\.dataset\.sec === 'settings'\) \{ vib\(6\); openSheet\('settings'\); return; \}/);
  assert.match(sections, /attributeFilter: \['data-tweaks'\]/, 'flipping the switch repaints the bar');
  assert.match(unsent, /function gearBtn\(\) \{ const g = gearState\(\);/, 'Home\'s gear and the tile say the same thing');
  assert.match(css, /html\[data-tweaks~="wizard\/looks"\]:not\(\[data-shell="desktop"\]\) #device:has\(#dock \.sec-cog\) \.gear \{ display: none; \}/);
});
