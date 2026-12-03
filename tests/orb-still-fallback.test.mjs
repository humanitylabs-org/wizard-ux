// wizard-ux issue 2351: the floating orb showed the old glossy picture (robert-thread-orb.png) instead of the live orb.
// Every orb fallback is now a still of the live orb's own resting frame (tools/render-orb-still.cjs), and no shipped
// orb path may point at the old picture again (test fixtures may still read it as a sample PNG).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const repo = fileURLToPath(new URL('..', import.meta.url));

// The real orb.js with no WebGL at all: it shows its fallback picture, and that picture is the still.
function orbWithoutGpu(orbFile, pageUrl, imgSrc) {
  const host = { style: { setProperty() {} }, dataset: {}, querySelector: () => null };
  const canvas = { id: 'orb', hidden: false, clientWidth: 64, clientHeight: 64, parentElement: host, parentNode: host,
    addEventListener() {}, getContext: () => null, closest: () => null };
  const fallback = { hidden: true, getAttribute: () => imgSrc, src: new URL(imgSrc, pageUrl).href };
  const document = { hidden: false, documentElement: { dataset: { skin: 'nebula' } }, baseURI: pageUrl, addEventListener() {},
    getElementById: id => id === 'orb' ? canvas : fallback };
  const window = { addEventListener() {}, devicePixelRatio: 1 };
  vm.runInNewContext(readFileSync(path.join(repo, orbFile), 'utf8'), { window, document, URL, Float32Array, Math, JSON,
    performance: { now: () => 0 }, requestAnimationFrame: () => 1, cancelAnimationFrame() {}, setTimeout: () => 1,
    clearTimeout() {}, getComputedStyle: () => ({}), console: { warn() {}, log() {} } });
  return { Orb: window.Orb, canvas, fallback };
}

for (const [orbFile, page, img] of [
  ['web/orb.js', 'web/index.html', 'orb-still.png'],
  ['web/orb.js', 'web/assist/everywhere.html', '../orb-still.png'],
  ['android/app/src/main/assets/assist/orb.js', 'android/app/src/main/assets/assist/everywhere.html', 'orb-still.png'],
  ['android/app/src/main/assets/assist/orb.js', 'android/app/src/main/assets/assist/surface.html', 'orb-still.png'],
]) {
  test(`${page}: with no WebGL the orb at rest is the still of the live orb, from a file that exists`, () => {
    const o = orbWithoutGpu(orbFile, 'file://' + path.join(repo, page), img);
    assert.equal(o.Orb.webgl, false);
    assert.equal(o.canvas.hidden, true);
    assert.equal(o.fallback.hidden, false, 'the fallback picture shows');
    for (const mode of ['idle', 'type']) {
      o.Orb.setMode(mode);
      const file = fileURLToPath(o.fallback.src);
      assert.equal(path.basename(file), 'orb-still.png', mode);
      assert.ok(existsSync(file), `${mode}: ${file} exists`);
    }
  });
}

test('no shipped orb path (web/, Android assets, Java, resources, iOS) references robert-thread-orb.png', () => {
  const roots = ['web', 'android/app/src/main', 'ios'];
  const hits = [];
  const walk = d => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'build') walk(p); continue; }
      if (!/\.(html|js|mjs|css|json|java|kt|xml|swift|webmanifest)$/.test(e.name)) continue;
      if (readFileSync(p, 'utf8').includes('robert-thread-orb.png')) hits.push(path.relative(repo, p));
    }
  };
  for (const r of roots) walk(path.join(repo, r));
  assert.deepEqual(hits, [], 'these shipped files still show the old picture');
  assert.equal(existsSync(path.join(repo, 'android/app/src/main/assets/assist/robert-thread-orb.png')), false,
    'the old picture is not packed into the phone app');
});
