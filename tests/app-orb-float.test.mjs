// owner-correction: humanitylabs-org/wizard-ux#2372 · 2026-12-03 · "It shouldn't waste 10% of the screen real estate just to have the orb."
// An app opened from its own home-screen icon: its orb floats over the app and is the shell's own orb (web/orb.js), not
// a CSS ring with a dot; it lifts clear of an app control that stays on the screen under its spot, and rests at the
// bottom right when nothing is there. Runs the real core/single-app-session.js in a vm with a made-up app page. The
// real browser run (the app's full height with no strip, the right-edge swipe at the bottom, Search's bottom bar all
// tappable, the WebGL orb in two skins) is tests/qa-app-orb-chats.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const H = 844, W = 412;

// The app's own page: `controls` are [{ top, bottom, left, right, position }] in the frame's coordinates (the frame
// starts 44 px down, under the header).
function appPage(controls) {
  const insets = {};
  const root = { nodeType: 1, parentElement: null, styleText: '', getAttribute(k) { return k === 'style' ? this.styleText : null; }, style: { setProperty: (k, v) => { insets[k] = v; root.styleText = `${k}: ${v}`; } } };
  const body = { nodeType: 1, parentElement: root };
  // A control with `scroll` ({ h, ch, top }) is itself a list that scrolls (overflow-y auto), e.g. a focusable chat log.
  const nodes = controls.map(c => ({ nodeType: 1, parentElement: body, c, closest() { return this; }, getBoundingClientRect: () => ({ ...c, width: c.right - c.left, height: c.bottom - c.top }),
    tagName: c.tag || 'DIV', scrollHeight: c.scroll?.h, clientHeight: c.scroll?.ch, scrollTop: c.scroll?.top }));
  const doc = { documentElement: root, scrollingElement: { scrollHeight: 800, clientHeight: 800 }, addEventListener() {}, defaultView: { addEventListener() {} },
    elementFromPoint: (x, y) => nodes.find(n => x >= n.c.left && x <= n.c.right && y >= n.c.top && y <= n.c.bottom) || null };
  const win = { getComputedStyle: n => ({ position: n.c?.position || 'static', overflowY: n.c?.scroll ? 'auto' : 'visible' }) };
  return { doc, win, insets, nodes };
}

async function pinnedApp(page, { orbState = 'idle' } = {}) {
  const box = 'https://box.example', search = '?app-session=wisdom';
  const pw = {}, pctx = vm.createContext({ window: pw, document: { documentElement: { setAttribute() {} } }, location: { origin: box, search }, URL, URLSearchParams, Object, Proxy, Reflect });
  vm.runInContext(read('web/core/home-screen-policy.js'), pctx);
  let frame = null, orb = null; const timers = [], created = [], modes = [], evs = {}, observers = [], delays = [];
  const lift = () => +(win.vars['--wapp-orb-lift'] || '0px').replace('px', '');
  function el(tag) {
    const e = { tag, dataset: {}, attrs: {}, vars: {}, children: [], events: {}, parentNode: null, hidden: false,
      style: { setProperty(k, v) { e.vars[k] = v; } }, classes: new Set(), classList: { add: c => e.classes.add(c), remove: c => e.classes.delete(c), toggle: (c, on) => (on ? e.classes.add(c) : e.classes.delete(c)) },
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, hasAttribute(k) { return k in this.attrs; },
      appendChild(c) { this.children.push(c); c.parentNode = this; if (c.tag === 'iframe') { frame = c; c.contentDocument = page.doc; c.contentWindow = page.win; } return c; },
      append(...cs) { for (const c of cs) this.appendChild(c); }, prepend(c) { this.children.unshift(c); c.parentNode = this; },
      replaceChildren() { for (const c of this.children) c.parentNode = null; this.children = []; },
      remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); this.parentNode = null; },
      addEventListener(type, fn) { this.events[type] = fn; }, querySelector(sel) { return this.children.find(c => c.tag === sel) || null; },
      get isConnected() { return true; }, get firstChild() { return this.children[0] || null; },
      set innerHTML(html) { this.children = []; for (const [, t, cls] of html.matchAll(/<(\w+) class="([^"]*)"/g)) { const c = el(t); c.className = cls; this.appendChild(c); } this.html = html; },
      get innerHTML() { return this.html || ''; },
      getBoundingClientRect() {
        if (this === frame) return { left: 0, top: 44, right: W, bottom: H, width: W, height: H - 44 };
        return { left: 0, top: 0, right: W, bottom: H, width: W, height: H }; // the app's window, the whole screen
      },
      // The orb's layout box rests 52 px, 16 px from the right, 8 px from the bottom (its lift is a translate on top).
      offsetLeft: W - 68, offsetTop: H - 8 - 52, offsetWidth: 52, offsetHeight: 52 };
    return e;
  }
  const device = el('div'), win = { vars: {} };
  const document = { documentElement: el('html'), body: el('body'), head: el('head'), getElementById: k => (k === 'device' ? device : k === 'orb' ? {} : el('div')), addEventListener() {}, createElement: el, querySelector: () => null, title: '', baseURI: box + '/wizard-os-home/' };
  const app = { id: 'wisdom', name: 'Wisdom', kind: 'wizard', url: '/wisdom/' };
  const window = { WizHomeScreenPolicy: pw.WizHomeScreenPolicy, WizCore: { apps: () => ({ APP: { wisdom: app } }), appsLoaded: () => Promise.resolve() },
    WizAppServices: { attach: () => () => {}, guardBack() {}, back: () => 'pending' },
    WosAppChats: { attach() {}, orbState: () => orbState, orbTap() {}, refresh() {} },
    Orb: { create: (canvas, pic, opts) => { created.push({ canvas, pic, opts }); return { setMode: m => modes.push(m), setRestingMotion() {}, sleep() {} }; } } };
  const store = new Map();
  const ctx = vm.createContext({ window, document, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem() {} },
    location: { origin: box, href: box + '/wizard-os-home/' + search, search }, URL, URLSearchParams, MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} disconnect() {} },
    history: { state: null, replaceState() {} }, addEventListener: (type, fn) => (evs[type] ||= []).push(fn), setInterval() {}, setTimeout: (fn, ms) => { timers.push(fn); delays.push(ms); return timers.length; }, console });
  vm.runInContext(read('web/core/single-app-session.js'), ctx); await new Promise(setImmediate);
  const single = device.children.find(c => c.id === 'singleApp');
  orb = single.children.find(c => c.className === 'wapp-orb');
  win.vars = single.vars;
  const settle = async () => { for (let i = 0; i < 6 && timers.length; i++) { await new Promise(setImmediate); for (const f of timers.splice(0)) f(); } };
  await settle();
  const resize = async () => { for (const fn of evs.resize || []) fn(); await settle(); };
  return { orb, created, modes, lift, settle, page, resize, observers, delays, timers, document };
}

test('the in-app orb is the shell\'s own orb, with the still picture of the same orb as its fallback', async () => {
  const a = await pinnedApp(appPage([]));
  assert.ok(a.orb, 'an orb is drawn over the app');
  assert.equal(a.orb.children.some(c => c.tag === 'i'), false, 'no CSS dot inside it');
  assert.equal(a.created.length, 1, 'drawn by orb.js');
  assert.equal(a.created[0].canvas.tag, 'canvas');
  assert.equal(a.created[0].pic.tag, 'img');
  assert.match(a.orb.innerHTML, /src="orb-still\.png"/);
  assert.equal(a.modes.at(-1), 'idle');
  const busy = await pinnedApp(appPage([]), { orbState: 'busy' });
  assert.equal(busy.modes.at(-1), 'think', 'sending shows the thinking orb');
});

test('with nothing of the app\'s own under it, the orb rests at the bottom right, over the app', async () => {
  const a = await pinnedApp(appPage([{ top: 0, bottom: 300, left: 0, right: W, position: 'static' }]));
  assert.equal(a.lift(), 0);
  assert.equal(a.page.insets['--wos-orb-inset'], H - (H - 8 - 52) + 'px', 'the app can read how much of its bottom the orb takes');
});

test('a bottom bar of the app stays tappable: the orb lifts clear above it', async () => {
  // A search bar along the bottom, in a part of the app that doesn't scroll (frame coordinates: top 744 = screen 788).
  const a = await pinnedApp(appPage([{ top: 744, bottom: 788, left: 12, right: 400, position: 'static' }]));
  const orbBottom = H - 8 - a.lift();
  assert.ok(orbBottom <= 44 + 744 - 8, `the orb ends above the bar (orb bottom ${orbBottom})`);
  assert.ok(a.lift() < 120, 'and no higher than it needs');
});

test('a fixed button of the app under the orb lifts it; a row in a list that scrolls does not', async () => {
  const fab = await pinnedApp(appPage([{ top: 728, bottom: 784, left: W - 72, right: W - 16, position: 'fixed' }]));
  assert.ok(H - 8 - fab.lift() <= 44 + 728, 'clear above the app\'s own button');
  const list = appPage([{ top: 700, bottom: 800, left: 0, right: W, position: 'static' }]);
  list.doc.scrollingElement = { scrollHeight: 4000, clientHeight: 800, scrollTop: 0 }; // the page scrolls: the row moves out from under the orb
  const scrolled = await pinnedApp(list);
  assert.equal(scrolled.lift(), 0);
  assert.equal(scrolled.orb.classes.has('aside'), false);
});

test('a chat whose message list is itself focusable: the orb lifts only clear of the composer, never over the messages (issue 2476)', async () => {
  // Messenger's chat (frame coordinates): the message log (role=log tabindex=0, it scrolls itself, at its end) from
  // under the header down to the composer, and the composer's buttons in a part that doesn't scroll.
  const chat = appPage([
    { top: 0, bottom: 742, left: 0, right: W, position: 'static', scroll: { h: 2729, ch: 742, top: 1987 } },
    { top: 750, bottom: 794, left: W - 56, right: W - 12, position: 'static' },
  ]);
  const a = await pinnedApp(chat);
  assert.ok(H - 8 - a.lift() <= 44 + 750, `clear above the composer's button (orb bottom ${H - 8 - a.lift()})`);
  assert.ok(a.lift() < 60, `one step only, not up the message list (lift ${a.lift()})`);
  assert.equal(a.orb.classes.has('aside'), false, 'and it stays shown');
});

test('the same chat while it loads or holds too few messages to scroll: the orb still stays down (issue 2476)', async () => {
  const chat = appPage([
    { top: 0, bottom: 742, left: 0, right: W, position: 'static', scroll: { h: 742, ch: 742, top: 0 } },
    { top: 750, bottom: 794, left: W - 56, right: W - 12, position: 'static' },
  ]);
  const a = await pinnedApp(chat);
  assert.ok(a.lift() < 60, `one step only (lift ${a.lift()})`);
});

test('a text box under the orb that scrolls its own text still lifts the orb clear (issue 2476)', async () => {
  // The composer's text box with a long message typed: it scrolls its own text but stays where it is.
  const a = await pinnedApp(appPage([{ top: 700, bottom: 788, left: 12, right: W - 12, position: 'static', tag: 'TEXTAREA', scroll: { h: 300, ch: 88, top: 0 } }]));
  assert.ok(H - 8 - a.lift() <= 44 + 700, `clear above the text box (orb bottom ${H - 8 - a.lift()})`);
});

test('at the end of a list, a small control of the last row under the orb makes it step aside; a full-width row does not', async () => {
  // A switch at the right end of the last row (frame coordinates), the page scrolled to its very end.
  const end = appPage([{ top: 736, bottom: 776, left: W - 64, right: W - 16, position: 'static' }]);
  end.doc.scrollingElement = { scrollHeight: 4000, clientHeight: 800, scrollTop: 3200 };
  const a = await pinnedApp(end);
  assert.equal(a.orb.classes.has('aside'), true, 'the switch takes the tap');
  assert.equal(a.lift(), 0, 'it steps aside instead of climbing over the list');
  // Scrolled back up a little: the switch can move out from under it, and the orb is back.
  end.doc.scrollingElement.scrollTop = 3000;
  await a.resize();
  assert.equal(a.orb.classes.has('aside'), false, 'scrolled back, the orb is there again');
  const row = appPage([{ top: 700, bottom: 780, left: 0, right: W, position: 'static' }]);
  row.doc.scrollingElement = { scrollHeight: 4000, clientHeight: 800, scrollTop: 3200 };
  const b = await pinnedApp(row);
  assert.equal(b.orb.classes.has('aside'), false, 'a row that is tappable beside the orb keeps it in place');
});

test('a page that keeps changing is looked at again at most once a second, never for the orb\'s own write (issue 2464)', async () => {
  // Wisdom's home (large, image-heavy) changes many times a second while it loads; each look reads the page's layout.
  const a = await pinnedApp(appPage([]));
  const watch = a.observers.at(-1), root = a.page.doc.documentElement;
  assert.ok(watch, 'the app page is watched');
  a.delays.length = 0;
  watch([{ type: 'attributes', target: root, attributeName: 'style' }]); // the orb's own --wos-orb-inset
  assert.equal(a.timers.length, 0, 'its own write starts no new look');
  root.styleText = '--wos-orb-inset: 60px; --bar: 80px'; // the app moves its own bar through a root variable
  watch([{ type: 'attributes', target: root, attributeName: 'style' }]);
  assert.equal(a.timers.length, 1, 'the app\'s own change of the root style is looked at');
  await a.settle(); a.delays.length = 0;
  watch([{ type: 'childList', target: root }]);
  assert.equal(a.timers.length, 1, 'a change of the app does');
  assert.ok(a.delays[0] >= 600, `not sooner than a second after the last look (${a.delays[0]} ms)`);
  for (let i = 0; i < 50; i++) watch([{ type: 'childList', target: root }]);
  assert.equal(a.timers.length, 1, 'a burst of changes waits for that one look');
  await a.settle();
  a.document.hidden = true; a.delays.length = 0;
  watch([{ type: 'childList', target: root }]);
  assert.equal(a.timers.length, 0, 'nothing while the window is hidden');
});
