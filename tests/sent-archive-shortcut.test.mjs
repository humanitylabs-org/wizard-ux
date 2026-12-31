// The menu behind a hold on AI Chats' Sent pill (humanitylabs-org/wizard-ux#3260): WosContextMenu.open's `shade` (an
// outside tap only closes it, and the lift of the press that opened it does nothing) and `above` (over a bar at the
// screen's foot even with room below). Real core/context-menu.js on a small DOM; the whole gesture in a real browser:
// tests/qa-sent-archive-shortcut.cjs. The hold itself: tests/app-frame.test.mjs; what Archive opens: agent-lists.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function page() {
  const el = tag => {
    const n = { tag, children: [], className: '', style: {}, on: {}, isConnected: true, classList: { add() {} }, setAttribute() {}, append(...c) { for (const x of c) n.appendChild(x); },
      appendChild(c) { c.parent = n; n.children.push(c); return c; }, remove() { n.parent.children = n.parent.children.filter(x => x !== n); }, contains: t => t === n || n.children.some(c => c.contains(t)),
      addEventListener(t, f) { (n.on[t] ||= []).push(f); }, focus() {}, querySelectorAll: () => n.children.filter(c => c.tag === 'button'), getBoundingClientRect: () => ({ left: 0, top: 0, width: 220, height: 70 }) };
    return n;
  };
  const body = el('body'), docOn = {};
  const doc = { body, createElement: el, createElementNS: (_, t) => el(t), addEventListener(t, f) { docOn[t] = f; } };
  const win = { innerWidth: 412, innerHeight: 915, addEventListener() {} }; doc.defaultView = win;
  const ctx = { document: doc, window: win, navigator: {}, AbortController, Number, Object, Math }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../web/core/context-menu.js', import.meta.url), 'utf8'), ctx);
  const anchor = Object.assign(el('button'), { ownerDocument: doc, getBoundingClientRect: () => ({ left: 172, top: 784, bottom: 820 }) });
  const send = (n, type) => { const e = { target: n, preventDefault() {}, stopPropagation() {} }; if (type === 'pointerdown') docOn.pointerdown(e); for (const f of n.on[type] || []) f(e); };
  return { M: win.WosContextMenu, body, anchor, send, find: c => body.children.find(n => n.className.split(' ').includes(c)) };
}
const items = [{ label: 'Archive', icon: 'archive', action() {} }];

test('shade: the opening press\'s lift leaves the menu open, an outside tap closes it and is used up', () => {
  const p = page(); p.M.open({ anchor: p.anchor, items, shade: true });
  const cover = p.find('wos-cm-cover'); assert.ok(cover);
  p.send(cover, 'click'); assert.equal(p.M.isOpen, true, 'a click whose press began before the menu');
  p.send(cover, 'pointerdown'); assert.equal(p.M.isOpen, true, 'still there on the press, so the click cannot fall through');
  p.send(cover, 'click'); assert.equal(p.M.isOpen, false); assert.equal(p.body.children.length, 0, 'menu and cover both gone');
});
test('without shade nothing covers the page, and an outside press closes the menu as before', () => {
  const p = page(); p.M.open({ anchor: p.anchor, items });
  assert.equal(p.find('wos-cm-cover'), undefined);
  p.send(p.anchor, 'pointerdown'); assert.equal(p.M.isOpen, false);
});
test('above: over the anchor even with room below; otherwise below as before', () => {
  const p = page(); p.M.open({ anchor: p.anchor, items, above: true });
  assert.equal(p.find('wos-context-menu').style.top, (784 - 70 - 6) + 'px');
  p.M.open({ anchor: p.anchor, items }); assert.equal(p.find('wos-context-menu').style.top, 826 + 'px');
});
