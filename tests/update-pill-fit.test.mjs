// Desktop update pills fit the bar (wizard-ux#2614). The layout itself (widths 360-1440, both pills, armed and checking
// states, both desktop views with an app open) is checked in a real browser by tests/qa-update-pill-narrow.cjs; these
// run the pieces that need no layout engine.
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

// The AI apps view's top row (layouts/ai-apps/desktop-barkeep.js): the bar's start is kept as wide as the words drawn
// under it, so the bar's notices never cover the open app's name.
const { barkeepPart } = await import('../web/layouts/ai-apps/desktop-barkeep.js');
const rect = (left, right, top = 0, bottom = 44) => ({ left, right, top, bottom, width: right - left, height: bottom - top });
function node(cls, box, { words = null, text = '', visibility = 'visible', kids = [] } = {}) {
  return {
    cls, box, words, textContent: text, visibility, kids, isConnected: true,
    matches: sel => sel.split(',').some(s => s.trim() === '.' + cls),
    querySelectorAll: () => kids.flatMap(k => [k, ...k.querySelectorAll()]),
    getBoundingClientRect: () => box, getClientRects: () => (box.width ? [box] : []),
  };
}
function world(rows) {
  const props = new Map();
  const bar = { getBoundingClientRect: () => rect(56, 1440), style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) } };
  const doc = {
    getElementById: id => (id === 'bar' ? bar : null),
    defaultView: { getComputedStyle: n => (n === bar ? { paddingLeft: '16px' } : { visibility: n.visibility }) },
    createRange: () => { let n = null; return { selectNodeContents: x => { n = x; }, getBoundingClientRect: () => n.words || rect(0, 0) }; },
  };
  const api = { frame: f => f(), listen() {} };
  return { props, part: barkeepPart({ api, doc, rows, root: {} }) };
}

test('an app name keeps the bar start up to the end of its words, not its stretched box', () => {
  const name = node('aad-ptn', rect(100, 1394, 12, 32), { text: 'Notes', words: rect(100, 150, 12, 32) });
  const icon = node('aad-pti', rect(70, 92, 11, 33));
  const { props, part } = world([node('aad-ptop', rect(56, 1440), { kids: [icon, name] })]);
  assert.equal(props.get('--bar-keep'), '90px');   // 150 - (56 + 16) + 12
  part.off();
  assert.equal(props.has('--bar-keep'), false);
});

test('nothing drawn under the bar (Home): the bar keeps no start', () => {
  const hidden = node('aad-tt', rect(80, 300, 12, 32), { text: 'Chat', words: rect(80, 120, 12, 32), visibility: 'hidden' });
  const { props } = world([node('aad-ctop', rect(56, 400), { kids: [hidden] })]);
  assert.equal(props.has('--bar-keep'), false);
});

test('an app beside a chat: its name, the furthest right, sets the start', () => {
  const chat = node('aad-tt', rect(80, 400, 12, 32), { text: 'A chat', words: rect(80, 140, 12, 32) });
  const app = node('aad-ptn', rect(900, 1394, 12, 32), { text: 'Notes', words: rect(900, 950, 12, 32) });
  const { props } = world([node('aad-ctop', rect(56, 400), { kids: [chat] }), node('aad-ptop', rect(880, 1440), { kids: [app] })]);
  assert.equal(props.get('--bar-keep'), '890px');   // 950 - 72 + 12
});
