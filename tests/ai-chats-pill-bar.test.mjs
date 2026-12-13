// wizard-ux issue 2235 (on for everyone since its switch wizard/ai-chats-pill-bar went; the phone and the desktop's AI apps view): AI chats' Inbox · Sent ·
// Archived as one floating pill bar at the bottom (core/chats-sent.js topTabs.pills, placed by core/chats-listpaint.js),
// a tap is the switcher's own step, a sideways swipe on the list steps along the three (core/thread-swipe-back.js),
// the title has no ▾, Sent's sections are Working and Done. Main versus routed agents (host-profile, container,
// restricted): only the main agent's own list is the switcher's (switcher.on), so only it gets the bar. The desktop's
// Desks view: nothing. The real code runs in node:vm; the painted bar, its look and the gestures on a real finger are
// checked in Chromium by tests/qa-ai-chats-pill-bar.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { styleOf } from './fixtures/mini-css.mjs';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');

function part({ tweaks = '', shell = 'phone', layout = '', rows = [] } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity', secOpen: {} }, opened = [], focus = [];
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const W = Object.fromEntries(['main', 'host-ops', 'box', 'locked'].map(id => [id, { id, thread: null, ...(agentOf[id] ? { agent: agentOf[id] } : {}) }]));
  const state = { ok: true, gone: false, rows, next: null };
  const sessions = { 't-run': { id: 't-run', title: 'Booking the train', status: 'running' }, 't-done': { id: 't-done', title: 'Garden plan', status: 'completed' } };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: id => sessions[id] || null, sessionsFor: () => Object.values(sessions), cardAt: () => '' };
  const ctx = { document: { documentElement: { dataset: { tweaks, shell, ...(layout ? { layout } : {}) } } }, window: { WizCore: { activityReady: () => 4, chatsSwitcher: { on: () => true } }, addEventListener() {} }, localStorage: { setItem() {} }, console };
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
// (a pill may carry Sent's running count after its word: aria-label "Sent, N running" and a small <i data-pbadge>)
const pills = html => [...html.matchAll(/data-chpill="(\w+)" aria-selected="(\w+)"(?: aria-label="[^"]*")?>([^<]*)</g)].map(m => [m[1], m[2] === 'true', m[3]]);
const target = (attrs) => ({ closest: q => { const k = q.replace(/[[\]]/g, ''); return k in attrs ? { dataset: attrs[k].dataset || {}, getAttribute: a => attrs[k][a] ?? null } : null; } });

test('on, the phone: Inbox and Sent as plain words in one bar, the view in front selected (Inbox and Sent tabs, issue 2483)', () => {
  const f = part();
  assert.equal(f.p.topTabs.pillOn(), true);
  for (const v of ['inbox', 'sent']) {
    const html = f.p.topTabs.pills(v);
    assert.match(html, /^<div class="ch-pdock" data-morph-key="pdock"><nav class="ch-pbar" role="tablist" aria-label="AI Chats lists"/);
    assert.deepEqual(pills(html), [['inbox', v === 'inbox', 'Inbox'], ['sent', v === 'sent', 'Sent']], v);
    assert.doesNotMatch(html, /<svg|<img/, 'words only: no icons');
    // Sent's running count is off by default (switch wizard/sent-running-count, humanitylabs-org/wizard-ux#2824)
    assert.doesNotMatch(html, /data-pbadge|aria-label="Sent,/, 'no count with its switch off');
  }
  // On: the one count, Sent's running chats (Jan, 11 Dec 2026), here the fixture's one working chat; none on Inbox
  const on = part({ tweaks: 'wizard/sent-running-count' });
  for (const v of ['inbox', 'sent']) {
    const html = on.p.topTabs.pills(v);
    assert.deepEqual(pills(html), [['inbox', v === 'inbox', 'Inbox'], ['sent', v === 'sent', 'Sent']], v);
    assert.match(html, /data-chpill="sent"[^>]* aria-label="Sent, 1 running">Sent<i class="ch-pbadge" data-pbadge="sent" aria-hidden="true">1<\/i>/);
    assert.doesNotMatch(html, /data-pbadge="inbox"/);
  }
  assert.equal(f.p.topTabs.running(), 1, 'counted either way: the first-time tips read it (WizCore.sentRunning)');
  assert.equal(f.p.topTabs.pills('tags'), '', 'a tag or an agent feed has no bar');
});

// wizard-ux issue 2873: the running count sits optically centred in its 16 px badge. A plain 16 px line box left the
// digits about 1 px high (it centres ascent + descent; digits have no descender), so where text-box works the line is
// trimmed to the digits' cap height and baseline and equal padding centres exactly that; sized in em (16 px at the
// badge's 11 px) so Text size grows the disc with its digits. Measured on the real shell by tests/qa-sent-badge-centre.cjs.
test('Sent\'s running count: 16 px disc in em, its line trimmed to cap height and centred by equal padding, the word kept on its line', () => {
  const doc = createDocument(); doc.body.innerHTML = part({ tweaks: 'wizard/sent-running-count' }).p.topTabs.pills('inbox');
  const b = doc.querySelector('.ch-pbadge'), css = readFileSync(new URL('../web/core/inbox-sent-tabs.css', import.meta.url), 'utf8');
  assert.equal(b.textContent, '1');
  const plain = p => styleOf(b, css, p), trimmed = p => styleOf(b, css, p, { media: m => /^@supports \(text-box: trim-both cap alphabetic\)/.test(m) });
  assert.equal(plain('font'), '600 .6875rem / 1.4545 var(--wz-font-ui, inherit)', 'type unchanged (11 px, line 16 px)');
  for (const k of ['height', 'min-width']) assert.equal(plain(k), 'calc(16em / 11)', k);
  assert.equal(plain('border-radius'), 'calc(8em / 11)', 'round');
  assert.equal(plain('padding'), '0 calc(4em / 11)');
  assert.equal(plain('vertical-align'), 'middle', 'centred on the word Sent');
  assert.equal(plain('margin'), 'calc(-8em / 11) 0 calc(-8em / 11) 6px', 'out of the line\'s height: Sent stays on Inbox\'s line');
  assert.equal(plain('text-box'), '', 'no trim where text-box is unknown (the old look stays)');
  assert.equal(trimmed('text-box'), 'trim-both cap alphabetic');
  assert.equal(trimmed('line-height'), '1');
  assert.equal(trimmed('padding-block'), 'calc((16em / 11 - 1cap) / 2)', 'equal space above the cap height and below the baseline');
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

test('Sent shows Working then Done on the desktop\'s Desks view; the phone draws Inbox and Sent (issue 2483) flat; titles have no ▾', () => {
  const rows = [{ id: 'sent_' + 'a'.repeat(24), at: 2, text: 'Book the train', route: 'agent', state: 'running', thread: 't-run', tags: [], rules: [] },
    { id: 'sent_' + 'b'.repeat(24), at: 1, text: 'Plan the garden', route: 'agent', state: 'done', thread: 't-done', tags: [], rules: [] }];
  const on = part({ rows }), off = part({ shell: 'desktop', layout: 'desks', rows });
  const secs = html => [...html.matchAll(/<section[^>]*data-sec="(\w+)"><button[^>]*><span>([^<]+)</g)].map(m => m[2]);
  assert.deepEqual(secs(on.p.sentBody(on.W.main)), [], 'the phone\'s Inbox and Sent tabs draw no Working/Done heading');
  assert.deepEqual(secs(off.p.sentBody(off.W.main)), ['Working', 'Processed'], 'the desktop\'s Desks view: as before');
  assert.doesNotMatch(on.p.titleBar('inbox', { n: 3, pick: false }), /data-chswitch/);
  assert.doesNotMatch(on.p.switcher.feedTitle(on.W.main, { archivedFeed: true }), /data-chswitch/, 'Archived: a plain title');
  assert.match(off.p.switcher.feedTitle(off.W.main, { archivedFeed: true }), /data-chswitch/, 'Desks: Archived keeps its ▾');
  assert.match(on.p.switcher.feedTitle(on.W.main, { id: 'trip', name: 'Trip' }), /data-chswitch/, 'a tag\'s title keeps its ▾');
});

test('main versus routed agents: host-profile, container and restricted lists are not the switcher\'s, so no bar', () => {
  const f = part();
  assert.equal(f.p.switcher.on(f.W.main), true);
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.p.switcher.on(f.W[id]), false, id);
});


test('the desktop\'s AI apps view: the same bar as the phone (James, 1 Dec 2026: desktop too; 9 Dec: one list, wizard-ux issue 2725)', () => {
  const f = part({ shell: 'desktop', layout: 'ai-apps' });
  assert.equal(f.p.topTabs.pillOn(), true);
  assert.deepEqual(pills(f.p.topTabs.pills('sent')), [['inbox', false, 'Inbox'], ['sent', true, 'Sent']]);
  for (const v of ['inbox', 'sent', 'archived']) assert.equal(f.p.topTabs.pills(v), part().p.topTabs.pills(v), `${v}: the phone's bar`);
  // (the desktop has no Chats slot menu: its titles keep the ▾, the way to a tag; core/chats-listpaint.js passes pick)
  assert.match(f.p.switcher.feedTitle(f.W.main, { archivedFeed: true }), /data-chswitch/, 'Archived: its ▾ too, like Inbox and Sent');
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.p.switcher.on(f.W[id]), false, `${id}: a routed agent's list keeps today's`);
});

test('one component: WizCore.pillBar draws any list of words, escaped, only with its current one in it', () => {
  const f = part(), PB = f.ctx.window.WizCore.pillBar;
  const html = PB.html({ items: [['all', 'All'], ['x', '<b>&"']], cur: 'x', label: 'Filters', key: 'fbar' });
  assert.match(html, /data-morph-key="fbar"/); assert.match(html, /aria-label="Filters"/);
  assert.match(html, /data-chpill="x" aria-selected="true">&lt;b&gt;&amp;&quot;</);
  assert.equal(PB.html({ items: [['all', 'All']], cur: 'none' }), '', 'nothing selected: no bar');
});

test('no switch: the bar is on for everyone on the phone and in AI apps; only the desktop\'s Desks view goes without', () => {
  for (const o of [{}, { tweaks: 'wizard/top-tabs' }, { shell: 'desktop', layout: 'ai-apps' }]) {
    const f = part(o);
    assert.equal(f.p.topTabs.pillOn(), true, JSON.stringify(o));
    assert.match(f.p.topTabs.pills('inbox'), /data-chpill="inbox" aria-selected="true"/, JSON.stringify(o));
  }
  for (const o of [{ shell: 'desktop' }, { shell: 'desktop', layout: 'desks' }]) {
    const f = part(o);
    assert.equal(f.p.topTabs.pillOn(), false, JSON.stringify(o));
    assert.equal(f.p.topTabs.pills('inbox'), '', JSON.stringify(o));
  }
  // The shared one-row header's last switch (wizard/ai-chats) was dropped as not needed (cleanup wizard-ux#2677), and
  // Chat tabs at the bottom with it (wizard-ux#2665): the pill bar keeps the tabs, nothing moves them.
  assert.equal(typeof part().p.topTabs.ai, 'undefined');
  assert.equal(typeof part().p.topTabs.bottomOn, 'undefined');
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

/* Archived switches like Inbox ⇄ Sent (James at show-and-tell, 2 Dec 2026: "when I tap the archive one it does a weird
 * animation… switching between inbox and sent [is] seamless… Let's make it the same as the other ones"). Archived is
 * drawn with a feed's title, so the view-step slide took it for a deeper view (48 px slide, 0.4 opacity, 180 ms) while
 * Inbox ⇄ Sent cut in place. With the pill bar a list is a list: no slide either way; a channel feed without the bar
 * still slides as before. */
function stepHarness() {
  let render = null; const frames = [];
  setup({ part: () => null, route: () => ({ view: 'list' }), env: { edgeInset: 24 }, listen() {}, frame: fn => frames.push(fn),
    on: (type, fn) => { if (type === 'render') render = fn; }, nav: { back: () => true } });
  const root = { style: {}, querySelector: () => null };
  const paint = ({ bar, feed }) => {
    const node = { classList: { contains: () => false }, querySelector: q => (q === '.ch-pdock > .ch-pbar' ? bar : q === '[data-chfeedtitle]' ? feed : null) || null };
    root.querySelector = q => (q === ':scope > [data-part="list"]' ? node : null);
    root.style = {}; render({ part: 'list', el: root });
    return root.style.transform || '';
  };
  return { paint };
}
test('with the pill bar, Inbox → Archived → Sent → Archived → Inbox never slides (Archived is a list, as Inbox and Sent)', () => {
  const h = stepHarness(), bar = {}, feed = {};
  h.paint({ bar });
  for (const v of ['archived', 'sent', 'archived', 'inbox']) assert.equal(h.paint({ bar, feed: v === 'archived' ? feed : null }), '', v);
});
test('without the pill bar a feed is still a deeper view: it slides in from the right and back from the left', () => {
  const h = stepHarness(), feed = {};
  h.paint({});
  assert.match(h.paint({ feed }), /translateX\(48px\)/);
  assert.match(h.paint({}), /translateX\(-48px\)/);
});
test('a swipe to or from Archived settles the list exactly as Inbox ⇄ Sent does', () => {
  const look = (view, dx) => { const h = swipeHarness(view), r = h.swipe(dx); return [r.to, h.body.style.transform, h.body.style.transition]; };
  const sent = look('inbox', -160);
  assert.equal(sent[0], 'sent'); assert.match(sent[2], /transform \.18s/, 'Inbox → Sent: the slide-in settle');
  assert.deepEqual(look('sent', -160), ['archived', sent[1], sent[2]], 'Sent → Archived: the same settle');
  assert.deepEqual(look('archived', 160), ['sent', sent[1], sent[2]], 'Archived → Sent: the same settle');
});

/* The desktop's AI apps pane (layouts/ai-apps/desktop-sizes.js, given desktop.js's 384 / 320): a phone's width by default. */
const { sizesPart } = await import('../web/layouts/ai-apps/desktop-sizes.js');
function sizesWith({ on, sized = {}, width = 1440 }) {
  const prev = globalThis.innerWidth; globalThis.innerWidth = width;
  const node = () => ({ append() {}, setAttribute() {}, classList: { add() {}, remove() {} }, style: { setProperty() {}, removeProperty() {} } });
  const S = sizesPart({ aadVars: { sized }, api: { listen() {}, after() { return () => {}; }, frame() { return () => {}; }, storage: { set() {} } }, COLS: { tabs: 200, tabsRail: 52 },
    el: node, FLIP_MS: 220, host: null, paneWins: () => 1, placePanes() {}, RAIL: 52, root: { dataset: { aadSide: 'open' }, style: { setProperty() {} } }, scene: { append() {} },
    SIDE: 288, sideDefault: () => on ? 384 : 288, sideMin: () => on ? 320 : 0, SIZE_LIMITS: { side: [220, 440], tabs: [160, 320], app: [360, 1400] } });
  const r = S.sizes().side[0]; globalThis.innerWidth = prev; return r;
}
test('desktop: the chats pane defaults to 384 px; the owner\'s own width wins', () => {
  assert.equal(sizesWith({ on: true }), 384);
  assert.equal(sizesWith({ on: true, sized: { side: 340 } }), 340, 'a width the owner dragged stays his');
  assert.equal(sizesWith({ on: true, width: 1150 }), 368, 'a narrow window still caps it (a third of the width)');
  assert.equal(sizesWith({ on: true, sized: { side: 220 } }), 320, 'never narrower than the bar needs (320)');
});

// owner-correction: humanitylabs-org/wizard-ux#2348 · 2026-12-02 · "Now it's pushed too far to the right, please kind of space it in between the plus sign and the left edge. Like, make it look nicely positioned in between there. You're like forcing it hard to one edge or the other."
// wizard-ux issue 2348: the phone bar's right edge is placed (--ch-pbar-right, a whole pixel, by WizCore.pillBar.place) so its two gaps match; the desktop is untouched.
test('the phone bar is centred between the left edge and the +: place() writes a whole-pixel right, once', () => {
  const run = (shell, fabLeft, barW = 205.21875, fabW = 54) => {
    const props = {}, writes = [], parent = {};
    const style = { getPropertyValue: k => props[k] || '', setProperty: (k, v) => { props[k] = v; writes.push(v); }, removeProperty: k => { delete props[k]; } };
    const bar = { getBoundingClientRect: () => ({ width: barW }), offsetWidth: Math.round(barW), closest: () => list };
    const dock = { offsetLeft: 0, offsetWidth: 390, offsetParent: parent, style, querySelector: q => q === ':scope > .ch-pbar' ? bar : null };
    const fab = { offsetLeft: fabLeft, offsetWidth: fabW, offsetParent: parent, closest: () => list };
    const list = { matches: q => q === '.ch-list', isConnected: true, querySelector: q => q === ':scope > .ch-pdock' ? dock : q === ':scope > .ch-fab' ? fab : null, closest: () => list };
    const ctx = { document: { documentElement: { dataset: { shell } } }, window: { WizCore: {} }, console };
    ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(src, ctx);
    const P = ctx.window.WizCore.pillBar, right = P.place(list);
    P.place(list);
    return { right, props, writes, left: 390 - right - barW, gap: right - (390 - fabLeft) };
  };
  const a = run('phone', 322); // a 52 px + at 16 px from the right of a 390 px phone (the + starts 68 px from the right)
  assert.ok(Number.isInteger(a.right) && Math.abs(a.left - a.gap) <= 1, `equal gaps: ${a.left} and ${a.gap}`);
  assert.equal(a.props['--ch-pbar-right'], a.right + 'px'); assert.equal(a.writes.length, 1, 'written only when it changes');
  const n = run('phone', 292 - 30, 205.21875); // a 360-ish case: still equal
  assert.ok(Math.abs(n.left - n.gap) <= 1);
  const wide = run('phone', 322, 310); // too wide to centre (gaps under 8 px): today's place, 8 px left of the +
  assert.equal(wide.right, 68 + 8);
  assert.equal(run('desktop', 322).right, null, 'the desktop is untouched');
  // The CSS that reads --ch-pbar-right and the call after each paint run in Chromium: tests/qa-ai-chats-pill-bar.cjs.
});

// wizard-ux issue 2349: a tag's list names the tag once; its title row carries back, the name and the ▾ (no "‹ Tag" row).
test('a tag\'s title row leads with back and names the tag once', () => {
  const f = part();
  const html = f.p.switcher.feedTitle(f.W.main, { id: 'trip', name: 'Trip' }, true);
  assert.match(html, /<h2 class="ch-tbar-t"><button[^>]*data-chchanback[^>]*aria-label="Back"/, 'back leads the title, inside it');
  assert.match(html, /data-chswitch/, 'the ▾ stays');
  assert.equal(html.match(/>Trip</g)?.length, 1, 'the name once');
  assert.doesNotMatch(f.p.switcher.feedTitle(f.W.main, { id: 'trip', name: 'Trip' }), /data-chchanback/, 'without back asked: as before');
  assert.doesNotMatch(f.p.switcher.feedTitle(f.W.main, { archivedFeed: true }, false), /data-chchanback/, 'Archived: as before');
  // (that the list paint draws no "‹ Tag" row under it is checked in Chromium: tests/qa-tag-lists.cjs step 6)
  // Main versus routed: a host-profile, container or restricted agent's list is not the switcher's, so it draws no title
  // row at all; its tag keeps the one "‹ Tag" row (core/chats-chanui.js chanHead), never two.
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.p.switcher.on(f.W[id]), false, id + ': no switcher title row');
  assert.equal(f.p.switcher.on(f.W.main), true, 'main: the title row, with back in it');
});
