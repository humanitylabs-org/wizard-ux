// White icon for where you are (wizard-ux issue 2773, switch wizard/phone-bar-white, off by default): with the switch on,
// core/phone-bar.js put whitens the lit tile's icon with the orb's own WizSigil.orb, only on the phone, keeps it white
// across repaints while the tile stays lit and redraws it in colour once the tile is no longer lit or the switch goes
// off. Runs the real file in node:vm against a fake page. The browser run (colours, glow, the orb's silhouette, both
// switch states) is tests/qa-phone-bar-white.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
const ID = 'wizard/phone-bar-white';

// A tile: its class, data-sec, inner markup; `white` marks what WizSigil.orb painted.
function tile(sec, on, inner) {
  const attrs = new Map([['class', 'sec-tile' + (on ? ' on' : '')], ['data-sec', sec]]);
  const t = { dataset: { sec }, style: { setProperty() {} }, innerHTML: inner, white: false,
    get attributes() { return [...attrs].map(([name, value]) => ({ name, value })); },
    hasAttribute: n => attrs.has(n), getAttribute: n => attrs.get(n), setAttribute: (n, v) => attrs.set(n, String(v)), removeAttribute: n => attrs.delete(n),
    classList: { contains: c => (attrs.get('class') || '').split(' ').includes(c) },
    querySelector: s => s === '[data-orb-glyph]' && t.innerHTML.includes('data-orb-glyph') ? {} : null };
  return t;
}
function page({ tweaks = '', shell = 'phone' } = {}) {
  const painted = [], dataset = { shell, ...(tweaks ? { tweaks } : {}) };
  let next = [];
  const ctx = { window: { WizCore: {}, WizSigil: { orb: el => { painted.push(el.dataset.sec); el.innerHTML = el.innerHTML.replace('<i class="sgi', '<i data-orb-glyph="" class="sgi'); } } },
    document: { documentElement: { dataset }, createElement: () => ({ set innerHTML(_) {}, content: { get children() { return next; } } }) },
    localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  const PB = ctx.window.WizCore.phoneBar, box = { children: [] };
  // paint the bar: `lit` the tile in front; the markup each tile would get
  const paint = lit => { next = [tile('home', lit === 'home', '<span class="dsg pbf-ic" data-pbf="home"></span>'), tile('slot', lit === 'slot', '<span class="dsg"><i class="sgi sg-calendar"></i></span>')]; PB.put(box, 'markup', true); };
  return { PB, box, painted, dataset, paint, tile: sec => box.children.find(b => b.dataset.sec === sec), start: lit => { paint(lit); box.children = next; painted.length = 0; PB.put(box, 'markup', true); } };
}

test('switch off: put never whitens a tile (nothing changes)', () => {
  const p = page(); p.start('slot'); p.paint('slot');
  assert.deepEqual(p.painted, []);
  assert.doesNotMatch(p.tile('slot').innerHTML, /data-orb-glyph/);
});

test('switch on, on the phone: only the lit tile is whitened, by the orb\'s WizSigil.orb', () => {
  const p = page({ tweaks: `other ${ID}` }); p.start('slot');
  assert.deepEqual(p.painted, ['slot']);
  assert.match(p.tile('slot').innerHTML, /data-orb-glyph/);
  assert.doesNotMatch(p.tile('home').innerHTML, /data-orb-glyph/);
});

test('switch on, on the desktop: its bar keeps its look', () => {
  const p = page({ tweaks: ID, shell: 'desktop' }); p.start('slot'); p.paint('slot');
  assert.deepEqual(p.painted, []);
});

test('a repaint keeps the lit white icon; another tile lit or the switch off brings the colour back', () => {
  const p = page({ tweaks: ID }); p.start('slot');
  const slot = p.tile('slot');
  p.paint('slot'); // same state: the white icon is kept (not redrawn and whitened again)
  assert.match(slot.innerHTML, /data-orb-glyph/);
  p.paint('home'); // Home lit: the Calendar tile is drawn in its colour again
  assert.doesNotMatch(slot.innerHTML, /data-orb-glyph/);
  assert.equal(slot.innerHTML, '<span class="dsg"><i class="sgi sg-calendar"></i></span>');
  p.paint('slot'); assert.match(slot.innerHTML, /data-orb-glyph/);
  delete p.dataset.tweaks; p.paint('slot'); // switch off at run time
  assert.equal(slot.innerHTML, '<span class="dsg"><i class="sgi sg-calendar"></i></span>');
});

