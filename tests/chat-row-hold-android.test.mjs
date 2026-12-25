// A hold on a Chats row in the Android app's WebView (wizard-ux issue 3181, kick-back 21 Dec 2026: James held a chat
// and got "no preview"). Android's own long-press (~400 ms) can fire `contextmenu` and/or `pointercancel` before the
// shell's 480 ms timer, and a busy page can run that timer after the lift. Each is still the hold: the row's menu
// (and its peek) opens once. A scroll (an early cancel, or a finger that moved) and a tap never open it.
// The real gesture code (web/core/chats-swipe.js) runs in node:vm on a mini-dom row with a hand-driven clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument } from './fixtures/mini-dom.mjs';
import { runPart, scoped } from './fixtures/r5B-parts.mjs';

const ROW_MENU = '.ch-list [data-chopen], .ch-list .ch-notif-row[data-chnotif], .ch-list [data-chchan]';

// clock: events carry timeStamp, on a performance clock; native: the Android app's bridge is there.
function holdWorld({ clock: stamped = false, native = false } = {}) {
  const doc = scoped(createDocument());
  doc.documentElement.dataset.skin = 'nebula'; doc.documentElement.dataset.shell = 'phone';
  doc.body.innerHTML = '<div data-chats="w1"><div class="ch-list"><div class="ch-scroll"><div class="ch-row-wrap"><div class="ch-row" data-chopen="s1">Plan the trip</div></div></div></div></div>';
  const calls = [], chatVars = { swipeOpen: null, lp: null, lpHeld: null, lpUntil: 0 };
  let now = 1000, seq = 0; const timers = new Map();
  const clock = { now: () => now }, told = [];
  const given = {
    chatVars, CH: { w1: {} }, ROW_MENU, esc: s => String(s), LIVE: { session: () => ({ title: 'Plan the trip' }), warm: () => {} },
    threadActions: () => [], ACT: {}, threadAct: () => {}, openRowSheet: (...a) => calls.push(['openRowSheet', ...a]),
    rowMenu: (wid, row, peek) => calls.push(['rowMenu', wid, row.dataset.chopen, peek]), repaintList: () => {}, rowOf: () => ({}), vib: () => {},
    readGuard: () => ({ touches: new Set() }),
  };
  const ctx = { document: doc, window: { WizCore: { chatsParts: {} }, WizComposerInput: { bind() {} } }, Date: { now: clock.now }, Math, String,
    setTimeout: (f, ms) => { const n = ++seq; timers.set(n, { f, at: now + (ms || 0) }); return n; }, clearTimeout: n => { timers.delete(n); }, requestAnimationFrame: f => f() };
  const { out } = runPart('web/core/chats-swipe.js', 'chatsParts', 'swipe', given, ctx);
  if (stamped) ctx.window.performance = { now: () => now };
  if (native) { ctx.window.WizardOSNative = { longPressMs: () => 300 }; ctx.window.WizCore.phoneReport = (...a) => told.push(a); given.track = doc.body; }
  out.bindLate({ idOf: t => t.closest('[data-chats]')?.dataset.chats || '', elOf: () => doc.body.firstElementChild });
  out.bindGestures(doc.querySelector('[data-chats]'));
  const row = doc.querySelector('.ch-row');
  const ev = (type, { x = 200, y = 20, pointerType = 'touch', ago = 0 } = {}) => {
    const e = { type, bubbles: true, cancelable: true, button: 0, pointerType, pointerId: 7, clientX: x, clientY: y, defaultPrevented: false, ...(stamped ? { timeStamp: now - ago } : {}), preventDefault() { this.defaultPrevented = true; } };
    row.dispatchEvent(e); return e;
  };
  // Move the clock; run the timers that are due (late: they run only when the page gets to them).
  const wait = (ms, { run = true } = {}) => { now += ms; if (!run) return; for (const [n, t] of [...timers]) if (t.at <= now) { timers.delete(n); t.f(); } };
  const menus = () => calls.filter(c => c[0] === 'rowMenu');
  return { ev, wait, menus, chatVars, told };
}

test('the plain timer still opens the menu once (desktop browser and most phones)', () => {
  const w = holdWorld(); w.ev('pointerdown'); w.wait(480); w.ev('pointerup');
  assert.deepEqual(w.menus(), [['rowMenu', 'w1', 's1', undefined]]);
  assert.equal(w.chatVars.lpHeld, null); assert.ok(w.chatVars.lpUntil > 0, 'the lift is not a tap');
});

// owner-correction: humanitylabs-org/wizard-ux#3181 · 2026-12-21 · "Not working for me, no preview"
test('Android long-press: contextmenu at 400 ms opens the menu at once; the cancel after it changes nothing', () => {
  const w = holdWorld(); w.ev('pointerdown'); w.wait(400);
  const cm = w.ev('contextmenu'); assert.ok(cm.defaultPrevented, 'no native menu');
  assert.equal(w.menus().length, 1, 'opened by Android\'s long-press, not dropped');
  w.ev('pointercancel'); w.wait(200);
  assert.equal(w.menus().length, 1, 'exactly once');
  assert.equal(w.chatVars.lpHeld, null); assert.ok(w.chatVars.lpUntil > 1000, 'the lift is guarded');
});

// owner-correction: humanitylabs-org/wizard-ux#3181 · 2026-12-21 · "Not working for me, no preview"
test('Android long-press: pointercancel at 400 ms (with or without contextmenu after it) opens the menu once', () => {
  const a = holdWorld(); a.ev('pointerdown'); a.wait(400); a.ev('pointercancel'); a.wait(200);
  assert.equal(a.menus().length, 1);
  const b = holdWorld(); b.ev('pointerdown'); b.wait(400); b.ev('pointercancel'); b.ev('contextmenu'); b.wait(200);
  assert.equal(b.menus().length, 1);
  assert.equal(b.chatVars.lpHeld, null);
});

test('a busy page: the lift after 480 ms whose timer has not run yet still opens the menu', () => {
  const w = holdWorld(); w.ev('pointerdown'); w.wait(560, { run: false }); w.ev('pointerup'); w.wait(0);
  assert.equal(w.menus().length, 1);
  assert.ok(w.chatVars.lpUntil > 1560, 'the click that follows the lift is swallowed');
});

test('a scroll, a moved finger and a tap never open it', () => {
  const scroll = holdWorld(); scroll.ev('pointerdown'); scroll.wait(120); scroll.ev('pointercancel'); scroll.wait(600);
  assert.equal(scroll.menus().length, 0, 'an early cancel is the browser scrolling');
  const moved = holdWorld(); moved.ev('pointerdown'); moved.ev('pointermove', { x: 200, y: 31 }); moved.wait(400); moved.ev('pointercancel'); moved.wait(200);
  assert.equal(moved.menus().length, 0, 'a finger that moved is not a hold');
  const tap = holdWorld(); tap.ev('pointerdown'); tap.wait(120); tap.ev('pointerup'); tap.wait(600);
  assert.equal(tap.menus().length, 0);
  const mouse = holdWorld(); mouse.ev('pointerdown', { pointerType: 'mouse' }); mouse.wait(100); mouse.ev('pointerup', { pointerType: 'mouse' }); mouse.ev('contextmenu', { pointerType: 'mouse' });
  assert.equal(mouse.menus().length, 1, 'a right-click opens it as before');
});

// owner-correction: humanitylabs-org/wizard-ux#3181 · 2026-12-21 · "Not working for me, no preview"
test('the real WebView order (emulator log): timer 480 ms -> menu, contextmenu ~500 ms, pointercancel: one menu, for a finger and a pen', () => {
  for (const pointerType of ['touch', 'pen', '']) {
    const w = holdWorld(); w.ev('pointerdown', { pointerType }); w.wait(480);
    assert.equal(w.menus().length, 1, `${pointerType || 'unknown'}: the timer opened it`);
    w.wait(20); const cm = w.ev('contextmenu', { pointerType }); assert.ok(cm.defaultPrevented, 'no native menu');
    w.wait(80); w.ev('pointercancel', { pointerType }); w.wait(200);
    assert.equal(w.menus().length, 1, `${pointerType || 'unknown'}: Android's own contextmenu after the hold opens no second menu`);
  }
});

test('a mouse: a second right-click right after a mouse hold still opens the menu', () => {
  const w = holdWorld(); w.ev('pointerdown', { pointerType: 'mouse' }); w.wait(480); w.ev('pointerup', { pointerType: 'mouse' });
  assert.equal(w.menus().length, 1); w.wait(50); w.ev('contextmenu', { pointerType: 'mouse' });
  assert.equal(w.menus().length, 2, 'a right-click is its own ask');
});

// owner-correction: humanitylabs-org/wizard-ux#3181 · 2026-12-25 · "Not seeing it"
test('a short Touch and hold delay: Android\'s contextmenu at 200-340 ms opens the menu once, whatever cancels after it', () => {
  for (const ms of [200, 250, 310, 340]) for (const after of [['pointercancel'], [], ['pointercancel', 'contextmenu']]) {
    const w = holdWorld(); w.ev('pointerdown'); w.wait(ms); w.ev('contextmenu'); for (const e of after) w.ev(e); w.wait(600);
    assert.equal(w.menus().length, 1, `${ms} ms, then ${after.join('+') || 'nothing'}`);
  }
  const first = holdWorld(); first.ev('pointerdown'); first.wait(250); first.ev('pointercancel'); first.ev('contextmenu'); first.wait(600);
  assert.equal(first.menus().length, 1, 'the cancel may come first');
});

test('a page that learns of the finger late counts the hold from when the finger landed', () => {
  // The finger landed 300 ms before the page got to it; the cancel comes 100 ms later: a 400 ms hold.
  const w = holdWorld({ clock: true }); w.ev('pointerdown', { ago: 300 }); w.wait(100); w.ev('pointercancel'); w.wait(600);
  assert.equal(w.menus().length, 1);
  const timer = holdWorld({ clock: true }); timer.ev('pointerdown', { ago: 300 }); timer.wait(179); assert.equal(timer.menus().length, 0); timer.wait(1); assert.equal(timer.menus().length, 1, '480 ms after the finger landed');
  // A quick tap on a stalled page: both events arrive 900 ms late, 80 ms apart. Never a hold.
  const tap = holdWorld({ clock: true }); tap.ev('pointerdown', { ago: 900 }); tap.ev('pointerup', { ago: 820 }); tap.wait(600);
  assert.equal(tap.menus().length, 0);
});

test('the Android app tells the box what a hold did, once per kind twice at most, with no row text; a tap and a browser send nothing', () => {
  const w = holdWorld({ native: true });
  const done = () => w.wait(1000);
  for (let i = 0; i < 3; i++) { w.ev('pointerdown'); w.wait(300); w.ev('contextmenu'); w.ev('pointercancel'); done(); }
  assert.equal(w.told.length, 2, 'the third of the same kind is not told again');
  const [id, method, r] = w.told[0];
  assert.deepEqual([id, method, r.decision, r.why, r.kind, r.longPressMs], ['web-chats-hold', 'chats.hold', 'opened', 'contextmenu', 'thread', 300]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.marks)), { pointerdown: 0, contextmenu: 300, menu: 300, pointercancel: 300 });
  w.ev('pointerdown'); w.wait(300); w.ev('pointercancel'); done();
  assert.deepEqual([w.told[2][2].decision, w.told[2][2].why], ['dropped', 'cancelled'], 'a dropped hold says which branch dropped it');
  w.ev('pointerdown'); w.wait(80); w.ev('pointerup'); done();
  assert.equal(w.told.length, 3, 'a tap sends nothing');
  assert.doesNotMatch(JSON.stringify(w.told), /Plan the trip|s1/);
  const web = holdWorld(); web.ev('pointerdown'); web.wait(480); web.ev('pointerup'); web.wait(1000); assert.equal(web.told.length, 0);
});

test('the real WebView stamps its contextmenu with the finger\'s landing (emulator, 25 Dec 2026): still a hold, told with its real time and the lift', () => {
  const w = holdWorld({ clock: true, native: true });
  w.ev('pointerdown', { ago: 20 }); w.wait(230); w.ev('contextmenu', { ago: 251 }); assert.equal(w.menus().length, 1, 'stamped 1 ms before the landing');
  w.wait(1000); assert.equal(w.told.length, 0, 'the finger is still down');
  w.ev('pointerup'); w.wait(0);
  assert.equal(w.menus().length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(w.told[0][2].marks)), { pointerdown: 0, contextmenu: 250, menu: 250, pointerup: 1250 });
});

test('a WebView whose long-press sends only a cancel (emulator, Android 14): stamped with the landing it is the hold, also on a busy page; a scroll\'s cancel is not', () => {
  const w = holdWorld({ clock: true, native: true }); w.ev('pointerdown', { ago: 25 }); w.wait(200); w.ev('pointercancel', { ago: 226 }); w.wait(1000);
  assert.equal(w.menus().length, 1); assert.deepEqual([w.told[0][2].why, w.told[0][2].marks.pointercancel], ['long-press-cancel', 225]);
  const busy = holdWorld({ clock: true }); busy.ev('pointerdown', { ago: 304 }); busy.wait(2); busy.ev('pointercancel', { ago: 306 }); busy.wait(600);
  assert.equal(busy.menus().length, 1, 'both events reach a busy page together');
  const scroll = holdWorld({ clock: true }); scroll.ev('pointerdown', { ago: 5 }); scroll.wait(200); scroll.ev('pointercancel'); scroll.wait(600);
  assert.equal(scroll.menus().length, 0);
});
