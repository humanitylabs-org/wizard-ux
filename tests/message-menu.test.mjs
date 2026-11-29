// Copy, Share and Reply on long-press (wizard-ux issue 2122, switch wizard/message-menu, off by default). With the switch
// on, only the time shows under a message; a long-press (touch) or right-click (mouse) on the message opens the shared
// action menu (WosContextMenu) with the buttons that message has, and a choice clicks that same button. The browser proof
// (phone long-press and desktop right-click, main and routed threads, switch on and off: the row under each message,
// what each choice does, no selection menu under the hold) is tests/qa-message-menu.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/message-menu';

// static-rule: the switch's catalog, help and manifest entries (an inventory, not a feature)
test('its own switch: listed, off by default, in no bundle, linked to the issue', () => {
  const m = JSON.parse(read('web/tweaks/wizard/message-menu/manifest.json')), cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.equal(m.id, ID); assert.equal(m.area, 'chats'); assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2122']);
  assert.ok(cat.tweaks.includes(ID));
  assert.ok(!cat.defaults.includes(ID) && !cat.promotedDefaults.includes(ID), 'off by default');
  for (const [b, members] of Object.entries(cat.bundles || {})) assert.ok(b !== ID && !members.includes(ID), `not part of the ${b} bundle (#2117)`);
  const help = JSON.parse(read('skill/help.json'));
  assert.ok(JSON.stringify(help).includes(`"${ID}"`), 'the help skill knows where it is');
});

// The real msgMenu from core/chats-bind.js on a tiny fake page: which press opens which menu.
function harness({ tweaks = ID, selection = '' } = {}) {
  const src = read('web/core/chats-bind.js');
  const from = src.indexOf("  const MSG_MENU = 'wizard/message-menu';"), to = src.indexOf('  /* Words from outside');
  assert.ok(from > 0 && to > from, 'msgMenu is in chats-bind.js');
  const listeners = {}, opened = [], clicks = [];
  const el = (cls, parent, attrs = {}) => {
    const n = { cls: new Set(cls.split(' ').filter(Boolean)), parent, kids: [], attrs, isConnected: true,
      classList: { add: c => n.cls.add(c), remove: c => n.cls.delete(c), contains: c => n.cls.has(c) },
      click: () => clicks.push(n.attrs.label) };
    if (parent) parent.kids.push(n);
    return n;
  };
  const up = (n, f) => { for (let x = n; x; x = x.parent) if (f(x)) return x; return null; };
  const has = (n, c) => n.cls.has(c);
  const root = el('ch-msgs'), msgU = el('msg u', root), bubU = el('bub', msgU), metaU = el('mmeta', msgU);
  const msgA = el('msg a', root), bubA = el('bub', msgA), metaA = el('mmeta', msgA), link = el('link', bubA), rb = el('ch-rb', bubA);
  el('', metaU, { label: 'Reply', sel: '[data-mquote]' });
  for (const [l, s] of [['Copy', '[data-mcopy]'], ['Share', '[data-mshare]'], ['Reply', '[data-mquote]']]) el('', metaA, { label: l, sel: s });
  const closest = n => sel => {
    if (sel.startsWith('a[href]')) return up(n, x => has(x, 'link') || has(x, 'ch-rb')) || null;
    if (sel.includes('.msg.u')) return up(n, x => has(x, 'msg') && (has(x, 'u') || has(x, 'a')));
    if (sel === '.ch-mmenu-on') return up(n, x => has(x, 'ch-mmenu-on'));
    return null;
  };
  for (const n of [root, msgU, bubU, msgA, bubA, link, rb]) {
    n.closest = closest(n);
    n.contains = t => !!up(t, x => x === n);
    n.querySelector = sel => {
      if (sel === ':scope > .bub') return n.kids.find(k => has(k, 'bub')) || null;
      const m = /^:scope > \.mmeta > (.+)$/.exec(sel); if (!m) return null;
      return n.kids.find(k => has(k, 'mmeta'))?.kids.find(b => b.attrs.sel === m[1]) || null;
    };
  }
  const sel = { isCollapsed: !selection, rangeCount: selection ? 1 : 0, getRangeAt: () => ({ intersectsNode: n => selection === 'across' ? n === msgA || n === msgU : n === msgA }), removeAllRanges() { this.isCollapsed = true; } };
  const ctx = {
    document: { documentElement: { dataset: { tweaks } }, elementFromPoint: () => bubA, createRange: () => ({ selectNodeContents() {} }) },
    window: { getSelection: () => sel, WosSelMenu: { hide() {} }, WosContextMenu: { isOpen: false, open: o => { opened.push(o); ctx.window.WosContextMenu.isOpen = true; } }, matchMedia: () => ({ matches: false }) },
    vib() {}, setTimeout: fn => { ctx.pending = fn; return 1; }, clearTimeout() {}, Date,
  };
  ctx.root = { addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); } };
  vm.runInNewContext(src.slice(from, to) + '\nmsgMenu(root);', ctx);
  const fire = (t, e) => { for (const fn of listeners[t] || []) fn({ preventDefault() { e.prevented = true; }, defaultPrevented: false, isPrimary: true, ...e }); return e; };
  return { fire, opened, clicks, ctx, n: { bubU, bubA, link, rb, msgA } };
}

test('right-click on a reply offers its Copy, Share and Reply; a choice clicks that same button', () => {
  const h = harness();
  const e = h.fire('contextmenu', { target: h.n.bubA, clientX: 40, clientY: 300, button: 2, pointerType: 'mouse' });
  assert.equal(e.prevented, true, 'the browser menu gives way');
  assert.equal(h.opened.length, 1);
  assert.deepEqual([...h.opened[0].items].map(i => i.label), ['Copy', 'Share', 'Reply'], 'no Select text with a mouse: dragging selects');
  h.opened[0].items[1].action();
  assert.deepEqual(h.clicks, ['Share']);
});

test('a touch hold on your own message offers Reply and Select text', () => {
  const h = harness();
  h.fire('pointerdown', { target: h.n.bubU, clientX: 300, clientY: 200, pointerType: 'touch' });
  h.ctx.document.elementFromPoint = () => h.n.bubU;
  h.ctx.pending();
  assert.deepEqual(h.opened.map(o => [...o.items].map(i => i.label)), [['Reply', 'Select text']]);
});

test('switch off, a link, a reply button or words already selected (also across messages): nothing opens', () => {
  for (const [why, h, target] of [['off', harness({ tweaks: 'wizard/desktop-chats' }), 'bubA'], ['link', harness(), 'link'], ['reply button', harness(), 'rb'], ['selection', harness({ selection: 'venue' }), 'bubA'], ['selection across two messages', harness({ selection: 'across' }), 'bubU']]) {
    const e = h.fire('contextmenu', { target: h.n[target], clientX: 1, clientY: 1, button: 2, pointerType: 'mouse' });
    assert.equal(h.opened.length, 0, why); assert.notEqual(e.prevented, true, `${why}: the page's own menu stays`);
  }
});
