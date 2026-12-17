// humanitylabs-org/wizard-ux#3115 (switch wizard/unread-at-latest, off by default): on the desktop, a chat that is unread
// when he opens it from the list opens at its bottom (newest reply in view) instead of the mid-thread place he left.
// Off, on the phone, for a read chat and for Back into a thread, the kept place wins as before (issue 1882).
// Real chat-power.js in a vm. Browser proof (desktop wide, narrow, AI apps, phone; a reply that lands after the first
// paint; his scroll before it lands): tests/qa-unread-at-latest.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../web/core/chat-power.js', import.meta.url), 'utf8');
function harness({ shell = 'desktop', on = true, unread = true } = {}) {
  const state = {}, w = { id: 'win', thread: 'thread-a' }, storage = {};
  let top = 0;
  const sc = { scrollHeight: 4000, clientHeight: 800, get scrollTop() { return top; }, set scrollTop(n) { top = n; } };
  const hooks = new Map(), host = { dataset: { chats: 'win' }, querySelector: () => ({ hidden: true }), addEventListener: (n, f) => hooks.set(n, f), removeEventListener: n => hooks.delete(n) };
  // One latest reply, 3000 px tall, starting 200 px into the thread.
  const row = { dataset: { morphKey: 'reply' }, getBoundingClientRect: () => ({ top: 100 + 200 - top, height: 3000, bottom: 100 + 3200 - top }) };
  const nb = { isConnected: true, querySelectorAll: s => s === 'img' ? [] : [row], addEventListener() {}, removeEventListener() {},
    closest: s => s === '[data-incog-thread]' ? null : s === '[data-chats]' ? host : null,
    getBoundingClientRect: () => ({ top: 100 }), firstElementChild: row, lastElementChild: row, children: [] };
  Object.defineProperties(nb, { scrollTop: { get: () => sc.scrollTop, set: n => { sc.scrollTop = n; } }, scrollHeight: { get: () => sc.scrollHeight }, clientHeight: { get: () => sc.clientHeight } });
  const live = { unread };
  const ctx = { console, Date, setTimeout: () => 1, clearTimeout() {}, addEventListener() {},
    document: { addEventListener() {}, documentElement: { dataset: { shell, tweaks: on ? 'miguel/send-and-go wizard/unread-at-latest' : 'miguel/send-and-go' } } },
    localStorage: { getItem: k => storage[k], setItem: (k, v) => { storage[k] = v; } }, WizCore: { esc: String }, WosModels: {},
    // A routed agent's own row (s.routed) can share its id with the main thread: its unread state is its own (live.routed).
    WizLive: { session: id => ({ id, status: 'completed' }), isNew: s => s?.routed ? live.routed : live.unread, agentOf: () => '' } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(source, ctx);
  const api = ctx.WosChatPower({ ch: () => state, owner: id => id, CH: { win: state }, H: { win: () => w }, threadOnScreen: () => true, scrollBox: () => nb, isWorking: () => false });
  const turnsOf = (n, at) => Array.from({ length: n }, (_, i) => ({ u: { text: 'q' + i }, a: { text: 'a' + i, at: at + i } }));
  const paint = turns => { api.resume(nb); api.position(w, host, nb, { turns, working: false }); };
  return { api, nb, w, live, turnsOf, paint, top: () => top, setTop: n => { top = n; }, scrollBy: n => { hooks.get('wheel')?.(); top = n; } };
}
// He read the thread half way (1700), left it, and opens it again: unread (a new reply landed) or read.
function reopen(opts, back = false, row = undefined) {
  const h = harness(opts), A = h.turnsOf(5, 1000);
  h.live.unread = false; h.api.opened('win', 'thread-a'); h.paint(A);
  h.scrollBy(1700); h.api.capture(h.nb);
  assert.equal(h.api.RP.read('thread-a').scrollTop, 1700);
  h.w.thread = 'thread-b'; h.api.opened('win', 'thread-b'); h.setTop(0); h.paint(h.turnsOf(1, 9000));
  h.live.unread = opts.unread !== false; h.w.thread = 'thread-a'; h.api.opened('win', 'thread-a', back, row && row(h));
  h.setTop(0); h.paint(h.turnsOf(6, 1000));
  return h;
}
test('on, desktop: an unread chat opens at its bottom, not at the place he left', () => {
  const h = reopen({});
  assert.equal(h.top(), 3200, 'the end of the thread (scrollHeight - clientHeight)');
  assert.equal(h.api.RP.read('thread-a').atBottom, true, 'the opening place is the bottom');
});
test('off: the unread chat opens at his place (issue 1882 unchanged)', () => assert.equal(reopen({ on: false }).top(), 1700));
test('on, phone: the unread chat opens at his place (phone unchanged)', () => assert.equal(reopen({ shell: 'phone' }).top(), 1700));
test('on, desktop: a read chat keeps its reading place', () => assert.equal(reopen({ unread: false }).top(), 1700));
test('on, desktop: Back into an unread thread keeps its reading place', () => assert.equal(reopen({}, true).top(), 1700));
test('on, desktop: the Needs you landing leaves the latest opening alone (keptPlace names the thread)', () => {
  assert.equal(reopen({}).api.keptPlace('win'), 'thread-a');
  assert.equal(reopen({ on: false }).api.keptPlace('win'), 'thread-a', 'off: the kept reading place, as before');
});
// The window's own row decides (chats.js passes chanSeenRow): a routed chat that shares its id with a main one.
test('on, desktop: unread is read from the window row, not the id-only main row', () => {
  const routed = unread => h => { h.live.routed = unread; return { id: 'thread-a', routed: true }; };
  let h = reopen({ unread: false }, false, routed(true));
  assert.equal(h.top(), 3200, 'the routed row is unread: opens at the bottom although the main row is read');
  h = reopen({}, false, routed(false));
  assert.equal(h.top(), 1700, 'the routed row is read: keeps its place although the main row is unread');
});
