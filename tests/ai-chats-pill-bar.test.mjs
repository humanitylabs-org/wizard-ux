// wizard-ux issue 2235 (switch wizard/ai-chats-pill-bar, off by default; the phone only): AI chats' Inbox · Sent ·
// Archived as one floating pill bar at the bottom (core/chats-sent.js topTabs.pills, placed by core/chats-listpaint.js),
// a tap is the switcher's own step, a sideways swipe on the list steps along the three (core/thread-swipe-back.js),
// the title has no ▾, Sent's sections are Working and Done. Main versus routed agents (host-profile, container,
// restricted): only the main agent's own list is the switcher's (switcher.on), so only it gets the bar. Off, or the
// desktop shell: nothing. The real code runs in node:vm; the painted bar, its look and the gestures on a real finger are
// checked in Chromium by tests/qa-ai-chats-pill-bar.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');

function part({ tweaks = 'wizard/ai-chats-pill-bar', shell = 'phone', rows = [] } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity', secOpen: {} }, opened = [], focus = [];
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const W = Object.fromEntries(['main', 'host-ops', 'box', 'locked'].map(id => [id, { id, thread: null, ...(agentOf[id] ? { agent: agentOf[id] } : {}) }]));
  const state = { ok: true, gone: false, rows, next: null };
  const sessions = { 't-run': { id: 't-run', title: 'Booking the train', status: 'running' }, 't-done': { id: 't-done', title: 'Garden plan', status: 'completed' } };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: id => sessions[id] || null, sessionsFor: () => Object.values(sessions), cardAt: () => '' };
  const ctx = { document: { documentElement: { dataset: { tweaks, shell } } }, window: { WizCore: { activityReady: () => 4, chatsSwitcher: { on: () => true } }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  const M = ctx.window.WizChatsListModel; ctx.window.WizChatsListModel = { ...M, isListWorking: s => s?.status === 'running' || !!M.isListWorking?.(s) };
  vm.runInContext(src, ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: () => 0, chanOpen: () => null,
    chanAgentsList: () => [], owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: w => agentOf[w.id] || '',
    openChannel: (w, id) => { opened.push([w.id, id]); return true; }, setFocus: (w, f) => focus.push([w.id, f]),
    ibThreadRow: s => `<div data-chopen="${s.id}"></div>`, ibRow: o => `<div ${o.open}></div>`, ibMark: () => '', ibTagFace: () => ({ av: '', from: '' }) });
  return { p, W, CH, chatVars, opened, ctx };
}
const pills = html => [...html.matchAll(/data-chpill="(\w+)" aria-selected="(\w+)">([^<]*)</g)].map(m => [m[1], m[2] === 'true', m[3]]);
const target = (attrs) => ({ closest: q => { const k = q.replace(/[[\]]/g, ''); return k in attrs ? { dataset: attrs[k].dataset || {}, getAttribute: a => attrs[k][a] ?? null } : null; } });

test('on, the phone: Inbox · Sent · Archived as plain words in one bar, the view in front selected', () => {
  const f = part();
  assert.equal(f.p.topTabs.pillOn(), true);
  for (const v of ['inbox', 'sent', 'archived']) {
    const html = f.p.topTabs.pills(v);
    assert.match(html, /^<div class="ch-pdock" data-morph-key="pdock"><nav class="ch-pbar" role="tablist" aria-label="AI chats lists"/);
    assert.deepEqual(pills(html), [['inbox', v === 'inbox', 'Inbox'], ['sent', v === 'sent', 'Sent'], ['archived', v === 'archived', 'Archived']], v);
    assert.doesNotMatch(html, /<svg|<img|<i\b/, 'words only: no icons, no counts');
  }
  assert.equal(f.p.topTabs.pills('tags'), '', 'a tag or an agent feed has no bar');
});

test('a pill tap is the switcher step: Sent, Archived, back to Inbox; the one in front does nothing', () => {
  const f = part(), w = f.W.main;
  assert.equal(f.p.sentClick({ target: target({ 'data-chpill': { dataset: { chpill: 'sent' }, 'aria-selected': 'false' } }) }, 'main', w), true);
  assert.equal(f.CH.main.sent, true, 'Sent is showing');
  f.p.sentClick({ target: target({ 'data-chpill': { dataset: { chpill: 'archived' }, 'aria-selected': 'false' } }) }, 'main', w);
  assert.equal(f.CH.main.sent, false); assert.deepEqual(f.opened.at(-1), ['main', '__archived__'], 'Archived opens its list');
  f.p.sentClick({ target: target({ 'data-chpill': { dataset: { chpill: 'inbox' }, 'aria-selected': 'false' } }) }, 'main', w);
  assert.equal(f.CH.main.sent, false); assert.equal(f.chatVars.chanView, 'activity', 'Inbox');
  const n = f.opened.length;
  assert.equal(f.p.sentClick({ target: target({ 'data-chpill': { dataset: { chpill: 'archived' }, 'aria-selected': 'true' } }) }, 'main', w), true);
  assert.equal(f.opened.length, n, 'tapping the selected pill changes nothing');
});

test('on: Sent shows Working then Done; the title and Archived\'s title have no ▾', () => {
  const rows = [{ id: 'sent_' + 'a'.repeat(24), at: 2, text: 'Book the train', route: 'agent', state: 'running', thread: 't-run', tags: [], rules: [] },
    { id: 'sent_' + 'b'.repeat(24), at: 1, text: 'Plan the garden', route: 'agent', state: 'done', thread: 't-done', tags: [], rules: [] }];
  const on = part({ rows }), off = part({ tweaks: '', rows });
  const secs = html => [...html.matchAll(/<section[^>]*data-sec="(\w+)"><button[^>]*><span>([^<]+)</g)].map(m => m[2]);
  assert.deepEqual(secs(on.p.sentBody(on.W.main)), ['Working', 'Done']);
  assert.deepEqual(secs(off.p.sentBody(off.W.main)), ['Working', 'Processed'], 'off: as today');
  assert.doesNotMatch(on.p.titleBar('inbox', { n: 3, pick: false }), /data-chswitch/);
  assert.doesNotMatch(on.p.switcher.feedTitle(on.W.main, { archivedFeed: true }), /data-chswitch/, 'Archived: a plain title');
  assert.match(off.p.switcher.feedTitle(off.W.main, { archivedFeed: true }), /data-chswitch/, 'off: Archived keeps its ▾');
  assert.match(on.p.switcher.feedTitle(on.W.main, { id: 'trip', name: 'Trip' }), /data-chswitch/, 'a tag\'s title keeps its ▾');
});

test('main versus routed agents: host-profile, container and restricted lists are not the switcher\'s, so no bar', () => {
  const f = part();
  assert.equal(f.p.switcher.on(f.W.main), true);
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.p.switcher.on(f.W[id]), false, id);
});

test('on: the AI chats row keeps no tabs (they are in the bar)', () => {
  const f = part({ tweaks: 'wizard/ai-chats-pill-bar wizard/ai-chats' });
  const html = f.p.topTabs.aiRow(f.W.main, { n: 4, catchup: true });
  assert.doesNotMatch(html, /data-chtab=/); assert.match(html, /ch-aic-notabs/);
});

test('off, or the desktop shell: nothing changes', () => {
  for (const o of [{ tweaks: '' }, { tweaks: 'wizard/phone-bottom-tabs wizard/top-tabs' }, { shell: 'desktop' }]) {
    const f = part(o);
    assert.equal(f.p.topTabs.pillOn(), false, JSON.stringify(o));
    assert.equal(f.p.topTabs.pills('inbox'), '', JSON.stringify(o));
  }
});

/* The list swipe (core/thread-swipe-back.js) on a fake list that carries the pill bar. */
let setup = null;
globalThis.window = { WosSkinHost: { builtin: (_n, fn) => { setup = fn; } }, getSelection: () => '' };
globalThis.getComputedStyle = n => ({ overflowX: n.ox || 'visible' });
await import('../web/core/thread-swipe-back.js');
function el(sel = '', parent = null, extra = {}) {
  const classes = new Set();
  return Object.assign({ nodeType: 1, sel, parentElement: parent, style: {}, dataset: {}, scrollWidth: 0, clientWidth: 0, scrollLeft: 0, attrs: {},
    getAttribute(a) { return this.attrs[a] ?? null; },
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: c => classes.has(c) },
    closest(q) { for (let n = this; n; n = n.parentElement) if (n.sel && q.split(',').map(x => x.trim()).includes(n.sel)) return n; return null; } }, extra);
}
function swipeHarness(view = 'inbox') {
  const handlers = {}, queued = [], clicks = []; let backs = 0, now = 0;
  const root = el('[data-chats]'), list = el('.ch-list', root), body = el('.ch-scroll', list), bar = el('.ch-pbar', list);
  const ps = ['inbox', 'sent', 'archived'].map(k => { const b = el('[data-chpill]', bar); b.dataset.chpill = k; b.attrs['aria-selected'] = String(k === view); b.classList.toggle('on', k === view); b.click = () => clicks.push(k); return b; });
  bar.querySelectorAll = () => ps; bar.querySelector = q => ps.find(b => q.includes(`"${b.dataset.chpill}"`)) || null;
  list.querySelector = q => q === ':scope > .ch-pdock > .ch-pbar' ? bar : q === ':scope > .ch-scroll' ? body : null;
  root.querySelector = () => null;
  const realNow = performance.now;
  setup({ part: n => (n === 'list' || n === 'thread' ? root : null), route: () => ({ view: 'list' }), env: { edgeInset: 24 },
    listen: (_el, type, fn) => { handlers[type] = fn; }, frame: fn => queued.push(fn), on() {}, nav: { back: () => { backs++; return true; } } });
  const swipe = (dx, dy = 6, ms = 400, t = body, hold = false) => {
    const c0 = clicks.length, x = 200, y = 400; now = 0; performance.now = () => now;
    handlers.touchstart({ touches: [{ clientX: x, clientY: y }], target: t });
    for (let i = 1; i <= 8; i++) { now = ms * i / 8; handlers.touchmove({ touches: [{ clientX: x + dx * i / 8, clientY: y + dy * i / 8 }] }); }
    while (queued.length) queued.shift()();
    const mid = ps.filter(b => b.classList.contains('on')).map(b => b.dataset.chpill);
    if (!hold) handlers.touchend({ type: 'touchend', changedTouches: [{ clientX: x + dx, clientY: y + dy }] });
    while (queued.length) queued.shift()();
    performance.now = realNow;
    return { to: clicks.slice(c0)[0] || null, back: backs > 0, mid };
  };
  return { swipe, list, body };
}

test('swipe on the list: left steps to the next list, right to the one before, never past the ends, never Back', () => {
  assert.equal(swipeHarness('inbox').swipe(-160).to, 'sent');
  assert.equal(swipeHarness('sent').swipe(-160).to, 'archived');
  assert.equal(swipeHarness('sent').swipe(160).to, 'inbox');
  assert.equal(swipeHarness('archived').swipe(160).to, 'sent');
  const a = swipeHarness('archived').swipe(-160); assert.equal(a.to, null, 'nothing right of Archived'); assert.equal(a.back, false);
  const i = swipeHarness('inbox').swipe(160); assert.equal(i.to, null, 'nothing left of Inbox'); assert.equal(i.back, false, 'Back is never run from the list');
});

test('the pill follows the finger before release; a short or vertical drag changes nothing', () => {
  const h = swipeHarness('inbox');
  const r = h.swipe(-150, 4, 1200, h.body, true);
  assert.deepEqual(r.mid, ['sent'], 'past the commit distance the Sent pill lights');
  assert.match(h.body.style.transform, /translateX\(-/, 'the list moves left with the finger');
  assert.equal(swipeHarness('inbox').swipe(-50, 4, 900).to, null, 'short and slow');
  assert.equal(swipeHarness('inbox').swipe(-30, 220).to, null, 'a vertical scroll');
});

test('a swipe that starts on a row is the list\'s step (rows have no swipe of their own here)', () => {
  const h = swipeHarness('inbox'), row = el('[data-chopen]', h.body);
  assert.equal(h.swipe(-160, 6, 400, row).to, 'sent');
});
