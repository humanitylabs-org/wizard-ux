// wizard-ux issue 2938 (switch wizard/desktop-fixed-orb): with the switch on, the AI apps desktop composer's own mic
// stands in for the orb that sat in its slot. Agent chat parity (AGENTS.md): a click on it in a main thread and in
// threads routed to a host-profile, a container and a restricted agent replies to exactly that thread (the shell's
// voice.reply carries the thread's own route), a second click sends the take, Home starts a new voice chat, and with
// the switch off the click is left to the composer's stock handler. Runs the real layouts/ai-apps/desktop-voice.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { voicePart } from '../web/layouts/ai-apps/desktop-voice.js';

function harness({ on = true, thread = null, agent = '' } = {}) {
  const calls = [], listeners = [];
  let state = 'idle';
  const el = (extra = {}) => ({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, contains: () => false, setAttribute() {}, hidden: false, isConnected: true, ...extra });
  const attrs = new Set();
  const root = { dataset: { tweaks: on ? 'wizard/desktop-fixed-orb' : '' }, hasAttribute: k => attrs.has(k), toggleAttribute: (k, v) => { if (v) attrs.add(k); else attrs.delete(k); } };
  const mic = { closest: s => s === '.ch-mic' ? mic : null };
  const win = { closest: s => s === '[data-chats]' ? { dataset: { chats: 'w1' } } : null };
  const composer = { contains: n => n === mic, closest: s => win.closest(s), querySelector: () => null };
  const doc = el();
  const api = {
    listen: (target, type, fn, capture) => { listeners.push({ target, type, fn, capture }); return () => {}; },
    on() {}, after: () => () => {}, frame: fn => fn(),
    orb: { ready: () => Promise.resolve(false), onLevel() {} },
    voice: { state: () => ({ state }), reply: (wid, sid) => { calls.push(['reply', wid, sid]); state = 'listen'; }, talk: () => { calls.push(['talk']); state = state === 'idle' ? 'listen' : 'idle'; }, onTap() {} },
  };
  const host = { windows: () => [{ id: 'w1', kind: 'chats', thread, agent }] };
  voicePart({ aadVars: { glideUntil: 0 }, api, appName: () => '', chrome: { orbIn() {}, orbHome: () => null }, closeFly() {}, closeMenu() {}, closeWs() {}, cv: el(), desks: () => [], doc, fb: el(), homeComposer: () => composer, host, lit: () => null, mainChatWindow: () => null, near: () => true, one: () => false, openWs() {}, orbAt: {}, orbBox: el(), orbBtn: el(), paintFuel() {}, paintWs() {}, pinApps: () => [], placeHome() {}, placementOf: () => null, placements: () => [], plus() {}, rail: el(), refreshPins() {}, root, rWs: el(), scene: el(), wsBtn: el() });
  const click = () => {
    let stopped = false, prevented = false;
    const e = { target: mic, stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } };
    for (const l of listeners) if (l.target === doc && l.type === 'click' && l.capture) l.fn(e);
    return { stopped, prevented };
  };
  return { calls, click };
}

for (const [kind, thread, agent] of [['main', 'qa-main-1', ''], ['host-profile', 'qa-host-1', 'host-profile'], ['container', 'qa-box-1', 'container'], ['restricted', 'qa-locked-1', 'restricted']]) {
  test(`switch on, a ${kind} thread: the composer mic replies to that thread, then sends the take`, () => {
    const h = harness({ thread, agent });
    const first = h.click();
    assert.ok(first.stopped && first.prevented, 'the mic is handled here, not by the stock composer handler');
    assert.deepEqual(h.calls, [['reply', 'w1', thread]], 'a reply to exactly this thread (its own route)');
    h.click();
    assert.deepEqual(h.calls.at(-1), ['talk'], 'the second click sends the take');
  });
}

test('switch on, Home (no thread): the composer mic starts a new voice chat, as the orb in its slot did', () => {
  const h = harness({ thread: null });
  h.click();
  assert.deepEqual(h.calls, [['talk']]);
});

test('switch off: the click is left to the stock composer handler', () => {
  const h = harness({ on: false, thread: 'qa-main-1' });
  const r = h.click();
  assert.deepEqual(h.calls, []);
  assert.ok(!r.stopped && !r.prevented);
});
