// wizard-ux issue 3474 (Robert's PR 986): a layout's own tiles (desktop picker, Apps column, app header) draw an app's icon
// from WizSigil's markup, so a product keeps its own mark there. What is painted: tests/qa-roberts-ux-fixes.cjs, marks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { sigilClass, colourOf } from '../web/layouts/orb/shared.js';

const window = {}; vm.runInNewContext(fs.readFileSync(new URL('../web/core/sigils.js', import.meta.url), 'utf8'), { window });
const S = window.WizSigil, app = (id, name = id) => ({ id, name, icon: S.box('span', 'ic', { id, name }) });

test('every product WizSigil marks wears that mark in a layout tile, beside its house glyph and colour', () => {
  assert.ok(S.brand['wizard-google'] && S.brand['wizard-youtube-music']);
  for (const [id, mark] of Object.entries(S.brand)) {
    assert.equal(sigilClass(app(id)), `sgi sg-${S.house[id][0]} sgb sgb-${mark}`, id);
    assert.equal(colourOf(app(id)), S.house[id][1], id);
  }
});

test('an app without a product mark, and one with no icon yet, keep their plain glyph', () => {
  assert.equal(sigilClass(app('notes', 'Notes')), 'sgi sg-notes');
  assert.equal(sigilClass({ id: 'my-mail', name: 'Mail', icon: '' }), 'sgi sg-mail');
});
