// Archive and Snooze at the top (wizard-ux issue 2080, on for everyone since James's yes, 9 Dec 2026): the open chat's
// Snooze / Archive / Restore live in its header, never the row under the last reply. Runs the real helpers
// (core/chats-threadacts.js), the real thread paint statements (core/chats-threadpaint.js) and the real alert buttons
// (core/chats-drafts.js noteTactsHtml). Browser proof: tests/qa-header-actions.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { block } from './fixtures/source-slice.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
function core() {
  const ctx = vm.createContext({ document: { documentElement: { dataset: { tweaks: 'wizard/image-zoom' } } } });
  ctx.window = ctx;
  vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
  return ctx;
}
const esc = v => String(v ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const ACT = { snooze: { hint: 'Snooze: bring this thread back later', icon: '<svg data-i="z"></svg>' }, done: { hint: 'Archive', icon: '<svg data-i="a"></svg>' }, restore: { hint: 'Restore to Work', icon: '<svg data-i="r"></svg>' }, stop_watch: { hint: 'Stop watching this follow-up', icon: '' } };
const actionLabel = (s, a) => ({ snooze: 'Snooze', done: s?.followUp ? 'Archive for now' : 'Archive', restore: 'Restore', stop_watch: 'Stop watching' }[a]);
const paint = read('web/core/chats-threadpaint.js');
const line = marker => { const i = paint.indexOf(marker); assert.ok(i >= 0, marker); return paint.slice(i, paint.indexOf('\n', i)); };
// the thread paint's own statements, in order: which acts go up, the row under the reply, the header buttons
const stmts = [line('    const headActs = '), paint.slice(paint.indexOf('    const tacts = NV ?'), paint.indexOf('    clearReading(w.id);'))].join('\n');
function thread(acts, { needs = false, s = { id: 's1' }, pend = [] } = {}) {
  const ctx = core();
  Object.assign(ctx, { NV: null, NQ: false, acts, turns: [{}], pend, s, c: {}, ACT, actionLabel, esc, MARK_DONE_SVG: '', needsAsk: () => needs, canMarkDone: () => true, noteTactsHtml: () => { throw new Error('not an alert'); } });
  vm.runInContext(`${stmts}\nthis.out = { headActs, tacts, hacts };`, ctx);
  return ctx.out;
}

test('Snooze and Archive draw in the header, nothing is left under the reply', () => {
  const t = thread(['snooze', 'done']);
  assert.deepEqual([...t.headActs], ['snooze', 'done']);
  assert.equal(t.tacts, '', 'no row under the last reply');
  assert.match(t.hacts, /^<span class="ch-hacts">/);
  assert.deepEqual([...t.hacts.matchAll(/data-chact="(\w+)" aria-label="([^"]+)"/g)].map(m => m[1] + ':' + m[2]), ['snooze:Snooze', 'done:Archive'], 'Snooze, then Archive at the far right, as icon buttons with their names');
  assert.ok(t.hacts.includes('<svg data-i="a"></svg>') && !t.hacts.includes('<span>Archive'), 'icons only');
  assert.match(thread(['snooze', 'done'], { s: { id: 's1', followUp: { active: true } } }).hacts, /aria-label="Archive for now"/, 'a watched chat keeps its wording');
  assert.deepEqual([...thread(['restore', 'snooze']).hacts.matchAll(/data-chact="(\w+)"/g)].map(m => m[1]), ['restore', 'snooze'], 'an archived chat: Restore and Snooze');
});

test('what is not Snooze / Archive / Restore stays under the reply', () => {
  const t = thread(['snooze', 'stop_watch', 'done'], { needs: true });
  assert.deepEqual([...t.tacts.matchAll(/data-ch(markdone|act="(\w+)")/g)].map(m => m[2] || m[1]), ['markdone', 'stop_watch'], 'Mark done and Stop watching keep their row');
  assert.doesNotMatch(t.tacts, /data-chact="(snooze|done)"/);
  // a send still pending: no buttons anywhere, as today
  const p = thread(['snooze', 'done'], { pend: [{}] });
  assert.equal(p.hacts, ''); assert.equal(p.tacts, '');
});

test('an alert opened as a chat: Snooze / Archive in the header, its doing buttons stay under it', () => {
  const drafts = read('web/core/chats-drafts.js');
  const ctx = core();
  Object.assign(ctx, { esc, ACT, NACT: {}, noteActBtn: (NV, a) => a === 'app' ? { label: 'Open', icon: '', hint: 'Open in Notes' } : ACT[a] && { ...ACT[a], label: actionLabel({}, a) }, noteQuietBtn: (NV, a) => ({ label: a, icon: '', hint: a }) });
  vm.runInContext(`${block(drafts, '  function noteTactsHtml(NV, quiet, part) {')}\nthis.fn = noteTactsHtml;`, ctx);
  const fn = ctx.fn;
  const NV = { acts: ['app', 'resolve', 'snooze', 'done'] };
  assert.deepEqual([...fn(NV, false, 'head').matchAll(/data-chact="(\w+)"/g)].map(m => m[1]), ['snooze', 'done']);
  assert.deepEqual([...fn(NV, true, 'row').matchAll(/data-chact="(\w+)"/g)].map(m => m[1]), ['app', 'resolve']);
  assert.doesNotMatch(fn(NV, true, 'row'), /ch-tacts-gap/, 'no spacer left for the buttons that moved');
  assert.equal(fn({ acts: ['restore'] }, false, 'row'), '', 'nothing left: no row');
});

test('the switch is gone: no catalog id, no tweak package', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!cat.tweaks.includes('wizard/header-actions'));
  assert.ok(!cat.bundles['wizard/matched-chats'].includes('wizard/header-actions'));
});
