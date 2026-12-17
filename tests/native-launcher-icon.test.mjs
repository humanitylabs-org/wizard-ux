import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const res = 'android/app/src/main/res/';
const read = name => readFileSync(join(root, name));
const provenance = JSON.parse(read('docs/brand-provenance.json'));

// static-rule: the shipped hat, PWA and launcher bytes must agree with the recorded brand provenance (asset hashes)
test('Void native launcher preserves the supplied hat and PWA bytes', () => {
  for (const [name, hash] of Object.entries(provenance.web)) {
    assert.equal(createHash('sha256').update(read(name)).digest('hex'), hash, name);
  }
  assert.equal(provenance.androidLauncher.sourceSha256, provenance.web[provenance.androidLauncher.source]);
  for (const [name, hash] of Object.entries(provenance.androidLauncher.resources)) {
    assert.equal(createHash('sha256').update(read(name)).digest('hex'), hash, name);
  }
});

// static-rule: an inventory of the launcher PNGs: every density and layer exists at its exact pixel size
test('Void launcher includes all five native density fallbacks and adaptive layers', () => {
  for (const [density, scale] of [['mdpi',1],['hdpi',1.5],['xhdpi',2],['xxhdpi',3],['xxxhdpi',4]]) {
    for (const [name, dp] of [['ic_launcher',48],['ic_launcher_round',48],['ic_launcher_foreground',108],['ic_launcher_background',108],['ic_launcher_monochrome',108]]) {
      const png = read(`${res}mipmap-${density}/${name}.png`);
      assert.equal(png.subarray(1,4).toString(), 'PNG');
      assert.equal(png.readUInt32BE(16), dp * scale);
      assert.equal(png.readUInt32BE(20), dp * scale);
    }
  }
});

// Resolve the launcher the way Android does: the manifest's @mipmap names -> the adaptive XML (anydpi, v33) -> its
// layers -> a PNG in every density.
const xml = text => { const d = createDocument(); d.body.innerHTML = text.replace(/<\?xml[^>]*\?>/, ''); return d.body; };
const mipmap = ref => { const m = /^@mipmap\/([\w]+)$/.exec(ref || ''); assert.ok(m, `a mipmap reference: ${ref}`); return m[1]; };
test('Void adaptive normal, round and Android 13 themed resources resolve from the manifest', () => {
  const app = xml(read('android/app/src/main/AndroidManifest.xml').toString()).querySelector('application');
  const icons = ['android:icon', 'android:roundIcon'].map(k => mipmap(app.getAttribute(k.toLowerCase()))); // an HTML parse: names lowercased
  assert.deepEqual(icons, ['ic_launcher', 'ic_launcher_round']);
  for (const name of icons) {
    for (const dir of ['mipmap-anydpi', 'mipmap-anydpi-v33']) {
      const icon = xml(read(`${res}${dir}/${name}.xml`).toString()).querySelector('adaptive-icon');
      assert.ok(icon, `${dir}/${name}: an adaptive icon`);
      const layers = Object.fromEntries(['background', 'foreground', 'monochrome'].map(k => [k, icon.querySelector(k)?.getAttribute('android:drawable') || null]));
      assert.equal(mipmap(layers.background), 'ic_launcher_background'); assert.equal(mipmap(layers.foreground), 'ic_launcher_foreground');
      if (dir.endsWith('v33')) assert.equal(mipmap(layers.monochrome), 'ic_launcher_monochrome', 'Android 13 themed icon');
      for (const ref of Object.values(layers).filter(Boolean)) for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'])
        assert.ok(existsSync(join(root, `${res}mipmap-${density}/${mipmap(ref)}.png`)), `${ref} in ${density}`);
    }
  }
});

// Decode an 8-bit RGBA, non-interlaced PNG (what the renderer writes and the supplied hat is) and return the bounding
// box of its ink (alpha >= 128).
const inkBox = buf => {
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assert.equal(buf[24], 8, 'bit depth'); assert.equal(buf[25], 6, 'RGBA'); assert.equal(buf[28], 0, 'not interlaced');
  const idat = []; for (let o = 8; o < buf.length;) { const n = buf.readUInt32BE(o), t = buf.toString('latin1', o + 4, o + 8); if (t === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = inflateSync(Buffer.concat(idat)), row = w * 4, px = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], src = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)), cur = px.subarray(y * row, (y + 1) * row), up = y ? px.subarray((y - 1) * row, y * row) : Buffer.alloc(row);
    for (let i = 0; i < row; i++) {
      const a = i >= 4 ? cur[i - 4] : 0, b = up[i], c = i >= 4 ? up[i - 4] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      cur[i] = (src[i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { w, h, x0, y0, x1: x1 + 1, y1: y1 + 1 };
};

// ux#3066: home-screen icons draw the approved hat, 12% wider than the supplied raster at the same height (as the
// in-app hat in web/core/sigils.css), centred and inside Android's 66dp safe circle. The source file is never widened.
test('launcher hat is the approved 12% wider silhouette, centred inside the safe zone', () => {
  const src = inkBox(read('web/brand/wizard-mark-white.png'));
  const srcRatio = (src.x1 - src.x0) / (src.y1 - src.y0);
  assert.ok(srcRatio < 0.72, `source hat keeps its supplied proportions (${srcRatio.toFixed(3)})`);
  const hat = inkBox(read(`${res}mipmap-xxxhdpi/ic_launcher_monochrome.png`)), S = hat.w, dp = S / 108;
  const ratio = (hat.x1 - hat.x0) / (hat.y1 - hat.y0);
  assert.ok(Math.abs(ratio / srcRatio - 1.12) < 0.02, `hat ${ratio.toFixed(3)} is 12% wider than source ${srcRatio.toFixed(3)}`);
  assert.ok(Math.abs((hat.y1 - hat.y0) / dp - 40.32) < 1, `hat keeps its 40.32dp height (${((hat.y1 - hat.y0) / dp).toFixed(2)}dp)`);
  assert.ok(Math.abs((hat.x0 + hat.x1) / 2 - S / 2) <= 1, 'hat centred horizontally');
  for (const [x, y] of [[hat.x0, hat.y0], [hat.x1, hat.y0], [hat.x0, hat.y1], [hat.x1, hat.y1]])
    assert.ok(Math.hypot(x - S / 2, y - S / 2) < 33 * dp, `ink corner ${x},${y} inside the 66dp safe circle`);
});
