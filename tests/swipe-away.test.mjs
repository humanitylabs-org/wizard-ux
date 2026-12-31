// Swipe a pop-up away (wizard-ux issue 2596; on for everyone): the shared gesture in web/core/swipe-away.js,
// run for real in a vm with a small fake element and clock. The Downloads banner and sheet keep their own tests
// (tests/downloads.test.mjs, which now loads this module too); the browser proof with real touches and a real mouse is
// tests/qa-swipe-away.cjs.
// Run: node --test tests/swipe-away.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../web/core/swipe-away.js', import.meta.url), 'utf8');

function load({ shell = 'phone', innerHeight = 900 } = {}) {
  let now = 1000; const timers = new Map(); let seq = 0;
  const html = { dataset: { shell } };
  const wl = {};
  const window = { innerWidth: 412, innerHeight, addEventListener: (k, f) => { (wl[k] ||= new Set()).add(f); }, removeEventListener: (k, f) => { wl[k]?.delete(f); },
    fire: (k, ev) => [...(wl[k] || [])].forEach(f => f({ type: k, pointerId: 1, ...ev })), listening: k => (wl[k]?.size || 0) };
  const ctx = { window, document: { documentElement: html }, performance: { now: () => now },
    setTimeout: (f, ms) => { timers.set(++seq, { f, at: now + ms }); return seq; }, clearTimeout: id => { timers.delete(id); }, Date, Math, Object, String };
  vm.runInNewContext(SRC, ctx);
  const run = ms => { now += ms; for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (t.at <= now && timers.has(id)) { timers.delete(id); t.f(); } };
  return { S: window.WizCore.swipeAway, html, run, window, tick: ms => { now += ms; } };
}
function el({ top = 800, height = 48 } = {}) {
  const ls = {}; const cls = new Set();
  return { ls, style: {}, offsetWidth: 300, captured: null,
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) },
    getBoundingClientRect: () => ({ top, height }),
    setPointerCapture(id) { this.captured = id; },
    addEventListener(t, f, o) { (ls[t] ||= []).push({ f, capture: o === true }); },
    fire(t, ev = {}) { const e = { type: t, isTrusted: true, pointerId: 1, button: 0, clientX: 0, clientY: 0, stopped: false, prevented: false, ...ev,
      stopImmediatePropagation() { this.stopped = true; }, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
      for (const l of [...(ls[t] || [])].sort((a, b) => b.capture - a.capture)) { if (e.stopped) break; l.f(e); } return e; } };
}
// A finger from (x, y) by (dx, dy) in `steps` moves, `ms` apart.
function drag(e, tick, x, y, dx, dy, { steps = 10, ms = 16, type = 'pointerup' } = {}) {
  e.fire('pointerdown', { clientX: x, clientY: y });
  for (let i = 1; i <= steps; i++) { tick(ms); e.fire('pointermove', { clientX: x + dx * i / steps, clientY: y + dy * i / steps }); }
  e.fire(type, { clientX: x + dx, clientY: y + dy });
}

test('a long sideways drag follows the finger, flies out and dismisses once; the click that ends it is swallowed', () => {
  const { S, tick } = load(); const e = el(); let gone = 0, clicks = 0;
  e.addEventListener('click', () => { clicks++; });
  S(e, { y: 'none', onDismiss: () => { gone++; } });
  e.fire('pointerdown', { clientX: 100, clientY: 820 });
  tick(16); e.fire('pointermove', { clientX: 160, clientY: 822 });
  assert.equal(e.style.translate, '60px 0px', 'on the frame of the move it is under the finger (y locked: none)');
  assert.ok(+e.style.opacity < 1 && +e.style.opacity >= 0.4, 'it fades as it goes');
  assert.equal(e.captured, 1, 'the press is captured once it is a drag');
  tick(300); e.fire('pointermove', { clientX: 220, clientY: 820 }); e.fire('pointerup', { clientX: 220, clientY: 820 });
  assert.equal(gone, 1);
  assert.equal(e.style.translate, '412px 0px', 'flies off to the side it was thrown');
  assert.equal(e.style.opacity, '0');
  const c = e.fire('click'); assert.equal(clicks, 0, 'a drag is never also a tap'); assert.ok(c.stopped && c.prevented);
});

test('Downloads numbers: a short slow drag springs back, a quick 40 px flick dismisses, slop keeps a tap a tap', () => {
  const { S, tick } = load(); let gone = 0, clicks = 0;
  const a = el(); a.addEventListener('click', () => { clicks++; }); S(a, { y: 'none', onDismiss: () => { gone++; } });
  drag(a, tick, 100, 800, 25, 0, { steps: 5, ms: 100 });
  assert.equal(gone, 0, '25 px slowly: springs back'); assert.equal(a.style.translate, '', 'back home'); assert.equal(a.style.opacity, '');
  const b = el(); S(b, { y: 'none', onDismiss: () => { gone++; } });
  drag(b, tick, 100, 800, 40, 0, { steps: 2, ms: 20 });
  assert.equal(gone, 1, '40 px in 40 ms (1 px/ms > 0.6) is a flick');
  const c = el(); c.addEventListener('click', () => { clicks++; }); S(c, { y: 'none', onDismiss: () => { gone++; } });
  drag(c, tick, 100, 800, 5, 3, { steps: 2, ms: 16 }); c.fire('click');
  assert.equal(gone, 1); assert.equal(clicks, 1, 'under the 8 px slop the press stays a normal tap'); assert.equal(c.style.translate, undefined, 'never moved');
  const d = el(); S(d, { y: 'none', onDismiss: () => { gone++; } });
  drag(d, tick, 100, 800, 150, 0, { type: 'pointercancel' });
  assert.equal(gone, 1, 'a cancelled pointer never dismisses');
});

test('directions: up only for a pop-up in the top half, never down toward the phone dock; down on the desktop bottom', () => {
  let r = load(); let gone = 0;
  const top = el({ top: 40 }); r.S(top, { y: 'edge', onDismiss: () => { gone++; } });
  drag(top, r.tick, 200, 60, 0, -110);
  assert.equal(gone, 1, 'a top toast swipes away upward');
  const bottom = el({ top: 800 }); r.S(bottom, { y: 'edge', onDismiss: () => { gone++; } });
  bottom.fire('pointerdown', { clientX: 200, clientY: 820 }); r.tick(16); bottom.fire('pointermove', { clientX: 200, clientY: 930 });
  assert.equal(bottom.style.translate, '', 'phone, bottom half: a pull down does not move it (the dock is there)');
  bottom.fire('pointerup', { clientX: 200, clientY: 930 }); assert.equal(gone, 1);
  const up = el({ top: 40 }); r.S(up, { y: 'up' });
  up.fire('pointerdown', { clientX: 200, clientY: 60 }); r.tick(16); up.fire('pointermove', { clientX: 200, clientY: 120 });
  assert.equal(up.style.translate, '', 'an up-only banner never slides down');
  r = load({ shell: 'desktop' });
  const dsk = el({ top: 800 }); r.S(dsk, { y: 'edge', onDismiss: () => { gone++; } });
  drag(dsk, r.tick, 1200, 820, 0, 120);
  assert.equal(gone, 2, 'desktop, bottom right: down puts it away');
});

test('only a real (trusted) press starts a drag; a script\'s own dispatch is ignored', () => {
  const { S, tick } = load(); const e = el(); let gone = 0;
  S(e, { onDismiss: () => { gone++; } });
  drag(e, tick, 100, 800, 200, 0, { steps: 4 }); e.fire('pointerdown', { isTrusted: false, clientX: 0, clientY: 0 });
  assert.equal(gone, 1, 'trusted drag works');
  const g = el(); S(g, { onDismiss: () => { gone++; } });
  g.fire('pointerdown', { isTrusted: false, clientX: 100, clientY: 800 }); g.fire('pointermove', { clientX: 300, clientY: 800 }); g.fire('pointerup', { clientX: 300, clientY: 800 });
  assert.equal(gone, 1, 'a synthetic press is ignored');
});

test('a finger on it pauses its timer; lifting resumes what was left (at least 1.2 s); a swipe only hides', () => {
  const { S, run } = load(); const e = el(); const t = S.timer(); let hidden = 0;
  S(e, { onHold: on => t.hold(on), onDismiss: () => { t.clear(); } });
  t.set(() => { hidden++; }, 5000);
  run(1000); e.fire('pointerdown', { clientX: 100, clientY: 800 });
  run(10000); assert.equal(hidden, 0, 'held for 10 s: still there');
  e.fire('pointerup', { clientX: 100, clientY: 800 });
  run(3900); assert.equal(hidden, 0, 'the rest of its 5 s runs from the lift');
  run(200); assert.equal(hidden, 1);
  t.set(() => { hidden++; }, 1500); run(1400); e.fire('pointerdown', { clientX: 100, clientY: 800 }); run(5000); e.fire('pointerup', { clientX: 100, clientY: 800 });
  run(1100); assert.equal(hidden, 1, 'never vanishes right under a lifting finger'); run(200); assert.equal(hidden, 2);
  t.set(() => { hidden++; }, 2000); e.fire('pointerdown', { clientX: 100, clientY: 800 });
  for (let i = 1; i <= 10; i++) { run(16); e.fire('pointermove', { clientX: 100 + i * 15, clientY: 800 }); }
  e.fire('pointerup', { clientX: 250, clientY: 800 }); run(10000);
  assert.equal(hidden, 2, 'swiped away: the timer is cleared, its hide never runs twice');
  assert.equal(e.style.translate, '', 'a pop-up that stays in the page comes back clean');
});

test('transform mode and a drag class (the Downloads banner) keep Downloads\' own styling', () => {
  const { S, tick } = load(); const e = el(); let gone = 0;
  const wasDrag = S(e, { prop: 'transform', dragClass: 'wdl-dragging', eatClick: false, onDismiss: () => { gone++; } });
  e.fire('pointerdown', { clientX: 100, clientY: 800 }); tick(16); e.fire('pointermove', { clientX: 100, clientY: 760 });
  assert.equal(e.style.transform, 'translate(0px, -40px)'); assert.ok(e.classList.contains('wdl-dragging')); assert.equal(e.style.transition, undefined, 'its CSS eases it, not inline');
  tick(500); e.fire('pointerup', { clientX: 100, clientY: 760 });
  assert.equal(gone, 0); assert.equal(e.style.transform, ''); assert.equal(e.classList.contains('wdl-dragging'), false);
  assert.equal(wasDrag(), true, 'the release of a drag is reported once to its own click handler'); assert.equal(wasDrag(), false);
});

test('a press released outside the pop-up before it became a drag still ends the hold (its timer resumes)', () => {
  const { S, run, window } = load(); const e = el(); const t = S.timer(); let hidden = 0;
  S(e, { onHold: on => t.hold(on) });
  t.set(() => { hidden++; }, 2000);
  e.fire('pointerdown', { clientX: 100, clientY: 800 });
  assert.equal(window.listening('pointerup'), 1, 'a press listens for its release anywhere');
  run(5000); assert.equal(hidden, 0, 'held');
  window.fire('pointerup', { clientX: 400, clientY: 300 });          // the mouse slid off and was released elsewhere
  assert.equal(window.listening('pointerup'), 0, 'and stops listening once it ends');
  run(2100); assert.equal(hidden, 1, 'the timer resumed and ran out');
});

// wizard-ux issue 2658: the AI apps view's tidy toast (layouts/ai-apps/parts.js tidyToastAway, used by the desktop's
// .aad-toast and the phone's .ah-toast) takes the same gesture: moved by `transform` (its CSS centres it with
// `translate`), put away by a drag, its 8 s timer paused by a press that stays. The browser proof is
// tests/qa-swipe-away.cjs (ai-desktop, ai-phone).
test('the AI apps tidy toast: a drag puts it away at once, a press that stays pauses its 8 s timer', async () => {
  const { tidyToastAway } = await import(new URL('../web/layouts/ai-apps/parts.js', import.meta.url).href);
  const { S, run, tick } = load({ shell: 'desktop' });
  const was = globalThis.WizCore; globalThis.WizCore = { ...(was || {}), swipeAway: S };
  try {
    const afters = [], after = (ms, f) => { const h = { ms, f, dead: false }; afters.push(h); return () => { h.dead = true; }; };
    const runAfters = () => { for (const h of afters.splice(0)) if (!h.dead) h.f(); };
    const e = el({ top: 760 }); e.hidden = false; let timedOut = 0;
    const t = tidyToastAway(e, after);
    t.set(() => { timedOut++; e.hidden = true; }, 8000);
    e.fire('pointerdown', { clientX: 700, clientY: 780 }); run(9000);
    assert.equal(e.hidden, false, 'a press that stays keeps it past its 8 s');
    e.fire('pointerup', { clientX: 700, clientY: 780 }); run(7900);
    assert.equal(e.hidden, false, 'the release resumes what was left of its 8 s'); run(200);
    assert.equal(e.hidden, true, 'then it goes on its own'); assert.equal(timedOut, 1);
    e.hidden = false; t.set(() => { timedOut++; e.hidden = true; }, 8000);
    drag(e, tick, 700, 780, 120, 0);
    assert.match(e.style.transform, /^translate\(\d+px, 0px\)$/, 'it flies out by transform'); assert.equal(e.style.translate, undefined, 'its own centring translate is left alone');
    assert.equal(e.style.pointerEvents, 'none', 'no click lands on it while it flies out');
    assert.deepEqual(afters.filter(h => !h.dead).map(h => h.ms), [160]); runAfters();
    assert.equal(e.hidden, true, 'hidden 160 ms after the release'); assert.equal(e.style.pointerEvents, '');
    run(9000); assert.equal(timedOut, 1, 'its own timer was stopped by the swipe');
  } finally { globalThis.WizCore = was; }
});

test('min: a pop-up at the very top goes out on a short slow drag up; a tap is still a tap (wizard-ux issue 3312)', () => {
  const { S, tick } = load(); const e = el({ top: 6, height: 28 }); let gone = 0;
  S(e, { min: 12, onDismiss: () => { gone++; } });
  drag(e, tick, 200, 20, 0, -6, { ms: 60 }); assert.equal(gone, 0, 'under the tap slop');
  drag(e, tick, 200, 20, 0, -19, { ms: 60 }); assert.equal(gone, 1);
});
