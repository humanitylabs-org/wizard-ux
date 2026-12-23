// A tap on the chat composer's Send sends on the touch itself (wizard-ux issue 3211: "In an existing iPhone chat, the
// Send arrow looked enabled with a multiline draft and the keyboard open. Tapping it gave no visible feedback, and no
// send request reached the server."). iPhone Safari can withhold the click that follows a tap; Send used to wait for
// that click. The real bindSendTap lines of core/chats-bind.js, run on a fake root. Browser proof:
// tests/qa-send-tap-release.cjs (phone 390x844, desktop 1440x900 and 900x800; QA_EXPECT=broken on main).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-bind.js', import.meta.url), 'utf8');
const from = src.indexOf('  const SEND_TAP = '), to = src.indexOf('  /* Words from outside', from);
assert.ok(from > 0 && to > from, 'bindSendTap is in core/chats-bind.js');

function harness() {
  const on = {}, submits = [];
  const rect = { left: 340, right: 380, top: 720, bottom: 760 };
  const mk = () => {
    const classes = new Set();
    const btn = { disabled: false, isConnected: true, classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
      getBoundingClientRect: () => rect, closest: sel => sel.includes('ch-send') ? btn : null };
    return btn;
  };
  const field = { matches: s => s.includes('textarea'), blurred: 0, blur() { this.blurred++; } };
  const form = { isConnected: true, requestSubmit: b => submits.push(b), contains: n => n === field };
  const btn = mk(); btn.form = form;
  const doc = { activeElement: field, elementFromPoint: () => null };
  const root = { addEventListener: (t, fn) => { on[t] = fn; } };
  const ctx = vm.createContext({ document: doc, Math });
  vm.runInContext(src.slice(from, to) + '\nthis.bindSendTap = bindSendTap;', ctx);
  ctx.bindSendTap(root);
  const touch = (x = 360, y = 740) => ({ identifier: 7, clientX: x, clientY: y });
  const ev = (type, extra = {}) => {
    const e = { type, target: extra.target || btn, cancelable: true, defaultPrevented: false, prevented: 0, touches: [], changedTouches: [], ...extra };
    e.preventDefault = () => { e.prevented++; e.defaultPrevented = true; };
    on[type](e); return e;
  };
  return { on, submits, btn, form, field, doc, ev, touch, mk };
}

test('a finger down and up on Send submits the composer once, and the click that may follow is cancelled', () => {
  const h = harness();
  h.ev('touchstart', { touches: [h.touch()] });
  assert.ok(h.btn.classList.contains('is-pressing'), 'Send shows it is pressed under the finger');
  const end = h.ev('touchend', { changedTouches: [h.touch(362, 742)] });
  assert.equal(h.submits.length, 1, 'one submit, through the form (the same path a click takes)');
  assert.equal(h.submits[0], h.btn);
  assert.equal(end.prevented, 1, 'no click follows: nothing goes twice');
  assert.ok(!h.btn.classList.contains('is-pressing'));
  assert.equal(h.field.blurred, 1, 'the field is left as a click left it');
});

test('a slide, a second finger, a disabled Send or a scrolling page sends nothing from here', () => {
  const slide = harness();
  slide.ev('touchstart', { touches: [slide.touch()] });
  slide.ev('touchmove', { touches: [slide.touch(330, 700)] });
  assert.ok(!slide.btn.classList.contains('is-pressing'));
  const e1 = slide.ev('touchend', { changedTouches: [slide.touch(330, 700)] });
  assert.equal(slide.submits.length, 0); assert.equal(e1.prevented, 0);

  const two = harness();
  two.ev('touchstart', { touches: [two.touch(), { identifier: 8, clientX: 10, clientY: 10 }] });
  two.ev('touchend', { changedTouches: [two.touch()] });
  assert.equal(two.submits.length, 0);

  const off = harness(); off.btn.disabled = true;
  off.ev('touchstart', { touches: [off.touch()] }); off.ev('touchend', { changedTouches: [off.touch()] });
  assert.equal(off.submits.length, 0);

  const scrolling = harness();
  scrolling.ev('touchstart', { touches: [scrolling.touch()] });
  const e2 = scrolling.ev('touchend', { cancelable: false, changedTouches: [scrolling.touch()] });
  assert.equal(scrolling.submits.length, 0, 'an uncancelable end leaves the send to the browser\'s own click');
  assert.equal(e2.prevented, 0);

  const handled = harness();
  handled.ev('touchstart', { touches: [handled.touch()] });
  handled.ev('touchend', { defaultPrevented: true, changedTouches: [handled.touch()] });
  assert.equal(handled.submits.length, 0, 'an end already handled is not sent again');
});

test('a repaint that replaced Send under the finger still sends through the Send now there', () => {
  const h = harness();
  h.ev('touchstart', { touches: [h.touch()] });
  h.btn.isConnected = false;
  const fresh = h.mk(); fresh.form = h.form;
  h.doc.elementFromPoint = () => fresh;
  h.ev('touchend', { changedTouches: [h.touch()] });
  assert.deepEqual(h.submits, [fresh]);
});

test('a touch elsewhere is left alone', () => {
  const h = harness();
  const other = { closest: () => null };
  h.ev('touchstart', { target: other, touches: [h.touch(20, 20)] });
  const e = h.ev('touchend', { target: other, changedTouches: [h.touch(20, 20)] });
  assert.equal(h.submits.length, 0); assert.equal(e.prevented, 0);
});

// The tap's submit skips the click, so the "Paused while WizardOS updates" guard must hold the submit itself, for the
// Incognito form as well as the chat forms (the code review on the first try of this change).
test('while WizardOS updates, a submitted Incognito or chat form is held, with the draft kept', () => {
  const os = readFileSync(new URL('../web/core/os-update-flow.js', import.meta.url), 'utf8');
  const a = os.indexOf('  const paused = () =>'), b = os.indexOf('  // Esc / Back on the open Updating panel', a);
  assert.ok(a > 0 && b > a, 'the pause guard is in core/os-update-flow.js');
  const on = {}, toasts = [];
  const ctx = vm.createContext({ document: { documentElement: { dataset: { wosUpdating: '1' } } }, toast: (i, t) => toasts.push(t), PAUSED: 'Paused while WizardOS updates',
    CustomEvent: class {}, window: { addEventListener: (t, fn) => { (on[t] ||= []).push(fn); }, dispatchEvent() {} } });
  vm.runInContext(os.slice(a, b), ctx);
  const form = attr => ({ closest: sel => sel.split(',').map(s => s.trim()).includes(`form[${attr}]`) ? {} : null });
  for (const attr of ['data-incog-form', 'data-chform']) {
    const e = { target: form(attr), stopped: 0, preventDefault() { this.stopped++; }, stopImmediatePropagation() {} };
    on.submit.forEach(fn => fn(e));
    assert.equal(e.stopped, 1, `${attr}: held while updating`);
  }
  assert.equal(toasts.length, 2);
  assert.match(toasts[0], /draft is kept/);
});
