// wizard-ux issue 1331, second AI review: opening a thread with an open Needs you lands on its amber line, and the
// opening restore (chat-power position -> settle -> settleTo, the reading place from issue 1316) must not pull the
// view back to the saved spot or the bottom afterwards. needsLand hands the line to PW.landAt, which makes it the
// reading place, so every later restore keeps it there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withParts } from './fixtures/chats-parts.mjs'; // chats.js parts moved out verbatim (issue 1665)
const source = readFileSync(new URL('../web/core/chat-power.js', import.meta.url), 'utf8');
function harness(doc, working = false) {
  const state = { show: 120 }, w = { id: 'win', thread: 'thread' }, latest = { hidden: true };
  let top = 0, height = 3000, now = 10_000, ro = null, above = 0; // above: growth above the line (an image loading)
  const sc = { get scrollHeight() { return height; }, clientHeight: 500, get scrollTop() { return top; }, set scrollTop(n) { top = n; },
    scrollTo(o) { top = Math.max(0, Math.min(height - 500, o.top)); } };
  const host = { dataset: { chats: 'win' }, querySelector: s => s === '[data-chlatest]' ? latest : null, addEventListener() {}, removeEventListener() {} };
  // The asking reply sits 1700px down; the amber line is right above it (1640..1690). The newest reply is below it.
  const ask = { complete: true, dataset: { morphKey: 'a2' }, getBoundingClientRect: () => ({ top: 1700 + above - top, height: 200 }) };
  const newest = { complete: true, dataset: { morphKey: 'a3' }, getBoundingClientRect: () => ({ top: 2600 + above - top, height: 300 }) };
  const first = { getBoundingClientRect: () => ({ top: 100 - top }) }, last = { getBoundingClientRect: () => ({ bottom: 100 - top + height }) };
  const nb = { isConnected: true, addEventListener() {}, removeEventListener() {}, children: [], querySelector: () => null, firstElementChild: first, lastElementChild: last,
    querySelectorAll: s => s === '.msg.a' ? [ask, newest] : [ask, newest],
    closest: s => s === '[data-incog-thread]' ? null : s === '[data-chats]' ? host : { querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 100 }) }) },
    getBoundingClientRect: () => ({ top: 100 }) };
  if (!doc) Object.defineProperties(nb, { scrollTop: { get: () => sc.scrollTop, set: n => { sc.scrollTop = n; } }, scrollHeight: { get: () => sc.scrollHeight }, clientHeight: { get: () => sc.clientHeight } });
  const line = { dataset: {}, nextElementSibling: ask, closest: s => s === '.ch-msgs' ? nb : null, getBoundingClientRect: () => ({ top: 1640 + above - top }) };
  const ctx = { console, Date: { now: () => now }, setTimeout: () => 1, clearTimeout() {}, addEventListener() {}, document: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} }, WizCore: { esc: String }, WosModels: {}, WizLive: { session: () => ({ status: working ? 'running' : 'idle' }) },
    ResizeObserver: class { constructor(fn) { ro = fn; } observe() {} disconnect() {} } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(source, ctx);
  const api = ctx.WosChatPower({ ch: () => state, CH: { win: state }, H: { win: () => w }, threadOnScreen: () => true, scrollBox: () => doc ? sc : nb,
    isWorking: () => working, elOf: () => ({ querySelector: () => nb }) });
  // needsLand's place(): the line 8px under the thread's top edge (100).
  const land = () => { sc.scrollTo({ top: top + (line.getBoundingClientRect().top - 100 - 8) }); return api.landAt('win', line); };
  return { api, nb, sc, w, host, line, land, top: () => top, grow: n => { height += n; }, growAbove: n => { above += n; height += n; }, tick: ms => { now += ms; }, settleTick: () => ro?.() };
}
const open = h => h.api.position(h.w, h.host, h.nb, { turns: [{ u: { text: 'q', at: 1 }, a: { text: 'x', at: 2 } }, { u: null, a: { text: 'y', at: 3 } }], working: false });

for (const doc of [false, true]) {
  const mode = doc ? 'document (phone)' : 'box (desktop)';
  test(`a saved bottom place no longer pulls the view off the Needs you line during the opening settle (${mode})`, () => {
    const h = harness(doc);
    h.api.RP.save({ sessionId: 'thread', messageId: '1:3', atBottom: true, working: false, scrollTop: 0, savedAt: 1 });
    open(h); assert.equal(h.top(), 2500, 'the reading-place restore opens at the bottom first');
    assert.equal(h.land(), true);
    assert.equal(h.line.getBoundingClientRect().top, 108, 'landed: the amber line 8px under the top');
    h.settleTick(); h.api.reflow(h.nb); h.grow(200); h.settleTick();
    assert.equal(h.line.getBoundingClientRect().top, 108, 'settleTo keeps the line (it used to restore the bottom)');
    h.tick(4000); h.grow(100); h.api.reflow(h.nb);
    assert.equal(h.line.getBoundingClientRect().top, 108, 'after the settle, repaints keep it too');
    assert.equal(h.api.RP.read('thread').atBottom, false);
  });
  // Issue 2092: needsLand no longer lands over a kept mid-thread place (keptPlace below); landAt itself still wins.
  test(`landAt over a saved mid-thread spot still holds once called (${mode})`, () => {
    const h = harness(doc);
    h.api.RP.save({ sessionId: 'thread', messageId: '1:3', anchor: { key: 'a3', nth: 0, off: 50 }, atBottom: false, working: false, scrollTop: 0, savedAt: 1 });
    open(h); assert.equal(h.top(), 2450);
    h.land(); h.settleTick(); h.api.reflow(h.nb);
    assert.equal(h.line.getBoundingClientRect().top, 108);
  });

  test(`an image loading above the line while the agent is working keeps the line in place (${mode}, Codex P2)`, () => {
    const h = harness(doc, true);
    h.api.RP.save({ sessionId: 'thread', messageId: '1:3', atBottom: false, anchor: { key: 'a3', nth: 0, off: 50 }, working: true, scrollTop: 0, savedAt: 1 });
    open(h); h.land(); assert.equal(h.line.getBoundingClientRect().top, 108);
    h.growAbove(240); h.settleTick();
    assert.equal(h.line.getBoundingClientRect().top, 108, 'the landing is restored even though the thread is working and grew');
    h.grow(400); h.settleTick();
    assert.equal(h.line.getBoundingClientRect().top, 108, 'the reply streaming below does not move it either');
    assert.equal(h.api.RP.read('thread').landed, true);
  });
}

test('landAt refuses a new chat, a hidden thread and a node with no message after it', () => {
  const h = harness(false);
  h.w.thread = '__new__'; assert.equal(h.api.landAt('win', h.line), false);
  h.w.thread = 'thread'; assert.equal(h.api.landAt('win', { dataset: {}, nextElementSibling: null, closest: () => h.nb }), false);
  assert.equal(h.api.landAt('win', { closest: () => null }), false);
});

test('needsLand hands the placed line to PW.landAt', () => {
  // the real needsLand (chats-done.js) on a thread whose Needs you line sits 400px down
  const done = readFileSync(new URL('../web/core/chats-done.js', import.meta.url), 'utf8');
  const frames = [], landed = [], scrolled = [];
  let top = 0;
  const sc = { get scrollTop() { return top; }, scrollTo: o => { scrolled.push(o.top); top = o.top; } };
  const line = { isConnected: true, closest: q => (q === '.ch-msgs' ? sc : null), getBoundingClientRect: () => ({ top: 500 - top }) };
  const c = { readNav: 'n1', needsFor: 't1' }, w = { id: 'w1', thread: 't1' };
  const ctx = { ch: () => c, elOf: () => ({ querySelector: q => (q === '.ch-msgs [data-needs-line]' ? line : null) }), scrollBox: nb => nb,
    threadViewportTop: (nb, base) => base, requestAnimationFrame: f => frames.push(f), PW: { landAt: (id, l) => landed.push([id, l === line]) } };
  sc.getBoundingClientRect = () => ({ top: 100 });
  vm.createContext(ctx);
  vm.runInContext(`${done.slice(done.indexOf('  function needsLand(w, nav) {'), done.indexOf('  /* Jump to Needs you'))}\nthis.needsLand = needsLand;`, ctx);
  ctx.needsLand(w, 'n1');
  while (frames.length) frames.shift()();
  assert.deepEqual(scrolled, [392], 'the line lands 8px under the thread top');
  assert.deepEqual(landed[0], ['w1', true], 'and becomes the reading place, so the opening restore keeps it');
  ctx.needsLand(w, 'n1'); assert.equal(frames.length, 0, 'one landing per open');
});

// owner-correction: humanitylabs-org/wizard-ux#2092 · 2026-11-29 · "It goes back to the daily thread, which is correct, but it's jumping me to the top of the response. I want it to remember my scroll position."
for (const doc of [false, true]) {
  const mode = doc ? 'document (phone)' : 'box (desktop)';
  test(`a return to a kept mid-thread reading place is kept: keptPlace names it, so needsLand stays off (${mode})`, () => {
    const h = harness(doc);
    h.api.RP.save({ sessionId: 'thread', messageId: '1:3', anchor: { key: 'a2', nth: 0, off: -60 }, atBottom: false, working: false, scrollTop: 0, savedAt: 1 });
    open(h);
    assert.equal(h.api.keptPlace('win'), 'thread');
    assert.equal(h.top(), 1660, 'restored on the message he was reading');
  });
  test(`no kept place, or a place at the bottom: keptPlace is empty and the Needs you landing runs (${mode})`, () => {
    const h = harness(doc);
    open(h); assert.equal(h.api.keptPlace('win'), '', 'first open');
    const b = harness(doc);
    b.api.RP.save({ sessionId: 'thread', messageId: '1:3', atBottom: true, working: false, scrollTop: 0, savedAt: 1 });
    open(b); assert.equal(b.api.keptPlace('win'), '', 'a bottom place');
  });
}

test('needsLand leaves a kept reading place alone (issue 2092) and lands when there is none', () => {
  const done = readFileSync(new URL('../web/core/chats-done.js', import.meta.url), 'utf8');
  const run = kept => {
    const frames = [], landed = [], scrolled = [];
    let top = 0;
    const sc = { get scrollTop() { return top; }, scrollTo: o => { scrolled.push(o.top); top = o.top; }, getBoundingClientRect: () => ({ top: 100 }) };
    const line = { isConnected: true, closest: q => (q === '.ch-msgs' ? sc : null), getBoundingClientRect: () => ({ top: 500 - top }) };
    const c = { readNav: 'n1', needsFor: 't1' }, w = { id: 'w1', thread: 't1' };
    const ctx = { ch: () => c, elOf: () => ({ querySelector: q => (q === '.ch-msgs [data-needs-line]' ? line : null) }), scrollBox: nb => nb,
      threadViewportTop: (nb, base) => base, requestAnimationFrame: f => frames.push(f),
      PW: { landAt: (id, l) => landed.push([id, l === line]), keptPlace: () => kept } };
    vm.createContext(ctx);
    vm.runInContext(`${done.slice(done.indexOf('  function needsLand(w, nav) {'), done.indexOf('  /* Jump to Needs you'))}\nthis.needsLand = needsLand;`, ctx);
    ctx.needsLand(w, 'n1');
    while (frames.length) frames.shift()();
    return { scrolled, landed };
  };
  assert.deepEqual(run('t1'), { scrolled: [], landed: [] }, 'kept place: no scroll, no landing saved over it');
  const fresh = run('');
  assert.deepEqual(fresh.scrolled, [392], 'no kept place: lands on the Needs you line as before');
  assert.deepEqual(fresh.landed[0], ['w1', true], 'and makes it the reading place');
});
