// The hat marks are drawn from small images. Every chat row, tile and bar icon paints the hat as a CSS mask at
// ~20-70 px; from the 1394x1876 designer PNG that is ~10 MB decoded per image, and WebKit (the Mac window, the iPhone
// app) drops and re-decodes it on repaints, so every chat row's hat blanked for a frame on each click. The masks use
// the display copies in web/brand/ui/ (tools/brand/ui_masks.py); the designer sources stay for icons and wallpapers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { styles } from './fixtures/w5-css.mjs';

const root = new URL('../', import.meta.url).pathname;
const read = p => fs.readFileSync(root + p, 'utf8');
const MAX = 512;
const pngSize = p => {
  const b = fs.readFileSync(root + p);
  assert.equal(b.toString('ascii', 12, 16), 'IHDR', `${p} is a PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
const fileOf = mask => {
  const m = /^url\(["']?\/wizard-os-home\/([^"')]+\.png)["']?\)$/.exec(String(mask || '').trim());
  assert.ok(m, `a same-origin PNG mask, got ${mask}`);
  return 'web/' + m[1];
};
const WizSigil = () => {
  const window = { WizCore: {} };
  vm.runInContext(read('web/core/sigils.js'), vm.createContext({ window, encodeURIComponent, String, Set, Array, JSON, Object }));
  return window.WizSigil;
};

test(`every hat the shell draws (main, private, Agents, cached Hermes) masks with an image at most ${MAX} px`, () => {
  const S = WizSigil(), css = [read('web/core/sigils.css')], doc = createDocument();
  const marks = [
    ['the main agent / Wizard hat (chat rows, dock, tiles)', S.chip('span', 'ag-sig', 'hat', '#7a5cff'), '--sg', {}],
    ['the private agent hat', S.chip('span', 'ag-sig', 'hat-private', '#3ddc97'), '--sg', {}],
    ['a cached Hermes app icon', '<span class="sgt"><i class="sgi sg-hermes"></i></span>', '--sg', {}],
    ['the Agents app, back hat', S.box('span', 'ic', { id: 'agents' }), '--hm', { pseudo: '::before' }],
    ['the Agents app, front hat', S.box('span', 'ic', { id: 'agents' }), '--hm', { pseudo: '::after' }],
  ];
  for (const [what, html, prop, opts] of marks) {
    doc.body.innerHTML = html;
    const i = doc.body.querySelector('.sgi');
    assert.ok(i, `${what}: the shell's markup has a .sgi`);
    const file = fileOf(styles(i, css, opts)[prop]);
    const [w, h] = pngSize(file);
    assert.ok(Math.max(w, h) <= MAX, `${what} masks with ${file} (${w}x${h}); use web/brand/ui/ (tools/brand/ui_masks.py)`);
    // Same proportions as the designer source, so the mask-size percentages tuned for it still fit.
    const [sw, sh] = pngSize(file.replace('/brand/ui/', '/brand/'));
    assert.ok(Math.abs(w / h - sw / sh) / (sw / sh) < 0.005, `${what}: ${w}x${h} keeps the source's ${sw}x${sh} shape`);
  }
});
