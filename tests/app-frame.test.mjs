// One app frame (wizard-ux issue 2544, on for everyone): the shell's header puts an app's
// actions in two fixed places (Search left, one action or More right), refuses an app's own header, and draws the
// app's tabs in Agents' tab bar. Runs the real core/app-services.js on a small DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withServicesParts } from './fixtures/app-services-parts.mjs';
import { ink } from './fixtures/svg-ink.mjs';
const source = withServicesParts(readFileSync(new URL('../web/core/app-services.js', import.meta.url), 'utf8'));
class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.hidden = false; this.textContent = ''; this.className = ''; this.style = { p: {}, getPropertyValue: k => this.style.p[k] || '', setProperty: (k, v) => { this.style.p[k] = v; } };
    const s = new Set(); this.classList = { s, add: (...c) => c.forEach(x => s.add(x)), remove: (...c) => c.forEach(x => s.delete(x)), contains: c => s.has(c) }; }
  get firstChild() { return this.children[0] || null; }
  append(...k) { for (const c of k) { c.parentNode = this; this.children.push(c); } }
  insertBefore(c, ref) { c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); }
  replaceChildren(...k) { this.children = []; this.append(...k); }
  remove() { const p = this.parentNode; if (p) p.children.splice(p.children.indexOf(this), 1); }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(e, f) { (this.listeners[e] ||= []).push(f); }
  insertAdjacentHTML(_, h) { this._html = (this._html || '') + h; }
  set innerHTML(v) { this._html = v; }
  get isConnected() { return true; } get offsetWidth() { return 0; }
  getBoundingClientRect() { return { width: 0 }; }
  querySelector(sel) { const m = /^:scope > \.([\w-]+)$/.exec(sel); return m ? this.children.find(c => c.className.split(' ').includes(m[1])) || null : null; }
  matches() { return false; } closest(sel) { return sel === '.win' ? this.win : null; } getClientRects() { return [1]; } get offsetHeight() { return 30; }
}
function fixture({ shell = 'phone', standalone = false, tweaks = 'wizard/other' } = {}) {
  const location = new URL('https://wizard.example/wizard-os-home/'), posted = [], menus = [], events = [];
  const win = new El('article'), bar = new El('header'); bar.className = 'wbar'; win.append(bar); if (standalone) win.id = 'singleApp';
  const child = { location: new URL('/messenger/', location), document: {}, addEventListener() {}, postMessage: m => posted.push(m) };
  const frame = { tagName: 'IFRAME', src: child.location.href, isConnected: true, contentWindow: child, hasAttribute: () => false, own: false, toggleAttribute(k, v) { if (k === 'data-app-head') this.own = !!v; }, addEventListener() {}, removeEventListener() {}, closest: s => s === '.win' ? win : null };
  const app = { id: 'messenger', name: 'Messenger', kind: 'wizard', url: '/messenger/' };
  const root = { dataset: { shell, tweaks }, hasAttribute: k => standalone && k === 'data-app-session' };
  const window = { WizCore: { apps: () => ({ APPS: [app] }), workspaceNav: { setCount() {} } }, dispatchEvent(e) { events.push(e); }, WosContextMenu: { open: o => menus.push(o) } };
  const watchers = [];
  class MutationObserver { constructor(fn) { this.fn = fn; } observe(el) { if (el === root) watchers.push(this.fn); } disconnect() {} }
  vm.runInNewContext(source, { window, location, URL, MutationObserver, CSS: { escape: s => s }, addEventListener() {}, setInterval() {}, setTimeout, clearTimeout, document: { hidden: false, readyState: 'loading', documentElement: root, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: t => new El(t) }, CustomEvent: class { constructor(type) { this.type = type; } }, navigator: {}, JSON });
  window.WizAppServices.attach(frame, { appId: app.id, path: app.url, isVisible: () => true });
  const service = window.WizAppServices.connect(child, {});
  return { win, bar, posted, menus, service, frame, events, window, child, root };
}
const box = f => f.bar.children.find(c => c.className === 'wtools');
const slotOf = b => Object.fromEntries(b.children.filter(c => !c.hidden).map(c => [c.dataset.tool, c.dataset.slot || '']));
const tap = (b, tool) => { for (const fn of b.listeners.click) fn({ stopPropagation() {}, target: { closest: s => s === 'button[data-tool]' ? b.children.find(c => c.dataset.tool === tool) : null } }); };
const SEARCH = { id: 'search', kind: 'button', icon: 'search', label: 'Search' }, NEW = { id: 'compose', kind: 'button', icon: 'compose', label: 'New message' };

test('Search takes the left place and the one action the right place, whatever order the app gives', () => {
  const f = fixture(); assert.equal(f.service.titlebar.set([NEW, SEARCH]), true);
  assert.deepEqual(slotOf(box(f)), { compose: 'action', search: 'search' });
  assert.equal(box(f).classList.contains('wtools-frame'), true); assert.equal(box(f).classList.contains('has-action'), true);
  // Search wears Agents' magnifier (a circle r 7 at 11,11 and a short handle), so its ink matches Agents' Search.
  assert.equal(box(f).children.find(c => c.dataset.tool === 'search')._html, '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-3.5-3.5"/></svg>');
  const g = fixture(); g.service.titlebar.set([SEARCH]); // Search alone: the right place stays empty
  assert.deepEqual(slotOf(box(g)), { search: 'search' }); assert.equal(box(g).classList.contains('has-action'), false);
});
test('more than one other action share one More button, which lists them and sends the tap back', () => {
  const f = fixture(); f.service.titlebar.set([{ id: 'qr', kind: 'button', icon: 'qr', label: 'My QR codes' }, SEARCH, { id: 'settings', kind: 'button', icon: 'settings', label: 'Settings', dot: true }]);
  const b = box(f); assert.deepEqual(slotOf(b), { search: 'search', __more: 'action' });
  assert.equal(b.children.find(c => c.dataset.tool === '__more').classList.contains('wtool-dot'), true); // the dot is not lost under More
  tap(b, '__more'); assert.equal(f.menus.length, 1);
  assert.deepEqual(f.menus[0].items.map(i => i.label), ['My QR codes', 'Settings']);
  f.menus[0].items[1].action(); assert.equal(f.posted.at(-1).type, 'wizard:app:tool'); assert.equal(f.posted.at(-1).id, 'settings');
  const g = fixture(); g.service.titlebar.set([{ id: 'hide', kind: 'button', text: 'Hide Agent', label: 'Hide Agent' }]); // a word only: under More
  assert.deepEqual(slotOf(box(g)), { __more: 'action' });
});
test('a picker is never lost: More lists its choices and a pick goes back as the tool\'s value', () => {
  const f = fixture(); f.service.titlebar.set([SEARCH, { id: 'date', kind: 'select', label: 'Report date', value: 'mon', options: [{ value: 'mon', label: 'Mon' }, { value: 'tue', label: 'Tue' }] }]);
  const b = box(f); assert.deepEqual(slotOf(b), { search: 'search', __more: 'action' });
  tap(b, '__more'); assert.deepEqual(f.menus[0].items.map(i => i.label), ['Report date: Mon ✓', 'Report date: Tue']);
  f.menus[0].items[1].action(); assert.equal(f.posted.at(-1).id, 'date'); assert.equal(f.posted.at(-1).value, 'tue');
  assert.throws(() => f.service.titlebar.set([{ id: '--tab', kind: 'button', icon: 'search', label: 'x' }])); // the tabs' reserved id
});
test('an app may not draw its own header; the shell keeps its one header over the window', () => {
  const f = fixture(); assert.equal(f.service.titlebar.set({ own: true }), false); assert.equal(f.frame.own, false);
});
const TABS = [{ id: 'all', label: 'All', on: true }, { id: 'unread', label: 'Unread', count: 3 }, { id: 'filter', label: 'Filter', menu: true }];
test('(phone): an app hands its tabs to the shell, drawn in Agents\' tab bar, and a tap goes back as --tab', () => {
  const f = fixture(); assert.equal(f.service.tabs.set(TABS), true);
  const dock = f.win.children.find(c => c.className === 'ch-pdock wapp-tabs'); assert.ok(dock);
  const pills = dock.firstChild.children; assert.equal(dock.firstChild.className, 'ch-pbar');
  assert.deepEqual(pills.map(p => [p.dataset.tab, p.className, p.children.map(c => c.textContent).join(' ')]), [['all', 'ch-ppill on', 'All'], ['unread', 'ch-ppill', 'Unread 3'], ['filter', 'ch-ppill', 'Filter']]);
  assert.equal(pills[2].attrs['aria-haspopup'], 'menu');
  for (const fn of dock.firstChild.listeners.click) fn({ stopPropagation() {}, target: { closest: () => pills[1] } });
  assert.deepEqual({ ...f.posted.at(-1) }, { type: 'wizard:app:tool', version: 1, id: '--tab', value: 'unread' });
  assert.equal(f.service.tabs.set(null), false); assert.equal(f.win.children.some(c => c.className === 'ch-pdock wapp-tabs'), false);
  assert.throws(() => f.service.tabs.set([{ id: 'Bad Id', label: 'x' }]));
});
// wizard-messenger issue 818: a `hold: true` tab reports a long-press, right-click or Menu key as --tab-hold; the click
// that ends a long-press is dropped; a tap stays --tab; a tab without `hold` never sends --tab-hold.
test('(phone): a hold on a hold tab goes back as --tab-hold, never as a tap', async () => {
  const f = fixture(); assert.equal(f.service.tabs.set([{ id: 'all', label: 'All', on: true }, { id: 'unread', label: 'Unread', count: 2, hold: true }]), true);
  const bar = f.win.children.find(c => c.className === 'ch-pdock wapp-tabs').firstChild, [all, unread] = bar.children;
  assert.equal('hold' in unread.dataset, true); assert.equal('hold' in all.dataset, false);
  const ev = (b, more = {}) => ({ stopPropagation() {}, preventDefault() { this.prevented = true; }, target: { closest: s => s.includes('[data-hold]') ? ('hold' in b.dataset ? b : null) : b }, ...more });
  const fire = (type, e) => { for (const fn of bar.listeners[type] || []) fn(e); return e; };
  const sent = () => f.posted.filter(m => m.type === 'wizard:app:tool').map(m => m.id + ' ' + m.value);
  // A finger held still: --tab-hold, and the click that ends it is dropped.
  fire('pointerdown', ev(unread, { button: 0, pointerType: 'touch', clientX: 10, clientY: 10 }));
  await new Promise(r => setTimeout(r, 520));
  fire('pointerup', ev(unread)); fire('click', ev(unread));
  assert.deepEqual(sent(), ['--tab-hold unread']);
  // A short tap: --tab, as before.
  fire('pointerdown', ev(unread, { button: 0, pointerType: 'touch', clientX: 10, clientY: 10 })); fire('pointerup', ev(unread)); fire('click', ev(unread));
  await new Promise(r => setTimeout(r, 520));
  assert.deepEqual(sent(), ['--tab-hold unread', '--tab unread']);
  // A finger that moves away cancels the hold.
  fire('pointerdown', ev(unread, { button: 0, pointerType: 'touch', clientX: 10, clientY: 10 })); fire('pointermove', ev(unread, { clientX: 40, clientY: 10 }));
  await new Promise(r => setTimeout(r, 520)); assert.equal(sent().length, 2);
  // Right-click and the Menu key / Shift+F10.
  assert.equal(fire('contextmenu', ev(unread)).prevented, true);
  fire('keydown', ev(unread, { key: 'ContextMenu' })); fire('keydown', ev(unread, { key: 'F10', shiftKey: true })); fire('keydown', ev(unread, { key: 'F10' }));
  assert.deepEqual(sent().slice(2), ['--tab-hold unread', '--tab-hold unread', '--tab-hold unread']);
  // A tab without hold: right-click is left alone, nothing is sent.
  assert.equal(fire('contextmenu', ev(all)).prevented, undefined); fire('keydown', ev(all, { key: 'ContextMenu' }));
  assert.equal(sent().length, 5);
  // An app can never use the reserved tool id as its own.
  assert.throws(() => f.service.titlebar.set([{ id: '--tab-hold', kind: 'button', icon: 'search', label: 'x' }]));
});
// wizard-ux issue 3260: the same hold, shared with AI Chats' Sent pill (WizAppServices.bindHold / tookHold).
test('bindHold: a mouse holds only when asked; the lift counts once and lapses, so a later tap is a tap', async () => {
  const { bindHold, tookHold } = fixture().window.WizAppServices, b = new El('button'), hits = [], nap = ms => new Promise(r => setTimeout(r, ms));
  const ev = pointerType => ({ button: 0, pointerType, clientX: 5, clientY: 5, preventDefault() {}, target: { closest: s => s === '.x' ? b : null } });
  const bar = mouse => { const n = new El('nav'); bindHold(n, '.x', x => hits.push(x), { mouse }); return (t, p) => { for (const f of n.listeners[t]) f(ev(p)); }; };
  const touchOnly = bar(false), both = bar(true);
  touchOnly('pointerdown', 'mouse'); await nap(520); assert.equal(hits.length, 0);
  both('pointerdown', 'mouse'); await nap(520); assert.deepEqual(hits, [b]);
  both('pointerup', 'mouse'); assert.equal(tookHold(b), true, 'the click of the lift'); assert.equal(tookHold(b), false, 'only once');
  // Android sends no click after a long-press: the mark lapses by itself.
  both('pointerdown', 'touch'); await nap(520); both('pointerup', 'touch'); await nap(750); assert.equal(tookHold(b), false);
  // Android's own long-press (contextmenu) before our timer is the same hold, once.
  both('pointerdown', 'touch'); both('contextmenu', 'touch'); await nap(520); both('pointerup', 'touch');
  assert.equal(hits.length, 3); assert.equal(tookHold(b), true);
});
// wizard-messenger issue 828: the hold also says where the held pill is, in the app frame's own CSS pixels, so the app
// opens its menu right above it (the pill floats over the frame; the app can't measure it). A tap carries no rect.
test('(phone): a hold on a hold tab carries the held pill\'s rect in the frame\'s pixels', () => {
  const f = fixture(); f.service.tabs.set([{ id: 'all', label: 'All', on: true }, { id: 'unread', label: 'Unread', count: 2, hold: true }]);
  const bar = f.win.children.find(c => c.className === 'ch-pdock wapp-tabs').firstChild, unread = bar.children[1];
  unread.getBoundingClientRect = () => ({ left: 176.04, top: 760, width: 164, height: 36 });
  f.frame.getBoundingClientRect = () => ({ left: 0, top: 48 }); f.frame.clientLeft = 0; f.frame.clientTop = 0;
  const ev = { stopPropagation() {}, preventDefault() {}, target: { closest: () => unread } };
  for (const fn of bar.listeners.contextmenu) fn(ev);
  const last = () => JSON.parse(JSON.stringify(f.posted.at(-1)));
  assert.deepEqual(last(), { type: 'wizard:app:tool', version: 1, id: '--tab-hold', value: 'unread', rect: { x: 176, y: 712, width: 164, height: 36 } });
  for (const fn of bar.listeners.click) fn(ev);
  assert.deepEqual(last(), { type: 'wizard:app:tool', version: 1, id: '--tab', value: 'unread' });
});
test('tabs stay the app\'s own on the desktop', () => {
  const f = fixture({ shell: 'desktop' }); assert.equal(f.service.tabs.set(TABS), false); assert.equal(f.win.children.some(c => c.className === 'ch-pdock wapp-tabs'), false);
});
// Every glyph the frame can draw is one set: the same ink box as Agents' own header glyphs (its magnifier, filter and
// More fill 4..20 of the 24 grid: about 15 px of ink at 20 px) and the same 1.5 px line, so the icon beside Search, or
// the one that replaces it when the app changes, never looks bigger, smaller or bolder (tester receipts on issue 2544:
// Search 17 vs 15 px, then the boxed New message 17.5 px with twice the magnifier's ink).
const AGENTS = { search: 'M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-3.5-3.5', filter: 'M4 6h16M7 12h10M10 18h4' };
const px = u => u * 20 / 24; // the frame draws every glyph at 20 px (core/app-title-frame.css)
function drawn(html) {
  const d = /<path[^>]* d="([^"]+)"/.exec(html)[1], k = Number(/scale\(([\d.]+)\)/.exec(html)?.[1] || 1), sw = Number(/stroke-width="([\d.]+)"/.exec(html)?.[1] || 1.8);
  return { ...ink(d, { k, line: sw * k }), line: sw * k };
}
test('every glyph the frame draws has Agents\' ink box and line, and New message has the magnifier\'s ink', () => {
  const ref = ink(AGENTS.search), refSize = px(Math.max(ref.w, ref.h));
  assert.ok(Math.abs(refSize - px(ink(AGENTS.filter).w)) < 0.01); // Agents' own pair: the box the frame matches
  const glyphs = {};
  for (const icon of ['search', 'compose', 'tagplus', 'settings', 'qr', 'more', 'prev', 'next']) {
    const f = fixture(), tools = icon === 'search' ? [SEARCH] : [SEARCH, { id: 'x', kind: 'button', icon, label: icon }];
    f.service.titlebar.set(tools);
    glyphs[icon] = drawn(box(f).children.find(c => c.dataset.slot === (icon === 'search' ? 'search' : 'action'))._html);
  }
  const g = fixture(); g.service.titlebar.set([SEARCH, NEW, { id: 'q', kind: 'button', icon: 'qr', label: 'QR' }]); // More's own button
  glyphs.moreButton = drawn(box(g).children.find(c => c.dataset.tool === '__more')._html);
  for (const [name, x] of Object.entries(glyphs)) {
    assert.ok(Math.abs(x.line - 1.8) < 0.02, `${name}: a ${x.line} line, not Agents' 1.8`);
    const size = px(Math.max(x.w, x.h));
    if (name === 'prev' || name === 'next') assert.ok(size <= refSize + 0.01, `${name}: ${size.toFixed(1)} px`); // a chevron is narrow by nature, never bigger
    else assert.ok(Math.abs(size - refSize) <= 0.6, `${name}: ${size.toFixed(1)} px of ink beside Agents' ${refSize.toFixed(1)} px`);
  }
  assert.ok(Math.abs(glyphs.compose.length / ref.length - 1) < 0.15, `New message draws ${(glyphs.compose.length / ref.length).toFixed(2)}x the magnifier's line`);
});
test('a newer glyph is drawn when this shell has it, else the icon the app named for older ones', () => {
  const d = tool => { const f = fixture(); f.service.titlebar.set([SEARCH, { ...NEW, ...tool }]); return box(f).children.find(c => c.dataset.slot === 'action')._html; };
  assert.equal(d({ glyph: 'tagplus' }), d({ icon: 'tagplus' })); assert.notEqual(d({ glyph: 'tagplus' }), d({}));
  assert.equal(d({ glyph: 'not-yet' }), d({}));
});
test('standalone: tabs go to Agents\' tab bar, as in a window', () => {
  const f = fixture({ standalone: true }); assert.equal(f.service.tabs.set(TABS), true);
  assert.ok(f.win.children.some(c => c.className === 'ch-pdock wapp-tabs'));
});

/* The app's own menu on the bar tile (wizard-ux issue 2854, on for everyone since issue 2860): the app hands its
 * choices to the shell, the shell gives them to the bar's menu, and a pick goes back as the tool `--menu` with the
 * item's id. */
const MENU = [{ id: 'all', label: 'All', icon: 'all', on: true }, { id: 'unread', label: 'Unread', icon: 'unread', count: 4 },
  { id: 'label-0', label: 'Family\u0007 and   friends', icon: 'label', group: 'Labels', count: 0 }, { id: 'net-0', label: 'WhatsApp', icon: 'rocket', group: 'Networks' }];
const IMG = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="green"/></svg>').toString('base64');
test('app menu with no wizard/messages-filters switch: offered (the switch is retired, issue 2860)', () => {
  const f = fixture();
  assert.equal(f.service.menu.set(MENU), true);
  assert.equal(f.window.WizAppServices.menu.of('messenger').items.length, 4);
});
test('app menu icon rows (issue 2860): a safe data image and toggle are kept; anything else is dropped', () => {
  const f = fixture();
  const bad = ['javascript:alert(1)', 'https://example.com/x.png', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/svg+xml,<svg onload=alert(1)>', IMG.slice(0, 30) + '"><b', 'data:image/png;base64,' + 'A'.repeat(13000)];
  assert.equal(f.service.menu.set([{ id: 'net-0', label: 'WhatsApp', group: 'Networks', img: IMG, toggle: true, on: true },
    ...bad.map((img, i) => ({ id: 'bad-' + i, label: 'Bad', group: 'Networks', img, toggle: 'yes' }))]), true);
  const items = JSON.parse(JSON.stringify(f.window.WizAppServices.menu.of('messenger').items));
  assert.deepEqual(items[0], { id: 'net-0', label: 'WhatsApp', group: 'Networks', icon: '', on: true, count: null, img: IMG, toggle: true });
  for (const x of items.slice(1)) { assert.equal('img' in x, false, x.id); assert.equal('toggle' in x, false, x.id); }
});
test('app menu icon rows (issue 2874): a mark\'s own colour (#rrggbb) is kept beside its image only', () => {
  const f = fixture();
  assert.equal(f.service.menu.set([{ id: 'net-0', label: 'X', group: 'Networks', img: IMG, tint: '#0A0B0C', toggle: true },
    { id: 'net-1', label: 'No image', group: 'Networks', tint: '#000000', toggle: true },
    ...['black', '#000', 'url(x)', '#00000080', 7].map((tint, i) => ({ id: 'bad-' + i, label: 'Bad', group: 'Networks', img: IMG, tint, toggle: true }))]), true);
  const items = JSON.parse(JSON.stringify(f.window.WizAppServices.menu.of('messenger').items));
  assert.equal(items[0].tint, '#0a0b0c');
  for (const x of items.slice(1)) assert.equal('tint' in x, false, x.id);
});
test('the bar tile tells the app it carries its menu only for the slot app on the phone bar (issue 2860)', () => {
  const f = fixture();
  const frame = f.frame;
  const sections = { on: () => true, slotId: () => 'messenger' };
  f.window.WizCore = { ...(f.window.WizCore || {}), phoneSections: sections };
  const onBar = fr => f.window.WizAppServices.menu.onBar(fr);
  assert.equal(onBar({}), false, 'an unknown frame: no');
  assert.equal(onBar(frame), true);
  sections.slotId = () => 'notes'; assert.equal(onBar(frame), false, 'another app in the slot');
  sections.slotId = () => 'messenger'; sections.on = () => false; assert.equal(onBar(frame), false, 'no phone bar (desktop)');
});
test('app menu: offered for the app in front, cleaned, and a pick goes back as --menu', () => {
  const f = fixture();
  assert.equal(f.service.menu.set(MENU), true);
  assert.ok(f.events.some(e => e.type === 'wizard:app-menu'), 'the bar menu hears of it');
  const m = f.window.WizAppServices.menu.of('messenger');
  assert.equal(m.name, 'Messenger');
  assert.deepEqual(JSON.parse(JSON.stringify(m.items)), [
    { id: 'all', label: 'All', group: '', icon: 'all', on: true, count: null },
    { id: 'unread', label: 'Unread', group: '', icon: 'unread', on: false, count: 4 },
    { id: 'label-0', label: 'Family and friends', group: 'Labels', icon: 'label', on: false, count: null },
    { id: 'net-0', label: 'WhatsApp', group: 'Networks', icon: '', on: false, count: null }, // (an unknown icon: none)
  ]);
  assert.equal(f.window.WizAppServices.menu.of('notes'), null, 'another app: none');
  assert.equal(m.pick('unread'), true);
  assert.deepEqual({ ...f.posted.at(-1) }, { type: 'wizard:app:tool', version: f.posted.at(-1).version, id: '--menu', value: 'unread' });
  assert.equal(m.pick('nope'), false, 'only an item the app listed');
  assert.equal(f.service.menu.set(null), true); assert.equal(f.window.WizAppServices.menu.of('messenger'), null, 'null takes it away');
  assert.throws(() => f.service.menu.set([{ id: 'bad id', label: 'x' }]));
  assert.throws(() => f.service.menu.set([{ id: 'a', label: 'x' }, { id: 'a', label: 'y' }]));
  assert.throws(() => f.service.menu.set(Array.from({ length: 81 }, (_, i) => ({ id: 'i' + i, label: 'x' }))));
  assert.throws(() => f.service.titlebar.set([{ id: '--menu', kind: 'button', icon: 'search', label: 'x' }]), 'the menu\'s reserved id');
});
