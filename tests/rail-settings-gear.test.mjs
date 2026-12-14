// Settings gear in the desktop Apps column (wizard-ux issue 2897, on for everyone).
// Runs the real AI apps desktop view (tests/fixtures/ai-apps-world.mjs): a Settings row sits right beneath Add an
// app and a click on it opens Settings (the same api.desk.settings() as the name's menu and ⌥S); it keeps its place
// with the Tidy chooser open. Its look (and the narrower window's app bar leaving it out) runs under desktop.css
// (tests/fixtures/mini-css.mjs). Browser proof: tests/qa-rail-settings-gear.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { El, FakePointerEvent, deskWorld, layout } from './fixtures/ai-apps-world.mjs';
import { cascade, parseCss } from './fixtures/mini-css.mjs';

const css = f => parseCss(readFileSync(new URL('../web/' + f, import.meta.url), 'utf8'));
const SHEETS = [css('layouts/ai-apps/desktop.css')];

// The real AI apps desktop view at 1440 px.
async function desk() {
  const had = globalThis.innerWidth; globalThis.innerWidth = 1440;
  const d = deskWorld(), { w } = d;
  const stage = new El('div'); stage.id = 'stage'; const chatDesk = new El('div'); chatDesk.className = 'wsp'; const dchats = new El('div'); dchats.className = 'dchats';
  chatDesk.append(dchats); stage.append(chatDesk); w.html.children[0].append(stage);
  w.html.setAttribute('data-shell', 'desktop'); w.html.setAttribute('data-layout', 'ai-apps');
  const hadAdd = globalThis.addEventListener; globalThis.addEventListener = () => {};
  try { (await layout()).default(w.api); } finally {
    if (hadAdd) globalThis.addEventListener = hadAdd; else delete globalThis.addEventListener; globalThis.innerWidth = had;
  }
  return w;
}
const foot = w => w.q('.aad-vtf').children.map(n => n.className.split(' ')[0]);

test('a Settings gear sits right beneath Add an app and opens Settings with one click', async () => {
  const w = await desk();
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

test('the gear keeps its place under Add an app while the Tidy chooser is open', async () => {
  const w = await desk();
  w.q('.aad-tidy').dispatchEvent(new FakePointerEvent('click'));
  assert.deepEqual(foot(w), ['aad-vall', 'aad-vset', 'aad-tidyx', 'aad-tidy']);
});

test('look: the gear wears Add an app\'s row and is left out of the narrower window\'s app bar', async () => {
  const w = await desk(), gear = w.q('.aad-vset');
  const c = cascade(gear, SHEETS);
  assert.equal(c.display?.value, 'flex'); assert.equal(c.height?.value, '36px');
  w.html.setAttribute('data-aad-tabs', 'bar');
  assert.equal(cascade(gear, SHEETS).display?.value, 'none', 'the app bar leaves it out');
});
