// wizard-ux issue 2262: a lost GPU context left the floating orb a flat picture until the page reloaded.
// orb.js now starts a fresh renderer on every wake (and a few times with back-off while awake), on a fresh copy of the
// canvas when the old one's context stays lost, and keeps the picture (and says why) only after a few failed tries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../web/orb.js', import.meta.url), 'utf8');

function makeGl() {
  const gl = { lost: false, lostReads: 0, isContextLost() { if (this.lost) { this.lostReads++; return true; } return false; },
    getShaderParameter: () => true, getProgramParameter: () => true, getUniformLocation: (_, k) => k };
  return new Proxy(gl, { get: (o, k) => k in o ? o[k] : () => ({}) });
}

function setup({ keepLost = false, picture = null } = {}) {
  let now = 0, rafFn = null, timers = [], tid = 0;
  const warnings = [];
  const host = { style: { setProperty() {} }, dataset: {}, querySelector: () => null };
  const contexts = [];
  // gpu: what a canvas's getContext hands out. 'ok' = a working context, 'none' = no WebGL.
  const env = { gpu: 'ok' };
  function makeCanvas(n) {
    const c = { id: 'orb', n, hidden: false, clientWidth: 64, clientHeight: 64, width: 64, height: 64, parentElement: host,
      parentNode: host, listeners: {}, ctx: null,
      addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
      getContext() {
        if (this.ctx) return this.ctx; // a canvas keeps the context it once had, also once it is lost
        if (env.gpu === 'none') return null;
        this.ctx = makeGl(); contexts.push(this.ctx); return this.ctx;
      },
      cloneNode() { const k = makeCanvas(n + 1); k.hidden = this.hidden; canvases.push(k); return k; },
      replaceWith(k) { this.parentNode = null; host.current = k; },
      closest: () => null };
    return c;
  }
  const canvases = [makeCanvas(0)];
  host.current = canvases[0];
  const fallback = { hidden: true, getAttribute: () => 'robert-thread-orb.png', src: 'robert-thread-orb.png' };
  const document = { hidden: false, documentElement: { dataset: { skin: 'nebula' } }, baseURI: 'file:///x/', addEventListener() {},
    getElementById: id => id === 'orb' ? canvases[0] : fallback };
  const on = new Map(), stills = [], icon = { full: true, hasChildNodes() { return this.full; } };
  if (picture) { // a reload that shows its first picture (core/boot-picture.js, wizard-ux issue 3459)
    host.querySelector = () => icon;
    document.createElement = () => { const el = { remove() { this.gone = true; } }; stills.push(el); return el; };
    for (const c of canvases) { c.after = () => {}; c.toDataURL = () => 'data:image/png;base64,AAAA'; }
  }
  const window = { addEventListener: (t, f) => on.set(t, f), devicePixelRatio: 1, ...(picture ? { WizBootPicture: picture } : {}) };
  vm.runInNewContext(source, { window, document, URL, Float32Array, Math, JSON,
    performance: { now: () => now },
    requestAnimationFrame: fn => { rafFn = fn; return 1; }, cancelAnimationFrame() { rafFn = null; },
    setTimeout: (fn, ms) => { timers.push({ id: ++tid, at: now + ms, fn }); return tid; },
    clearTimeout: id => { timers = timers.filter(t => t.id !== id); },
    getComputedStyle: () => ({ display: 'grid', visibility: 'visible', opacity: '1' }), console: { warn: (...a) => warnings.push(a.join(' ')), log() {} }, removeEventListener: t => on.delete(t), addEventListener: (t, f) => on.set(t, f) });
  const Orb = window.Orb;
  // Run frames and timers for ms of fake time.
  function run(ms) {
    const end = now + ms;
    for (let guard = 0; guard < 10000; guard++) {
      if (rafFn) { now += 16; const f = rafFn; rafFn = null; f(now); continue; }
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift(); now = Math.max(now, t.at); t.fn();
    }
    now = Math.max(now, end);
  }
  return { Orb, picture, touch: () => on.get('pointerdown')?.(), stills, icon, env, canvases, contexts, fallback, host, warnings, run, keepLost };
}

test('a context lost while asleep (isContextLost true once, then a fresh context): the live canvas is back after wake', () => {
  const o = setup();
  o.run(100);
  assert.equal(o.Orb.webgl, true);
  o.Orb.sleep(true);
  // Lost while paused: the old context reads lost; the canvas has no context of its own any more, so it hands out a fresh one.
  o.contexts[0].lost = true; o.canvases[0].ctx = null;
  o.Orb.sleep(false);
  o.run(2000);
  assert.ok(o.contexts[0].lostReads >= 1, 'the loss was seen');
  assert.equal(o.Orb.webgl, true, 'renderer restarted');
  assert.equal(o.Orb.canvas.hidden, false, 'canvas visible again');
  assert.equal(o.fallback.hidden, true, 'picture hidden again');
  assert.equal(o.contexts.length, 2, 'drawn on a fresh context');
});

test('a canvas whose context stays lost is replaced by a fresh copy, also through the webglcontextlost event', () => {
  const o = setup();
  o.run(100);
  o.Orb.sleep(true);
  const old = o.canvases[0];
  old.ctx.lost = true;
  for (const f of old.listeners.webglcontextlost) f({ preventDefault() {}, target: old });
  assert.equal(o.Orb.webgl, false, 'picture while it is lost');
  assert.equal(o.fallback.hidden, false);
  o.Orb.sleep(false);
  assert.equal(o.Orb.webgl, true, 'back on the first wake');
  assert.notEqual(o.Orb.canvas, old, 'a fresh canvas');
  assert.equal(o.host.current, o.Orb.canvas, 'swapped into the page in place of the old one');
  assert.equal(o.Orb.canvas.id, 'orb');
  assert.equal(o.Orb.canvas.hidden, false);
  assert.ok(o.Orb.canvas.listeners.webglcontextlost?.length, 'the fresh canvas watches for its own loss');
  // 20 more pause/resume cycles with a forced loss: back every time
  for (let i = 0; i < 20; i++) {
    o.Orb.sleep(true);
    const c = o.Orb.canvas; c.ctx.lost = true;
    o.Orb.sleep(false); o.run(2000);
    assert.equal(o.Orb.webgl, true, `cycle ${i}`);
    assert.equal(o.Orb.canvas.hidden, false, `cycle ${i}`);
  }
});

test('lost while awake: retries on its own with back-off', () => {
  const o = setup();
  o.run(100);
  o.canvases[0].ctx.lost = true;
  o.run(100); // the next frame sees it
  assert.equal(o.Orb.webgl, false);
  o.run(400);
  assert.equal(o.Orb.webgl, true, 'back within the first retry, without any wake from the host');
});

test('no GPU for a while: keeps the picture after 3 tries, says why, and tries again on the next wake', () => {
  const o = setup();
  o.run(100);
  o.env.gpu = 'none';
  o.canvases[0].ctx.lost = true;
  o.run(60000);
  assert.equal(o.Orb.webgl, false);
  assert.equal(o.fallback.hidden, false, 'picture shown');
  assert.equal(o.Orb.canvas.hidden, true, 'no blank canvas over it');
  assert.equal(o.warnings.length, 1, 'one line, not a loop');
  assert.match(o.warnings[0], /still no WebGL after 3 tries, keeping the picture: no WebGL context/);
  const made = o.canvases.length;
  o.run(600000);
  assert.equal(o.canvases.length, made, 'stops trying until the next wake');
  o.env.gpu = 'ok';
  o.Orb.sleep(true); o.Orb.sleep(false);
  assert.equal(o.Orb.webgl, true, 'the next wake brings the live orb back');
});

test('asleep: no retries burn while the orb is off screen', () => {
  const o = setup();
  o.run(100);
  o.Orb.sleep(true);
  o.env.gpu = 'none';
  const c = o.canvases[0]; c.ctx.lost = true;
  for (const f of c.listeners.webglcontextlost) f({ preventDefault() {} });
  o.run(60000);
  assert.equal(o.warnings.length, 0, 'nothing tried while asleep');
  o.env.gpu = 'ok';
  o.Orb.sleep(false);
  assert.equal(o.Orb.webgl, true);
});

/* ---- a reload that shows its first picture (wizard-ux issue 3459) ---- */
const KEPT = { src: 'data:image/png;base64,KEPT', t: 42, look: 'nebula|0|1' };
const reload = (over = {}) => setup({ picture: { shown: false, orb: KEPT, kept: [], keepOrb(o) { this.kept.push(o); }, ...over } });

test('a reload shows the orb as it last rested, not the packaged still, and leaves WebGL alone while nothing happens', () => {
  const o = reload(); o.Orb.setRestingMotion(false); o.Orb.setMode('idle'); o.run(60000);
  assert.equal(o.contexts.length, 0); assert.equal(o.stills.length, 1);
  assert.equal(o.stills[0].src, KEPT.src); assert.match(o.stills[0].className, /\borb\b/, 'in the canvas\'s own place and size');
  assert.equal(o.fallback.hidden, true); assert.ok(!o.stills[0].gone);
});
for (const [what, act] of [['a touch', o => o.touch()], ['a press', o => o.Orb.press(true)], ['a level', o => o.Orb.setLevel(.4)], ['a mode that moves', o => o.Orb.setMode('listen')],
  ['another icon on the orb', o => { o.icon.full = false; o.Orb.setRestingMotion(false); }]])
  test(`the live orb takes over from the kept one at ${what}`, () => {
    const o = reload(); o.Orb.setRestingMotion(false); o.run(3000); assert.equal(o.contexts.length, 0);
    act(o); o.run(3000);
    assert.equal(o.contexts.length, 1); assert.equal(o.Orb.webgl, true); assert.equal(o.Orb.canvas.hidden, false); assert.equal(o.stills[0].gone, true);
  });
test('while the picture is still on screen an icon the shell has yet to draw starts nothing', () => {
  const o = reload({ shown: true }); o.icon.full = false; o.Orb.setRestingMotion(false); o.run(5000);
  assert.equal(o.contexts.length, 0);
});
test('no kept orb: the live one starts at once; each rest keeps its frame for the next reload, a moving orb never', () => {
  const o = reload({ orb: null }), P = o.picture;
  assert.equal(o.contexts.length, 1);
  o.Orb.setMode('listen'); o.Orb.setRestingMotion(false); o.run(500); assert.equal(P.kept.length, 0);
  o.Orb.setMode('idle'); o.run(5000);
  assert.equal(P.kept.length, 1); assert.equal(P.kept[0].look, 'nebula|0|1'); assert.ok(P.kept[0].t > 0);
});
