// The AI apps desktop's app header × (wizard-ux issue 3307), on the real
// layouts/ai-apps/desktop-sidetabs.js and desktop-closing.js. Browser run: tests/qa-header-close.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument } from './fixtures/mini-dom.mjs';
import { sidetabsPart } from '../web/layouts/ai-apps/desktop-sidetabs.js';
import { closingPart } from '../web/layouts/ai-apps/desktop-closing.js';

function header() {
  const doc = createDocument(), root = { dataset: { tweaks: '' } }, clicks = new Map();
  const el = (tag, cls, attrs = {}) => { const n = doc.createElement(tag); if (cls) n.className = cls; for (const [k, v] of Object.entries(attrs)) if (v != null) { if (k === 'text') n.textContent = v; else n.setAttribute(k, v); } return n; };
  const icon = name => { const i = el('i', 'aad-ico'); i.setAttribute('data-icon', name); return i; };
  const api = { listen: (n, type, fn) => { if (type === 'click') clicks.set(n, fn); }, frame() {}, agents: { focus: () => ({ id: '', agents: [] }) } };
  const aadVars = { pane: { id: 'importer', desk: 1 }, closing: null };
  const part = sidetabsPart({ aadVars, actOn: () => false, api, el, flip: (_, fn) => fn(), foot: el('div'), head: el('div'), icon, one: () => false, oneSplit: () => false, panes: {}, rail: el('div'), readSessions: () => [], root, scroll: el('div'), side: el('div') });
  const closed = [], state = { ok: true };
  const { hidePanel } = closingPart({ aadVars, api, closeApp: id => { closed.push(id); return state.ok; }, cX: part.cX, pClose: part.pClose, pTop: part.pTop, pX: part.pX, wantAppFocus() {} });
  return { hidePanel, part, root, aadVars, closed, state, press: () => clicks.get(part.pClose)() };
}
const names = h => h.part.pTop.children.map(c => c.className).slice(-2);

test('× sits right after Hide, a button named after the app in the header', () => {
  const h = header(); h.part.paintClose('Importer');
  assert.deepEqual(names(h), ['aad-ib aad-px', 'aad-ib aad-pclose']);
  const x = h.part.pClose; assert.equal(x.tagName.toLowerCase(), 'button');
  assert.match(x.getAttribute('aria-label'), /^Close Importer/); assert.match(x.title, /^Close Importer/);
});

test('× closes the app in the header; in a split the other side stays alone; a refused close changes nothing', () => {
  const h = header(), alone = [], told = [], was = [globalThis.WosAppRail, globalThis.WosSkinHost];
  globalThis.WosSkinHost = { closed: how => told.push(how) };
  try {
    globalThis.WosAppRail = { state: { split: false }, alone: id => alone.push(id) };
    h.press(); assert.deepEqual([h.closed, alone, told], [['importer'], [], ['window:x']]);
    for (const [left, right] of [['importer', 'notes'], ['notes', 'importer']]) { globalThis.WosAppRail.state = { split: true, left, right }; h.press(); }
    assert.deepEqual(alone, ['notes', 'notes']);
    h.state.ok = false; h.press(); assert.equal(alone.length, 2); assert.equal(told.length, 3, 'a recording can refuse: nothing moves');
    h.aadVars.pane = null; h.press(); assert.equal(h.closed.length, 4, 'nothing open: nothing to close');
  } finally { [globalThis.WosAppRail, globalThis.WosSkinHost] = was; }
});

test('Hide by a key (Esc, ⌥W) in a split: the other side stays alone, as after the — button (wizard-ux issue 3319)', () => {
  const h = header(), alone = [], was = globalThis.WosAppRail;
  try {
    for (const [left, right] of [['importer', 'notes'], ['notes', 'importer'], ['importer', 'wizard']]) {
      globalThis.WosAppRail = { state: { split: true, left, right }, alone: id => alone.push(id) };
      assert.equal(h.hidePanel(), true);
    }
    assert.deepEqual(alone, ['notes', 'notes', 'wizard']); assert.deepEqual(h.closed, [], 'hidden, not closed: it keeps running');
  } finally { globalThis.WosAppRail = was; }
});
