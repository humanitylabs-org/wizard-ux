// ux#2548: the media viewer's set has ends. Past the last item (or before the first) it stays put instead of wrapping
// round, and the neighbour preload never reaches across an end. Runs the real go()/atEnd()/ahead() from chat-kit.js.
// The swipe, its spring-back and the disabled ‹ / › are tried in real Chromium by tests/qa-viewer-ends.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { between } from './fixtures/source-slice.mjs';

const source = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
const nav = between(source, '  const atEnd = d =>', '  const sizeLabel =');
const ahead = between(source, '  function ahead() {', '  const isPdf =');

function viewer(n, i) {
  const ctx = { V: { items: Array.from({ length: n }, (_, k) => ({ kind: 'image', url: 'p' + k })), i, ahead: [] }, shown: 0,
    Image: class { set src(u) { this.u = u; } } };
  vm.runInNewContext(`${nav}${ahead}\nthis.go = go; this.atEnd = atEnd; this.ahead = ahead; function show() { shown++; }`, ctx);
  return ctx;
}

test('next on the last item and previous on the first stay put', () => {
  const last = viewer(3, 2); last.go(1);
  assert.equal(last.V.i, 2); assert.equal(last.shown, 0, 'nothing is re-shown');
  const first = viewer(3, 0); first.go(-1);
  assert.equal(first.V.i, 0); assert.equal(first.shown, 0);
});

test('in the middle next and previous still move one step', () => {
  const v = viewer(3, 1); v.go(1); assert.equal(v.V.i, 2); v.go(-1); v.go(-1); assert.equal(v.V.i, 0); assert.equal(v.shown, 3);
});

test('atEnd marks only the matching end (it disables ‹ on the first item and › on the last)', () => {
  assert.deepEqual([viewer(3, 0).atEnd(-1), viewer(3, 0).atEnd(1)], [true, false]);
  assert.deepEqual([viewer(3, 2).atEnd(-1), viewer(3, 2).atEnd(1)], [false, true]);
  assert.deepEqual([viewer(3, 1).atEnd(-1), viewer(3, 1).atEnd(1)], [false, false]);
});

test('the neighbour preload never crosses an end', () => {
  const urls = v => { v.ahead(); return [...v.V.ahead].map(im => im.u); };
  assert.deepEqual(urls(viewer(3, 2)), ['p1'], 'on the last item the first is not fetched');
  assert.deepEqual(urls(viewer(3, 0)), ['p1'], 'on the first item the last is not fetched');
  assert.deepEqual(urls(viewer(3, 1)), ['p0', 'p2']);
});
