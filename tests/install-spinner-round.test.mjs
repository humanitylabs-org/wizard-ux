import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// The Apps column's Installing row (wizard-ux#2353): while an app installs, its icon slot shows the shell's round ring
// (core/chats.css .ch-spin's look: a faint track and one accent arc), centred in place of the tile. The turning rounded
// square it used to draw over the dimmed tile read as a tilted, broken icon.
const css = readFileSync(new URL('../web/layouts/ai-apps/desktop.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const P = 'html[data-shell="desktop"][data-layout="ai-apps"]';
const rule = sel => {
  const out = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].trim() === sel) out.push(m[2]);
  return out.join(';');
};
const decl = (body, prop) => { const m = body.match(new RegExp('(?:^|;|\\s)' + prop + '\\s*:\\s*([^;]+)')); return m ? m[1].trim() : null; };

test('the installing spinner is a round ring centred in the 24 px icon slot', () => {
  const spin = rule(`${P} .aad-vtspin`);
  assert.ok(spin, 'the .aad-vtspin rule exists');
  assert.equal(decl(spin, 'border-radius'), '50%', 'round, not a rounded square');
  assert.equal(decl(spin, 'width'), '18px');
  assert.equal(decl(spin, 'height'), '18px');
  assert.equal(decl(spin, 'inset'), '0', 'inside the slot, not 3 px past the tile');
  assert.equal(decl(spin, 'margin'), 'auto', 'centred in the slot');
  assert.match(decl(spin, 'border') || '', /^2px solid color-mix\(in srgb, var\(--wz-accent[^)]*\)\) 22%, transparent\)$/, 'a faint accent track');
  assert.match(decl(spin, 'border-top-color') || '', /^var\(--wz-accent/, 'one accent arc');
  assert.match(decl(spin, 'animation') || '', /^aad-vtspin \d+ms linear infinite$/);
  const slot = rule(`${P} .aad-vti`);
  assert.equal(decl(slot, 'position'), 'relative', 'the slot places the ring');
  assert.equal(decl(slot, 'width'), '24px');
});

test('the tile gives way to the ring while installing, and only then', () => {
  assert.equal(decl(rule(`${P} .aad-vtinst.is-installing .aad-tile`), 'visibility'), 'hidden');
  assert.equal(decl(rule(`${P} .aad-vtinst.is-installing .aad-tile`), 'opacity'), null, 'no dimmed tile under the ring');
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*visibility:\s*hidden[^{}]*\}/g)) {
    if (/\.aad-vtinst/.test(m[1])) assert.match(m[1], /\.is-installing/, 'a ready or failed row keeps its tile: ' + m[1].trim());
  }
});

test('one ring: no second keyframes, and Reduce Motion still slows it', () => {
  assert.equal([...css.matchAll(/@keyframes\s+aad-vtspin\b/g)].length, 1);
  assert.deepEqual([...css.matchAll(/@keyframes\s+(aad-vt[\w-]*)/g)].map(m => m[1]), ['aad-vtspin'], 'no third copy of the ring');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ html\[data-shell="desktop"\]\[data-layout="ai-apps"\] \.aad-vtspin \{ animation-duration: \d+ms; \} \}/);
});

test('collapsed to its icon strip, the row shows the ring only, not the start of its words', () => {
  const m = css.match(/\[data-aad-tabs="open"\]:not\(:has\(\.aad-appmenu\)\) \.aad-vt:not\(:hover\)[^{]*:is\(([^{]*)\)\s*\{\s*opacity:\s*0;/);
  assert.ok(m, 'the collapsed strip hides rows\' words');
  assert.match(m[1], /\.aad-vtn\b/); assert.match(m[1], /\.aad-vtst\b/, 'the install row\'s Installing… too');
});
