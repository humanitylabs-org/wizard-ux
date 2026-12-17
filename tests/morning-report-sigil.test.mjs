import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

// wizard-ux issue 3117: Morning Report (and its installed id `morning`) wear Robert's approved steam-free mug,
// kept on the 512 frame where it was drawn (not re-centred or rescaled), in Morning Report's own colour.
const read = rel => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

function sigils() {
  const window = { WizCore: {} };
  vm.runInNewContext(read('web/core/sigils.js'), { window, encodeURIComponent });
  return window.WizSigil;
}

// The --sg mask a rendered mark gets from the real sigils.css, as its one path.
function maskPath(html) {
  const doc = createDocument();
  doc.body.innerHTML = html;
  const mask = cascade(doc.body.querySelector('.sgi'), read('web/core/sigils.css'))['--sg']?.value || '';
  const svg = decodeURIComponent(mask.replace(/^url\('data:image\/svg\+xml,/, '').replace(/'\)$/, ''));
  return /<path d="([^"]+)"/.exec(svg)?.[1] || '';
}

// Every point the path visits (all commands here are absolute: M H V L Q C A Z).
function bounds(d) {
  const xs = [], ys = [];
  let x = 0, y = 0;
  for (const [, cmd, args] of d.matchAll(/([MHVLQCAZ])([^MHVLQCAZ]*)/g)) {
    const n = args.trim() ? args.trim().split(/[\s,]+/).map(Number) : [];
    if (cmd === 'H') x = n.at(-1);
    else if (cmd === 'V') y = n.at(-1);
    else if (cmd === 'A') { x = n[5]; y = n[6]; }
    else if (n.length) for (let i = 0; i < n.length; i += 2) { xs.push(n[i]); ys.push(n[i + 1]); x = n[i]; y = n[i + 1]; }
    xs.push(x); ys.push(y);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

test('Morning Report and its installed id wear the same mug in the same colour', () => {
  const S = sigils();
  for (const id of ['morning-report', 'morning']) {
    const it = S.of({ id, name: 'Morning Report' });
    assert.equal(it.glyph, 'coffee', `${id} wears the coffee glyph`);
    assert.equal(it.color, '#FF9F71', `${id} keeps its colour`);
    assert.match(S.html({ id, name: 'Morning Report' }), /class="sgi sg-coffee"/);
  }
  assert.equal(maskPath(S.html({ id: 'morning-report' })), maskPath(S.html({ id: 'morning' })), 'one vector for both ids');
});

test('the mug is the approved framed vector: one body, a handle opening and two report lines, no steam', () => {
  const d = maskPath(sigils().html({ id: 'morning-report', name: 'Morning Report' }));
  assert.ok(d.startsWith('M66 101H320Q333 101 333 114V145'), 'starts where the approved drawing starts');
  assert.equal((d.match(/M/g) || []).length, 4, 'body, handle opening and two line openings');
  // Framed: exactly the approved drawing's box, so nothing above the rim (no steam) and no re-centring.
  assert.deepEqual(bounds(d), [53, 101, 432, 396]);
  // The two report lines are left-aligned pills at x 118, the upper one longer.
  assert.match(d, /M134 201C125 201 118 208 118 217C118 226 125 233 134 233H250/);
  assert.match(d, /M134 259C125 259 118 266 118 275C118 284 125 291 134 291H207/);
});
