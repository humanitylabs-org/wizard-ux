// Settings gear in the desktop Apps column (wizard-ux issue 2897, on for everyone).
// Runs the real AI apps desktop view (tests/fixtures/ai-apps-world.mjs): a Settings row sits at the column's foot
// above Tidy (Add an app moved up under the app rows, wizard-ux issue 3209) and a click on it opens Settings (the same api.desk.settings() as the name's menu and ⌥S); it keeps its place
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

const list = w => w.q('.aad-vtl').children.map(n => n.className.split(' ')[0]);

test('a Settings gear sits at the foot above Tidy and opens Settings with one click', async () => {
  const w = await desk();
  assert.deepEqual(foot(w), ['aad-vmeter', 'aad-vmline', 'aad-vset', 'aad-tidy']);
  const gear = w.q('.aad-vset');
  assert.equal(gear.tagName, 'BUTTON');
  assert.equal(gear.getAttribute('aria-label'), 'Settings (⌥S)');
  assert.equal(gear.querySelector('.aad-vtn').textContent, 'Settings');
  assert.ok(gear.querySelector('.aad-vti .aad-vset-i'), 'the cog icon');
  assert.deepEqual(w.st.settings, []);
  gear.dispatchEvent(new FakePointerEvent('click'));
  assert.deepEqual(w.st.settings, [''], 'Settings opened (its first page), as the name menu and ⌥S do');
});

test('the gear keeps its place at the foot while the Tidy chooser is open', async () => {
  const w = await desk();
  w.q('.aad-tidy').dispatchEvent(new FakePointerEvent('click'));
  assert.deepEqual(foot(w), ['aad-vmeter', 'aad-vmline', 'aad-vset', 'aad-tidyx', 'aad-tidy']);
});

// wizard-ux issue 3209: + Add an app right below the last Recent app (the pinned apps' last when none is open), the
// list's own last item (before the drag line), outside the rows' drag and numbering; still opens the picker
test('Add an app is the app list\'s last item, right after the last pinned or recent row, and still opens the picker', async () => {
  const w = await desk(), kids = list(w), add = kids.indexOf('aad-vall');
  assert.ok(add > 0, 'in the list: ' + kids);
  assert.equal(kids[add - 1], 'aad-vtab', 'right after the last app row: ' + kids);
  assert.deepEqual(kids.slice(add + 1), ['aad-vtdrop'], 'only the drag line after it: ' + kids);
  assert.ok(!w.q('.aad-vtf .aad-vall'), 'no longer in the foot');
  const rows = w.qa('.aad-vtl .aad-vtab'), last = rows.at(-1);
  assert.ok(w.qa('.aad-vtl .aad-vtab').every(r => !r.classList.contains('aad-vall')), 'not an app row (drag, ⌥1–9)');
  assert.ok(last && !last.classList.contains('is-pinned'), 'the row above it is a recent (open, not pinned) app');
  w.q('.aad-vall').dispatchEvent(new FakePointerEvent('click'));
  assert.equal(w.html.dataset.vcSheet, 'open', 'the picker opens');
});

test('look: Add an app is held in view at the list\'s bottom on the left column; the app bar keeps its own order', async () => {
  const w = await desk(), add = w.q('.aad-vall');
  w.html.setAttribute('data-aad-tabs', 'open');
  const c = cascade(add, SHEETS);
  assert.equal(c.position?.value, 'sticky', 'held in view when the list scrolls'); assert.equal(c.bottom?.value, '0');
  assert.equal(c.height?.value, '36px', 'its row look kept');
  w.html.setAttribute('data-aad-tabs', 'bar');
  const b = cascade(add, SHEETS);
  assert.equal(b.order?.value, '5', 'the app bar: All apps last'); assert.notEqual(b.position?.value, 'sticky', 'not held in the app bar');
});

test('look: the gear wears Add an app\'s row and is left out of the narrower window\'s app bar', async () => {
  const w = await desk(), gear = w.q('.aad-vset');
  const c = cascade(gear, SHEETS);
  assert.equal(c.display?.value, 'flex'); assert.equal(c.height?.value, '36px');
  w.html.setAttribute('data-aad-tabs', 'bar');
  assert.equal(cascade(gear, SHEETS).display?.value, 'none', 'the app bar leaves it out');
});
