// Softer secondary reply-button labels (wizard-ux issue 3240): the real action-cards.css cascaded over tap-to-answer
// rows (the classes core/action-cards.js draws: pri = the agent's recommendation, on = picked, dim = the others once
// picked), with two made-up palettes plus Nebula's own tokens, var() resolved the way a browser does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { valueOf } from './fixtures/r7A-css.mjs';

const css = readFileSync(new URL('../web/core/action-cards.css', import.meta.url), 'utf8');
const PAL = { light: { text: '#201a10', secondary: '#5c4a30', muted: '#8a7a60' }, dark: { text: '#eeeeee', secondary: '#bbbbbb', muted: '#777777' } };
const NEBULA = '#f3efff|#b9b0d8|#7d74a3|#ff5ccf';
const tokens = (sel, [text, secondary, muted, pink = '#ff00ff']) =>
  `${sel} { --wz-text: ${text}; --wz-text-secondary: ${secondary}; --wz-text-muted: ${muted}; --pink: ${pink}; --wz-accent: #b99bff; --wz-on-accent: #05030c; }`;
const btn = (id, cls = '') => `<button type="button" class="ch-rb-btn${cls}" data-rb="${id}">${id}</button>`;

function page(skin, rows) {
  const doc = createDocument();
  doc.documentElement.setAttribute('data-skin', skin);
  doc.body.innerHTML = `<div class="msg a">${rows.map((r, i) => `<div class="ch-rb" id="r${i}">${r}</div>`).join('')}</div>`;
  const sheets = [css, skin === 'nebula' ? tokens('html', NEBULA.split('|')) : tokens('html', Object.values(PAL[skin]))];
  return q => valueOf(doc.querySelector(q), sheets, 'color').replace(/\s+/g, ' ').trim();
}

for (const skin of Object.keys(PAL)) test(`${skin}: the alternative to a recommendation gets the skin's secondary text colour`, () => {
  const P = PAL[skin];
  const color = page(skin, [btn('later') + btn('go', ' pri'), btn('violet') + btn('teal'), btn('later', ' on') + btn('go', ' dim pri')]);
  assert.equal(color('#r0 [data-rb="later"]'), P.secondary, 'unpicked alternative next to a recommendation: softer');
  assert.equal(color('#r0 [data-rb="go"]'), '#05030c', 'the recommendation keeps its on-accent label');
  assert.equal(color('#r1 [data-rb="violet"]'), P.text, 'equal choices keep the text colour');
  assert.equal(color('#r1 [data-rb="teal"]'), P.text);
  assert.equal(color('#r2 [data-rb="later"]'), '#05030c', 'a picked alternative is filled like before');
  assert.equal(color('#r2 [data-rb="go"]'), P.text, 'once picked, the dimmed recommendation is a plain outline again');
});

test('nebula: the alternative is the approved lavender, mixed from Nebula tokens', () => {
  const color = page('nebula', [btn('later') + btn('go', ' pri')]);
  assert.equal(color('#r0 [data-rb="later"]'), 'color-mix(in srgb, color-mix(in srgb, #b9b0d8 81%, #7d74a3) 90%, #ff5ccf)');
  // That mix, channel by channel, is exactly B69DCE = rgb(182, 157, 206).
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const [s, m, p] = ['#b9b0d8', '#7d74a3', '#ff5ccf'].map(hex);
  assert.deepEqual(s.map((v, i) => Math.round((v * 0.81 + m[i] * 0.19) * 0.9 + p[i] * 0.1)), [182, 157, 206]);
});
