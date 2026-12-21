import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

// wizard-ux issue 3195: Reader wears its own approved blue bookmark instead of falling back to the Notes page/pencil.
const read = rel => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const BOOKMARK = 'M171 74H341C363 74 380 91 380 113V422C380 434 367 441 357 434L264 357Q256 351 248 357L155 434'
  + 'C145 441 132 434 132 422V113C132 91 149 74 171 74Z';

function sigils() {
  const window = { WizCore: {} };
  vm.runInNewContext(read('web/core/sigils.js'), { window, encodeURIComponent });
  return window.WizSigil;
}

// The --sg mask a rendered mark gets from the real sigils.css, as its decoded SVG.
function maskSvg(html) {
  const doc = createDocument();
  doc.body.innerHTML = html;
  const mask = cascade(doc.body.querySelector('.sgi'), read('web/core/sigils.css'))['--sg']?.value || '';
  return decodeURIComponent(mask.replace(/^url\('data:image\/svg\+xml,/, '').replace(/'\)$/, ''));
}

test('Reader wears the bookmark in its existing blue, on every icon box', () => {
  const S = sigils();
  const reader = { id: 'reader', name: 'Reader', url: '/reader/' };
  const it = S.of(reader);
  assert.equal(it.glyph, 'bookmark');
  assert.equal(it.color, '#94B1FF', 'Reader keeps its blue');
  assert.equal(it.guessed, undefined, 'an explicit mapping, not a guess from the name');
  for (const [tag, cls] of [['span', 'ic'], ['span', 'wic'], ['div', 'ch-app-icon']]) {
    const html = S.box(tag, cls, reader);
    assert.match(html, /class="sgi sg-bookmark"/);
    assert.match(html, /--c:#94B1FF/);
  }
});

test('the bookmark is the exact approved solid path on the 512 frame', () => {
  const svg = maskSvg(sigils().html({ id: 'reader', name: 'Reader' }));
  assert.match(svg, /viewBox="0 0 512 512"/);
  assert.equal(/<path d="([^"]+)"/.exec(svg)?.[1], BOOKMARK);
  assert.doesNotMatch(svg, /fill-rule|stroke/, 'solid fill, like every other sigil');
});

test('Notes and the generic reading fallback are unchanged', () => {
  const S = sigils();
  for (const id of ['notes', 'wizard-notes']) {
    assert.equal(S.of({ id }).glyph, 'notes');
    assert.equal(S.of({ id }).color, '#FF94BD');
  }
  assert.notEqual(maskSvg(S.html({ id: 'reader' })), maskSvg(S.html({ id: 'wizard-notes' })), 'Reader no longer looks like Notes');
  // Unknown apps that say "read"/"book" still guess the Notes page; only `reader` is mapped.
  assert.equal(S.of({ id: 'book-club', name: 'Book Club' }).glyph, 'notes');
  assert.equal(S.of({ id: 'wizard-reader', name: 'Reader' }).glyph, 'notes');
});
