// owner-correction: humanitylabs-org/wizard-ux#2522 · 2026-12-07 · "The whole screen (top bar, messages, composer/bottom bar) should move together as one page, like a normal back swipe."
// The Android app's document-scrolled chat moves as one page on a back swipe (wizard-ux issue 2522; James, 7 Dec 2026:
// "swiping back from an open chat makes the chat's top bar and bottom bar disappear"). Its top bar and message box are
// pinned with position: fixed inside the thread, so the swipe must never put a transform on the thread itself (that
// unpins them): each of the thread's pieces moves by the same `translate`, and they all come back on release.
// Loads the real built-in with a fake skin API; the browser check is qa/scripts/qa-thread-swipe-whole-page.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';

let setup = null;
globalThis.window = { WosSkinHost: { builtin: (_n, fn) => { setup = fn; } }, getSelection: () => '' };
await import('../web/core/thread-swipe-back.js');

function harness({ doc }) {
  const handlers = {}, queued = []; let backs = 0, now = 0;
  const piece = () => ({ style: {}, animated: [], animate(k) { this.animated.push(k); } });
  const kids = [piece(), piece(), piece()]; // top bar, messages, message box
  const thread = { style: {}, children: kids, closest: sel => (doc && sel === '.wos-doc-thread' ? {} : null) };
  globalThis.document = { documentElement: { classList: { contains: c => doc && c === 'wos-doc-scroll' } } };
  const box = { thread }, events = {};
  const root = { querySelector: () => box.thread };
  const realNow = performance.now; performance.now = () => now;
  setup({
    part: n => (n === 'thread' ? root : null), route: () => ({ view: 'thread' }), env: { edgeInset: 24 },
    listen: (_el, type, fn) => { handlers[type] = fn; }, frame: fn => queued.push(fn), on: (ev, fn) => { (events[ev] ||= []).push(fn); },
    nav: { back: () => { backs++; return false; } },
  });
  const x = 150, y = 400;
  const hold = dx => {
    now = 0; handlers.touchstart({ touches: [{ clientX: x, clientY: y }], target: { closest: () => null } });
    for (let i = 1; i <= 8; i++) { now = 50 * i; handlers.touchmove({ touches: [{ clientX: x + dx * i / 8, clientY: y }] }); }
    while (queued.length) queued.shift()();
  };
  const release = dx => { handlers.touchend({ type: 'touchend', changedTouches: [{ clientX: x + dx, clientY: y }] }); while (queued.length) queued.shift()(); performance.now = realNow; };
  // A live repaint paints a new thread node with new pieces while the finger rests.
  const repaint = () => { box.thread = { style: {}, children: [piece(), piece(), piece()], closest: thread.closest }; for (const fn of events.render || []) fn({ part: 'thread', el: root }); return box.thread; };
  return { hold, release, thread, kids, repaint };
}

test('mid-swipe in the app\'s document-scrolled chat, every piece moves together and the thread is never transformed', () => {
  const h = harness({ doc: true });
  h.hold(100);
  assert.equal(h.thread.style.transform, '', 'no transform on the thread (it would unpin the bars)');
  const moved = h.kids.map(k => k.style.translate);
  assert.ok(moved[0] && moved[0] !== '0px', `the top bar moves (${moved[0]})`);
  assert.deepEqual(moved, [moved[0], moved[0], moved[0]], 'top bar, messages and message box move by the same amount');
  assert.ok(Number(h.thread.style.opacity) < 1, 'the whole chat fades as before');
  h.release(30);
  assert.deepEqual(h.kids.map(k => k.style.translate), ['', '', ''], 'a short drag puts every piece back');
  assert.deepEqual(h.kids.map(k => k.style.transition), ['', '', ''], 'no inline transition outlives the swipe');
  assert.equal(h.thread.style.opacity, '', 'no leftover fade');
});

test('a repaint while the finger rests keeps the new pieces where the finger put them', () => {
  const h = harness({ doc: true });
  h.hold(100);
  const at = h.kids[0].style.translate, fresh = h.repaint();
  assert.deepEqual(fresh.children.map(k => k.style.translate), [at, at, at], 'the repainted top bar, messages and message box stay moved');
  assert.equal(fresh.style.transform, '');
  h.release(30);
  assert.deepEqual(fresh.children.map(k => k.style.translate), ['', '', ''], 'and come back on release');
});

test('in a browser tab the thread itself still moves, as before', () => {
  const h = harness({ doc: false });
  h.hold(100);
  assert.match(h.thread.style.transform, /translateX\(\d+(\.\d+)?px\)/);
  assert.deepEqual(h.kids.map(k => k.style.translate), [undefined, undefined, undefined]);
  h.release(30);
  assert.equal(h.thread.style.transform, '');
});
