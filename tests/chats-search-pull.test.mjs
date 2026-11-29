// Search on pull (wizard-ux issue 2125, switch wizard/search-pull, off by default, in no bundle). With the TG style list
// header (wizard/tg-list-header) the full-width search row waits until it is wanted: core/chats-listpaint.js marks the
// list data-pullfind ('hid' | 'peek' | 'open'), core/chats-sent.js titleBar({ find }) puts the search icon back in the
// header, and core/chats-pull.js opens the row on a pull down (short pull: no refresh) or a wheel up at the list's top.
// Runs the real chats-sent.js and chats-pull.js parts on stand-ins. Browser proof (phone touch and the Classic desktop
// window, two skins, byte-identical switch-off list HTML): tests/qa-chats-search-pull.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function sentPart() {
  const ctx = { document: { documentElement: { dataset: { tweaks: '' } } }, window: { WizCore: {}, addEventListener() {} }, localStorage: { setItem() {} }, CustomEvent: class {}, console };
  vm.createContext(ctx);
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }, state = { ok: true, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state, more: async () => state, correct: async () => ({ changed: false }) }, onChange() {} };
  return ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: () => ({}), CH: { main: {}, 'host-ops': {}, box: {}, locked: {} }, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars: { chanView: 'activity' }, clip: (s, n) => String(s).slice(0, n), elOf: () => ({}), esc, H: { win: id => W[id] },
    LIVE, openChat() {}, renderChatList() {}, rerenderList() {}, toast() {}, W, winAgent: w => agentOf[w.id] || '' });
}

// Agent parity: the waiting search row and its header icon exist only on the list that draws the title bar (the main
// agent's tabbed list; core/chats-listpaint.js spHide needs tbTab). A routed agent's Chats list (host-profile,
// container, restricted) draws no title bar, so it is never marked data-pullfind and keeps today's search field and
// today's pull to refresh (the pull part below does nothing special on an unmarked list).
test('agent parity: only the main agent\'s list gets the title bar the switch acts on; routed kinds keep today\'s list', () => {
  const p = sentPart();
  assert.equal(p.titleBarTab({ id: 'main', thread: null }), 'inbox', 'main agent: title bar');
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(p.titleBarTab({ id, thread: null }), '', id + ': no title bar, so no waiting search row');
});

test('TG style header: the search icon comes back only with find (switch off: today\'s header, byte for byte)', () => {
  const p = sentPart();
  const today = p.titleBar('inbox', { n: 9, tg: true, catchup: true, archive: true });
  assert.doesNotMatch(today, /data-chtbsearch/, 'today the TG header has no search icon');
  assert.equal(p.titleBar('inbox', { n: 9, tg: true, catchup: true, archive: true, find: false }), today, 'find off: same HTML');
  const on = p.titleBar('inbox', { n: 9, tg: true, catchup: true, archive: true, find: true });
  assert.match(on, /Catch me up[^]*data-chtgarch[^]*<button type="button" class="ch-tbar-b ch-tgh-find-b" data-chtbsearch aria-label="Search chats" aria-pressed="false">/, 'icon after Catch me up and Archived');
  assert.match(p.titleBar('inbox', { tg: true, find: true, searching: true }), /ch-tgh-find-b on" data-chtbsearch[^>]*aria-pressed="true"/, 'pressed while open');
  assert.equal(p.titleBar('inbox', { n: 9, find: true }), p.titleBar('inbox', { n: 9 }), 'the plain title bar keeps its own icons');
});

/* The real chats-pull.js bindPull on a stand-in root: listeners collected, touches fed in by hand. */
function pullPart({ pullfind = '', pullRefresh } = {}) {
  const ls = {}, c = {}, calls = { refresh: 0, paints: 0 };
  const list = { dataset: pullfind ? { pullfind } : {}, querySelector: () => null };
  const sc = { scrollTop: 0, parentElement: list, matches: s => s === '.ch-list > .ch-scroll' };
  const target = { closest: s => s === '.ch-list > .ch-scroll' ? sc : null };
  const ctx = { window: { WizCore: {} }, console, setTimeout, clearTimeout, Date, Promise };
  vm.createContext(ctx);
  vm.runInContext(read('web/core/chats-pull.js'), ctx);
  const KIT = { K: {}, viewer: { open() {} }, drafts: { get: () => ({}), set() {} } };
  const LIVE = { refresh: () => { calls.refresh++; return Promise.resolve(); }, statusFor: () => ({}) };
  const api = ctx.window.WizCore.chatsParts.pull({ ch: () => c, chanUser: null, chatVars: {}, draftKey: () => '', H: { win: () => ({ id: 'main' }), overlay() {}, ...(pullRefresh === undefined ? {} : { pullRefresh: () => pullRefresh }) }, INC: null, KIT, LIVE,
    renderChatList: () => { calls.paints++; }, saveDraft() {}, toast() {}, vib() {}, W: {}, winAgent: () => '' });
  api.bindLate({ elOf: () => ({ querySelector: () => sc }), holdList: () => false, idOf: () => 'main' });
  const root = { addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); } };
  api.bindPull(root);
  const fire = (t, e) => { for (const f of ls[t] || []) f({ target, ...e }); };
  const pull = dy => { fire('touchstart', { touches: [{ clientX: 100, clientY: 100 }] }); for (let s = 1; s <= 10; s++) fire('touchmove', { touches: [{ clientX: 100, clientY: 100 + dy * s / 10 }] }); fire('touchend', {}); };
  return { c, calls, pull, fire, sc, list };
}

test('switch off (no mark): a short pull does nothing and a long one refreshes, as today', () => {
  const f = pullPart();
  f.pull(80); assert.equal(f.calls.refresh, 0); assert.equal(f.c.tsearch, undefined);
  f.pull(220); assert.equal(f.calls.refresh, 1); assert.equal(f.c.tsearch, undefined, 'no search opened');
});

test('search row waiting: a short pull opens it without a refresh; a long pull refreshes and opens it', () => {
  const f = pullPart({ pullfind: 'hid' });
  f.pull(12); assert.equal(f.c.tsearch, undefined, 'a tiny pull does nothing');
  f.pull(80); assert.equal(f.c.tsearch, true, 'short pull opens search'); assert.equal(f.calls.refresh, 0, 'no refresh');
  const g = pullPart({ pullfind: 'hid' });
  g.pull(220); assert.equal(g.c.tsearch, true); assert.equal(g.calls.refresh, 1);
});

test('a package that moved refresh to the window bar: the pull still opens search, never refreshes', () => {
  const f = pullPart({ pullfind: 'hid', pullRefresh: false });
  f.pull(220); assert.equal(f.c.tsearch, true); assert.equal(f.calls.refresh, 0);
  const g = pullPart({ pullRefresh: false });
  g.pull(220); assert.equal(g.c.tsearch, undefined); assert.equal(g.calls.refresh, 0, 'today: no pull at all');
});

test('a wheel up at the top opens it; a wheel down, or a list scrolled down, does not', () => {
  const f = pullPart({ pullfind: 'hid' });
  f.fire('wheel', { deltaY: 120 }); assert.equal(f.c.tsearch, undefined);
  f.sc.scrollTop = 50; f.fire('wheel', { deltaY: -120 }); assert.equal(f.c.tsearch, undefined, 'not at the top');
  f.sc.scrollTop = 0; f.fire('wheel', { deltaY: -120 }); assert.equal(f.c.tsearch, true);
  const off = pullPart(); off.fire('wheel', { deltaY: -120 }); assert.equal(off.c.tsearch, undefined, 'switch off: nothing');
});

