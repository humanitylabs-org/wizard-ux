// The text selection menu never outlives its words (wizard-ux issue 2658). The real web/core/sel-menu.js runs in a vm
// with a small fake page: words in a chat message are selected, the menu shows, and then
//   - the words are hidden (display: none: no box) or removed: the menu closes on its own, with no selectionchange;
//   - focus moves into an app's frame (the shell window blurs onto an iframe): it closes; leaving the window does not;
//   - words inside a pop-up or toast never get the menu.
// The browser proof with a real mouse in Chromium and WebKit is tests/qa-share-select.cjs.
// Run: node --test tests/sel-menu-words-gone.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../web/core/sel-menu.js', import.meta.url), 'utf8');
const matches = (sel, names) => sel.split(',').some(s => names.includes(s.trim()));

class El {
  constructor(names = [], parent = null) { this.names = names; this.parent = parent; this.nodeType = 1; this.hidden = false; this.connected = true; this.style = {}; this.dataset = {}; this.attrs = {}; this.cls = new Set(); this.on = {};
    this.classList = { add: c => this.cls.add(c), remove: c => this.cls.delete(c), toggle: (c, f) => (f ?? !this.cls.has(c)) ? this.cls.add(c) : this.cls.delete(c), contains: c => this.cls.has(c) }; }
  get isConnected() { return this.connected && (!this.parent || this.parent.isConnected); }
  get shown() { return !this.hidden && (!this.parent || this.parent.shown); }
  get parentElement() { return this.parent; }
  closest(sel) { for (let n = this; n; n = n.parent) if (matches(sel, n.names)) return n; return null; }
  setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return this.attrs[k] ?? null; } hasAttribute(k) { return k in this.attrs; }
  addEventListener(t, f) { (this.on[t] ||= []).push(f); } removeEventListener() {}
  querySelector() { return null; } querySelectorAll() { return []; } contains(n) { for (; n; n = n.parent) if (n === this) return true; return false; }
  appendChild(n) { n.parent = this; return n; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40 }; }
  get offsetWidth() { return 200; } get offsetHeight() { return 40; }
  set innerHTML(v) { this.html = v; } get innerHTML() { return this.html || ''; }
}

function page() {
  const timers = [], intervals = [], winOn = {}, docOn = {};
  const body = new El(['body']);
  const doc = { readyState: 'complete', body, documentElement: new El(['html']), activeElement: body, baseURI: 'https://box.test/wizard-os-home/',
    addEventListener: (t, f) => { (docOn[t] ||= []).push(f); }, removeEventListener() {}, createElement: () => new El(), querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, elementFromPoint: () => null };
  const chat = new El(['.ch-thread'], body), msg = new El(['.msg'], chat), bub = new El(['.msg .bub'], msg);
  const toast = new El(['.aad-toast'], body), toastWords = new El([], toast);
  let sel = null;
  const select = (holder, text = 'south') => {
    const node = { nodeType: 3, parentElement: holder, get isConnected() { return holder.isConnected; } };
    const box = () => holder.isConnected && holder.shown ? { left: 40, top: 300, right: 80, bottom: 316, width: 40, height: 16 } : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    const range = { commonAncestorContainer: node, collapsed: false, getBoundingClientRect: box, getClientRects: () => { const b = box(); return b.width ? [b] : []; } };
    sel = { isCollapsed: false, rangeCount: 1, anchorNode: node, focusNode: node, getRangeAt: () => range, toString: () => text, removeAllRanges() { this.isCollapsed = true; this.rangeCount = 0; } };
  };
  const store = new Map();
  const window = { innerWidth: 1440, innerHeight: 900, addEventListener: (t, f) => { (winOn[t] ||= []).push(f); }, getSelection: () => sel };
  window.window = window;
  const ctx = { window, document: doc, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    location: { origin: 'https://box.test', pathname: '/wizard-os-home/', href: 'https://box.test/wizard-os-home/' }, CSS: { escape: s => s },
    getComputedStyle: () => ({ getPropertyValue: () => '0' }), requestAnimationFrame: f => f(),
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout() {},
    setInterval: (f, ms) => { intervals.push({ f, ms, live: true }); return intervals.length; }, clearInterval: id => { if (intervals[id - 1]) intervals[id - 1].live = false; },
    AbortController, console, Promise, JSON, Date, Math, Map, Set, URL };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  // Run the live watchers `n` times (each tick is one interval period).
  const tick = (n = 3) => { for (let i = 0; i < n; i++) for (const iv of intervals.filter(x => x.live)) iv.f(); };
  const fire = (on, t, e = {}) => { for (const f of on[t] || []) f(e); };
  const runTimers = () => { const due = timers.splice(0); for (const t of due) t.f(); };
  return { M: window.WosSelMenu, doc, bub, toastWords, select, sel: () => sel, tick, intervals, winOn, fire, runTimers };
}

test('the menu closes on its own once its words are hidden (no box), within a few watch periods (< 300 ms)', () => {
  const p = page(); p.select(p.bub); p.M.show();
  assert.equal(p.M.state.open, true, 'words in a message open the menu');
  const iv = p.intervals.find(x => x.live); assert.ok(iv && iv.ms <= 150, 'it watches its words while it is up, every 150 ms or less');
  p.tick(); assert.equal(p.M.state.open, true, 'words still on screen: it stays');
  p.bub.hidden = true; p.tick(1);
  assert.equal(p.M.state.open, false, 'hidden words: closed after one watch period');
  assert.equal(p.sel().isCollapsed, true, 'and the hidden selection is cleared');
  assert.ok(!p.intervals.some(x => x.live) || (p.tick(1), !p.intervals.some(x => x.live)), 'the watch stops with the menu');
});

test('the menu closes once its words are removed from the page', () => {
  const p = page(); p.select(p.bub); p.M.show(); assert.equal(p.M.state.open, true);
  p.bub.connected = false; p.tick(1);
  assert.equal(p.M.state.open, false);
});

test('a click into an app frame closes it; leaving the window keeps the words and the menu', () => {
  const p = page(); p.select(p.bub); p.M.show(); assert.equal(p.M.state.open, true);
  p.doc.activeElement = p.doc.body; p.fire(p.winOn, 'blur'); p.runTimers();
  assert.equal(p.M.state.open, true, 'the window lost focus to another app: nothing changes');
  p.doc.activeElement = { tagName: 'IFRAME' }; p.fire(p.winOn, 'blur'); p.runTimers();
  assert.equal(p.M.state.open, false, 'focus went into an app frame: closed');
  assert.equal(p.sel().isCollapsed, true);
});

test('words in a pop-up or toast never get the menu', () => {
  const p = page(); p.select(p.toastWords, 'Closed 1 app'); p.M.show();
  assert.equal(p.M.state.open, false);
});
