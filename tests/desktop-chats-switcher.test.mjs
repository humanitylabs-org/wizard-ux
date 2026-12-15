// owner-correction: humanitylabs-org/wizard-ux#2097 · 2026-11-29 · "Why am I still seeing this ugly inbox tags sent on desktop, I asked to have the same UX as mobile"
// wizard-ux issue 2097: the desktop has the phone's Chats switcher. web/app-chatsswitch.js runs in node:vm as
// desktop.html loads it (data-shell="desktop", no #dock): it makes WizCore.chatsSwitcher itself, so Chats' list
// (core/chats-sent.js) draws the title ▾ and no bottom Inbox · Tags · Sent bar. The title opens the same sheet as a
// popover for the window it belongs to (Inbox · Sent · Archived first, then the tags and agents); a press outside, Esc
// and Tab close it; the arrows move along the views and Enter picks one; a press on the title while it is open closes
// it. The phone (data-shell="phone") gets no desktop switcher. Browser proof: tests/qa-desktop-chats-switcher.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');

function desk({ shell = 'desktop' } = {}) {
  const listeners = { doc: {}, win: {} }, calls = { go: [] };
  const on = (bag) => (t, f, cap) => { (bag[t] ||= []).push({ f, cap: !!cap }); };
  let pop = null;
  const doc = {
    documentElement: { dataset: { shell }, clientWidth: 1440, clientHeight: 960 },
    activeElement: null,
    getElementById: () => null,
    addEventListener: on(listeners.doc),
    body: { append: n => { pop = n; } },
    createElement: () => {
      const cls = new Set(), attrs = {};
      const el = {
        dataset: {}, style: {}, hidden: false, innerHTML: '', offsetHeight: 240,
        classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) },
        setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: k => attrs[k] ?? null, listeners: {},
        addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
        contains: n => n === el || !!n?.inPop,
        items: () => el.cache?.html === el.innerHTML ? el.cache.list : (el.cache = { html: el.innerHTML, list: [...el.innerHTML.matchAll(/data-csview="([^"]+)"([^>]*)>/g)].map(m => ({ inPop: true, dataset: { csview: m[1] }, current: /aria-current="true"/.test(m[2]), focus() { doc.activeElement = this; }, closest() { return this; } })) }).list,
      };
      el.querySelectorAll = () => el.items();
      el.querySelector = sel => { const list = el.items(); return sel.includes('aria-current') ? list.find(x => x.current) || null : list[0] || null; };
      return el;
    },
  };
  const win = { WizCore: { appParts: {}, workspaceNav: { label: () => '7' } }, addEventListener: on(listeners.win), requestAnimationFrame: f => f(), innerWidth: 1440, innerHeight: 960 };
  win.window = win;
  const ctx = { window: win, document: doc, addEventListener: on(listeners.win), Date, Math, JSON, Object, Array, String, console };
  vm.createContext(ctx);
  vm.runInContext(read('app-chatsswitch.js'), ctx);
  let cur = 'inbox';
  const sw = {
    views: () => ({ cur, base: [{ key: 'inbox', label: 'Inbox' }, { key: 'sent', label: 'Sent' }, { key: 'archived', label: 'Archived' }], grid: [{ key: '#trip', kind: 'tag', emoji: '✈️', label: 'Trip' }, { key: '#@agent:claude', kind: 'agent', sigil: '<i></i>', label: 'Claude' }] }),
    view: () => cur, go: (w, key) => { calls.go.push([w.id, key]); cur = key; return true; },
  };
  const w = { id: 'chats-1' };
  const anchorAttrs = {};
  const anchor = { isConnected: true, focus() { doc.activeElement = this; }, setAttribute: (k, v) => { anchorAttrs[k] = v; }, getBoundingClientRect: () => ({ top: 100, bottom: 144, left: 130 }), closest: s => s.includes('[data-chswitch]') ? anchor : null };
  const key = k => { let stopped = false, prevented = false; for (const l of listeners.win.keydown || []) l.f({ key: k, preventDefault() { prevented = true; }, stopImmediatePropagation() { stopped = true; } }); return { stopped, prevented }; };
  const press = target => { for (const l of listeners.doc.pointerdown || []) l.f({ target }); };
  return { win, S: win.WizCore.chatsSwitcher, sw, w, anchor, anchorAttrs, calls, doc, key, press, pop: () => pop, setCur: k => { cur = k; } };
}

test('desktop.html: the file makes the desktop switcher itself, so Chats draws the title ▾ and no bottom bar', () => {
  const h = desk();
  assert.ok(h.S, 'WizCore.chatsSwitcher exists on the desktop');
  assert.equal(h.S.on(), true, 'on: Chats lists use the title switcher (core/chats-sent.js csOn)');
  assert.equal(desk({ shell: 'phone' }).S, undefined, 'the phone page makes its own (app.js), never the desktop one');
});

test('the title opens the phone\'s menu under it (issue 2957: the slot menu panel), Inbox · Sent · Archived first, then tags and agents', () => {
  const h = desk();
  assert.equal(h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor }), true);
  assert.equal(h.S.isOpen(), true);
  const p = h.pop();
  assert.equal(p.hidden, false); assert.equal(p.className, 'ap-panel cs-ap', 'the slot menu panel, never the tile sheet'); assert.equal(p.dataset.at, 'title');
  assert.doesNotMatch(p.innerHTML, /cs-tile|cs-big|cs-grid/, 'no tile grid');
  assert.match(p.innerHTML, /class="ap-row ap-cur"><button type="button" class="ap-open"[^>]*data-csview="inbox"/, 'rows, the view showing marked');
  assert.deepEqual(p.items().map(x => x.dataset.csview), ['inbox', 'sent', 'archived', '#trip', '#@agent:claude']);
  assert.match(p.innerHTML, /Inbox<\/span><b class="cs-apn">7<\/b>/, 'Inbox with its count, as on the phone');
  assert.equal(p.style.top, '148px', 'right under the title'); assert.equal(p.style.left, '130px');
  assert.equal(h.doc.activeElement?.dataset.csview, 'inbox', 'the view showing has the focus');
  assert.equal(h.anchorAttrs['aria-expanded'], 'true');
});

test('a view picked switches that window; the same view only closes', () => {
  const h = desk();
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  for (const f of h.pop().listeners.click) f({ target: { closest: () => ({ dataset: { csview: 'sent' } }) } });
  assert.deepEqual(h.calls.go, [['chats-1', 'sent']]); assert.equal(h.S.isOpen(), false);
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor }); h.S.pick('sent');
  assert.equal(h.calls.go.length, 1, 'Sent again: nothing to switch');
});

test('Esc closes it and gives the focus back to the title; Tab closes it; no other key is taken while closed', () => {
  const h = desk();
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  const r = h.key('Escape');
  assert.ok(r.stopped && r.prevented, 'Esc stays with the switcher (the desktop keys never see it)');
  assert.equal(h.S.isOpen(), false); assert.equal(h.doc.activeElement, h.anchor); assert.equal(h.anchorAttrs['aria-expanded'], 'false');
  assert.equal(h.key('Escape').stopped, false, 'closed: Esc is the desktop\'s again');
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor }); h.key('Tab'); assert.equal(h.S.isOpen(), false);
});

test('the arrows move along the views and Enter picks one', () => {
  const h = desk();
  h.setCur('sent');
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  assert.equal(h.doc.activeElement.dataset.csview, 'sent');
  h.key('ArrowDown'); assert.equal(h.doc.activeElement.dataset.csview, 'archived');
  h.key('ArrowDown'); assert.equal(h.doc.activeElement.dataset.csview, '#trip');
  h.key('ArrowUp'); assert.equal(h.doc.activeElement.dataset.csview, 'archived');
  const r = h.key('Enter'); assert.ok(r.stopped);
  assert.deepEqual(h.calls.go, [['chats-1', 'archived']]); assert.equal(h.S.isOpen(), false);
});

test('a press outside closes it without a switch; a press on the title closes it and its click does not reopen it', () => {
  const h = desk();
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  h.press({ closest: () => null }); assert.equal(h.S.isOpen(), false); assert.equal(h.calls.go.length, 0);
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  h.press(h.anchor); assert.equal(h.S.isOpen(), false);
  assert.equal(h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor }), false, 'the same click: stays closed');
  assert.equal(h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor }), true, 'the next click opens it');
  h.press({ inPop: true }); assert.equal(h.S.isOpen(), true, 'a press inside keeps it');
});

// Main versus routed (AGENTS.md Agent chat parity): the real Chats part (core/chats-sent.js) beside the desktop part, in
// one desktop page. The main agent's list gets the title ▾ (and no bottom bar); a routed agent's list (host-profile,
// container, restricted) keeps today's look: no switcher, no tabs, its threads unchanged.
function page() {
  const h = desk(), W = {}, CH = {}, calls = { open: [] };
  const ctx = vm.createContext({ window: h.win, document: h.doc, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, Date, Math, JSON, Object, Array, String, Set, Map, console });
  vm.runInContext(read('core/chats-sent.js'), ctx);
  const ch = id => (CH[id] ||= {}), chatVars = { chanView: 'activity' };
  const rows = [{ id: 'a', channel: 'trip', at: 3 }];
  const sp = h.win.WizCore.chatsParts.sent({
    agentName: id => id, agentRec: id => ({ id }), ago: () => '', AGS: () => ({ defaultId: () => 'hermes', sigil: () => '' }), ch, CH, CHAN_AGENT: '@agent:', CHAN_VIEW_KEY: 'k',
    chanAgentsList: () => [{ id: 'hermes', is_default: true }], chanAt: s => s.at, chanElsewhere: () => false, chanFace: c => ({ emoji: '✈️', label: c.name }),
    chanGenAgent: () => '', chanNeeds: () => false, chanNewCount: () => 0, channelsFor: () => [{ id: 'trip', name: 'Trip' }],
    chanOpen: w => (W[w.id]?.chan ? { id: W[w.id].chan.id, name: 'x' } : null), chanSide: () => false, chanUnreadN: () => 0,
    chatsBack: w => { w.thread = null; }, chatVars, clip: s => s, closeRowSheet() {}, elOf: () => null, esc: s => String(s), H: { win: id => W[id] }, ibMark() {}, ibRow() {}, ibTagFace() {}, ibThreadRow() {},
    inChannel: (c, s) => s.channel === c.id, LIVE: { sentLog: { fresh() {}, read: () => null }, sessionsFor: () => rows, onChange() {} }, openChannel: (w, id) => { calls.open.push([w.id, id]); W[w.id].chan = { id, prev: null }; return true; },
    openChat() {}, owner: id => id, renderChatList() {}, rerenderList() {}, rowAgent: s => s.agent || 'hermes', setFocus: (w, f) => { W[w.id].focus = f; }, toast() {}, W, winAgent: w => w?.agent || '',
  });
  return { h, sp, W, calls };
}
const ROUTES = [['host-ops', 'host'], ['box', 'container'], ['locked', 'restricted']];

test('main agent versus routed lists: only the main list gets the ▾ and loses the bottom bar', () => {
  const { h, sp, W } = page();
  const main = W.main = { id: 'main', app: 'chats' };
  assert.equal(h.win.WizCore.chatsSwitcher.on(), true);
  assert.equal(sp.switcher.on(main), true, 'main: the title switcher (core/chats-listpaint.js then draws no .ch-tabbar)');
  assert.match(sp.titleBar('inbox', { n: 4, pick: sp.switcher.on(main) }), /data-chswitch[^>]*><span>Inbox<\/span><small class="ch-tbar-n"[^>]*>4<\/small><svg class="ch-tbar-chev"/);
  for (const [agent, kind] of ROUTES) {
    const w = W[agent] = { id: agent, app: 'chats', agent, kind };
    assert.equal(sp.switcher.on(w), false, `${kind}: no switcher on a routed agent's list`);
    assert.equal(sp.sentTabsOn(w), false, `${kind}: no tabs either, today's look`);
  }
});

test('the ▾ on the main list opens the desktop popover for that window, and a tag picked switches it (Back: Inbox)', () => {
  const { h, sp, W, calls } = page();
  const main = W.main = { id: 'main', app: 'chats' };
  assert.equal(sp.sentClick({ target: { closest: s => s === '[data-chswitch]' ? h.anchor : null } }, 'main', main), true);
  assert.equal(h.win.WizCore.chatsSwitcher.isOpen(), true);
  assert.deepEqual(h.pop().items().map(x => x.dataset.csview), ['inbox', 'sent', 'archived', '#trip']);
  for (const f of h.pop().listeners.click) f({ target: { closest: () => ({ dataset: { csview: '#trip' } }) } });
  assert.deepEqual(calls.open, [['main', 'trip']]); assert.equal(sp.switcher.view(main), '#trip');
  assert.equal(h.win.WizCore.chatsSwitcher.isOpen(), false);
});

test('the desktop phone bar moves the menu into its layer over the AI chats tile: the phone\'s layout, pointing at the tile (issue 2957)', () => {
  const h = desk(), pts = [];
  h.win.WizCore.phoneBar = { point: (panel, tile) => pts.push([panel, tile]) };
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  const p = h.pop(), layer = { kids: [], append(n) { this.kids.push(n); n.parentNode = this; } };
  const tile = { setAttribute() {}, getBoundingClientRect: () => ({ top: 700, bottom: 740, left: 280, right: 350 }) };
  assert.equal(h.S.anchorTo(tile, layer), true);
  assert.deepEqual(layer.kids, [p], 'in the bar\'s menu layer');
  assert.equal(p.dataset.at, 'bar'); assert.equal(p.className, 'ap-panel cs-ap');
  assert.deepEqual(p.items().map(x => x.dataset.csview), ['#trip', '#@agent:claude', 'inbox', 'sent', 'archived'], 'Folders and Agents on top, Inbox · Sent · Archived next to the tile');
  assert.match(p.innerHTML, /data-csfoot/, 'the fixed block by the tile');
  assert.equal(p.style.left, '', 'the layer places it'); assert.deepEqual(pts.at(-1), [p, tile], 'it points at the tile');
  assert.equal(h.key('ArrowDown').prevented, true, 'the keys still move along it');
  h.S.close(); h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  assert.equal(p.dataset.at, 'title', 'the title opens it under the title again');
});

test('a list too long for the room under the title ends at the screen\'s foot and scrolls, never off screen', () => {
  const h = desk();
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  const p = h.pop();
  assert.equal(p.style.maxHeight, '', 'a short list keeps its own height');
  h.S.close(); p.offsetHeight = 1200;
  h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor });
  assert.equal(p.style.top, '148px'); assert.equal(p.style.maxHeight, '804px', '960 - 8 - 148');
  // the phone bar opens it from the title, then moves it over its tile: the title's cap goes with the title's place
  h.S.anchorTo({ setAttribute() {}, getBoundingClientRect: () => ({ top: 700, bottom: 740, left: 280, right: 350 }) }, { append(n) { n.parentNode = this; } });
  assert.equal(p.style.maxHeight, '', 'over the bar the panel\'s own max-height applies');
});
