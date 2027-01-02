// The iPhone's left-edge swipe is Wizard's own Back (wizard-ux issue 3404): Safari's own swipe covered Chats and Messages
// with a blank picture for about two seconds. Runs the real core/edge-back.js on a fake window; the browser proof, real
// touches in the real shells, is tests/qa-edge-back.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { commits } from '../web/core/swipe-intent.js';
const src = readFileSync(new URL('../web/core/edge-back.js', import.meta.url), 'utf8');
const services = readFileSync(new URL('../web/core/app-services.js', import.meta.url), 'utf8');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile Safari/604.1';

function page({ ua = IPHONE, touchPoints = 5, extra = {} } = {}) {
  const on = {}, st = { backs: 0, sent: [], t: 0, frames: 0 };
  class Ev { constructor(type, o) { Object.assign(this, { type }, o); } }
  const win = { navigator: { userAgent: ua, maxTouchPoints: touchPoints }, performance: { now: () => st.t }, document: {}, setTimeout: fn => fn(), Event: Ev, PointerEvent: Ev, MouseEvent: Ev,
    addEventListener: (t, fn) => { (on[t] ||= []).push(fn); }, requestAnimationFrame: () => ++st.frames, cancelAnimationFrame() {}, getComputedStyle: n => ({ overflowY: n.overflowY || 'visible' }), ...extra };
  win.window = win; win.document.scrollingElement = { scrollTop: 0, scrollHeight: 100, clientHeight: 100 };
  vm.runInNewContext(src, win);
  const el = (o = {}) => ({ nodeType: 1, isConnected: true, parentElement: null, closest: s => (o.is && s.includes(o.is) ? {} : null), dispatchEvent: e => { st.sent.push(e.type); st.gone = e.changedTouches?.map(t => t.identifier); }, ...o });
  const fire = (type, e) => { for (const fn of on[type] || []) fn(e); return e; };
  const ev = (x, y, target) => ({ touches: [{ identifier: 7, clientX: x, clientY: y }], changedTouches: [{ identifier: 7, clientX: x, clientY: y }], target, timeStamp: st.t, cancelable: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; } });
  const swipe = (x, dx, dy, ms, target = el(), mid) => {
    const first = fire('touchstart', ev(x, 400, target)); mid?.();
    for (let i = 1; i <= 8; i++) { st.t += ms / 8; fire('touchmove', ev(x + dx * i / 8, 400 + dy * i / 8, target)); }
    fire('touchend', { ...ev(x + dx, 400 + dy, target), type: 'touchend' }); return first.defaultPrevented;
  };
  return { api: win.WizEdgeBack, st, swipe, el, install: o => win.WizEdgeBack.install({ back: () => { st.backs++; }, ...o }) };
}

test('a swipe from the iPhone\'s left edge is kept from Safari and is one Back step', () => {
  const p = page(); assert.equal(p.install(), true); assert.equal(p.install(), false, 'once per document');
  assert.equal(p.swipe(5, 250, 4, 240), true, 'the touch is kept from the browser'); assert.equal(p.st.backs, 1);
  assert.deepEqual(p.st.sent, ['touchcancel'], 'the row under the finger lets go');
  assert.deepEqual([...p.st.gone], [7], 'and hears which finger left, so Chats stops holding its list still');
  assert.equal(p.api.lately(), true, 'a popstate right after it is the same swipe'); p.st.t += 1000; assert.equal(p.api.lately(), false);
  assert.equal(p.swipe(60, 250, 4, 240), false, 'away from the edge the page keeps its own gestures'); assert.equal(p.st.backs, 1);
});
test('short, upward and field drags are not Back; a tap is still a tap and a drag still scrolls', () => {
  const p = page(); p.install();
  p.swipe(5, 60, 2, 400); assert.equal(p.st.backs, 0);
  p.st.sent = []; p.swipe(5, 2, 1, 80); assert.deepEqual(p.st.sent, ['click']);
  p.st.sent = []; p.swipe(5, 2, 1, 900); assert.deepEqual(p.st.sent, [], 'a long press is no tap');
  const list = p.el({ overflowY: 'auto', scrollHeight: 900, clientHeight: 300, scrollTop: 400 }); p.swipe(5, 4, 200, 300, list);
  assert.equal(list.scrollTop, 200); assert.equal(p.st.frames, 1, 'let go while moving, it coasts on'); assert.equal(p.st.backs, 0);
  assert.equal(p.swipe(5, 250, 2, 240, p.el({ is: 'textarea' })), false, 'a text field keeps its touches'); assert.equal(p.st.backs, 0);
});
test('a gesture that follows the finger itself (the open chat, a layout\'s drawer) is the only one that acts', () => {
  const p = page(); p.install();
  p.swipe(5, 250, 4, 240, p.el(), () => p.api.follow()); assert.equal(p.st.backs, 0); assert.equal(p.api.lately(), true);
  const d = page({ extra: { WosSkinHost: { claimedLately: () => true } } }); d.install(); d.swipe(5, 250, 4, 240); assert.equal(d.st.backs, 0);
});
test('the shell says how much of the edge strip an app\'s frame covers: its place on screen and Text size count', () => {
  const p = page({ extra: { getComputedStyle: n => ({ zoom: n.zoom }) } }), at = (left, zoom = '1', width = 390) => p.api.reach({ zoom, getBoundingClientRect: () => ({ left, width }) });
  assert.equal(at(0), 30); assert.equal(at(0, '1.25'), 24, 'larger text: fewer of its own px'); assert.equal(at(0, '0.9'), 33.3);
  assert.equal(at(12), 18, 'behind a narrow rim'); assert.equal(at(320), 0, 'a pane mid-screen'); assert.equal(at(-40), 30); assert.equal(at(0, '1', 0), 0, 'not shown');
});
test('an app in a pane mid-screen (iPad) and controls that need the browser\'s own click keep their touches', () => {
  let reach = 0; const p = page(); p.install({ reach: () => reach });
  assert.equal(p.swipe(5, 250, 4, 240), false); assert.equal(p.st.backs, 0);
  reach = 30; assert.equal(p.swipe(5, 250, 4, 240), true); assert.equal(p.st.backs, 1);
  for (const is of ['.wdl', '.wos-share', '.home-pin-backdrop', '[data-own-confirm]', 'audio', 'video', '[data-real-tap]']) assert.equal(p.swipe(5, 2, 1, 80, p.el({ is })), false, is);
});
test('only iOS browsers: Android, the desktop and the iPhone app keep their own Back', () => {
  for (const o of [{ ua: 'Mozilla/5.0 (Linux; Android 15) Chrome/158 Mobile Safari/537.36' }, { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', touchPoints: 0 }, { extra: { Capacitor: {} } }, { extra: { webkit: { messageHandlers: { bridge: {} } } } }]) {
    const p = page(o); assert.equal(p.api.on, false); assert.equal(p.install(), false); assert.equal(p.swipe(5, 250, 4, 240), false); assert.equal(p.st.backs, 0);
  }
  assert.equal(page({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }).api.on, true, 'an iPad says it is a Mac');
});
test('the edge swipe goes back exactly when a swipe anywhere else does (swipe-intent.js)', () => {
  for (let dx = 40; dx <= 200; dx += 8) for (const dy of [0, 20, 49, 55]) for (const ms of [60, 130, 200, 600]) {
    const p = page(); p.install(); p.swipe(5, dx, dy, ms);
    assert.equal(p.st.backs, commits(dx, dy, ms) ? 1 : 0, JSON.stringify({ dx, dy, ms }));
  }
});
test('the shared history guard: a popstate under the edge swipe re-arms the guard and is no second step', () => {
  const from = services.indexOf('  function guardBack(step, toast) {'), body = services.slice(from, services.indexOf('\n  }\n', from) + 5);
  let steps = 0, pushes = 0, late = true, pop = null;
  const ctx = { window: { WizEdgeBack: { install() {}, lately: () => late } }, document: { addEventListener() {} }, navigator: {}, VERSION: 1, rootArm: null, setTimeout, history: { state: null, pushState() { pushes++; } }, addEventListener: (t, fn) => { if (t === 'popstate') pop = fn; } };
  vm.runInNewContext(body + ';guardBack(go);', { ...ctx, go: () => { steps++; return true; } });
  pop({ state: null }); assert.deepEqual([steps, pushes], [0, 1]); late = false; pop({ state: null }); assert.deepEqual([steps, pushes], [1, 2]);
});
