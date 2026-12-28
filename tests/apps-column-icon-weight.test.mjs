// wizard-ux issue 3298: in the desktop's Apps column the seven small app marks are drawn as large as the approved mockup
// (their longest painted side, in 48ths of the tile), Calendar wears the approved crescent page and Morning Report's mug
// moves 3/48 of the tile right. Runs the real layouts/ai-apps/desktop.css and core/sigils.css through mini-css; the
// painted size is worked out from each mask's own path. The browser check that measures the painted ink, collapsed and
// expanded, dark and light, at 1x and 2x, is tests/qa-apps-column-icon-weight.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const css = readFileSync(new URL('../web/layouts/ai-apps/desktop.css', import.meta.url), 'utf8');
function mark(app, glyph, { shell = 'desktop', row = 'aad-vtab', column = 'aad-vt', tile = 'aad-tile is-vt' } = {}) {
  const doc = createDocument(), html = doc.documentElement;
  html.setAttribute('data-shell', shell); html.setAttribute('data-layout', 'ai-apps'); html.setAttribute('data-skin', 'nebula');
  doc.body.innerHTML = `<div class="${column}"><div class="aad-vtl"><div class="${row}" data-app="${app}"><span class="aad-vti"><span class="${tile}"><i class="sgi sg-${glyph}"></i></span></span></div></div></div>`;
  return cascade(doc.querySelector('.sgi'), css);
}
const fit = m => m['--vt-fit']?.value || '', shift = m => m.translate?.value || '', shape = m => m['--sg']?.value || '';
// each glyph's longest side on its 512 grid (tools/sigils), the tile's 68% glyph box
const SIDE = { mail: 372, apps: 324.5, tasks: 286, spark: 318, coffee: 379, console: 344, globe: 318 };
const span = (glyph, pct) => parseFloat(pct) / 100 * .68 * 48 * SIDE[glyph] / 512;

test('each mark is drawn at its approved share of the tile, under every id the app installs as', () => {
  for (const [ids, glyph, want] of [[['mail', 'wizard-mail'], 'mail', 30], [['importer', 'wizard-importer'], 'apps', 28], [['tasks'], 'tasks', 26], [['tasks'], 'spark', 26],
    [['morning-report', 'morning'], 'coffee', 30], [['console', 'vps-terminal'], 'console', 28], [['browser'], 'globe', 30]]) for (const id of ids) {
    const m = mark(id, glyph);
    assert.ok(Math.abs(span(glyph, fit(m)) - want) < .1, `${id}: ${span(glyph, fit(m))}/48, wanted ${want}`);
    assert.equal(fit(mark(id, glyph, { row: 'aad-vtinst' })), fit(m), id + ': the same while it installs');
  }
});

test('Calendar wears the crescent page here, drawn on the whole tile', () => {
  for (const id of ['calendar', 'wizard-calendar']) {
    const m = mark(id, 'calendar');
    assert.ok(Math.abs(parseFloat(fit(m)) * .68 - 100) < .1, 'its 48-unit frame is the tile');
    const svg = decodeURIComponent(shape(m));
    assert.ok(/viewBox='0 0 48 48'/.test(svg) && (svg.match(/M/g) || []).length === 4, 'page, crescent and two tabs, no divider: ' + svg);
  }
});

test('only Morning Report\'s mug moves, right and never down', () => {
  for (const id of ['morning-report', 'morning']) {
    const [x, y] = shift(mark(id, 'coffee')).split(' ');
    assert.ok(Math.abs(parseFloat(x) / 100 * .68 * 48 - 3) < .05, x); assert.equal(y, '0');
  }
  for (const [id, g] of [['wizard-mail', 'mail'], ['wizard-calendar', 'calendar'], ['browser', 'globe']]) assert.equal(shift(mark(id, g)), '', id);
});

test('other apps, other places and the phone keep their marks', () => {
  const none = (m, why) => assert.deepEqual([fit(m), shift(m), shape(m)], ['', '', ''], why);
  for (const [id, g] of [['wizard', 'chats'], ['messenger', 'chats'], ['notes', 'notes'], ['wizard-microsoft', 'mail'], ['app-store', 'apps'], ['news', 'coffee']]) none(mark(id, g), id);
  for (const [id, g] of [['wizard-calendar', 'calendar'], ['wizard-mail', 'mail'], ['morning-report', 'coffee']]) {
    none(mark(id, g, { shell: 'phone' }), id + ' on the phone');
    none(mark(id, g, { column: 'aad-ptop', tile: 'aad-tile is-xs' }), id + ' in the open app\'s header');
    none(mark(id, g, { column: 'aad-grid', tile: 'aad-tile' }), id + ' in the app grid');
  }
});
