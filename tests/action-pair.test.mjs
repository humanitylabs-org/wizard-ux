// Issue 3012: in a pair of actions side by side, the second choice is quiet text beside the filled main action.
// Runs the real kit and shell stylesheets through the small cascade on the markup apps and the shell render.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade, parseCss } from './fixtures/mini-css.mjs';

const css = f => parseCss(readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'));
const look = (sheets, html, states) => {
  const doc = createDocument(); doc.body.innerHTML = html;
  const v = (el, k) => cascade(el, sheets, states ? { states } : undefined)[k]?.value ?? '';
  return id => { const el = doc.getElementById(id); return { bg: v(el, 'background'), border: v(el, 'border-color') || v(el, 'border'), color: v(el, 'color'), h: v(el, 'min-height') }; };
};

for (const [name, files, quietInk, fill] of [
  ['app kit (wizard-ui.css)', ['kit/wizard-ui.css'], 'var(--ink-2)', 'var(--fill)'],
  ['shell controls (controls.css)', ['kit/controls.css'], 'var(--wz-text-secondary)', 'var(--wz-surface)'],
]) {
  test(`issue 3012: ${name}: Discard beside Save is quiet, Save stays filled, a lone secondary stays boxed`, () => {
    const sheets = files.map(css);
    const html = '<div class="wz-actions"><button class="wz-button secondary" id="no">Discard</button><button class="wz-button" id="yes">Save</button></div>'
      + '<div class="wz-actions"><button class="wz-button quiet" id="qno">Not now</button><button class="wz-button destructive" id="del">Delete</button></div>'
      + '<div class="wz-actions"><button class="wz-button secondary" id="lone">Check for updates</button><button class="wz-button secondary" id="lone2">Restart</button></div>';
    const at = look(sheets, html);
    assert.deepEqual(at('no'), { bg: 'none', border: 'transparent', color: quietInk, h: '44px' });
    assert.deepEqual(at('qno'), { bg: 'none', border: 'transparent', color: quietInk, h: '44px' });
    assert.notEqual(at('yes').bg, 'none');
    assert.equal(at('lone').bg, fill, 'no filled main action beside it: still a boxed button');
    assert.match(at('lone').border, /^1px solid/);
    assert.equal(look(sheets, html, [':hover'])('no').bg, fill, 'hover/press shows a faint fill');
  });
}

test('issue 3012: the shell confirm sheet (Cancel + Archive anyway) draws Cancel quiet, the update sheet keeps its left alt', () => {
  const sheets = ['core/update-banner.css', 'kit/controls.css'].map(css);
  const at = look(sheets, '<div class="osu-sheet-act"><button class="wz-button quiet osu-alt" id="alt">Stop reminding me</button>'
    + '<button class="wz-button secondary" id="no">Cancel</button><button class="wz-button" id="yes">Archive anyway</button></div>');
  assert.equal(at('no').bg, 'none'); assert.equal(at('no').color, 'var(--wz-text-secondary, var(--ink-3))');
  assert.equal(at('alt').bg, 'none');
  assert.equal(at('yes').bg, 'var(--wz-accent)');
});
