// Archive and Snooze at the top (wizard-ux issue 2080, switch wizard/header-actions, off by default): the open chat's
// Snooze / Archive / Restore move from the row under the last reply into its header; list rows lose their Archive icon.
// Runs the real helpers (core/chats-threadacts.js), the real thread paint statements (core/chats-threadpaint.js) and the
// real alert buttons (core/chats-drafts.js noteTactsHtml), switch on and off. Browser proof: tests/qa-header-actions.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { block } from './fixtures/source-slice.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/header-actions';
function core(on) {
  const ctx = vm.createContext({ document: { documentElement: { dataset: { tweaks: on ? `wizard/update-bug-reports ${ID}` : 'wizard/update-bug-reports' } } } });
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
function thread(on, acts, { needs = false, s = { id: 's1' }, pend = [] } = {}) {
  const ctx = core(on);
  Object.assign(ctx, { NV: null, NQ: false, acts, turns: [{}], pend, s, c: {}, ACT, actionLabel, esc, MARK_DONE_SVG: '', needsAsk: () => needs, canMarkDone: () => true, noteTactsHtml: () => { throw new Error('not an alert'); } });
  vm.runInContext(`${stmts}\nthis.out = { headActs, tacts, hacts };`, ctx);
  return ctx.out;
}

test('switch on: Snooze and Archive draw in the header, nothing is left under the reply', () => {
  const t = thread(true, ['snooze', 'done']);
  assert.deepEqual([...t.headActs], ['snooze', 'done']);
  assert.equal(t.tacts, '', 'no row under the last reply');
  assert.match(t.hacts, /^<span class="ch-hacts">/);
  assert.deepEqual([...t.hacts.matchAll(/data-chact="(\w+)" aria-label="([^"]+)"/g)].map(m => m[1] + ':' + m[2]), ['snooze:Snooze', 'done:Archive'], 'Snooze, then Archive at the far right, as icon buttons with their names');
  assert.ok(t.hacts.includes('<svg data-i="a"></svg>') && !t.hacts.includes('<span>Archive'), 'icons only');
  assert.match(thread(true, ['snooze', 'done'], { s: { id: 's1', followUp: { active: true } } }).hacts, /aria-label="Archive for now"/, 'a watched chat keeps its wording');
  assert.deepEqual([...thread(true, ['restore', 'snooze']).hacts.matchAll(/data-chact="(\w+)"/g)].map(m => m[1]), ['restore', 'snooze'], 'an archived chat: Restore and Snooze');
});

test('switch on: what is not Snooze / Archive / Restore stays under the reply', () => {
  const t = thread(true, ['snooze', 'stop_watch', 'done'], { needs: true });
  assert.deepEqual([...t.tacts.matchAll(/data-ch(markdone|act="(\w+)")/g)].map(m => m[2] || m[1]), ['markdone', 'stop_watch'], 'Mark done and Stop watching keep their row');
  assert.doesNotMatch(t.tacts, /data-chact="(snooze|done)"/);
  // a send still pending: no buttons anywhere, as today
  const p = thread(true, ['snooze', 'done'], { pend: [{}] });
  assert.equal(p.hacts, ''); assert.equal(p.tacts, '');
});

test('switch off: today\'s row under the reply, nothing in the header', () => {
  const t = thread(false, ['snooze', 'done'], { needs: true });
  assert.deepEqual([...t.headActs], []);
  assert.equal(t.hacts, '');
  // Mark done stands in for Archive on the row (wizard-ux issues 2183 and 2166, on for everyone).
  assert.deepEqual([...t.tacts.matchAll(/data-ch(markdone|act="(\w+)")/g)].map(m => m[2] || m[1]), ['snooze', 'markdone']);
  assert.match(t.tacts, /data-chmarkdone="archive"/);
  assert.deepEqual([...thread(false, ['snooze', 'done']).tacts.matchAll(/data-ch(markdone|act="(\w+)")/g)].map(m => m[2] || m[1]), ['snooze', 'done']);
});

test('an alert opened as a chat: Snooze / Archive in the header, its doing buttons stay under it', () => {
  const drafts = read('web/core/chats-drafts.js');
  const fn = on => {
    const ctx = core(on);
    Object.assign(ctx, { esc, ACT, NACT: {}, noteActBtn: (NV, a) => a === 'app' ? { label: 'Open', icon: '', hint: 'Open in Notes' } : ACT[a] && { ...ACT[a], label: actionLabel({}, a) }, noteQuietBtn: (NV, a) => ({ label: a, icon: '', hint: a }) });
    vm.runInContext(`${block(drafts, '  function noteTactsHtml(NV, quiet, part) {')}\nthis.fn = noteTactsHtml;`, ctx);
    return ctx.fn;
  };
  const NV = { acts: ['app', 'resolve', 'snooze', 'done'] };
  const on = fn(true), off = fn(false);
  assert.deepEqual([...on(NV, false, 'head').matchAll(/data-chact="(\w+)"/g)].map(m => m[1]), ['snooze', 'done']);
  assert.deepEqual([...on(NV, true, 'row').matchAll(/data-chact="(\w+)"/g)].map(m => m[1]), ['app', 'resolve']);
  assert.doesNotMatch(on(NV, true, 'row'), /ch-tacts-gap/, 'no spacer left for the buttons that moved');
  assert.equal(on({ acts: ['restore'] }, false, 'row'), '', 'nothing left: no row');
  assert.equal(off(NV, false, 'head'), '');
  assert.equal(off(NV, true, 'row'), off(NV, true), 'switch off: the row as before');
  assert.deepEqual([...off(NV, true, 'row').matchAll(/data-chact="(\w+)"/g)].map(m => m[1]), ['app', 'resolve', 'snooze', 'done']);
});

test('the switch: a listed, linked tweak; list rows lose only their Archive icon while it is on', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(cat.tweaks.includes(ID)); assert.ok(!cat.defaults.includes(ID), 'off by default');
  const man = JSON.parse(read('web/tweaks/wizard/header-actions/manifest.json'));
  assert.equal(man.id, ID); assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2080']);
  // the package's real style sheet on a list with an Inbox row and an Archived row, switch on and off
  const sheet = read('web/core/chats.css') + '\n' + read('web/tweaks/wizard/header-actions/tweak.css');
  for (const on of [true, false]) {
    const d = createDocument(); d.documentElement.setAttribute('data-tweaks', on ? ID : 'wizard/update-bug-reports');
    d.body.innerHTML = '<div class="ch-list"><div class="ch-row-wrap ch-ib-wrap"><button class="ch-row ch-ib-row"></button><button class="ch-ib-arch" data-chibarch="s1"></button></div>'
      + '<div class="ch-row-wrap ch-ib-wrap"><button class="ch-row ch-ib-row"></button><button class="ch-ib-arch ch-ib-restore" data-chibrestore="s2"></button></div></div>';
    const arch = cascade(d.querySelector('[data-chibarch]'), sheet), restore = cascade(d.querySelector('[data-chibrestore]'), sheet);
    assert.equal(arch.display?.value === 'none', on, `row Archive ${on ? 'hidden' : 'shown'}`);
    assert.notEqual(restore.display?.value, 'none', 'Restore in the Archived view stays');
  }
});
