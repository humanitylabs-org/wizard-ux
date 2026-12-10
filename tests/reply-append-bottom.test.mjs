// wizard-ux#2527: a reply shortcut's block always goes after everything in the reply box, one empty line (two line breaks) above it (wizard-ux#2783),
// never at the caret. Runs the real core/composer-input.js appendText on a field whose caret sits mid-draft and whose
// script caret moves don't stick (a phone keyboard holding its own caret). The browser proof (pills, Quote, Undo, main
// and routed threads, phone and desktop) is tests/qa-reply-shortcuts.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/composer-input.js', import.meta.url), 'utf8');
function load() {
  const window = {};
  class InputEvent { constructor(type, o) { this.type = type; Object.assign(this, o); } }
  window.InputEvent = InputEvent;
  vm.runInNewContext(src, { window, document: { activeElement: null }, InputEvent, navigator: { platform: '', userAgent: '' }, matchMedia: () => ({ matches: false }) });
  return window.WizComposerInput;
}
// A textarea: setRangeText as the browser does it; setSelectionRange ignored (the caret move that doesn't stick).
function field(value, caret) {
  const f = { value, selectionStart: caret, selectionEnd: caret, events: [], ownerDocument: null,
    setRangeText(text, a, b, mode) { this.value = this.value.slice(0, a) + text + this.value.slice(b); if (mode === 'end') this.selectionStart = this.selectionEnd = a + text.length; },
    setSelectionRange() {}, dispatchEvent(e) { this.events.push(e); return true; } };
  return f;
}
const BLOCK = '> holds the 14th for us\n\nExpand on this.\n\n';

test('a draft with the caret in its first line: the block goes under it after one empty line, the caret after the block', () => {
  const C = load(), draft = 'First line of my reply\nSecond line', f = field(draft, 5);
  const u = C.appendText(f, BLOCK);
  // owner-correction: humanitylabs-org/wizard-ux#2783 · 2026-12-10 · "it is inserting two line breaks before the quote block. It should only insert one"
  assert.equal(f.value, draft + '\n\n' + BLOCK);
  assert.equal(f.selectionStart, f.value.length);
  assert.deepEqual({ ...u }, { at: draft.length, text: '\n\n' + BLOCK, removed: '' });
  assert.equal(f.events.length, 1, 'one input event: the draft is saved and Send wakes');
  assert.equal(f.events[0].type, 'input');
});

test('trailing line breaks are evened out to exactly one empty line, and what was replaced is returned for Undo', () => {
  const C = load();
  for (const tail of ['', '\n', '\n\n', '\n\n\n', '\n\n\n\n\n\n', '  \n \n']) {
    const f = field('Draft' + tail, 0), u = C.appendText(f, BLOCK);
    assert.equal(f.value, 'Draft\n\n' + BLOCK, JSON.stringify(tail));
    assert.equal(u.removed, tail);
    // Undo: put back what was there in place of the insert.
    const back = f.value.slice(0, u.at) + u.removed + f.value.slice(u.at + u.text.length);
    assert.equal(back, 'Draft' + tail);
  }
});

test('a second block under the first keeps one empty line between them', () => {
  const C = load(), f = field('', 0);
  C.appendText(f, BLOCK); C.appendText(f, '> until Friday noon\n\n');
  assert.equal(f.value, BLOCK.trimEnd() + '\n\n> until Friday noon\n\n');
});

test('an empty box (or only blank lines) gets the block with no blank lines above it', () => {
  const C = load();
  for (const v of ['', '\n\n', '   ']) { const f = field(v, 0); C.appendText(f, BLOCK); assert.equal(f.value, BLOCK, JSON.stringify(v)); }
  assert.equal(C.appendText(field('x', 0), ''), null, 'nothing to add: nothing changes');
});
