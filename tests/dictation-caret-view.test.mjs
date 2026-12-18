// wizard-ux#3130: after a dictation insert the field shows the caret (WizComposerInput.showCaret), not the top of a
// long draft. Runs the real core/composer-input.js in node:vm on fake fields. The browser proof (phone orb, native
// bridge, desktop wide and narrow, app textarea/input/contenteditable, sandboxed by the browser boundary too) is
// tests/qa-dictation-caret-view.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/composer-input.js', import.meta.url), 'utf8');
const LINE = 20;
function load() {
  const window = {};
  vm.runInNewContext(src, { window, document: { activeElement: null }, navigator: { platform: '', userAgent: '' }, matchMedia: () => ({ matches: false }) });
  return window.WizComposerInput;
}
// A textarea 100 px tall with 20 px lines; the hidden copy puts its marker on the caret's line (one line per \n).
function textarea(value, caret, { tag = 'TEXTAREA' } = {}) {
  const frames = [], el = () => ({ style: {}, children: [], appendChild(c) { this.children.push(c); }, remove() {} });
  const doc = { body: { appendChild(m) { const mark = m.children[0]; mark.offsetTop = (m.textContent.split('\n').length - 1) * LINE; mark.offsetLeft = m.textContent.length * 8; mark.offsetHeight = LINE; } }, createElement: el,
    defaultView: { requestAnimationFrame: fn => frames.push(fn), getComputedStyle: () => ({ lineHeight: LINE + 'px', paddingBottom: '0px', paddingRight: '0px', wordBreak: 'normal' }) } };
  const f = { tagName: tag, value, selectionStart: caret, selectionEnd: caret, isConnected: true, ownerDocument: doc, clientHeight: 100, clientWidth: 200, scrollTop: 0, scrollLeft: 0 };
  Object.defineProperty(f, 'scrollHeight', { get: () => (f.value.split('\n').length) * LINE });
  Object.defineProperty(f, 'scrollWidth', { get: () => f.value.length * 8 });
  return { f, next: () => { const fn = frames.shift(); if (fn) fn(); return !!fn; } };
}
const DRAFT = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join('\n');

// owner-correction: humanitylabs-org/wizard-ux#3130 · 2026-12-18 · "Can we have it automatically scroll to the end so I can see my cursor?"
test('caret at the end of a long draft scrolled to the top: the box shows its bottom, kept while it settles', () => {
  const C = load(), { f, next } = textarea(DRAFT, DRAFT.length);
  C.showCaret(f);
  assert.equal(f.scrollTop, 40 * LINE, 'the caret line (the bottom) in view right after the insert');
  f.value += ''; f.scrollTop = 0; // the autosize put the old scroll back a frame later
  assert.ok(next()); assert.equal(f.scrollTop, 0, 'a different scroll is the person scrolling: left alone');
  assert.equal(next(), false);
});

test('caret in the middle of a long draft: its own line comes into view, not the bottom', () => {
  const C = load();
  // Its line already on screen: nothing moves.
  let { f } = textarea(DRAFT, DRAFT.indexOf('Line 3') + 6);
  C.showCaret(f); assert.equal(f.scrollTop, 0, 'line 3 is on screen: no jump to the bottom');
  // Its line below the box: scrolled just far enough to show it.
  ({ f } = textarea(DRAFT, DRAFT.indexOf('Line 20') + 7));
  C.showCaret(f); assert.equal(f.scrollTop, 19 * LINE + LINE - 100, 'line 20 shows at the bottom edge');
  assert.ok(f.scrollTop < f.scrollHeight - f.clientHeight, 'not the bottom of the box');
  // Its line above the box: scrolled up to it.
  ({ f } = textarea(DRAFT, DRAFT.indexOf('Line 5') + 6)); f.scrollTop = 600;
  C.showCaret(f); assert.equal(f.scrollTop, 4 * LINE, 'line 5 shows at the top edge');
});

test('the person typing right after the insert ends the keeping; an input scrolls sideways to its end', () => {
  const C = load();
  const { f, next } = textarea(DRAFT, DRAFT.length);
  C.showCaret(f); f.value += ' typed'; f.scrollTop = 123; next();
  assert.equal(f.scrollTop, 123, 'typed into: the browser keeps the caret in view itself');
  const one = textarea('a long search line with many words in it', 41, { tag: 'INPUT' }).f;
  C.showCaret(one); assert.equal(one.scrollLeft, one.scrollWidth);
  C.showCaret(null); C.showCaret({ value: 'x', ownerDocument: null }); // nothing to show: no throw
});

test('showEnd (wizard-ux#3085) still pins the bottom through the same keeper', () => {
  const C = load(), { f, next } = textarea(DRAFT, 0);
  C.showEnd(f); assert.equal(f.scrollTop, 40 * LINE);
  f.value += '\nmore'; next(); assert.equal(f.scrollTop, 40 * LINE, 'changed: stops');
});
