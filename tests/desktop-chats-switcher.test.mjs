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
  return { S: win.WizCore.chatsSwitcher, sw, w, anchor, anchorAttrs, calls, doc, key, press, pop: () => pop, setCur: k => { cur = k; } };
}

test('desktop.html: the file makes the desktop switcher itself, so Chats draws the title ▾ and no bottom bar', () => {
  const h = desk();
  assert.ok(h.S, 'WizCore.chatsSwitcher exists on the desktop');
  assert.equal(h.S.on(), true, 'on: Chats lists use the title switcher (core/chats-sent.js csOn)');
  assert.equal(desk({ shell: 'phone' }).S, undefined, 'the phone page makes its own (app.js), never the desktop one');
});

test('the title opens the same sheet under it, Inbox · Sent · Archived first, then tags and agents', () => {
  const h = desk();
  assert.equal(h.S.open('title', { w: h.w, sw: h.sw, anchor: h.anchor }), true);
  assert.equal(h.S.isOpen(), true);
  const p = h.pop();
  assert.equal(p.hidden, false); assert.match(p.className, /\bcs-pop\b/, 'the popover look');
  assert.deepEqual(p.items().map(x => x.dataset.csview), ['inbox', 'sent', 'archived', '#trip', '#@agent:claude']);
  assert.match(p.innerHTML, /Inbox<\/span><b class="cs-n">7<\/b>/, 'Inbox with its count, as on the phone');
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
