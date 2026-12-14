// wizard-ux issue 2938 (switch wizard/desktop-fixed-orb): a calm orb (opts.calm / setCalm) rests without the white
// top-left shine (gloss: spec + arc), the white core (c0) and the sparkles, keeps its swirl, and shows the full orb
// again while a take runs. Runs the real web/orb.js renderer loop on a recording fake WebGL context.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../web/orb.js', import.meta.url), 'utf8');

function setup() {
  let now = 0, rafFn = null, timers = [], tid = 0;
  const host = { style: { setProperty() {} }, dataset: {}, querySelector: () => null };
  const makeCanvas = (id, last) => ({ id, clientWidth: 64, clientHeight: 64, width: 64, height: 64, parentElement: host, parentNode: host,
    addEventListener() {}, closest: () => null,
    getContext() {
      const gl = { isContextLost: () => false, getShaderParameter: () => true, getProgramParameter: () => true, getUniformLocation: (_, k) => k,
        uniform1f: (k, v) => { last[k] = v; } };
      return new Proxy(gl, { get: (o, k) => k in o ? o[k] : () => ({}) });
    } });
  const mainLast = {}, deskLast = {};
  const main = makeCanvas('orb', mainLast), desk = makeCanvas('', deskLast);
  const fallback = { hidden: true, getAttribute: () => 'orb-still.png', src: 'orb-still.png' };
  const document = { hidden: false, documentElement: { dataset: { skin: 'nebula', shell: 'desktop' } }, baseURI: 'file:///x/', addEventListener() {},
    getElementById: id => id === 'orb' ? main : fallback };
  const window = { addEventListener() {}, devicePixelRatio: 1 };
  vm.runInNewContext(source, { window, document, URL, Float32Array, Math, JSON,
    performance: { now: () => now },
    requestAnimationFrame: fn => { rafFn = fn; return 1; }, cancelAnimationFrame() { rafFn = null; },
    setTimeout: (fn, ms) => { timers.push({ id: ++tid, at: now + ms, fn }); return tid; },
    clearTimeout: id => { timers = timers.filter(t => t.id !== id); },
    getComputedStyle: () => ({}), console: { warn() {}, log() {} } });
  function run(ms) {
    const end = now + ms;
    for (let guard = 0; guard < 20000; guard++) {
      if (rafFn) { now += 16; const f = rafFn; rafFn = null; f(now); if (now > end) break; continue; }
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift(); now = Math.max(now, t.at); t.fn();
    }
    now = Math.max(now, end);
  }
  return { Orb: window.Orb, desk, fallback, deskLast, run };
}

test('a calm orb rests without shine, core or sparkles and is whole again while a take runs', () => {
  const { Orb, desk, fallback, deskLast, run } = setup();
  const o = Orb.create(desk, fallback, { R: .64, calm: true });
  o.setMode('idle'); run(4000);
  assert.ok(deskLast.gloss < .01, `no white shine at rest (gloss ${deskLast.gloss})`);
  assert.ok(deskLast.core < .01, `no white core at rest (core ${deskLast.core})`);
  assert.equal(deskLast.sparkle, 0, 'no sparkles at rest');
  assert.ok(deskLast.energy > .1, 'the swirl keeps moving');
  o.setMode('listen'); run(4000);
  assert.ok(deskLast.gloss > .9 && deskLast.core > .5 && deskLast.sparkle === 1, 'a take shows the whole orb');
  o.setMode('idle'); run(4000);
  assert.ok(deskLast.gloss < .01 && deskLast.sparkle === 0, 'calm again at rest');
});

test('without calm (the switch off) the orb rests exactly as before; setCalm switches it live', () => {
  const { Orb, desk, fallback, deskLast, run } = setup();
  const o = Orb.create(desk, fallback, { R: .64 });
  o.setMode('idle'); run(4000);
  assert.ok(deskLast.gloss > .99 && deskLast.core > .5 && deskLast.sparkle === 1, 'the stock resting orb');
  o.setCalm(true); run(4000);
  assert.ok(deskLast.gloss < .01 && deskLast.core < .01 && deskLast.sparkle === 0, 'calm once turned on');
  o.setCalm(false); run(4000);
  assert.ok(deskLast.gloss > .99 && deskLast.sparkle === 1, 'stock again once turned off');
});
