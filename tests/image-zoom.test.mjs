// Zoom in and out on a picture in Wizard's media viewer (wizard-os issue 1222, on for everyone 9 Dec 2026).
// Runs the real chat-kit.js functions (sliced out with vm): zoom goes into the spot under the pointer, the
// buttons/keys step in and out, and a zoomed photo pans only to its own edges.
// Browser check: tests/qa-image-zoom.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
function bounded(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert(a >= 0 && b > a, `production anchors ${start}`); return source.slice(a, b);
}
// The stage is 400×800 at (0,0); the picture is 3:2 landscape, so contained it is 400×266.7.
function viewer() {
  const V = { long: false, s: 1, x: 0, y: 0, i: 0, items: [{ kind: 'image' }], el: { querySelector: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 800 }) }) } };
  const ctx = { V, Math, maxZoom: () => 8, dims: () => ({ W: 400, H: 800, r: 2 / 3 }), stopFling() {},
    paint() { ctx.painted++; }, reset() { ctx.resets++; V.s = 1; V.x = 0; V.y = 0; } };
  ctx.painted = 0; ctx.resets = 0;
  ctx.clampPan = () => { if (!V.long) ctx.clampPhoto(); };
  vm.runInNewContext(bounded('  function zoomAt(', '  // Every shell opens') + bounded('  function clampPhoto()', '  function fit()') +
    ';this.zoomAt=zoomAt;this.zoomStep=zoomStep;this.clampPhoto=clampPhoto;', ctx);
  return ctx;
}
// Where a picture point (relative to the stage centre at 1×) lands on screen.
const onScreen = (V, px, py) => [200 + V.x + px * V.s, 400 + V.y + py * V.s];

test('zooming at a spot keeps that spot under the pointer (wheel, pinch, double-tap)', () => {
  const z = viewer();
  z.zoomAt(300, 450, 2.5);
  assert.equal(z.V.s, 2.5);
  const [x, y] = onScreen(z.V, 100, 50); // the picture point that was under (300, 450) at 1×
  // Sideways it stays under the pointer; up and down the 666 px tall photo still fits the 800 px stage, so it stays centred.
  assert.ok(Math.abs(x - 300) < 1e-9 && z.V.y === 0, `still under the pointer: ${x},${y}`);
  z.zoomAt(300, 450, 5); // further in at the same spot: now taller than the stage, so both ways hold
  const [x2, y2] = onScreen(z.V, 100, 20); // what was under (300, 450) at 2.5× (the photo was centred up and down)
  assert.ok(Math.abs(x2 - 300) < 1e-9 && Math.abs(y2 - 450) < 1e-9, `${x2},${y2}`);
});

test('a zoomed photo pans only until its own edge meets the screen edge', () => {
  const z = viewer();
  z.zoomAt(395, 795, 3); // far corner: clamped
  const mx = (400 * 3 - 400) / 2, my = (400 * 2 / 3 * 3 - 800) / 2; // 400, 0
  assert.ok(Math.abs(z.V.x) <= mx + 1e-9 && Math.abs(z.V.y) <= my + 1e-9, `pan held: ${z.V.x},${z.V.y}`);
  z.V.x = 9999; z.V.y = -9999; z.clampPhoto();
  assert.equal(z.V.x, mx); assert.equal(z.V.y, -my);
  z.V.s = 1; z.V.x = 50; z.V.y = 50; z.clampPhoto();
  assert.deepEqual([z.V.x, z.V.y], [0, 0], 'at 1× the photo is centred');
});

test('the + / − / fit buttons and keys step in and out, up to 8× and back to the whole picture', () => {
  const z = viewer();
  z.zoomStep(1); assert.equal(z.V.s, 1.5);
  for (let i = 0; i < 10; i++) z.zoomStep(1);
  assert.equal(z.V.s, 8, 'capped at 8×');
  z.zoomStep(-1); assert.ok(Math.abs(z.V.s - 8 / 1.5) < 1e-9);
  z.zoomStep(0); assert.equal(z.resets, 1, 'fit resets'); assert.equal(z.V.s, 1);
  z.zoomStep(1); z.zoomStep(-1); assert.equal(z.resets, 2, 'zooming out to 1× is a reset'); assert.equal(z.V.s, 1);
  z.V.items = [{ kind: 'video' }]; z.zoomStep(1); assert.equal(z.V.s, 1, 'only pictures zoom');
});

test('the keyboard: + = − _ 0 zoom only for a picture, and never with modifiers', () => {
  let key; const steps = [];
  const mk = () => {
    const V = { el: { classList: { contains: () => false } }, long: false, items: [{ kind: 'image' }], i: 0 };
    const ctx = { window: { addEventListener(type, fn) { key = fn; } }, V, viewer: { isOpen: () => true }, go() {}, zoomStep: d => steps.push(d) };
    vm.runInNewContext(bounded("  window.addEventListener?.('keydown',", '  function menu(on)'), ctx); return V;
  };
  const press = (k, extra = {}) => { let p = 0; key({ key: k, preventDefault() { p++; }, stopImmediatePropagation() {}, ...extra }); return p; };
  mk();
  for (const [k, d] of [['+', 1], ['=', 1], ['-', -1], ['_', -1], ['0', 0]]) { assert.equal(press(k), 1); assert.equal(steps.at(-1), d); }
  const n = steps.length;
  press('+', { ctrlKey: true }); press('-', { metaKey: true }); assert.equal(steps.length, n, 'browser zoom chords untouched');
  const V = mk(); V.items = [{ kind: 'video' }]; assert.equal(press('+'), 0); assert.equal(steps.length, n, 'a video keeps its keys');
});

test('the zoom buttons show for any picture, and say how far in you are', () => {
  const btn = () => ({ textContent: '', disabled: false });
  const b = { zfit: btn(), zout: btn(), zin: btn() };
  const z = { hidden: true, querySelector: q => b[/data-mv="(\w+)"/.exec(q)[1]] };
  const cls = new Set();
  const V = { s: 1, i: 0, items: [{ kind: 'image' }], el: { querySelector: q => q === '.mv-zoom' ? z : null, classList: { toggle: (c, on) => on ? cls.add(c) : cls.delete(c) } } };
  const ctx = { V, Math, maxZoom: () => 8 };
  vm.runInNewContext(bounded('  function zoomBar() {', '  function go(d)') + ';this.zoomBar=zoomBar;', ctx);
  ctx.zoomBar(); assert.equal(z.hidden, false, 'shown'); assert.ok(cls.has('zoomable'));
  assert.equal(b.zfit.textContent, '100%'); assert.equal(b.zout.disabled, true, 'nothing to zoom out of at 1×'); assert.equal(b.zin.disabled, false);
  V.s = 2.5; ctx.zoomBar(); assert.equal(b.zfit.textContent, '250%'); assert.equal(b.zout.disabled, false);
  V.s = 8; ctx.zoomBar(); assert.equal(b.zin.disabled, true, 'no further than 8×');
  V.items = [{ kind: 'video' }]; ctx.zoomBar(); assert.equal(z.hidden, true, 'a video gets no zoom buttons');
});

test('desktop (ux#3143): a picture\'s zoom group sits in the middle of the bottom bar and says Fit; PDFs and the phone keep it on top', () => {
  const btn = () => ({ textContent: '', disabled: false });
  const b = { zfit: btn(), zout: btn(), zin: btn() };
  const end = { name: 'end' }, moves = [];
  const bar = { insertBefore: (n, ref) => { moves.push(['bar', ref]); n.parentNode = bar; } };
  const top = { appendChild: n => { moves.push(['top']); n.parentNode = top; } };
  bar.querySelector = q => q === '.mv-bar-end' ? end : null;
  const z = { hidden: true, parentNode: top, querySelector: q => b[/data-mv="(\w+)"/.exec(q)[1]] };
  const cls = new Set(), els = { '.mv-zoom': z, '.mv-bar': bar, '.mv-top': top };
  const V = { s: 1, i: 0, items: [{ kind: 'image' }], el: { querySelector: q => els[q] || null, classList: { toggle: (c, on) => on ? cls.add(c) : cls.delete(c) } } };
  const html = { dataset: { shell: 'desktop' } };
  const ctx = { V, Math, maxZoom: () => 8, globalThis: { document: { documentElement: html } } };
  vm.runInNewContext(bounded('  function zoomBar() {', '  function go(d)') + ';this.zoomBar=zoomBar;', ctx);
  ctx.zoomBar();
  assert.equal(z.parentNode, bar, 'in the bottom bar'); assert.deepEqual(moves.at(-1), ['bar', end], 'between ‹ and Share / Save / ›');
  assert.ok(cls.has('zoom-low')); assert.equal(b.zfit.textContent, 'Fit', 'Fit at the fitted size');
  V.s = 2.5; ctx.zoomBar(); assert.equal(b.zfit.textContent, '250%', 'the percentage once enlarged'); assert.equal(moves.length, 1, 'never moved twice');
  V.s = 1; V.pages = true; ctx.zoomBar(); assert.equal(z.parentNode, top, 'a PDF keeps it at the top'); assert.equal(b.zfit.textContent, '100%'); assert.ok(!cls.has('zoom-low'));
  V.pages = null; html.dataset.shell = 'phone'; ctx.zoomBar(); assert.equal(z.parentNode, top, 'the phone keeps it at the top'); assert.equal(b.zfit.textContent, '100%');
  html.dataset.shell = 'desktop'; V.items = [{ kind: 'video' }]; ctx.zoomBar(); assert.equal(z.parentNode, top); assert.equal(z.hidden, true, 'a video gets none');
});

test('agent parity: a picture from a main, host-profile, container or restricted thread zooms the same way', () => {
  // The viewer reads no agent, thread or route; each kind's media opens it with its own URL (agent-service parity cell
  // viewer-image-zoom; viewer-desktop-fit-keys opens it from each kind's rendered MEDIA).
  const urls = { main: '/wizard/files/f1/content', 'host-profile': '/p/work/wizard/files/f1/content', container: '/a/box/wizard/files/f1/content', restricted: '/a/locked/wizard/files/f1/content' };
  const run = url => {
    const z = viewer(); z.V.items = [{ kind: 'image', url }];
    const seen = [];
    z.zoomStep(1); seen.push([z.V.s, z.V.x, z.V.y]);
    z.zoomAt(320, 500, 4); seen.push([z.V.s, z.V.x, z.V.y]);
    z.V.x = 1e4; z.V.y = -1e4; z.clampPan(); seen.push([z.V.s, z.V.x, z.V.y]);
    z.zoomStep(0); seen.push([z.V.s, z.V.x, z.V.y]);
    return seen;
  };
  const main = run(urls.main);
  for (const [kind, url] of Object.entries(urls)) assert.deepEqual(run(url), main, `${kind} zooms like main`);
});
