// wizard-ux issue 3000: inside the resting phone orb, Home's hat, AI Chats' robot and the Messages bubbles (the bar's
// own shapes, core/phone-bar.js orbShape) are drawn smaller so they sit at the optical size of the app glyphs beside
// them. Only those three orb marks change: never Apps, an app sigil, the bar's own tiles or the desktop. Runs the real
// core/phone-bar.js (node:vm) for the markup and the real web/phone-bar-filled-extras.css through mini-css. The browser
// check measuring the painted ink at 320/393/412 px in a dark and a light skin is tests/qa-orb-glyph-scale.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const barJs = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
const extrasCss = readFileSync(new URL('../web/phone-bar-filled-extras.css', import.meta.url), 'utf8');
function bar() {
  const ctx = { window: { WizCore: {}, WizSigil: { of: () => ({ color: '#123' }), html: () => '<i class="sgi sg-coffee"></i>' } }, document: { documentElement: { dataset: {} } },
    localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barJs, ctx);
  return ctx.window.WizCore.phoneBar;
}
// the phone shell's dock with the orb wearing `orbHtml` and a bar tile wearing `tileHtml`
function dock(orbHtml, tileHtml = '', { shell = 'phone', layout = 'classic' } = {}) {
  const doc = createDocument(); const html = doc.documentElement;
  html.setAttribute('data-shell', shell); html.setAttribute('data-layout', layout); html.setAttribute('data-skin', 'nebula');
  doc.body.innerHTML = `<div class="device" id="device"><div class="dock" id="dock"><div class="sec-side"><button class="sec-tile on">${tileHtml}</button></div>` +
    `<div class="orb-wrap" id="orbWrap"><span id="orbApp" class="orb-app">${orbHtml}</span></div></div></div>`;
  return { orbSvg: doc.querySelector('#orbApp svg'), orbGlyph: doc.querySelector('#orbApp .sgi'), orbMark: doc.querySelector('#orbApp .dsg'), tileSvg: doc.querySelector('.sec-tile svg'), tileMark: doc.querySelector('.sec-tile .dsg') };
}
const scaleOf = el => Number(cascade(el, extrasCss).scale?.value || 1);
const liftOf = el => cascade(el, extrasCss).translate?.value || '';

test('the orb draws Home, AI Chats and Messages smaller, each by its own amount', () => {
  const PB = bar(), by = {};
  for (const n of ['home', 'chats', 'slot']) {
    const { orbSvg } = dock(PB.orbOf(PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' } })[n]?.icon || '') || '');
    assert.ok(orbSvg, `${n}: the orb wears the bar's shape`);
    by[n] = scaleOf(orbSvg);
  }
  for (const n of ['chats', 'slot']) assert.ok(by[n] >= .8 && by[n] < 1, `${n} scale ${by[n]}`);
  // AI Chats' robot is the tallest of those two, so it gives up more
  assert.ok(by.chats < by.slot, JSON.stringify(by));
  // wizard-ux issue 3076 (Robert): Home's hat is drawn at 80% of its issue 3000 size (.93 -> .744), so it now ends
  // below the robot and the bubbles
  assert.equal(by.home, .744); assert.ok(by.home < by.chats, JSON.stringify(by));
});

// wizard-ux issue 3274: the resting orb's Home hat is no longer pushed 2 px down (issue 3076's offset) and keeps that
// issue's 80% size; the bar's own Home tile, the desktop and the two-orb layout keep the hat where it was.
test('the resting orb Home hat has no offset, at 80% of its old size', () => {
  const PB = bar(), home = PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' } }).home.icon;
  const orb = dock(PB.orbOf(home)).orbSvg;
  assert.equal(liftOf(orb), ''); assert.equal(+(scaleOf(orb) / .93).toFixed(3), .8);
  assert.equal(liftOf(dock('', home).tileSvg), '', 'the bar\'s Home tile');
  assert.equal(liftOf(dock(PB.orbOf(home), '', { shell: 'desktop' }).orbSvg), '', 'desktop');
  assert.equal(liftOf(dock(PB.orbOf(home), '', { layout: 'two-orb' }).orbSvg), '', 'two-orb layout');
});

// wizard-ux issue 3067 (Robert's final approved crop): the resting AI Chats robot sits 1 px higher in the orb, at its
// scale from issue 3000; Home and Messages in the orb, the bar's own robot, the desktop and the two-orb layout stay put.
test('the resting orb robot alone sits 1 px higher', () => {
  const PB = bar(), t = PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' } });
  const robot = dock(PB.orbOf(t.chats.icon)).orbSvg;
  assert.equal(liftOf(robot), '0 -1px'); assert.equal(scaleOf(robot), .85, 'its issue 3000 scale is kept');
  assert.equal(liftOf(dock(PB.orbOf(t.slot.icon)).orbSvg), '', 'slot in the orb');
  assert.equal(liftOf(dock('', t.chats.icon).tileSvg), '', 'the bar\'s AI Chats tile');
  assert.equal(liftOf(dock(PB.orbOf(t.chats.icon), '', { shell: 'desktop' }).orbSvg), '', 'desktop');
  assert.equal(liftOf(dock(PB.orbOf(t.chats.icon), '', { layout: 'two-orb' }).orbSvg), '', 'two-orb layout');
});

test('Messenger in front gets the same Messages bubbles at the same size as at rest', () => {
  const PB = bar(), app = { id: 'messenger', name: 'Messenger', url: '/m/', kind: 'wizard' };
  const front = PB.appIcon(app, { slotApp: app, isPinned: false, white: true }), rest = PB.orbOf(PB.appIcon(app, { slotApp: app }));
  assert.equal(scaleOf(dock(front).orbSvg), scaleOf(dock(rest).orbSvg));
  assert.ok(scaleOf(dock(front).orbSvg) < 1);
});

test('nothing else changes: Apps, app sigils, the bar tiles, the desktop and the two-orb layout', () => {
  const PB = bar();
  const appsOrb = PB.orbOf(PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' } }).apps?.icon || '');
  assert.ok(dock(appsOrb).orbSvg, 'the orb wears the Apps grid');
  assert.equal(scaleOf(dock(appsOrb).orbSvg), 1, 'Apps grid in the orb');
  const sigil = dock('<span class="dsg"><i class="sgi sg-coffee"></i></span>');
  assert.equal(scaleOf(sigil.orbGlyph), 1, 'an app sigil in the orb');
  const home = PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' } }).home.icon;
  assert.equal(scaleOf(dock('', home).tileSvg), 1, 'the bar tile');
  assert.equal(scaleOf(dock(PB.orbOf(home), '', { shell: 'desktop' }).orbSvg), 1, 'desktop');
  assert.equal(scaleOf(dock(PB.orbOf(home), '', { layout: 'two-orb' }).orbSvg), 1, 'two-orb layout');
});

// wizard-ux issue 3273: Morning Report's mug sits right and down in the resting phone orb (8/144 and 5/144 of the orb
// body, which is 2/3 of --orb), under both its ids, in front and on a pinned tile the orb wears; never another app with
// the same cup, the bar's own tile, the desktop or the two-orb layout.
test('Morning Report\'s mug alone sits right and down in the phone orb', () => {
  const PB = bar(), shift = el => (liftOf(el).match(/\.\d+/g) || []).map(Number);
  const icon = id => PB.appIcon({ id, name: 'An app', url: '/x/', kind: 'wizard' });
  for (const id of ['morning-report', 'morning']) {
    const front = shift(dock(PB.orbIcon({ id, name: 'Morning Report' })).orbMark);
    assert.equal(front.length, 2, id);
    assert.ok(Math.abs(front[0] - 8 / 144 * 2 / 3) < .001 && Math.abs(front[1] - 5 / 144 * 2 / 3) < .001, `${id} ${front}`);
    const app = { id, name: 'Morning Report', url: '/m/', kind: 'wizard' };
    const pinned = PB.tiles({ CHATS_APP: { id: 'wizard', name: 'Chats' }, slotApp: app, isPinned: true }).slot.icon;
    assert.deepEqual(shift(dock(PB.orbOf(pinned)).orbMark), front, `${id} pinned, worn at rest`);
    assert.equal(liftOf(dock('', pinned).tileMark), '', `${id}: the pinned tile's own mug`);
    assert.equal(liftOf(dock(icon(id), '', { shell: 'desktop' }).orbMark), '', 'desktop');
    assert.equal(liftOf(dock(icon(id), '', { layout: 'two-orb' }).orbMark), '', 'two-orb layout');
  }
  for (const id of ['daily-news', 'tasks']) assert.equal(liftOf(dock(icon(id)).orbMark), '', id);
});
