// Bottom bar in an app opened from its own icon (wizard-ux issue 2648, switch wizard/standalone-app-bottom-navigation,
// off by default). Runs the real core/single-app-session.js in a vm with a made-up app and a stand-in of
// core/app-services.js's tabs API (the answer side is tested in tests/app-frame.test.mjs): the app's places split left
// and right of the orb's slot, AI Chats stays last on the right, the bar leaves when the places go (the header's chats
// button comes back), and a switch flip with the app open reloads the app so it asks again. The browser run is
// tests/qa-standalone-app-bottom-nav.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SWITCH = 'wizard/standalone-app-bottom-navigation';

// A small DOM: enough for the session's header, bar and orb.
function el(tag) {
  const e = { tag, id: '', className: '', dataset: {}, attrs: {}, vars: {}, children: [], events: {}, parentNode: null, hidden: false, textContent: '',
    style: { setProperty(k, v) { e.vars[k] = v; } }, classes: new Set(),
    classList: { add: c => e.classes.add(c), remove: c => e.classes.delete(c), toggle: (c, on) => (on ? e.classes.add(c) : e.classes.delete(c)), contains: c => e.classes.has(c) },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, hasAttribute(k) { return k in this.attrs; }, removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { c.parentNode?.children && c.remove(); this.children.push(c); c.parentNode = this; return c; },
    append(...cs) { for (const c of cs) this.appendChild(typeof c === 'string' ? Object.assign(el('#text'), { textContent: c }) : c); },
    prepend(c) { this.children.unshift(c); c.parentNode = this; },
    insertBefore(c, ref) { if (!ref) return this.appendChild(c); c.parentNode?.children && c.remove(); this.children.splice(this.children.indexOf(ref), 0, c); c.parentNode = this; return c; },
    replaceChildren(...cs) { for (const c of this.children) c.parentNode = null; this.children = []; this.append(...cs); },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); this.parentNode = null; },
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; },
    closest(sel) { for (let x = this; x; x = x.parentNode) if (sel === 'button' && x.tag === 'button') return x; return null; },
    addEventListener(type, fn) { (this.events[type] ||= []).push(fn); }, removeEventListener() {},
    querySelectorAll(sel) { const m = /^:scope > \[data-([\w-]+)(?:="([^"]*)")?\]$/.exec(sel); if (!m) return []; const k = m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase()); return this.children.filter(c => k in c.dataset && (m[2] === undefined || c.dataset[k] === m[2])); },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || this.children.find(c => c.tag === sel) || null; },
    get isConnected() { return true; }, get firstChild() { return this.children[0] || null; },
    set innerHTML(html) { this.children = []; for (const [, t, attrs] of html.matchAll(/<(\w+)([^>]*)>/g)) { const c = el(t); for (const [, k, v] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) { if (k === 'class') c.className = v; else if (k.startsWith('data-')) c.dataset[k.slice(5)] = v; else c.attrs[k] = v; } this.appendChild(c); } },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 412, bottom: 844, width: 412, height: 844 }),
    offsetLeft: 180, offsetTop: 780, offsetWidth: 52, offsetHeight: 52 };
  return e;
}

async function ownIcon({ on = true } = {}) {
  const box = 'https://box.example', search = '?app-session=wisdom';
  const pw = {}, pctx = vm.createContext({ window: pw, document: { documentElement: { setAttribute() {} } }, location: { origin: box, search }, URL, URLSearchParams, Object, Proxy, Reflect });
  vm.runInContext(read('web/core/home-screen-policy.js'), pctx);
  const device = el('div'), observers = [], evs = {}, timers = [], taps = [], reloads = [], applied = [];
  const html = el('html'); html.dataset.tweaks = on ? SWITCH : '';
  const docEvs = {};
  const document = { documentElement: html, hidden: false, readyState: 'interactive', body: el('body'), head: el('head'), getElementById: k => (k === 'device' ? device : k === 'orb' ? {} : el('div')), addEventListener: (type, fn) => (docEvs[type] ||= []).push(fn), createElement: el, querySelector: () => null, title: '', baseURI: box + '/wizard-os-home/' };
  const app = { id: 'wisdom', name: 'Wisdom', kind: 'wizard', url: '/wisdom/' };
  // core/app-services.js's side: the places answered into the bar, whether a flip left them stale, and who draws them.
  const svc = { tabs: [], answered: false, held: false, presenter: () => false };
  const window = { WizHomeScreenPolicy: pw.WizHomeScreenPolicy, WizCore: { apps: () => ({ APP: { wisdom: app } }), appsLoaded: () => Promise.resolve() },
    WizAppServices: { attach: () => () => {}, guardBack() {}, back: () => 'pending', expectLoad() {},
      tabs: { of: () => (svc.answered ? svc.tabs.map(t => ({ ...t })) : []), tap: (f, id) => taps.push(id) > 0, presenter: fn => { svc.presenter = fn; },
        stale: f => (!svc.tabs.length || svc.answered === (svc.presenter(f) === true) ? false : svc.held ? 'held' : true) } },
    WosAppChats: { attach() {}, orbState: () => 'idle', orbTap() {}, tapButton() {}, refresh() {} },
    WosExperience: { refresh: () => { applied.push(html.dataset.tweaks); return Promise.resolve(); } },
    Orb: { create: () => ({ setMode() {}, setRestingMotion() {}, sleep() {} }) } };
  const store = new Map();
  const ctx = vm.createContext({ window, document, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem() {} },
    location: { origin: box, href: box + '/wizard-os-home/' + search, search }, URL, URLSearchParams, CustomEvent: class { constructor(type) { this.type = type; } },
    MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} disconnect() {} },
    history: { state: null, replaceState() {} }, addEventListener: (type, fn) => (evs[type] ||= []).push(fn), setInterval() {}, setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {}, console });
  vm.runInContext(read('web/core/single-app-session.js'), ctx);
  for (let i = 0; i < 6; i++) { await new Promise(setImmediate); for (const f of timers.splice(0)) { try { f(); } catch (_) {} } }
  const single = device.children.find(c => c.id === 'singleApp');
  const frame = single.children.find(c => c.tag === 'iframe');
  frame.contentWindow = { location: { reload: () => reloads.push(1) } };
  const fire = type => { for (const fn of evs[type] || []) fn(); };
  // The app hands over its places; the answer is what the presenter says now (as app-services.js setTabs does).
  const setTabs = list => { svc.tabs = list || []; svc.answered = !!svc.tabs.length && svc.presenter(frame) === true; fire('wizard:app-tabs'); return svc.answered; };
  const flip = next => { html.dataset.tweaks = next ? SWITCH : ''; for (const fn of observers) fn([]); };
  const nav = () => single.children.find(c => c.className === 'wapp-nav') || null;
  const side = s => nav()?.children.find(c => c.dataset.side === s);
  const words = s => side(s)?.children.map(b => (b.dataset.wact === 'appchats' ? 'AI Chats' : b.children[0]?.textContent)) || [];
  const head = () => single.children.find(c => c.className === 'wbar wapp-head');
  // core/app-chats.js paints the chats button into orbFacts().bar: the bar's right side once there is one.
  const paintChats = () => { const host = side('r') || head(); if (host && !host.querySelector(':scope > [data-wact="appchats"]')) { const b = el('button'); b.dataset.wact = 'appchats'; host.append(b); } };
  window.WosAppChats.refresh = paintChats;
  return { single, frame, svc, setTabs, flip, nav, side, words, head, paintChats, fire, reloads, taps, applied, back: () => { for (const fn of docEvs.visibilitychange || []) fn(); } };
}
const T = (...ids) => ids.map(id => ({ id, label: id[0].toUpperCase() + id.slice(1), on: id === ids[0] }));

test('the places split left and right of the orb, AI Chats stays last on the right as places change', async () => {
  const a = await ownIcon();
  assert.equal(a.setTabs(T('inbox', 'sent', 'filter')), true);
  assert.ok(a.nav(), 'one bar along the bottom');
  assert.deepEqual(a.words('l'), ['Inbox', 'Sent']);
  assert.deepEqual(a.words('r'), ['Filter', 'AI Chats']);
  assert.equal(a.head()?.querySelector(':scope > [data-wact="appchats"]') || null, null, 'the header has no second chats button');
  a.setTabs(T('day', 'week', 'month', 'year', 'agenda'));
  assert.deepEqual(a.words('l'), ['Day', 'Week', 'Month']);
  assert.deepEqual(a.words('r'), ['Year', 'Agenda', 'AI Chats']);
  assert.ok(a.nav().classes.has('dense'), 'three to a side: the narrower layout');
  a.setTabs(T('all'));
  assert.deepEqual([a.words('l'), a.words('r')], [['All'], ['AI Chats']]);
  assert.equal(a.side('l').children[0].attrs['aria-current'], 'page');
});

test('a tap on a place goes to the app; the bar leaves when the places go and the chats button returns to the header', async () => {
  const a = await ownIcon();
  a.setTabs(T('inbox', 'sent'));
  for (const fn of a.nav().events.click) fn({ target: a.side('r').children[0] });
  assert.deepEqual(a.taps, ['sent']);
  a.setTabs(null);
  assert.equal(a.nav(), null);
  assert.equal(a.single.classes.has('has-app-nav'), false);
  a.paintChats(); assert.ok(a.head().querySelector(':scope > [data-wact="appchats"]'), 'AI chats back in the header');
});

test('switch off: an app handing over its places is told no and no bar is drawn', async () => {
  const a = await ownIcon({ on: false });
  assert.equal(a.setTabs(T('inbox', 'sent')), false);
  assert.equal(a.nav(), null);
  assert.equal(a.reloads.length, 0);
});

test('switch flips with the app open: the bar keeps the app\'s answer and the app is reloaded to ask again', async () => {
  const a = await ownIcon();
  a.setTabs(T('inbox', 'sent'));
  // on -> off: the app hid its own places on "true", so the bar stays until the app has asked again.
  a.svc.held = true; a.flip(false);
  assert.ok(a.nav(), 'never left with no places while it holds unsaved work');
  assert.equal(a.reloads.length, 0, 'no reload over unsaved work');
  a.svc.held = false; a.fire('wizard:app-holds');
  assert.equal(a.reloads.length, 1, 'reloaded once the work is saved');
  assert.equal(a.setTabs(T('inbox', 'sent')), false, 'the new document is told no');
  assert.equal(a.nav(), null);
  // off -> on: the app kept its own places on "false", so no bar until it asks again (never shown twice).
  a.flip(true);
  assert.equal(a.nav(), null);
  assert.equal(a.reloads.length, 2);
  assert.equal(a.setTabs(T('inbox', 'sent')), true);
  assert.ok(a.nav());
  // a flip of another switch reloads nothing
  a.flip(true); assert.equal(a.reloads.length, 2);
});

test('the owner\'s real switch list is applied on this page while the switch is on (not only the 20 s boot guess); off: never asked', async () => {
  const a = await ownIcon();
  assert.equal(a.applied.length, 1, 'asked once at open');
  a.fire('wos:pin-extras'); assert.equal(a.applied.length, 2, 'and once the slim page brought the experience');
  a.back(); assert.equal(a.applied.length, 3, 'and on every return to the page');
  const off = await ownIcon({ on: false });
  off.fire('wos:pin-extras'); off.back();
  assert.equal(off.applied.length, 0, 'switch off: the page asks nothing, as before');
});
