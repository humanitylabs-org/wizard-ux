// The AI usage meter in the desktop Apps column (wizard-ux issue 3326, switch wizard/rail-usage-meter), on the real
// layouts/ai-apps/desktop-railmeter.js. Browser run: tests/qa-rail-usage-meter.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument } from './fixtures/mini-dom.mjs';
import { RAIL_METER, railmeterPart } from '../web/layouts/ai-apps/desktop-railmeter.js';

function column({ tweaks = RAIL_METER, tabs = 'open', edge = 'start', owns = false } = {}) {
  const doc = createDocument(), h = { root: { dataset: { tweaks, aadTabs: tabs, aadDockEdge: edge } }, live: [], opened: 0, reading: null, state: {}, owns };
  const el = (tag, cls, attrs = {}) => { const n = doc.createElement(tag); if (cls) n.className = cls; for (const [k, v] of Object.entries(attrs)) { if (k === 'text') n.textContent = v; else n.setAttribute(k, v); } n.style.setProperty = (k, v) => { n.vars = { ...n.vars, [k]: v }; }; return n; };
  h.foot = el('div'); const set = el('button', 'aad-vset'); h.foot.append(set, el('button', 'aad-tidy'));
  let click = null;
  const api = { listen: (n, type, fn) => { click = fn; }, aiUsage: { live: n => h.live.push(n.className), state: () => h.state } };
  h.part = railmeterPart({ api, el, root: h.root, vtFoot: h.foot, before: set, own: () => h.reading, open: () => h.opened++, lookOwns: () => h.owns, changed() {} });
  h.press = () => click(); h.kids = () => h.foot.children.map(n => n.className);
  h.meter = () => { const m = h.foot.children[0], [mini, words, full] = m.children, f = n => n.children.map(i => i.vars['--f']); return { s: m.dataset.s, words: words.children.map(n => n.textContent), label: m.getAttribute('aria-label'), mini: f(mini), full: f(full) }; };
  return h;
}

test('only the wide window\'s left column has the meter; everywhere else the foot is untouched', () => {
  for (const o of [{ tweaks: '' }, { tweaks: 'wizard/rail-usage-meter-x' }, { tabs: 'bar' }, { edge: 'end' }, { owns: true }]) { const h = column(o); h.part.paintMeter(); assert.equal(h.part.meterOn(), false); assert.deepEqual(h.kids(), ['aad-vset', 'aad-tidy']); }
  const h = column(); h.part.paintMeter(); assert.deepEqual(h.kids(), ['aad-vmeter', 'aad-vmline', 'aad-vset', 'aad-tidy']); assert.deepEqual(h.live, ['aad-vmeter'], 'the feed keeps polling for it');
  h.root.dataset.aadTabs = 'bar'; h.part.paintMeter(); assert.deepEqual(h.kids(), ['aad-vset', 'aad-tidy'], 'the window went narrow');
  h.press(); assert.equal(h.opened, 1);
});

test('the reading fills four bars and eight segments, with the ring\'s warning levels; an old one says so', () => {
  const h = column(), at = (left, old = false) => { h.reading = { left, names: ['ChatGPT', 'Claude'], old }; h.part.paintMeter(); return h.meter(); };
  assert.deepEqual(at(70), { s: 'ok', words: ['AI usage', '70% left'], label: 'AI usage: 70% left, ChatGPT and Claude. Open AI usage in Settings', mini: ['100%', '100%', '80%', '0%'], full: ['100%', '100%', '100%', '100%', '100%', '60%', '0%', '0%'] });
  assert.deepEqual([26, 25, 11, 10, 0].map(n => at(n).s), ['ok', 'tight', 'tight', 'no', 'no']);
  assert.match(at(0, true).label, /0% left \(last reading\)/); assert.equal(h.foot.children[0].dataset.old, ''); at(0); assert.equal(h.foot.children[0].dataset.old, undefined);
});

test('no reading never reads as empty: its own state and words, no percentage', () => {
  const h = column(); h.part.paintMeter(); assert.deepEqual([h.meter().s, h.meter().words[1]], ['none', 'Checking']);
  h.state = { aiError: 'down' }; h.part.paintMeter(); assert.deepEqual([h.meter().s, h.meter().words[1]], ['none', 'No reading']); assert.doesNotMatch(h.meter().label, /%/);
  h.reading = { left: 0, names: ['Claude'], old: false }; h.part.paintMeter(); assert.deepEqual([h.meter().s, h.meter().words[1]], ['no', '0% left']);
  h.reading = null; h.state = { ai: { providers: [] } }; h.part.paintMeter(); assert.equal(h.meter().words[1], 'No reading');
});
