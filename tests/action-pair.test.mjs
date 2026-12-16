// Issue 3012: a confirm pair gives the forward answer the one filled button and marks the backing-out answer
// `.wz-button.dismiss` (readable text, no fill, full target, focus ring). Roles come from the markup, never guessed.
// Runs the real kit, shell and Agents stylesheets through the small cascade on the markup those surfaces render.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade, parseCss } from './fixtures/mini-css.mjs';

const css = f => parseCss(readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'));
const looker = (sheets, html) => {
  const doc = createDocument(); doc.body.innerHTML = html;
  return (id, states = []) => {
    const el = doc.getElementById(id), c = cascade(el, sheets, { states }), v = k => c[k]?.value ?? '';
    return { bg: v('background'), border: v('border-color') || v('border'), color: v('color'), h: v('min-height'), outline: v('outline') };
  };
};

for (const [name, file, ink, fill, accent] of [
  ['app kit (wizard-ui.css)', 'kit/wizard-ui.css', 'var(--ink-2)', 'var(--fill)', 'var(--accent)'],
  ['shell controls (controls.css)', 'kit/controls.css', 'var(--wz-text-secondary)', 'var(--wz-surface)', 'var(--wz-accent)'],
]) {
  test(`issue 3012: ${name}: .dismiss is quiet readable text beside the one filled action; others keep their look`, () => {
    const at = looker([css(file)], '<div class="wz-actions"><button class="wz-button dismiss" id="no">Discard</button><button class="wz-button" id="yes">Save</button></div>'
      + '<div class="wz-actions"><button class="wz-button secondary" id="eq1">Week</button><button class="wz-button secondary" id="eq2">Month</button></div>'
      + '<div class="wz-actions"><button class="wz-button secondary" id="other">See your feed</button><button class="wz-button" id="go">Import</button></div>'
      + '<div class="wz-actions"><button class="wz-button secondary" id="keep">Cancel</button><button class="wz-button destructive" id="del">Delete</button></div>');
    const no = at('no');
    assert.deepEqual({ bg: no.bg, color: no.color, h: no.h }, { bg: 'none', color: ink, h: '44px' }, 'quiet text, full 44 px target');
    assert.equal(at('no', [':focus-visible']).outline, `2px solid ${accent}`, 'visible keyboard focus');
    assert.equal(at('no', [':hover']).bg, fill, 'a faint fill on hover / press shows it is a button');
    assert.equal(at('yes').bg, accent, 'Save is the one filled button');
    for (const id of ['eq1', 'eq2', 'other', 'keep']) assert.equal(at(id).bg, fill, `${id}: equal / unrelated / destructive-pair buttons are not guessed into the quiet role`);
    assert.match(at('del').bg, /color-mix\(in srgb, var\(--wz-danger\)/, 'a destructive confirmation keeps its own treatment');
  });
}

test('issue 3012: the shell rename sheet (Cancel + Save) draws Cancel quiet and Save filled, not the chat sheet row look', () => {
  const at = looker(['core/chats.css', 'kit/controls.css'].map(css), '<div class="ch-sheet-b"><div class="ch-rename-b"><button type="button" class="wz-button dismiss" id="no" data-rncancel>Cancel</button>'
    + '<button type="submit" class="go wz-button" id="yes">Save</button></div><button id="row">Rename</button></div>');
  const no = at('no'), yes = at('yes'), row = at('row');
  assert.equal(no.bg, 'none'); assert.equal(no.color, 'var(--wz-text-secondary)'); assert.equal(no.h, '44px');
  assert.equal(yes.bg, 'var(--wz-accent)'); assert.equal(yes.color, 'var(--wz-on-accent)', 'Save text in the on-accent colour, not the sheet row ink');
  assert.equal(row.color, 'var(--ink)', 'ordinary sheet rows keep their look');
});

test('issue 3012: the Agents rename sheet marks Cancel as the quiet answer beside the filled Save', () => {
  const at = looker([css('agents/agents.css')], '<div class="acts"><button class="ag-btn dismiss" id="no">Cancel</button><button class="ag-btn" id="yes">Save</button><button class="ag-btn ghost" id="close">Close</button></div>');
  assert.equal(at('no').bg, 'none'); assert.equal(at('no').color, 'var(--c-text-2)');
  assert.equal(at('no', [':focus-visible']).outline, '2px solid var(--c-accent)');
  assert.equal(at('yes').bg, 'var(--c-accent)');
  assert.equal(at('close').bg, 'var(--c-accent-soft)', 'a lone Close keeps its ghost look');
});
