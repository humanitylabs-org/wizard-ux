// wizard-ux issue 3025: the phone's Quick Search opens Search through the link sheet's verified app pop-up
// (WizLinks popup, wizard-os#796), so Search keeps its app services there and its mic can record. A plain sheet page
// had none and the mic said "Shared capture needs the verified synchronous host connection". Runs the real
// openSearch from web/app-search.js with a recording link sheet; the browser check is tests/qa-quick-search-mic.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withShellParts } from './fixtures/shell-parts.mjs';
import { block } from './fixtures/source-slice.mjs';

const code = block(withShellParts(readFileSync(new URL('../web/app-search.js', import.meta.url), 'utf8')), '  function openSearch(query, tab) {') + '\nglobalThis.openSearch = openSearch;';
const SEARCH = { id: 'wizard-search', name: 'Search', url: '/wizard-search/', kind: 'wizard' };
function run({ popup = true, app = SEARCH, sheet = true } = {}) {
  const calls = [];
  const LINKS = { open: url => calls.push(['open', url]), ...(popup == null ? {} : { popup: (url, a) => { calls.push(['popup', url, a?.id]); return popup; } }) };
  const appVars = { LINKS: null };
  const ctx = { appVars, APP: app ? { 'wizard-search': app } : {}, searchUrl: (q, t) => app && q ? `/wizard-search/?q=${encodeURIComponent(q)}${t === 'images' ? '&tab=images' : ''}` : '',
    closeSheets: () => calls.push(['closeSheets']), mountLinks: () => { if (sheet) appVars.LINKS = LINKS; } };
  vm.runInNewContext(code, ctx);
  return { result: ctx.openSearch('cats', 'images'), calls };
}

test('Quick Search opens Search as the verified app pop-up, not a plain sheet page', () => {
  const r = run();
  assert.equal(r.result, true);
  assert.deepEqual(r.calls, [['closeSheets'], ['popup', '/wizard-search/?q=cats&tab=images', 'wizard-search']]);
});

test('a sheet that cannot take the pop-up still shows the results page', () => {
  for (const popup of [false, null]) {
    const r = run({ popup });
    assert.equal(r.result, true);
    assert.deepEqual(r.calls.at(-1), ['open', '/wizard-search/?q=cats&tab=images'], `popup ${popup}`);
  }
});

test('no Search app or no sheet: nothing opens', () => {
  assert.deepEqual(run({ app: null }), { result: false, calls: [] });
  const r = run({ sheet: false }); assert.equal(r.result, false); assert.deepEqual(r.calls, [['closeSheets']]);
});
