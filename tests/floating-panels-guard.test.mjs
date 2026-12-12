// Every floating panel that carries text is fully opaque, checked over EVERY stylesheet under web/
// (humanitylabs-org/wizard-ux#2840: the long-task "Done" toast shipped see-through because the old guard only
// rendered a hand-kept class list). Runs tools/check-floating-panels.cjs on the real web/ tree and on edited copies.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const guard = require(path.join(root, 'tools/check-floating-panels.cjs'));
const real = () => guard.webSheets(path.join(root, 'web'));
const edit = (sheets, file, fn) => sheets.map(([f, css]) => [f, f === file ? fn(css) : css]);
const failing = failures => failures.map(f => f.selector || f.id);

test('every stylesheet under web/ passes: no new see-through floating panel', () => {
  const sheets = real();
  assert.ok(sheets.length > 80, `reads every stylesheet (${sheets.length})`);
  assert.ok(sheets.some(([f]) => f === 'web/core/first-run-touches.css') && sheets.some(([f]) => f === 'web/core/phone-banner.css'));
  assert.deepEqual(guard.check(sheets), []);
});

test('putting the old Done toast fill back fails the check (ask 4)', () => {
  const sheets = edit(real(), 'web/core/first-run-touches.css', css => css.replace(/(\.wfr-cele \{[^}]*?background: )var\(--wz-panel,/, '$1var(--wz-surface-raised,'));
  assert.notDeepEqual(sheets, real(), 'the old fill was re-applied');
  const f = guard.check(sheets);
  assert.deepEqual(failing(f), ['.wfr-cele']);
  assert.match(f[0].reason, /--wz-surface-raised/);
});

test('the old phone banner fill and its blur fail too', () => {
  const sheets = edit(real(), 'web/core/phone-banner.css', css => css.replace('background: var(--wz-panel, var(--bg));', 'background: var(--wz-surface-raised, rgba(40, 30, 70, .92)); backdrop-filter: blur(12px);'));
  const f = guard.check(sheets);
  assert.deepEqual(failing(f).sort(), ['.pb-banner', '.pb-banner']);
  assert.deepEqual(f.map(x => x.reason).sort(), ['--wz-surface-raised', 'backdrop blur']);
});

test('a brand-new floating panel with any see-through fill fails without editing the guard', () => {
  const fills = ['transparent', 'none', 'linear-gradient(transparent, transparent)', 'rgba(10, 8, 20, .9)', 'color-mix(in srgb, var(--wz-text) 10%, transparent)', 'var(--wz-overlay)', 'var(--wz-surface)', 'var(--glass)', '#10203080', 'hsl(250 30% 10% / .8)'];
  for (const fill of fills) {
    const css = `.qa-new-toast { position: fixed; top: 8px; z-index: 50; background: ${fill}; }`;
    assert.deepEqual(failing(guard.check([...real(), ['web/core/qa-new.css', css]])), ['.qa-new-toast'], fill);
  }
  // Position and fill in separate rules, a fill borrowed through a custom property, an absolute pop-up with a z-index.
  const clear = '.qa-clear { position: fixed; z-index: 3; background: var(--qa-clear); } :root { --qa-clear: transparent; }';
  assert.deepEqual(failing(guard.check([...real(), ['web/core/qa-new.css', clear]])), ['.qa-clear'], 'transparent through a custom property');
  const split = '.qa-pop { position: fixed; } .qa-pop.on { background: var(--qa-fill); } :root { --qa-fill: rgba(0, 0, 0, .5); }';
  assert.deepEqual(failing(guard.check([...real(), ['web/core/qa-new.css', split]])), ['.qa-pop.on']);
  const abs = '.qa-menu { position: absolute; z-index: 9; background: color-mix(in srgb, black 80%, transparent); }';
  assert.deepEqual(failing(guard.check([...real(), ['web/core/qa-new.css', abs]])), ['.qa-menu']);
});

test('solid panels, in-flow cards and listed scrims pass', () => {
  const ok = ['.qa-a { position: fixed; z-index: 5; background: var(--wz-panel); }',
    '.qa-b { position: fixed; background: var(--wz-panel-raised, var(--wz-panel)); }',
    '.qa-c { background: rgba(0, 0, 0, .5); }', // not floating
    '.qa-d { position: absolute; background: rgba(0, 0, 0, .5); }', // no z-index: decoration inside its box
    '.qa-e { position: fixed; background: color-mix(in srgb, white 10%, black); }'].join('\n');
  assert.deepEqual(guard.check([...real(), ['web/core/qa-new.css', ok]]), []);
  assert.deepEqual(guard.check([...real(), ['web/core/qa-new.css', '.qa-f { position: fixed; background: rgba(0,0,0,.4); }']], { ...guard.ALLOW, '.qa-f': 'test scrim' }), []);
});

test('the frozen list of older findings only shrinks', () => {
  const [first] = guard.KNOWN;
  assert.ok(first, 'the list is not empty yet');
  const f = guard.check(real(), guard.ALLOW, [...guard.KNOWN, 'web/core/gone.css | .qa-fixed-long-ago | background']);
  assert.deepEqual(f.map(x => x.id), ['web/core/gone.css | .qa-fixed-long-ago | background']);
  assert.match(f[0].reason, /remove it from the list/);
});
