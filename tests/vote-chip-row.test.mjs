// wizard-ux issue 2183: the thread's actions row. (1) With wizard/attention-votes on, the vote is a chip at the row's left
// end (core/chats-threadpaint.js puts WizCore.attentionVotes.html in .ch-tacts), never a line of its own. (2) With
// wizard/mark-done-archives on, a settled Snooze · Archive row whose Mark done shows is Snooze · Mark done, and that
// Mark done (data-chmarkdone="archive") always archives through Archive's path (core/chats-done.js markDone), also when
// another ask still waits or the box has no done route. Restore, Stop watching and working rows keep their buttons;
// both switches off: the row is exactly as before. Browser proof: tests/qa-vote-chip-row.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const paint = read('web/core/chats-threadpaint.js');
// The row's own statement (const tacts), run as the paint runs it.
const from = paint.indexOf('    const tacts = NV ?'), to = paint.indexOf('    const hacts = ');
assert.ok(from > 0 && to > from, 'the row statements are in chats-threadpaint.js');
const stmt = paint.slice(from, to);
const ACT = Object.fromEntries(['snooze', 'done', 'restore', 'stop_watch'].map(a => [a, { icon: '', hint: a }]));

function row({ tweaks = '', acts = ['snooze', 'done'], ask = true, can = true, cardDone = false, avote = '', head = [], pend = [], turns = [{}], NV = null } = {}) {
  const ctx = vm.createContext({
    globalThis: { WizCore: { markDoneArchivesOn: () => tweaks.split(' ').includes('wizard/mark-done-archives') } },
    NV, NQ: false, noteTactsHtml: () => 'NOTE', acts, turns, pend, s: { id: 's1' }, c: { cardDone }, avote, headActs: head,
    needsAsk: () => (ask ? { state: 'needs_you', ask: 'A or B?' } : null), canMarkDone: () => can, MARK_DONE_SVG: '', ACT,
    actionLabel: (s, a) => ({ snooze: 'Snooze', done: 'Archive', restore: 'Restore', stop_watch: 'Stop watching' })[a],
  });
  vm.runInContext(`${stmt}\nthis.out = tacts;`, ctx);
  const html = ctx.out;
  const order = [...html.matchAll(/<button[^>]*?(?:class="(ch-tact-md|ch-avote-b)[^"]*"|data-chact="(\w+)")/g)].map(m => m[1] === 'ch-tact-md' ? 'markdone' : m[1] === 'ch-avote-b' ? 'chip' : m[2]);
  return { html, order };
}
const CHIP = '<button type="button" class="ch-avote-b" data-chvote-sid="s1">x</button><span class="ch-avote-d" hidden></span>';
const MDA = 'wizard/mark-done-archives';

test('both switches off: the row is as before (Mark done · Snooze · Archive, or Snooze · Archive)', () => {
  assert.deepEqual(row().order, ['markdone', 'snooze', 'done']);
  assert.deepEqual(row({ ask: false }).order, ['snooze', 'done']);
  assert.match(row().html, /^<div class="ch-tacts" data-part="thread-actions">/);
  assert.match(row().html, /data-chmarkdone aria-label="Mark done: clear Needs you"/, 'a plain Mark done, no archive');
});

test('the vote is a chip at the left end of the row, never a line of its own', () => {
  const a = row({ avote: CHIP, ask: false });
  assert.deepEqual(a.order, ['chip', 'snooze', 'done']);
  assert.match(a.html, /^<div class="ch-tacts has-avote" data-part="thread-actions"><button type="button" class="ch-avote-b"/);
  assert.deepEqual(row({ avote: CHIP }).order, ['chip', 'markdone', 'snooze', 'done'], 'mark-done-archives off: Archive stays beside Mark done');
  // Snooze and Archive in the header (wizard/header-actions): only the chip (and Mark done) under the reply.
  assert.deepEqual(row({ avote: CHIP, ask: false, head: ['snooze', 'done'] }).order, ['chip']);
  assert.deepEqual(row({ avote: CHIP, head: ['snooze', 'done'], tweaks: MDA }).order, ['chip', 'markdone']);
  // No row buttons at all: the row holds only the chip; an alert's row never gets one.
  assert.deepEqual(row({ avote: CHIP, acts: [] }).order, ['chip']);
  assert.equal(row({ avote: CHIP, NV: {} }).html, 'NOTE');
  assert.equal(row({ avote: '', acts: [] }).html, '');
});

test('mark-done-archives on: Mark done takes Archive\'s place and archives; without an ask Archive stays', () => {
  const r = row({ tweaks: MDA, avote: CHIP });
  assert.deepEqual(r.order, ['chip', 'snooze', 'markdone']);
  assert.match(r.html, /data-chmarkdone="archive" aria-label="Mark done: clear Needs you and archive"/);
  assert.deepEqual(row({ tweaks: MDA }).order, ['snooze', 'markdone'], 'votes off: Snooze · Mark done');
  assert.deepEqual(row({ tweaks: MDA, ask: false }).order, ['snooze', 'done']);
  assert.deepEqual(row({ tweaks: MDA, can: false }).order, ['snooze', 'done'], 'already handled: Archive');
  assert.deepEqual(row({ tweaks: MDA, cardDone: true }).order, ['snooze', 'done'], 'the reply card holds the Mark done: Archive stays');
  // Restore, Stop watching and working rows keep their buttons.
  assert.deepEqual(row({ tweaks: MDA, acts: ['restore', 'snooze', 'done'] }).order, ['markdone', 'restore', 'snooze', 'done']);
  assert.deepEqual(row({ tweaks: MDA, acts: ['snooze', 'stop_watch', 'done'] }).order, ['markdone', 'snooze', 'stop_watch', 'done']);
  assert.doesNotMatch(row({ tweaks: MDA, acts: ['restore', 'snooze', 'done'] }).html, /data-chmarkdone="archive"/);
});

// The real markDone (core/chats-done.js), as tests/mark-done-archives.test.mjs drives it.
function done({ on = true, attention, route = true }) {
  const log = { events: [], handled: [], acts: [], toasts: [] };
  const s = { id: 't', status: 'completed', archived: false, attention, lastAssistantAt: '2026-11-30T09:00:00.000Z' };
  const LIVE = { session: () => s, handled: () => false, isNew: () => false, ownerOf: () => '',
    markHandled: x => { log.handled.push(x.id); return Promise.resolve(true); },
    ...(route ? { markDoneEvent: (x, ev, next) => { log.events.push({ ev, next }); return Promise.resolve({ ok: true }); }, doneRelease: () => Promise.resolve(true) } : {}) };
  const ctx = { console, Date, Math, JSON, String, Number, Promise, isFinite, requestAnimationFrame: () => 0,
    document: { documentElement: { dataset: { tweaks: on ? MDA : '' } } } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('web/core/chats-done.js'), ctx);
  const needs = x => x.attention && ['needs_you', 'check'].includes(x.attention.state) ? x.attention : null;
  const parts = ctx.WizCore.chatsParts.done({ attOf: needs, ch: () => ({ needsFor: 't', needsAt: 1 }), CH: {}, CHAN_PREFS_KEY: 'k', chanSeenPaint() {}, chanStore: () => null, chanStorePrefs: () => ({}),
    elOf: () => null, esc: String, isWorking: () => false, LIVE, owner: id => id, paintListsNow() {}, renderThreadNow() {}, rowOf: () => s, scrollBox: () => null,
    threadOnScreen: () => false, threadViewportTop: () => 0, toast: (i, t) => log.toasts.push(t), vib() {}, W: { win: { id: 'win', thread: 't' } } });
  parts.bindLate({ threadAct: (wid, sid, a, opts) => { log.acts.push({ a, undo: typeof opts?.undo }); return Promise.resolve(); }, sendChat: () => Promise.resolve({}) });
  return { parts, log };
}
const TWO = { state: 'needs_you', ask: 'Pick A or B?', items: [{ id: 'a', ask: 'Pick A or B?' }, { id: 'b', ask: 'Which chair?' }] };

test('the row\'s Mark done archives even when another ask still waits; the Needs you line\'s Mark done does not', () => {
  const row = done({ attention: TWO });
  assert.equal(row.parts.markDone('win', 't', true, true), true);
  assert.equal(row.log.events.length, 1, 'the ask is recorded done'); assert.equal(row.log.events[0].next.ask, 'Which chair?');
  assert.deepEqual(row.log.acts, [{ a: 'done', undo: 'function' }], 'archived through Archive, Undo takes the done mark back');
  const line = done({ attention: TWO });
  line.parts.markDone('win', 't', true);
  assert.deepEqual(line.log.acts, [], 'the line\'s Mark done keeps #2166\'s rule: the other ask waits, the thread stays');
});

test('the row\'s Mark done on a box without the done route still archives (synced handled mark first)', () => {
  const { parts, log } = done({ attention: { state: 'needs_you', ask: 'A or B?' }, route: false });
  assert.equal(parts.markDone('win', 't', true, true), true);
  assert.deepEqual(log.handled, ['t']); assert.deepEqual(log.acts.map(a => a.a), ['done']);
});

test('mark-done-archives off: the archive flag changes nothing (clears only)', () => {
  const { parts, log } = done({ on: false, attention: { state: 'needs_you', ask: 'A or B?' } });
  assert.equal(parts.markDone('win', 't', true, true), true);
  assert.deepEqual(log.handled, ['t']); assert.deepEqual(log.acts, []); assert.deepEqual(log.events, []);
});
