// wizard-ux issue 2163 (switch wizard/phone-chat-bar, off by default): the phone's top row fits one line at any width.
// WizCore.rowFit (web/core/chats-sent.js) runs in node:vm on a fake row whose width is the sum of what it shows:
// a. words shrink to icons first; b. then the controls move into ⋯ lowest data-fit first (Catch me up, Tags, Sent,
// Inbox last), search and filter never move, ⋯ shows only while it holds something; c. a moved control with a count
// puts a dot on ⋯; the menu lists what moved in row order and its item is the control's own tap; a wider row brings
// everything back. Off (or the desktop shell) it is never on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');

// A control: its width with words and as an icon, optional data-fit, an optional count.
function ctl(name, { w, icon = w, fit = null, label = false, count = '', hidden = false, more = false, selected = false } = {}) {
  const attrs = new Map(), clicks = [];
  if (fit != null) attrs.set('data-fit', String(fit));
  if (label) attrs.set('data-fit-label', '');
  if (more) attrs.set('data-fit-more', '');
  if (selected) attrs.set('aria-selected', 'true');
  attrs.set('aria-label', name);
  const n = {
    name, clicks, hidden, classList: cls(), dataset: { get fit() { return attrs.get('data-fit'); } },
    hasAttribute: k => attrs.has(k), getAttribute: k => attrs.get(k) ?? null, setAttribute: (k, v) => attrs.set(k, String(v)), removeAttribute: k => attrs.delete(k),
    width: icons => (n.hidden || attrs.has('data-fit-out')) ? 0 : icons && attrs.has('data-fit-label') ? icon : w,
    querySelector: sel => sel === 'span' ? { textContent: name } : sel === 'svg' ? null : null,
    querySelectorAll: sel => sel === 'i, b' && count ? [{ textContent: count }] : [],
    click: () => clicks.push(name), textContent: name, matches: () => false,
  };
  return n;
}
function cls() { const s = new Set(); return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c), toggle: (c, on) => { if (on === undefined ? !s.has(c) : on) s.add(c); else s.delete(c); return s.has(c); } }; }
function row(width, kids) {
  const r = {
    isConnected: true, classList: cls(), listeners: {}, kids,
    get clientWidth() { return width.now; },
    get scrollWidth() { const icons = r.classList.contains('fit-icons'); return Math.max(width.now, kids.reduce((a, k) => a + k.width(icons), 0)); },
    querySelector: sel => sel === '[data-fit-more]' ? kids.find(k => k.hasAttribute('data-fit-more')) || null : null,
    querySelectorAll: sel => sel === '[data-fit-out]' ? kids.filter(k => k.hasAttribute('data-fit-out')) : sel === '[data-fit]' ? kids.filter(k => k.hasAttribute('data-fit')) : [],
    contains: n => kids.includes(n),
    addEventListener: (t, f) => { r.listeners[t] = f; },
  };
  return r;
}
function load(tweaks = 'wizard/phone-chat-bar', shell = 'phone') {
  const body = [];
  const mk = () => { const e = { children: [], attrs: {}, dataset: {}, style: {}, append: (...a) => e.children.push(...a), setAttribute: (k, v) => { e.attrs[k] = v; }, remove: () => { const i = body.indexOf(e); if (i >= 0) body.splice(i, 1); }, addEventListener: (t, f) => { e[t] = f; }, querySelector: () => null, get offsetWidth() { return 180; } }; return e; };
  const document = { documentElement: { dataset: { tweaks, shell } }, body: { append: e => body.push(e) }, createElement: mk, createTextNode: t => ({ text: t }), addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [] };
  const ctx = { window: { WizCore: {} }, document, innerWidth: 412, setTimeout: () => 0, console };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(src, ctx);
  return { F: ctx.window.WizCore.rowFit, body };
}
const aiRow = (width, tagCount = '1') => row(width, [
  ctl('Inbox', { w: 73, icon: 46, fit: 4, label: true, count: '4', selected: true }), ctl('Sent', { w: 44, icon: 30, fit: 3, label: true }), ctl('Tags', { w: 65, icon: 46, fit: 2, label: true, count: tagCount }),
  ctl('Catch me up', { w: 128, icon: 34, fit: 1, label: true }), ctl('Search chats', { w: 38 }), ctl('Filter and sort', { w: 38 }), ctl('More', { w: 38, more: true, hidden: true }),
]);
const out = r => r.kids.filter(k => k.hasAttribute('data-fit-out')).map(k => k.name);

test('the switch is on only in the phone shell with wizard/phone-chat-bar', () => {
  assert.equal(load().F.on(), true);
  assert.equal(load('').F.on(), false);
  assert.equal(load('wizard/phone-chat-bar', 'desktop').F.on(), false);
});

test('room enough: words stay, nothing moves, no ⋯', () => {
  const { F } = load(), w = { now: 412 }, r = aiRow(w);
  assert.deepEqual(JSON.parse(JSON.stringify(F.fit(r))), { icons: false, out: 0 });
  assert.equal(r.kids.at(-1).hidden, true);
});

test('a. narrower: words shrink to icons first, and that alone is enough at 320 px', () => {
  const { F } = load(), r = aiRow({ now: 320 });
  assert.deepEqual(JSON.parse(JSON.stringify(F.fit(r))), { icons: true, out: 0 });
  assert.equal(r.kids.at(-1).hidden, true, '⋯ only while it holds something');
});

test('b./c. narrower still: Catch me up, then Tags, then Sent, then Inbox move into ⋯; search and filter stay; a count puts a dot on ⋯', () => {
  const { F } = load(), w = { now: 200 }, r = aiRow(w);
  const more = r.kids.at(-1);
  F.fit(r);
  assert.ok(r.classList.contains('fit-icons'));
  assert.deepEqual(out(r), ['Tags', 'Catch me up']);
  assert.equal(more.hidden, false); assert.equal(more.classList.contains('fit-dot'), true, 'Tags has a count: the dot');
  assert.ok(r.scrollWidth <= r.clientWidth, 'one line, nothing past the edge');
  w.now = 165; F.fit(r);
  assert.deepEqual(out(r), ['Sent', 'Tags', 'Catch me up']);
  w.now = 120; F.fit(r);
  assert.deepEqual(out(r), ['Inbox', 'Sent', 'Tags', 'Catch me up'], 'Inbox last');
  assert.ok(!out(r).includes('Search chats') && !out(r).includes('Filter and sort'), 'search and filter never move');
  w.now = 412; F.fit(r);
  assert.deepEqual(out(r), [], 'room again: everything is back');
  assert.equal(more.hidden, true); assert.equal(more.classList.contains('fit-dot'), false); assert.equal(r.classList.contains('fit-icons'), false);
});

test('no dot when nothing that moved has a count', () => {
  const { F } = load(), r = aiRow({ now: 200 }, '');
  F.fit(r);
  assert.deepEqual(out(r), ['Tags', 'Catch me up']);
  assert.equal(r.kids.at(-1).classList.contains('fit-dot'), false);
});

test('⋯ lists what moved in row order; an item is the control\'s own tap and closes the menu', () => {
  const { F, body } = load(), r = aiRow({ now: 165 });
  F.fit(r);
  assert.equal(F.open(r, { getBoundingClientRect: () => ({ bottom: 50, right: 160 }), setAttribute() {} }), true);
  assert.equal(F.isOpen(), true);
  const items = body[0].children;
  assert.deepEqual(items.map(b => b.children.find(c => c.text)?.text), ['Sent', 'Tags', 'Catch me up']);
  assert.equal(items[1].children.find(c => c.textContent)?.textContent, '1', 'Tags keeps its count in the menu');
  items[1].click({ stopPropagation() {} });
  assert.deepEqual(r.kids[2].clicks, ['Tags']);
  assert.equal(F.isOpen(), false); assert.equal(body.length, 0);
});

// Main versus routed agents (host-profile, container, restricted), the real Chats part (harness from
// tests/chats-ai-chats.test.mjs) with only wizard/phone-chat-bar on in the phone shell: the main agent's list gets the
// fitted one row (each control with its fit order, ⋯ waiting hidden); a routed agent's list gets nothing (today's list).
function part({ tweaks = 'wizard/phone-chat-bar', shell = 'phone' } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, gone: false, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: () => null, sessionsFor: () => [], cardAt: () => '' };
  const ctx = { document: { documentElement: { dataset: { tweaks, shell } } }, window: { WizCore: { activityReady: () => 4 }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  vm.runInContext(src, ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: () => 0,
    chanAgentsList: () => [], owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: w => agentOf[w.id] || '' });
  return { p, W };
}
test('main versus routed agents: only the main agent\'s list gets the fitted row; host-profile, container and restricted keep today\'s list', () => {
  const f = part();
  assert.equal(f.p.topTabs.ai(), true, 'the phone bar brings the one row with it (wizard/ai-chats itself off)');
  const html = f.p.topTabs.aiRow(f.W.main, { n: 4, catchup: true });
  // (Inbox, Sent and Archived are in the AI chats pill bar, on for everyone since wizard-ux issue 2235: no tabs in this row)
  assert.deepEqual([...html.matchAll(/data-fit="(\d)"/g)].map(m => +m[1]), [1], 'Catch me up 1');
  assert.doesNotMatch(html, /data-chtab=/, 'the tabs are in the pill bar');
  assert.match(html, /data-fit-more aria-label="More" aria-haspopup="menu" hidden>/, '⋯ waits hidden');
  assert.doesNotMatch(html.match(/data-chtbsearch[^>]*>/)[0] + html.match(/data-chfbtn[^>]*>/)[0], /data-fit=/, 'search and filter never move');
  for (const id of ['host-ops', 'box', 'locked']) {
    assert.equal(f.p.topTabs.aiRow(f.W[id], { n: 1 }), '', id + ': no row');
    assert.equal(f.p.topTabs.aiMain(f.W[id]), false, id + ': keeps today\'s list');
  }
  const desk = part({ shell: 'desktop' });
  assert.equal(desk.p.topTabs.ai(), false, 'the desktop shell: nothing changes');
  const off = part({ tweaks: '' });
  assert.equal(off.p.topTabs.ai(), false);
  assert.doesNotMatch(part({ tweaks: 'wizard/ai-chats' }).p.topTabs.aiRow(off.W.main, { n: 4, catchup: true }), /data-fit|data-fit-more/, 'wizard/ai-chats alone: its row as before');
});
