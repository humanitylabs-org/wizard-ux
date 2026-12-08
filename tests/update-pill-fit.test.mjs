// Desktop update pills fit the bar (wizard-ux#2614): how core/update-pill-fit.js shares the bar's free room between
// the pills and shortens a button. The layout itself (widths 360-1440, both pills, armed and checking states) is
// checked in a real browser by tests/qa-update-pill-narrow.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/core/update-pill-fit.js', import.meta.url), 'utf8');
function load({ bar = null } = {}) {
  const frames = [];
  const window = {
    document: { readyState: 'complete', getElementById: () => bar, querySelectorAll: () => [], addEventListener() {} },
    addEventListener() {}, requestAnimationFrame: f => frames.push(f),
  };
  window.window = window;
  vm.runInNewContext(src, window);
  return { api: window.WizUpdatePillFit, frames };
}

test('two pills that fit keep their own widths', () => {
  const { api } = load();
  assert.deepEqual(api._shares([241, 383], 700), [Infinity, Infinity]);
});

test('a small pill keeps what it needs and the other gets the rest', () => {
  const { api } = load();
  assert.deepEqual(api._shares([120, 383], 400), [Infinity, 280]);
});

test('two large pills split the room evenly', () => {
  const { api } = load();
  assert.deepEqual(api._shares([241, 383], 300), [150, 150]);
});

test('one pill alone is capped at the room there is', () => {
  const { api } = load();
  assert.deepEqual(api._shares([383], 200), [200]);
  assert.deepEqual(api._shares([383], 0), [0]);
});

test('a button in one word', () => {
  const { api } = load();
  assert.equal(api._short('Update now'), 'Update');
  assert.equal(api._short('Update'), 'Update');
  assert.equal(api._short('Cancel'), 'Cancel');
  assert.equal(api._short('Getting ready…'), 'Wait…');
});

test('no top bar (the phone shell): nothing to watch, no error', () => {
  const { api, frames } = load();
  assert.equal(api.MIN, 80);
  api.fit();
  for (const f of frames) f();
});
