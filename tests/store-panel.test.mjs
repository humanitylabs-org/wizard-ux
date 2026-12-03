// wizard-ux issue 2234 (on for everyone, switch wizard/store-panel removed): the App Store from the phone's apps menu opens as a
// slide-up panel (the shell's sheet, core/links.js popup) and never takes a bar slot. The real web/app-opening.js part
// and core/links.js run in node:vm with stand-ins; tests/qa-store-panel.cjs is the browser proof (390 px, two skins,
// X / Back / swipe down, both slots unchanged, Keep, the store's Open).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

// The tile tap (apps panel rows, All apps, search, the bubbles, the Apps sheet) through the real tapOpen.
function opening(panel) {
  const calls = [], store = { v: {}, get(k, d) { return k in this.v ? this.v[k] : d; }, set(k, v) { this.v[k] = v; } };
  const window = { WizCore: { appParts: {}, ...(panel ? { storePanel: { open: kind => (calls.push(['panel', kind]), panel(kind)) } } : {}) } };
  vm.runInNewContext(read('../web/app-opening.js'), { window, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: fn => fn(), Date });
  const part = window.WizCore.appParts.opening({ closeSheets: () => calls.push(['closeSheets']), openApp: a => calls.push(['openApp', a.id]), save() {}, store, vib() {}, winApp: () => null, winEl: () => null });
  return { tapOpen: part.tapOpen, calls, store };
}

test('the App Store tile opens the store panel, never an app window, and is not added to Recent', () => {
  const { tapOpen, calls, store } = opening(() => true);
  tapOpen({ id: 'app-store', name: 'App Store', kind: 'wizard', url: '/wizard-os-home/store/index.html' }, null, false);
  assert.deepEqual(calls, [['panel', 'apps']]);
  assert.equal(store.get('recent', null), null);
});

test('no panel (the desktop, or no sheet to show it in): the App Store opens as an app', () => {
  for (const o of [opening(() => false), opening(null)]) {
    o.tapOpen({ id: 'app-store', name: 'App Store', kind: 'wizard', url: '/wizard-os-home/store/index.html' }, null, false);
    assert.deepEqual(o.calls.filter(c => c[0] === 'openApp'), [['openApp', 'app-store']]);
    assert.deepEqual(JSON.parse(JSON.stringify(o.store.get('recent'))), ['app-store']);
  }
});

test('any other app never asks for the panel', () => {
  const { tapOpen, calls } = opening(() => true);
  tapOpen({ id: 'notes', name: 'Notes', kind: 'view' }, null, false);
  assert.deepEqual(calls, [['openApp', 'notes']]);
});

// core/links.js: the sheet's popup, as the panel uses it.
function sheet({ boundary = false } = {}) {
  const frames = [];
  class El {
    constructor() { this.handlers = {}; this.nodes = {}; this.style = {}; this.hidden = false; this.attrs = {}; this.textContent = ''; this.cls = new Set();
      const self = this; this.classList = { add: (...c) => c.forEach(x => self.cls.add(x)), remove: (...c) => c.forEach(x => self.cls.delete(x)), contains: c => self.cls.has(c), toggle: (c, on) => { if (on ?? !self.cls.has(c)) self.cls.add(c); else self.cls.delete(c); return self.cls.has(c); } };
      this.contentWindow = { location: { replace() {} } }; }
    setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; } hasAttribute(k) { return k in this.attrs; } removeAttribute(k) { delete this.attrs[k]; }
    set src(v) { this._src = v; } get src() { return this._src || ''; }
    replaceWith() {} removeEventListener() {} appendChild() {} remove() {} querySelector(q) { return this.nodes[q] ||= new El(); } addEventListener(n, fn) { (this.handlers[n] ||= []).push(fn); }
    get offsetWidth() { return 0; }
  }
  const document = { body: new El(), createElement: () => { const e = new El(); frames.push(e); return e; } };
  const w = { WizConfig: { raw: {}, localURL: (h, b) => new URL(h, b) }, WizCore: { apps: () => ({ APPS: [] }), deeplink: { isOwn: () => true } },
    ...(boundary ? { WizBrowserBoundary: { enabled: true, sandbox: 'allow-scripts allow-forms', shellPage: u => new URL(u).pathname.startsWith('/wizard-os-home/') } } : {}) };
  vm.runInNewContext(read('../web/core/links.js'), { window: w, location: new URL('https://wizard.example/wizard-os-home/'), navigator: { userAgent: 'fixture', userActivation: { isActive: true } },
    localStorage: { getItem: () => null, setItem() {} }, document, URL, console, setTimeout: fn => fn(), clearTimeout() {}, performance: { now: () => 0 }, Date, JSON, Object, Set, Map });
  const L = w.WizLinks.mount({ readerApp: () => null, mode: 'sheet' });
  return { L, frames };
}
const STORE = { id: 'app-store', name: 'App Store', url: '/wizard-os-home/store/index.html' };

test('the panel: the sheet shows the store, marked ls-store while it is up, and Back closes it', () => {
  const { L, frames } = sheet();
  assert.equal(L.popup('/wizard-os-home/store/index.html?kind=apps', STORE, { shell: true }), true);
  assert.equal(L.isOpen(), true); assert.equal(L.state().title, 'App Store');
  assert.equal(L.el.classList.contains('ls-store'), true);
  assert.equal(frames.at(-1).src, 'https://wizard.example/wizard-os-home/store/index.html?kind=apps');
  assert.equal(L.back(), true); assert.equal(L.isOpen(), false);
  assert.equal(L.el.classList.contains('ls-store'), false, 'closed: the mark goes');
});

test('under the browser boundary the store stays a same-origin shell page in the panel, as in its own window; any other pop-up stays sandboxed', () => {
  const s = sheet({ boundary: true });
  assert.ok(s.L.el.querySelector('iframe').hasAttribute('sandbox'), 'the sheet frame is sandboxed under the boundary');
  s.L.popup('/wizard-os-home/store/index.html?kind=apps', STORE, { shell: true });
  assert.equal(s.frames.at(-1).hasAttribute('sandbox'), false);
  const t = sheet({ boundary: true });
  t.L.popup('/messenger/chat/1', { id: 'messenger', name: 'Messenger', url: '/messenger/' });
  assert.equal(t.frames.at(-1).getAttribute('sandbox'), 'allow-scripts allow-forms', 'an app pop-up (switch off path) is unchanged');
  assert.equal(t.L.el.classList.contains('ls-store'), false);
});
