import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
// wizard-ux#2523: the app opaque pop-ups check (tools/app-opaque-check.cjs). Its browser half runs in CI
// (tests/qa-app-opaque-check.cjs); this covers how it finds pages, pop-ups and controls, which needs no browser.
const check = require('../tools/app-opaque-check.cjs');
const rule = (selector, style) => ({ selector, style });

test('selectors become plain element chains; the ones that cannot be built are left out', () => {
  assert.deepEqual(check.parseSelector('dialog.wz-sheet[open]'), [{ tag: 'dialog', id: '', classes: ['wz-sheet'], attrs: [['open', '']] }]);
  assert.deepEqual(check.parseSelector('#app .wz-sheet > .actions:last-child').map(c => c.classes.concat(c.id || [])), [['app'], ['wz-sheet'], ['actions']]);
  assert.deepEqual(check.parseSelector('.menu:not(.closed):hover')[0].classes, ['menu'], 'states and :not() are dropped');
  for (const sel of ['.wz-sheet::backdrop', 'html[data-color-scheme=light] .sheet', ':root', '.a + .sheet', '.sheet:has(img)', '.list > li:nth-child(2)'])
    assert.equal(check.parseSelector(sel), null, sel);
});

test('pop-ups are found by name, role and sticky/fixed paint; scrims, controls and run-time colours are not', () => {
  const found = check.candidates([
    rule('.pick-sheet', 'background: var(--wz-panel, var(--wz-surface));'),
    rule('[role="menu"]', 'background-color: red;'),
    rule('.topbar', 'position: sticky; top: 0px; background: var(--wz-overlay);'),
    rule('.list', 'background: red;'),                                   // in flow: not a pop-up
    rule('.toolbar', 'position: sticky; top: 0px;'),                     // sticky but paints nothing
    rule('.sheet-scrim', 'position: fixed; background: rgba(0, 0, 0, 0.5);'),
    rule('.wb-sheet', 'position: fixed; inset: 0px; background: rgba(0, 0, 0, 0.6);'),   // full-window layer
    rule('.wb-sheet', 'align-items: center;'),                           // ...in a later rule that paints nothing
    rule('.row-menu', 'background: none;'),                              // a button in the markup
    rule('.tg-toast.ok', 'background: var(--tg-primary);'),              // colour set by the app's script
    rule('#app .day', 'background: var(--panel);'), rule('.day', 'position: sticky; background: var(--panel);'), rule(':root', '--panel: #000;'),
    rule('.undo-bar', 'position: fixed; bottom: 0px;'), rule('.undo-bar', 'background: var(--wz-overlay);'),   // split over two rules
  ], new Set(['row-menu']));
  assert.deepEqual(found.map(c => c.selector).sort(), ['#app .day', '.day', '.pick-sheet', '.topbar', '.undo-bar', '[role="menu"]']);
  assert.equal(found.find(c => c.selector === '#app .day').declared, true, 'the context variant of a sticky element is checked too');
  assert.match(check.markup(found.find(c => c.selector === '#app .day').chain, 0), /^<div id="app" data-wz-probe-wrap><section class="day" data-wz-probe="0">/);
});

test('app pages are the .html files that link a stylesheet the repo holds, outside tests and docs', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wz-opaque-2523-'));
  for (const d of ['web', 'tests', 'static']) mkdirSync(path.join(dir, d));
  writeFileSync(path.join(dir, 'web/index.html'), '<link rel="stylesheet" href="wizard-ui.css"><link href="/wizard-os-home/kit/wizard-tokens.css" rel=stylesheet><link rel="stylesheet" href="https://cdn.test/x.css"><button class="more-menu">⋯</button>');
  writeFileSync(path.join(dir, 'web/wizard-ui.css'), '');
  writeFileSync(path.join(dir, 'static/app.css'), '');
  writeFileSync(path.join(dir, 'web/inner.html'), '<link rel="stylesheet" href="/static/app.css">');
  writeFileSync(path.join(dir, 'tests/page.html'), '<link rel="stylesheet" href="../web/wizard-ui.css">');
  writeFileSync(path.join(dir, 'web/empty.html'), '<p>no styles</p>');
  mkdirSync(path.join(dir, 'pages'));
  for (let i = 0; i < 25; i++) writeFileSync(path.join(dir, `pages/p${String(i).padStart(2, '0')}.html`), '<link rel="stylesheet" href="/static/app.css">');
  assert.equal(check.appPages(dir).filter(p => p.file.startsWith('pages/')).length, 25, 'every page is checked, not the first 20');
  for (let i = 0; i < 25; i++) writeFileSync(path.join(dir, `pages/p${String(i).padStart(2, '0')}.html`), '');
  assert.deepEqual(check.appPages(dir), [
    { file: 'web/index.html', sheets: [{ url: '/app/web/wizard-ui.css', local: true }, { url: '/wizard-os-home/kit/wizard-tokens.css', local: false }] },
    { file: 'web/inner.html', sheets: [{ url: '/app/static/app.css', local: true }] },
  ].sort((a, b) => a.file.localeCompare(b.file)));
  assert.ok(check.controlClasses(dir).has('more-menu'));
});
