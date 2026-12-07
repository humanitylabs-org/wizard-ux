// The Apps column's Installing row (wizard-ux#2353): while an app installs, its icon slot shows the shell's round ring
// (core/chats.css .ch-spin's look: a faint track and one accent arc), centred in place of the tile. The turning rounded
// square it used to draw over the dimmed tile read as a tilted, broken icon. Runs the real AI apps desktop view
// (tests/fixtures/ai-apps-world.mjs) with installs in WizCore.installs, so the rows are the ones desktop-tabs.js draws, and
// asks the real desktop.css through the small cascade. Browser proof (measured round, 18 px, centred):
// tests/qa-install-in-sidebar.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { El, deskWorld, layout, root } from './fixtures/ai-apps-world.mjs';
import { cascade, parseCss } from './fixtures/mini-css.mjs';

const SHEETS = [parseCss(readFileSync(new URL('web/layouts/ai-apps/desktop.css', root), 'utf8'))];

async function column(rows) {
  const { w } = deskWorld();
  const had = globalThis.WizCore?.installs;
  globalThis.WizCore ||= {};
  globalThis.WizCore.installs = { list: () => rows, dismiss() {} };
  const stage = new El('div'); stage.id = 'stage'; w.html.children[0].append(stage);
  w.html.setAttribute('data-shell', 'desktop'); w.html.setAttribute('data-layout', 'ai-apps');
  try { (await layout()).default(w.api); } finally { if (had) globalThis.WizCore.installs = had; }
  const style = (n, opts) => { const c = cascade(n, SHEETS, opts); return p => c[p]?.value ?? ''; };
  return { w, style, row: id => w.q(`.aad-vtinst[data-app="${id}"]`) };
}
const rows = [
  { id: 'wizardos-tracker', name: 'WizardOS Tracker', state: 'installing' },
  { id: 'messenger', name: 'Messenger', state: 'ready' },
  { id: 'qa-failed-app', name: 'QA failed app', state: 'failed', error: 'no space' },
];

test('installing: the slot shows a round 18 px ring, centred, in place of the tile', async () => {
  const c = await column(rows), r = c.row('wizardos-tracker');
  assert.ok(r, 'the column draws the install row');
  assert.match(r.className, /\bis-installing\b/);
  const spin = r.querySelector('.aad-vtspin'), slot = r.querySelector('.aad-vti'), tile = r.querySelector('.aad-tile');
  assert.ok(spin && slot && tile, 'tile and ring in the icon slot');
  assert.equal(spin.parentNode, slot);
  const s = c.style(spin);
  assert.equal(s('border-radius'), '50%', 'round, not a rounded square');
  assert.equal(s('width'), '18px'); assert.equal(s('height'), '18px');
  assert.equal(s('position'), 'absolute'); assert.equal(s('inset'), '0', 'inside the slot, not 3 px past the tile'); assert.equal(s('margin'), 'auto', 'centred');
  assert.match(s('border'), /^2px solid color-mix\(in srgb, var\(--wz-accent[^)]*\)\) 22%, transparent\)$/, 'a faint accent track');
  assert.match(s('border-top-color'), /^var\(--wz-accent/, 'one accent arc');
  assert.match(s('animation'), /^aad-vtspin \d+ms linear infinite$/);
  const sl = c.style(slot);
  assert.equal(sl('position'), 'relative'); assert.equal(sl('width'), '24px'); assert.equal(sl('height'), '24px');
  const t = c.style(tile);
  assert.equal(t('visibility'), 'hidden', 'the ring stands in for the tile');
  assert.equal(t('opacity'), '', 'no dimmed tile under the ring');
});

test('installed or failed: no ring, and the tile is back', async () => {
  const c = await column(rows);
  for (const id of ['messenger', 'qa-failed-app']) {
    const r = c.row(id); assert.ok(r, id);
    assert.equal(r.querySelector('.aad-vtspin'), null, id + ': no ring');
    assert.notEqual(c.style(r.querySelector('.aad-tile'))('visibility'), 'hidden', id + ': its tile shows');
  }
});

test('Reduce Motion slows the ring, never stops it', async () => {
  const c = await column(rows), spin = c.row('wizardos-tracker').querySelector('.aad-vtspin');
  const slow = c.style(spin, { media: m => /prefers-reduced-motion: reduce/.test(m) });
  assert.match(slow('animation-duration'), /^\d+ms$/);
  assert.ok(parseInt(slow('animation-duration'), 10) > parseInt(c.style(spin)('animation').split(' ')[1], 10), 'slower');
  assert.match(slow('animation'), /^aad-vtspin /, 'still turning');
});

test('collapsed to its icon strip, the row shows the ring only, not the start of its words; slid out, the words show', async () => {
  const c = await column(rows);
  c.w.html.setAttribute('data-aad-dock-edge', 'start'); c.w.html.setAttribute('data-aad-tabs', 'open');
  const r = c.row('wizardos-tracker'), name = r.querySelector('.aad-vtn'), word = r.querySelector('.aad-vtst');
  assert.equal(word.textContent, 'Installing…');
  // (the words read --aad-vt-out, which the column sets to 1 while slid out: wizard-os issue 1415)
  const seen = (n, opts) => c.style(n, opts)('opacity').replace('var(--aad-vt-out, 0)', c.style(r.closest('.aad-vt'), opts)('--aad-vt-out') || '0');
  assert.equal(seen(name), '0'); assert.equal(seen(word), '0', 'no cut-off "In" beside the ring');
  assert.notEqual(c.style(r.querySelector('.aad-vtspin'))('opacity'), '0', 'the ring shows');
  assert.ok(r.closest('.aad-vt'), 'in the Apps column');
  assert.equal(seen(word, { states: [':hover'] }), '1', 'hovered (slid out): the words show');
});
