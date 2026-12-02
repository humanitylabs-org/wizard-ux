// owner-correction: humanitylabs-org/wizard-ux#2266 · 2026-12-01 · "Remove this block of paragraph text at the top of Sent. I don't know what this is."
// Sent starts with its lists (wizard-ux issue 2266): the real Sent body (core/chats-sent.js stBody) draws no typed-routing
// line, whether the box is still learning typed tasks or already runs them in the background, with Smart inbox on, with
// lists and with none. The "Archived chats aren't listed here" note stays. Synthetic numbers only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { block as fnBlock, between } from './fixtures/source-slice.mjs';

const sent = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/core/chats.css', import.meta.url), 'utf8');
// The numbers as the Sent log reader keeps them (web/live.js sentLog, tests/typed-quiet.test.mjs).
const learning = { on: false, graduated: false, judged: 22, matched: 14, rate: 14 / 22, min: 50, need: 0.9 };
const graduated = { on: true, graduated: true, judged: 50, matched: 46, rate: 0.92, min: 50, need: 0.9 };

function sentBody(st, groups) {
  const ctx = { olderShows: st => !!st.next, stGroups: () => groups, stRow: g => `<a class="row" data-k="${g.key}"></a>`, chatVars: { secOpen: {} }, topTabs: { pillOn: () => true },
    document: { documentElement: { dataset: { tweaks: 'wizard/smart-inbox' } } } };
  vm.createContext(ctx);
  vm.runInContext(`${between(sent, '  const ST_ARCH', '\n')}\n${fnBlock(sent, '  function stBody(st) {')}\nthis.stBody = stBody;`, ctx);
  return ctx.stBody(st);
}
const TYPED = /typed-routing|ch-st-typed|Typed tasks/;
const rows = [{ id: 's1', at: 1, text: 'Research flights to Lisbon' }];

test('Sent draws no typed-routing line, learning or graduated; Working and Done come first', () => {
  for (const [name, typed] of [['learning', learning], ['graduated', graduated]]) {
    const html = sentBody({ ok: true, rows, next: null, typed }, [{ key: 'a', working: true }, { key: 'b', working: false }]);
    assert.doesNotMatch(html, TYPED, `${name}: no typed line`);
    assert.match(html, /^<section class="ch-sec[^"]*" data-sec="sentWorking"/, `${name}: Sent starts with Working`);
    assert.match(html, /data-sec="sentProcessed"/, `${name}: Done is there`);
    assert.match(html, /Archived chats aren’t listed here/, `${name}: the Archived note stays`);
  }
  const done = sentBody({ ok: true, rows, next: null, typed: learning }, [{ key: 'b', working: false }]);
  assert.match(done, /^<section class="ch-sec[^"]*" data-sec="sentProcessed"/, 'no Working: Sent starts with Done');
});

test('an empty Sent shows its empty note and the Archived note, no typed line', () => {
  for (const typed of [learning, graduated]) {
    const html = sentBody({ ok: true, rows, next: null, typed }, []);
    assert.doesNotMatch(html, TYPED);
    assert.match(html, /^<div class="ch-empty">Nothing here now/);
    assert.match(html, /Archived chats aren’t listed here/);
  }
});

test('the typed-routing line has no renderer or style left', () => {
  assert.doesNotMatch(sent, /function stTyped|data-part="typed-routing"/);
  assert.doesNotMatch(css, /\.ch-st-typed/);
});
