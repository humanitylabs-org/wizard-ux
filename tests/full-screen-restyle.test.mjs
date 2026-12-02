// Phone full screen with a visible way out (wizard-ux issue 2300, switch wizard/full-screen-restyle, off by default).
// Runs the shell's real syncImmersive (sliced from web/app.js, as tests/thread-no-bar.test.mjs does) against a fake
// #device: with the switch on, the first three entries mark #device imm-hint-on (the opaque "Swipe up to exit" hint above
// the bottom handle) and never toast over the content; with it off, today's toast for the first three entries, unchanged.
// The browser proof of the capsule, hint, handle, orb and every way out is tests/qa-full-screen-restyle.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const from = app.indexOf('  function threadOpenSolo(d) {'), to = app.indexOf('  /* Full-screen Chats (James, 10 Oct)');
assert.ok(from > 0 && to > from, 'syncImmersive is in app.js');
const code = app.slice(from, to);

function shell(tweaks) {
  const cls = new Set(['device']), saved = {}, toasts = [], timers = [];
  const device = { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: c => cls.has(c), add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)) }, get offsetWidth() { return 0; } };
  const ctx = { device, desks: [{ wins: ['n'], full: false, focus: 'n' }], idx: 0, W: { n: { id: 'n', app: 'notes' } }, immOn: false, immTipT: 0, V: { kind: '', state: 'idle' }, FIELDS: null,
    store: { get: (k, d) => (k in saved ? saved[k] : d), set: (k, v) => { saved[k] = v; } }, toast: (i, t) => toasts.push(t), trackCornerLift() {}, shareCutout() {},
    setTimeout: f => { timers.push(f); return timers.length; }, clearTimeout() {}, window: {}, document: { documentElement: { dataset: { tweaks } } } };
  ctx.CHATS = { isHosted: () => false };
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.sync = syncImmersive;', ctx);
  const enter = () => { ctx.desks[0].full = true; ctx.sync(); const on = { hint: cls.has('imm-hint-on'), immersive: cls.has('immersive') }; ctx.desks[0].full = false; ctx.sync(); return on; };
  return { ctx, cls, saved, toasts, timers, enter };
}

test('switch on: the first three entries show the hint above the handle, never a toast; the fourth shows neither', () => {
  const s = shell('wizard/thread-tracker wizard/full-screen-restyle');
  const seen = [1, 2, 3, 4].map(() => s.enter());
  assert.deepEqual(seen.map(x => x.immersive), [true, true, true, true]);
  assert.deepEqual(seen.map(x => x.hint), [true, true, true, false], 'hint on entries 1-3 only');
  assert.deepEqual(s.toasts, [], 'no toast over the content');
  assert.equal(s.saved.immHints, 3, 'its own count');
  assert.equal(s.saved.immTips, undefined, 'the old toast count is left alone');
});

test('switch on: the hint goes after a few seconds and when leaving', () => {
  const s = shell('wizard/full-screen-restyle');
  s.ctx.desks[0].full = true; s.ctx.sync();
  assert.ok(s.cls.has('imm-hint-on'));
  s.timers.at(-1)(); // the 3.6 s timer
  assert.equal(s.cls.has('imm-hint-on'), false, 'gone after the timer');
  s.ctx.desks[0].full = false; s.ctx.sync(); s.ctx.desks[0].full = true; s.ctx.sync();
  assert.ok(s.cls.has('imm-hint-on'), 'second entry');
  s.ctx.desks[0].full = false; s.ctx.sync();
  assert.equal(s.cls.has('imm-hint-on'), false, 'leaving takes it away at once');
});

test('switch off: today exactly, the toast on the first three entries and no hint', () => {
  for (const tweaks of [undefined, '', 'wizard/thread-tracker']) {
    const s = shell(tweaks);
    const seen = [1, 2, 3, 4].map(() => s.enter());
    assert.deepEqual(seen.map(x => x.hint), [false, false, false, false], 'no hint');
    assert.deepEqual(s.toasts, Array(3).fill('Pinch in or swipe up from the bottom to exit full screen'), 'the toast, three times');
    assert.equal(s.saved.immTips, 3); assert.equal(s.saved.immHints, undefined);
  }
});
