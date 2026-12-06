// A press inside an app in a Chats + Messenger column must not take the keyboard out of that app (wizard-messenger
// issue 645): the shell's focus call from a press inside an app frame (desktop-frames.js) passes { frame: true }, and
// twinFocus used to move focus to the column's <section> anyway, which blurred the frame and closed the app's open Attach menu before the
// click landed. Browser proof (1600x950, dials pinned both, both picks): tests/qa-column-frame-menu.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/desktop/desktop-twin.js', import.meta.url), 'utf8');

function load() {
  const ctx = { MutationObserver: class { observe() {} }, window: {}, document: { documentElement: { dataset: { pinned: 'both' } } }, localStorage: { getItem: () => null } };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  const twin = { left: 'w-chats', right: 'w-msg', open: { left: true, right: true }, fold: { left: false, right: false } };
  const calls = { focusInside: [], render: 0 };
  const noop = () => {};
  const t = ctx.window.WizCore.desktopParts.twin({ $$: () => [], APP: {}, APPS: [], appOf: noop, CHATS: {}, desktopVars: { W: {} }, esc: String, ico: () => '', mountWin: noop, render: () => { calls.render++; }, save: noop, stage: { addEventListener: noop }, toast: noop, twin, twinOn: () => true, twinSides: () => ['left', 'right'], uid: () => 'x', winTitle: () => '' });
  t.bindLate({ focusInside: id => calls.focusInside.push(id), framePage: noop, openApp: noop, syncChatsPane: noop });
  return { t, twin, calls };
}

test('a press inside a column app (frame: true) leaves the keyboard in the app', () => {
  const { t, calls } = load();
  assert.equal(t.twinFocus('w-msg', { frame: true }), true, 'still the column window');
  assert.deepEqual(calls.focusInside, [], 'focus is not moved to the column, so the frame keeps it');
});

test('focusing a column on purpose, or a press on the shell’s own column, still moves the keyboard into it', () => {
  const { t, calls } = load();
  assert.equal(t.twinFocus('w-msg'), true);
  assert.equal(t.twinFocus('w-chats', {}), true);
  assert.deepEqual(calls.focusInside, ['w-msg', 'w-chats']);
});

test('a folded column still unfolds on a press without stealing focus', () => {
  const { t, twin, calls } = load();
  twin.fold.right = true;
  t.twinFocus('w-msg', { frame: true });
  assert.equal(twin.fold.right, false); assert.equal(calls.render, 1); assert.deepEqual(calls.focusInside, []);
});

test('focusWin tells the column only about presses from inside its app frame', () => {
  const ctx = { addEventListener() {}, WizDesktop: { attach: () => ({}) }, document: { documentElement: { dataset: {} }, addEventListener() {} }, localStorage: { getItem: () => null } };
  ctx.window = ctx;
  ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../web/desktop/desktop-resize.js', import.meta.url), 'utf8'), ctx);
  const seen = [];
  const r = ctx.window.WizCore.desktopParts.resize({ C: { panes: {} }, desktopVars: { W: {}, ws: [], cur: 0 }, twinFocus: (id, opts) => { seen.push([id, !!opts?.frame]); return true; } });
  r.focusWin('w-msg', { scroll: false, frame: true }); r.focusWin('w-chats', { scroll: false }); r.focusWin('w-msg');
  assert.deepEqual(seen, [['w-msg', true], ['w-chats', false], ['w-msg', false]]);
});
