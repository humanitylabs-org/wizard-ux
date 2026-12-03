// wizard-ux issue 2316 (a bug, ships on): with Smart inbox on (wizard/smart-inbox) a `check` status line is not Needs you
// in the list (chanNeeds), so the thread must not draw it as one either: no amber ch-chan-dot, no "Your call" line, no
// Mark done beside it, no reply-card Needs you state. needs_you keeps its amber "Needs you" line and Mark done. Smart inbox
// off: unchanged. Main and routed (host-profile, container, restricted) threads alike. The real needsLineHtml / needsMark / needsShown (web/core/chats-done.js). Browser proof:
// tests/qa-smart-inbox-check-thread.cjs. Run: node --test tests/smart-inbox-check-thread.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { stmt } from './fixtures/pB-slice.mjs';
import { runRecording } from './fixtures/source-slice.mjs';

const source = readFileSync(new URL('../web/core/chats-done.js', import.meta.url), 'utf8');
const paint = readFileSync(new URL('../web/core/chats-threadpaint.js', import.meta.url), 'utf8');

function harness({ smart, state, agent = '' }) {
  const s = { id: 'qa-thread', status: 'completed', archived: false, ...(agent ? { owner: agent, agent } : {}), attention: { state, ask: 'Renamed the chats. Check they look right.' } };
  const LIVE = { session: () => s, handled: () => false, isNew: () => false, markHandled: () => Promise.resolve(true), ownerOf: row => row.owner || '' };
  const c = {};
  const ctx = { console, Date, Math, JSON, String, Number, Promise, isFinite, requestAnimationFrame: () => 0,
    document: { documentElement: { dataset: { tweaks: smart ? 'wizard/desktop-chats wizard/smart-inbox' : 'wizard/desktop-chats' } } } };
  ctx.window = ctx;
  ctx.WizChatsListModel = { smartInboxOn: t => String(t || '').split(' ').includes('wizard/smart-inbox') };
  vm.createContext(ctx); vm.runInContext(source, ctx);
  const attOf = row => row.attention || null;
  // A routed thread's window is owned by its agent's id (main, host-profile, container, restricted share the rule).
  const parts = ctx.WizCore.chatsParts.done({ attOf, ch: () => c, CH: {}, CHAN_PREFS_KEY: 'k', chanSeenPaint() {}, chanStore: () => null, chanStorePrefs: () => ({}),
    elOf: () => null, esc: String, isWorking: () => false, LIVE, owner: id => id, paintListsNow() {}, renderThreadNow() {}, rowOf: () => s, scrollBox: () => null,
    threadOnScreen: () => false, threadViewportTop: () => 0, toast() {}, vib() {}, W: { win: { id: 'win', thread: 'qa-thread' } } });
  const turns = [{ u: { at: 1 }, a: { at: 2, text: 'Renamed the chats.' } }];
  return { parts, s, c, mark: parts.needsMark('win', 'qa-thread', s, turns) };
}

const KINDS = [['main', ''], ['host-profile', 'host'], ['container', 'box'], ['restricted', 'locked']];
for (const [kind, agent] of KINDS) {
  test(`Smart inbox on: a check thread draws no amber line, no "Your call", no Mark done, no card state / ${kind}`, () => {
    const { parts, s, c, mark } = harness({ smart: true, state: 'check', agent });
    assert.equal(parts.chanNeeds(s), false, 'the list: not Needs you');
    assert.equal(parts.needsShown(s), null, 'the thread: not Needs you either');
    assert.equal(mark.k, -1); assert.equal(mark.html, '');
    assert.doesNotMatch(mark.html, /ch-chan-dot|Your call|data-chmarkdone/);
    assert.equal(c.needsCard, null, 'the reply card shows no Needs you state');
    assert.ok(parts.needsAsk(s), 'the ask is still known, so a menu Mark done still clears it');
  });

  test(`Smart inbox on: needs_you keeps the amber Needs you line and Mark done / ${kind}`, () => {
    const { parts, s, c, mark } = harness({ smart: true, state: 'needs_you', agent });
    assert.equal(parts.chanNeeds(s), true);
    assert.equal(mark.k, 0);
    assert.match(mark.html, /ch-chan-dot/); assert.match(mark.html, />Needs you</); assert.match(mark.html, /data-chmarkdone/);
    assert.equal(c.needsCard.state, 'needs_you');
  });

  test(`Smart inbox off: check keeps its "Your call" line and Mark done, as before / ${kind}`, () => {
    const { parts, s, c, mark } = harness({ smart: false, state: 'check', agent });
    assert.equal(parts.chanNeeds(s), true);
    assert.equal(mark.k, 0);
    assert.match(mark.html, /ch-chan-dot/); assert.match(mark.html, />Your call</); assert.match(mark.html, /data-chmarkdone/);
    assert.equal(c.needsCard.state, 'check');
  });

  // The thread's actions row (the real statement in core/chats-threadpaint.js) with the real needsShown / needsAsk.
  test(`the actions row offers Mark done only where the thread draws Needs you / ${kind}`, () => {
    const tactsLine = stmt(paint, 'const tacts = NV ?');
    const tactsOf = (smart, state) => {
      const { parts, s } = harness({ smart, state, agent });
      return runRecording(`${tactsLine}\nthis.out = tacts;`, { NV: null, acts: ['snooze', 'done'], turns: [{}], pend: [], s, c: {}, avote: '', headActs: [],
        needsAsk: parts.needsAsk, needsShown: parts.needsShown, canMarkDone: parts.canMarkDone, MARK_DONE_SVG: '',
        ACT: { done: { hint: 'Archive', icon: '' }, snooze: { hint: 'Snooze', icon: '' } }, actionLabel: (r, a) => a === 'done' ? 'Archive' : 'Snooze' }).out;
    };
    assert.ok(!tactsOf(true, 'check').includes('data-chmarkdone'), 'Smart inbox on, check: Snooze · Archive, no Mark done');
    assert.ok(tactsOf(true, 'check').includes('data-chact="done"'), 'Archive stays');
    assert.ok(tactsOf(true, 'needs_you').includes('data-chmarkdone'), 'needs_you: Mark done');
    assert.ok(tactsOf(false, 'check').includes('data-chmarkdone'), 'Smart inbox off, check: Mark done as before');
  });
}
