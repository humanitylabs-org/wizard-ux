// wizard-ux issue 3309: on the app picker's large tiles Morning Report's mug moves 3 px right and 1 px down, so the cup
// reads centred. The real AI apps desktop view opens the real picker (layouts/apps/chrome.js), and its tiles are read
// through chrome.css. The browser check that measures the painted ink is tests/qa-picker-mug-centre.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cascade } from './fixtures/mini-css.mjs';
import { FakePointerEvent, deskWorld, layout, settle } from './fixtures/ai-apps-world.mjs';
import { viewChrome } from '../web/layouts/apps/chrome.js';

const css = readFileSync(new URL('../web/layouts/apps/chrome.css', import.meta.url), 'utf8');
const app = (id, name, glyph = 'coffee') => ({ id, name, icon: `<i class="sgi sg-${glyph}" style="--c:#FF9F71"></i>` });
const APPS = [app('morning-report', 'Morning Report'), app('morning', 'Morning'), app('coffee-log', 'Coffee log'), app('mail', 'Mail', 'mail')];
const click = n => n.dispatchEvent(new FakePointerEvent('click'));
const shift = n => { assert.ok(n, 'the mark is drawn'); return cascade(n, css).translate?.value || ''; };

async function world() {
  const { w } = deskWorld();
  w.api.apps.kinds = () => ({ apps: APPS });
  w.api.apps.store = () => Promise.resolve([{ id: 'morning', name: 'Morning brief', summary: 'Coffee' }]);
  (await layout()).default(w.api);
  return w;
}

test('installed tiles: the mug moves under both ids; another app with the same cup, and other apps, do not', async () => {
  const w = await world(); click(w.q('.aad-vall')); await settle();
  const mark = id => w.q(`.vc-pick .vc-app[data-app="${id}"] .vc-tile > .sgi`);
  assert.deepEqual(APPS.map(a => shift(mark(a.id))), ['3px 1px', '3px 1px', '', '']);
  // a smaller App Store row keeps its mark where it is
  const f = w.q('.vc-pick .vc-q'); f.value = 'brief'; f.dispatchEvent(new FakePointerEvent('input')); await settle();
  assert.equal(shift(w.q('.vc-get[data-store="morning"] .sgi')), '');
});

test('open-app tiles: the same move', async () => {
  const w = await world();
  w.api.apps.list = () => APPS; w.api.desks = { ...w.api.desks, list: () => APPS };
  viewChrome(w.api, { openIds: () => APPS.map(a => a.id) }).open(); await settle();
  click(w.q('.vc-sheet .vc-fold')); await settle();
  assert.deepEqual(APPS.map(a => shift(w.q(`.vc-open[data-open="${a.id}"] .vc-tile > .sgi`))), ['3px 1px', '3px 1px', '', '']);
});
