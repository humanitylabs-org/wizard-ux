// Settings gear in the desktop Apps column (wizard-ux issue 2897, switch wizard/rail-settings-gear, off by default).
// Runs the real AI apps desktop view (tests/fixtures/ai-apps-world.mjs): off, the column's foot is Add an app and Tidy,
// exactly as before; on, a Settings row sits right beneath Add an app and a click on it opens Settings (the same
// api.desk.settings() as the name's menu and ⌥S); it keeps its place with the Tidy chooser open, and flipping the
// switch takes it out or puts it back at once. Its look (and the narrower window's app bar leaving it out) runs under
// desktop.css plus the switch's tweak.css (tests/fixtures/mini-css.mjs). Browser proof: tests/qa-rail-settings-gear.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { El, FakePointerEvent, deskWorld, layout } from './fixtures/ai-apps-world.mjs';
import { cascade, parseCss } from './fixtures/mini-css.mjs';

const ID = 'wizard/rail-settings-gear';
const css = f => parseCss(readFileSync(new URL('../web/' + f, import.meta.url), 'utf8'));
const SHEETS = [css('layouts/ai-apps/desktop.css'), css('tweaks/wizard/rail-settings-gear/tweak.css')];

// The real AI apps desktop view at 1440 px with the root's data-tweaks; `flip()` is the view's own data-tweaks observer.
async function desk(tweaks = '') {
  const had = globalThis.innerWidth, hadMo = globalThis.MutationObserver; globalThis.innerWidth = 1440;
  const seen = [];
  globalThis.MutationObserver = class { constructor(fn) { this.fn = fn; seen.push(this); } observe(n, o) { this.n = n; this.o = o; } disconnect() {} };
  const d = deskWorld(), { w } = d;
  const stage = new El('div'); stage.id = 'stage'; const chatDesk = new El('div'); chatDesk.className = 'wsp'; const dchats = new El('div'); dchats.className = 'dchats';
  chatDesk.append(dchats); stage.append(chatDesk); w.html.children[0].append(stage);
  w.html.setAttribute('data-shell', 'desktop'); w.html.setAttribute('data-layout', 'ai-apps');
  if (tweaks) w.html.setAttribute('data-tweaks', tweaks);
  const hadAdd = globalThis.addEventListener; globalThis.addEventListener = () => {};
  try { (await layout()).default(w.api); } finally {
    if (hadAdd) globalThis.addEventListener = hadAdd; else delete globalThis.addEventListener; globalThis.innerWidth = had;
    if (hadMo) globalThis.MutationObserver = hadMo; else delete globalThis.MutationObserver;
  }
  const mo = seen.find(m => m.n === w.html && m.o?.attributeFilter?.includes('data-tweaks'));
  assert.ok(mo, 'the view watches data-tweaks');
  w.flip = t => { w.html.setAttribute('data-tweaks', t); mo.fn([]); };
  return w;
}
const foot = w => w.q('.aad-vtf').children.map(n => n.className.split(' ')[0]);

test('switch off: the Apps column foot is Add an app and Tidy, no Settings row anywhere', async () => {
  const w = await desk('');
  assert.deepEqual(foot(w), ['aad-vall', 'aad-tidy']);
  assert.equal(w.q('.aad-vset'), null);
});

test('switch on: a Settings gear right beneath Add an app opens Settings with one click', async () => {
  const w = await desk(ID);
  assert.deepEqual(foot(w), ['aad-vall', 'aad-vset', 'aad-tidy']);
  const gear = w.q('.aad-vset');
  assert.equal(gear.tagName, 'BUTTON');
  assert.equal(gear.getAttribute('aria-label'), 'Settings (⌥S)');
  assert.equal(gear.querySelector('.aad-vtn').textContent, 'Settings');
  assert.ok(gear.querySelector('.aad-vti .aad-vset-i'), 'the cog icon');
  assert.deepEqual(w.st.settings, []);
  gear.dispatchEvent(new FakePointerEvent('click'));
  assert.deepEqual(w.st.settings, [''], 'Settings opened (its first page), as the name menu and ⌥S do');
});

test('switch on: the gear keeps its place under Add an app while the Tidy chooser is open', async () => {
  const w = await desk(ID);
  w.q('.aad-tidy').dispatchEvent(new FakePointerEvent('click'));
  assert.deepEqual(foot(w), ['aad-vall', 'aad-vset', 'aad-tidyx', 'aad-tidy']);
});

test('switch off without Settings gear: the Tidy chooser opens as before', async () => {
  const w = await desk('');
  w.q('.aad-tidy').dispatchEvent(new FakePointerEvent('click'));
  assert.deepEqual(foot(w), ['aad-vall', 'aad-tidyx', 'aad-tidy']);
});

test('flipping the switch takes the gear out and puts it back at once, no reload', async () => {
  const w = await desk('');
  w.flip(ID); assert.deepEqual(foot(w), ['aad-vall', 'aad-vset', 'aad-tidy'], 'on');
  w.flip(''); assert.deepEqual(foot(w), ['aad-vall', 'aad-tidy'], 'off again');
  w.flip('wizard/two-sidebars ' + ID); assert.deepEqual(foot(w), ['aad-vall', 'aad-vset', 'aad-tidy'], 'on with another switch');
});

test('look: the gear wears Add an app\'s row and is left out of the narrower window\'s app bar', async () => {
  const w = await desk(ID), gear = w.q('.aad-vset');
  const c = cascade(gear, SHEETS);
  assert.equal(c.display?.value, 'flex'); assert.equal(c.height?.value, '36px');
  w.html.setAttribute('data-aad-tabs', 'bar');
  assert.equal(cascade(gear, SHEETS).display?.value, 'none', 'the app bar leaves it out');
});
