// wizard-ux issue 2272 (on for everyone since the switch wizard/menu-pointer went): a slot's open menu points at the
// slot that opened it. core/phone-bar.js point(panel, tile) runs here in node:vm against fake elements (it sets
// --menu-ptr-x and data-ptr, which core/phone-sections.css draws from), and the Apps menu (web/app-appspanel.js, with its own fixture)
// hands it the tile of the slot it opened for. The look, in a real browser in two skins: tests/qa-menu-pointer.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { harness } from './fixtures/apps-panel.mjs';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function bar({ tweaks = '', shell = 'phone' } = {}) {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: { tweaks, shell } } }, localStorage: { getItem: () => null }, JSON, Object, String, Math };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return ctx.window.WizCore.phoneBar;
}
// The phone (390 wide, its left edge at 0), a panel resting at `left` with `width`, an icon centred at `cx`.
function scene({ left = 174, width = 210, cx = 270, hidden = false } = {}) {
  const props = new Map(), attrs = new Set();
  const host = { clientLeft: 0, getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844 }) };
  const panel = { hidden, offsetParent: host, offsetLeft: left, offsetWidth: width, props, attrs,
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) },
    hasAttribute: k => attrs.has(k), setAttribute: k => attrs.add(k), removeAttribute: k => attrs.delete(k) };
  const icon = { getBoundingClientRect: () => ({ left: cx - 11, width: 22, top: 790, height: 22 }) };
  const tile = { querySelector: s => (s === '.dsg' ? icon : null) };
  return { panel, tile };
}
const ON = 'miguel/send-and-go'; // any live tweak in the mix: the pointer reads no switch

test('the pointer sits at the slot icon\'s centre, measured from the panel\'s resting left edge', () => {
  const PB = bar({ tweaks: ON }), { panel, tile } = scene({ left: 174, width: 210, cx: 270 });
  assert.equal(PB.point(panel, tile), true);
  assert.equal(panel.props.get('--menu-ptr-x'), '96px'); // 270 - 174
  assert.ok(panel.attrs.has('data-ptr'));
});

test('an icon near the panel\'s corner keeps the pointer off the rounded corner; one outside it gets none', () => {
  const PB = bar({ tweaks: ON });
  let s = scene({ left: 174, width: 210, cx: 380 });
  assert.equal(PB.point(s.panel, s.tile), true);
  assert.equal(s.panel.props.get('--menu-ptr-x'), '186px', 'kept 24 px from the right edge');
  s = scene({ left: 174, width: 210, cx: 100 });
  s.panel.attrs.add('data-ptr'); s.panel.props.set('--menu-ptr-x', '9px');
  assert.equal(PB.point(s.panel, s.tile), false, 'the Chats tile is not under the right-hand panel');
  assert.ok(!s.panel.attrs.has('data-ptr')); assert.ok(!s.panel.props.has('--menu-ptr-x'));
});

test('no switch: the pointer is drawn with no tweak in the mix at all', () => {
  const PB = bar({ tweaks: '' }), { panel, tile } = scene({ left: 174, width: 210, cx: 270 });
  assert.equal(PB.point(panel, tile), true);
  assert.equal(panel.props.get('--menu-ptr-x'), '96px');
});

test('the desktop, a hidden panel or no tile: no pointer, and an old one is taken away', () => {
  for (const [opts, sc, why] of [[{ tweaks: ON, shell: 'desktop' }, {}, 'desktop'], [{ tweaks: ON }, { hidden: true }, 'hidden']]) {
    const PB = bar(opts), { panel, tile } = scene(sc);
    panel.attrs.add('data-ptr'); panel.props.set('--menu-ptr-x', '50px');
    assert.equal(PB.point(panel, tile), false, why);
    assert.ok(!panel.attrs.has('data-ptr'), why); assert.ok(!panel.props.has('--menu-ptr-x'), why);
  }
  const PB = bar({ tweaks: ON }), { panel } = scene();
  assert.equal(PB.point(panel, null), false);
  assert.equal(PB.point(null, null), false);
});

test('the Apps menu asks for the pointer at the tile of the slot it opened for (Messenger slot or Apps), tap and hold', () => {
  const h = harness(), calls = [];
  const P = h.ctx.window.WizCore.phoneSections;
  h.ctx.window.WizCore.phoneSections = { ...P, menuOn: () => true, menu() {} };
  h.ctx.window.WizCore.phoneBar = { point: (panel, tile) => { calls.push({ panel: panel === h.panel, tile }); return true; } };
  // the fake dock hands back a fake element per selector: name it after the selector
  for (const [target, how] of [['slot', 'tap'], ['apps', 'hold'], ['slot', 'hold'], ['apps', 'tap']]) {
    calls.length = 0;
    assert.equal(h.A.openFor(target, how), true);
    assert.equal(calls.length, 1, `${target} ${how}: asked once`);
    assert.ok(calls[0].panel, 'for the Apps menu');
    assert.ok(calls[0].tile, 'with a tile');
    assert.equal(calls[0].tile, h.dock.querySelector(`.sec-tile[data-sec="${target}"]`), `${target} ${how}: that slot's tile`);
    h.A.close();
  }
});
