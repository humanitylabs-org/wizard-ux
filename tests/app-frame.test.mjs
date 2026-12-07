// One app frame (wizard-ux issue 2544, switch wizard/app-frame, off by default): the shell's header puts an app's
// actions in two fixed places (Search left, one action or More right), refuses an app's own header, and draws the
// app's tabs in Agents' tab bar. Runs the real core/app-services.js on a small DOM, with the switch on and off.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withServicesParts } from './fixtures/app-services-parts.mjs';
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
function fixture({ on = true, shell = 'phone' } = {}) {
  const location = new URL('https://wizard.example/wizard-os-home/'), posted = [], menus = [];
  const win = new El('article'), bar = new El('header'); bar.className = 'wbar'; win.append(bar);
  const child = { location: new URL('/messenger/', location), document: {}, addEventListener() {}, postMessage: m => posted.push(m) };
  const frame = { tagName: 'IFRAME', src: child.location.href, isConnected: true, contentWindow: child, hasAttribute: () => false, own: false, toggleAttribute(k, v) { if (k === 'data-app-head') this.own = !!v; }, addEventListener() {}, removeEventListener() {}, closest: s => s === '.win' ? win : null };
  const app = { id: 'messenger', name: 'Messenger', kind: 'wizard', url: '/messenger/' };
  const root = { dataset: { shell, ...(on ? { tweaks: 'wizard/other wizard/app-frame' } : { tweaks: 'wizard/other' }) } };
  const window = { WizCore: { apps: () => ({ APPS: [app] }), workspaceNav: { setCount() {} } }, dispatchEvent() {}, WosContextMenu: { open: o => menus.push(o) } };
  vm.runInNewContext(source, { window, location, URL, CSS: { escape: s => s }, addEventListener() {}, setInterval() {}, setTimeout, clearTimeout, document: { hidden: false, readyState: 'loading', documentElement: root, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: t => new El(t) }, CustomEvent: class {}, navigator: {}, JSON });
  window.WizAppServices.attach(frame, { appId: app.id, path: app.url, isVisible: () => true });
  const service = window.WizAppServices.connect(child, {});
  return { win, bar, posted, menus, service, frame };
}
const box = f => f.bar.children.find(c => c.className === 'wtools');
const slotOf = b => Object.fromEntries(b.children.filter(c => !c.hidden).map(c => [c.dataset.tool, c.dataset.slot || '']));
const tap = (b, tool) => { for (const fn of b.listeners.click) fn({ stopPropagation() {}, target: { closest: s => s === 'button[data-tool]' ? b.children.find(c => c.dataset.tool === tool) : null } }); };
const SEARCH = { id: 'search', kind: 'button', icon: 'search', label: 'Search' }, NEW = { id: 'compose', kind: 'button', icon: 'compose', label: 'New message' };

test('switch on: Search takes the left place and the one action the right place, whatever order the app gives', () => {
  const f = fixture(); assert.equal(f.service.titlebar.set([NEW, SEARCH]), true);
  assert.deepEqual(slotOf(box(f)), { compose: 'action', search: 'search' });
  assert.equal(box(f).classList.contains('wtools-frame'), true); assert.equal(box(f).classList.contains('has-action'), true);
  // Search wears Agents' magnifier (a circle r 7 at 11,11 and a short handle), so its ink matches Agents' Search.
  assert.equal(box(f).children.find(c => c.dataset.tool === 'search')._html, '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-3.5-3.5"/></svg>');
  const g = fixture(); g.service.titlebar.set([SEARCH]); // Search alone: the right place stays empty
  assert.deepEqual(slotOf(box(g)), { search: 'search' }); assert.equal(box(g).classList.contains('has-action'), false);
});
test('switch on: more than one other action share one More button, which lists them and sends the tap back', () => {
  const f = fixture(); f.service.titlebar.set([{ id: 'qr', kind: 'button', icon: 'qr', label: 'My QR codes' }, SEARCH, { id: 'settings', kind: 'button', icon: 'settings', label: 'Settings', dot: true }]);
  const b = box(f); assert.deepEqual(slotOf(b), { search: 'search', __more: 'action' });
  assert.equal(b.children.find(c => c.dataset.tool === '__more').classList.contains('wtool-dot'), true); // the dot is not lost under More
  tap(b, '__more'); assert.equal(f.menus.length, 1);
  assert.deepEqual(f.menus[0].items.map(i => i.label), ['My QR codes', 'Settings']);
  f.menus[0].items[1].action(); assert.equal(f.posted.at(-1).type, 'wizard:app:tool'); assert.equal(f.posted.at(-1).id, 'settings');
  const g = fixture(); g.service.titlebar.set([{ id: 'hide', kind: 'button', text: 'Hide Agent', label: 'Hide Agent' }]); // a word only: under More
  assert.deepEqual(slotOf(box(g)), { __more: 'action' });
});
test('switch on: a picker is never lost: More lists its choices and a pick goes back as the tool\'s value', () => {
  const f = fixture(); f.service.titlebar.set([SEARCH, { id: 'date', kind: 'select', label: 'Report date', value: 'mon', options: [{ value: 'mon', label: 'Mon' }, { value: 'tue', label: 'Tue' }] }]);
  const b = box(f); assert.deepEqual(slotOf(b), { search: 'search', __more: 'action' });
  tap(b, '__more'); assert.deepEqual(f.menus[0].items.map(i => i.label), ['Report date: Mon ✓', 'Report date: Tue']);
  f.menus[0].items[1].action(); assert.equal(f.posted.at(-1).id, 'date'); assert.equal(f.posted.at(-1).value, 'tue');
  assert.throws(() => f.service.titlebar.set([{ id: '--tab', kind: 'button', icon: 'search', label: 'x' }])); // the tabs' reserved id
});
test('switch on: an app may not draw its own header; the shell keeps its one header over the window', () => {
  const f = fixture(); assert.equal(f.service.titlebar.set({ own: true }), false); assert.equal(f.frame.own, false);
  const g = fixture({ on: false }); assert.equal(g.service.titlebar.set({ own: true }), true); assert.equal(g.frame.own, true);
});
test('switch off: tools render exactly as before (no places, no More)', () => {
  const f = fixture({ on: false }); f.service.titlebar.set([{ id: 'qr', kind: 'button', icon: 'qr', label: 'QR' }, SEARCH, NEW]);
  const b = box(f); assert.deepEqual(b.children.map(c => [c.dataset.tool, c.dataset.slot, c.hidden]), [['qr', undefined, false], ['search', undefined, false], ['compose', undefined, false]]);
  assert.equal(b.classList.contains('wtools-frame'), false);
});
const TABS = [{ id: 'all', label: 'All', on: true }, { id: 'unread', label: 'Unread', count: 3 }, { id: 'filter', label: 'Filter', menu: true }];
test('switch on (phone): an app hands its tabs to the shell, drawn in Agents\' tab bar, and a tap goes back as --tab', () => {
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
test('tabs stay the app\'s own with the switch off or on the desktop', () => {
  for (const opts of [{ on: false }, { shell: 'desktop' }]) {
    const f = fixture(opts); assert.equal(f.service.tabs.set(TABS), false); assert.equal(f.win.children.some(c => c.className === 'ch-pdock wapp-tabs'), false);
  }
});
