// Swap sides in the desktop title bar (wizard-ux issue 3245, on for everyone).
// Runs the real desktop/desktop-apprail.js in a vm with a small fake page (the view's app panel, its second app and AI
// chats' side), the real title bar (layouts/ai-apps/desktop-gbar.js) and the real AI apps desktop view: the two sides
// trade places with nothing opened again, the divider holds, the lock goes with its app.
// Browser proof (frames, focus, scroll, both orders, three widths, WebKit): tests/qa-swap-sides-button.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { El, deskWorld, layout } from './fixtures/ai-apps-world.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { gbarPart } from '../web/layouts/ai-apps/desktop-gbar.js';

const src = fs.readFileSync(new URL('../web/desktop/desktop-apprail.js', import.meta.url), 'utf8');
const IDS = ['messenger', 'calendar', 'money'];

// start: { chats: 'left' | 'right' | null, second } — Messenger is the view's app panel
function page({ chats = null, second = null, vars = {} } = {}) {
  const store = new Map(), panes = { slots: second ? ['chats', 'app', 'app2'] : ['chats', 'app'], app2: second }, opened = [];
  const style = { getPropertyValue: k => vars[k] || '', setProperty() {}, removeProperty() {} };
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', tweaks: '', ...(chats ? { appRailChats: chats } : {}) }, style };
  const wins = {}, ws = IDS.map((id, i) => { wins['w' + i] = { id: 'w' + i, app: 'frame', appId: id }; return { wins: ['w' + i], focus: 'w' + i }; });
  const view = { panel: 0 };
  const node = i => i == null || i < 0 ? null : { dataset: { ws: String(i) }, querySelector: () => null, closest: () => null };
  const heard = {}, menus = [];
  const doc = {
    documentElement: root, readyState: 'complete', body: { appendChild() {} }, addEventListener: (type, fn) => { (heard[type] ||= []).push(fn); }, querySelectorAll: () => [],
    querySelector: sel => sel.includes('data-aad-role=\"app\"]') ? node(view.panel) : sel.includes('data-aad-role=\"app2\"]') ? node(IDS.indexOf(panes.app2)) : null,
    createElement: () => ({ style: {}, remove() {} }),
  };
  const APP = Object.fromEntries(IDS.map(id => [id, { id, name: id }]));
  const ctx = {
    document: doc, innerWidth: 1440, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    __wux: { arrange: fn => { fn?.(); return true; }, ws, wins, cur: 0, toast() {}, openApp: a => { opened.push(a.id); view.panel = IDS.indexOf(a.id); return true; } },
    WizCore: { apps: () => ({ APP, APPS: Object.values(APP) }), panes: { get: () => ({ ...panes, slots: [...panes.slots] }), set: p => Object.assign(panes, p), subscribe() {} } },
    WosContextMenu: { open: m => menus.push(m) },
    MutationObserver: class { observe() {} }, Event: class { constructor(type) { this.type = type; } },
    addEventListener() {}, dispatchEvent: () => true,
    requestAnimationFrame: fn => fn(), getComputedStyle: () => ({ backgroundColor: '' }), setTimeout, Date, JSON, Object, String, Number, Array, Set, Math, parseFloat,
  };
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(src, ctx);
  const rail = ctx.WosAppRail, now = () => { const s = rail.state; return [s.left, s.right, s.lock]; };
  // right-click on the header of the pane in this role: its menu's words, and one of them chosen
  const menu = role => {
    const pane = { dataset: { aadRole: role } }, head = { closest: sel => sel.includes('.aad-side') ? null : pane };
    for (const fn of heard.contextmenu) fn({ target: { closest: sel => sel === 'button' ? null : head }, clientX: 0, clientY: 0, preventDefault() {} });
    return [...menus.at(-1).items];
  };
  const words = role => menu(role).map(i => i.label), choose = (role, label) => { const i = menu(role).find(x => x.label === label); assert.ok(i, `${label} in ${words(role)}`); i.action(); };
  return { rail, now, opened, root, vars, panes, words, choose };
}

test('two apps trade places with neither opened again; again puts them back', () => {
  const p = page({ second: 'calendar' });
  assert.deepEqual(p.now(), ['messenger', 'calendar', null]); assert.equal(p.rail.swappable, true);
  p.rail.swap(); assert.deepEqual(p.now(), ['calendar', 'messenger', null]);
  p.rail.swap(); assert.deepEqual(p.now(), ['messenger', 'calendar', null]);
  assert.deepEqual(p.opened, [], 'nothing was opened: the apps keep their page and the keyboard');
});

// (wizard-ux issue 3283: the entry locked whatever was already on that side)
test("an app header's Lock left / Lock right moves that app there and locks it, opening nothing", () => {
  const p = page({ second: 'calendar' });   // Messenger | Calendar
  assert.deepEqual(p.words('app'), ['Lock left', 'Lock right']);
  p.choose('app', 'Lock right'); assert.deepEqual(p.now(), ['calendar', 'messenger', 'right']);
  assert.deepEqual(p.words('app'), ['Lock left', 'Unlock right'], 'the locked app: Unlock');
  assert.deepEqual(p.words('app2'), ['Lock left', 'Lock right'], 'the other app: no Unlock');
  p.choose('app2', 'Lock right'); assert.deepEqual(p.now(), ['messenger', 'calendar', 'right'], 'Calendar took the locked side');
  p.choose('app2', 'Unlock right'); assert.deepEqual(p.now(), ['messenger', 'calendar', null], 'Unlock moves neither');
  p.choose('app2', 'Lock right'); assert.deepEqual(p.now(), ['messenger', 'calendar', 'right'], 'already there: only locked');
  p.choose('app2', 'Lock left'); assert.deepEqual(p.now(), ['calendar', 'messenger', 'left'], 'the locked app moves with its lock');
  assert.deepEqual(p.opened, []);
  p.rail.pick('money'); assert.deepEqual(p.now(), ['calendar', 'money', 'left'], 'the next app replaces the other one');
});

test("beside AI chats an app header's Lock moves the app over and keeps the divider", () => {
  const p = page({ chats: 'left', vars: { '--aad-pane-app-width': '800', '--aad-pane-dock-width': '56' } });
  p.choose('app', 'Lock left'); assert.deepEqual(p.now(), ['messenger', 'wizard', 'left']);
  assert.equal(p.rail.width(), 1440 - 56 - 800, 'the two trade widths');
  p.choose('app', 'Lock right'); assert.deepEqual(p.now(), ['wizard', 'messenger', 'right']);
  assert.deepEqual(p.opened, []);
});

test('the lock goes with its app, and a click in the column then fills the other side only', () => {
  const p = page({ second: 'calendar' });
  p.rail.lock('left'); p.rail.swap();
  assert.deepEqual(p.now(), ['calendar', 'messenger', 'right'], 'Messenger, locked, is on the right now');
  p.rail.pick('money'); assert.deepEqual(p.now(), ['money', 'messenger', 'right']);
  p.rail.openSide('money', 'right'); assert.deepEqual(p.now().slice(0, 2), ['messenger', 'money'], 'Open on right still works after a swap');
});

for (const chats of ['left', 'right']) test(`AI chats on the ${chats} and an app trade places and widths, so the divider holds`, () => {
  const vars = { '--aad-pane-app-width': '576px', '--aad-pane-dock-width': '56px' }, p = page({ chats, vars }), to = chats === 'left' ? 'right' : 'left';
  assert.equal(p.rail.width(), null, 'the view\'s own width before');
  p.rail.swap();
  assert.equal(p.root.dataset.appRailChats, to); assert.equal(p.rail.width(), 808, '1440 - 56 - 576: the room the chats had');
  vars['--aad-pane-app-width'] = '808px'; p.rail.swap();
  assert.equal(p.root.dataset.appRailChats, chats); assert.equal(p.rail.width(), null, 'back to the view\'s own width');
  assert.deepEqual(p.opened, []);
});

test('the app gave up room for the docked chats list: swapped back it has its own width again (wizard-ux issue 3306)', () => {
  const vars = { '--aad-pane-app-width': '576px', '--aad-pane-dock-width': '56px' }, p = page({ chats: 'right', vars });
  p.rail.swap(); assert.equal(p.rail.width(), 808);
  vars['--aad-pane-app-width'] = '704px'; p.rail.swap();
  assert.equal(p.root.dataset.appRailChats, 'right'); assert.equal(p.rail.width(), null);
});

test('a divider dragged after the swap holds through the next one', () => {
  const vars = { '--aad-pane-app-width': '576px', '--aad-pane-dock-width': '56px' }, p = page({ chats: 'left', vars });
  p.rail.swap(); p.rail.setWidth(700); vars['--aad-pane-app-width'] = '700px';
  p.rail.swap(); assert.equal(p.rail.width(), 684);
});

test('one thing on screen: nothing to swap', () => {
  const alone = page(); assert.equal(alone.rail.swappable, false); assert.equal(alone.rail.swap(), false);
});

test('the title bar: last after the view buttons, kept in place but out of reach without a split, a press swaps and takes no focus', () => {
  const doc = createDocument(), root = doc.documentElement; root.dataset.tweaks = '';
  const el = (tag, cls, attrs = {}) => { const n = doc.createElement(tag); if (cls) n.className = cls; for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v); return n; };
  const scene = el('div'), head = el('div'), wsBtn = el('button', 'aad-ws'); head.append(wsBtn); doc.body.append(scene, head);
  const heard = [], api = { listen: (t, type, fn) => heard.push({ t, type, fn }), after() {} };
  let split = false, swaps = 0;
  globalThis.WizCore = { panes: { get: () => ({ focus: 'chats' }) } };
  globalThis.WosAppRail = { get swappable() { return split; }, swap: () => { swaps++; } };
  globalThis.getComputedStyle = () => ({ display: 'flex' });
  try {
    const g = gbarPart({ aadVars: {}, api, appName: () => 'Chats', chatsEl: () => null, doc, el, head, icon: () => el('i'), oneBar: () => false, root, scene, wsBtn });
    const btn = () => g.gbar.querySelector('.aad-gswap');
    g.paintGbar();
    assert.equal(btn().parentNode.lastElementChild, btn(), 'last in the bar'); assert.equal(btn().previousElementSibling.className, 'aad-gmodes');
    assert.equal(btn().getAttribute('aria-label'), 'Swap sides'); assert.equal(btn().getAttribute('title'), 'Swap sides'); assert.equal(btn().getAttribute('aria-pressed'), null, 'a momentary action');
    assert.equal(btn().hasAttribute('data-idle'), true); assert.equal(btn().inert, true, 'no split: out of reach');
    split = true; g.paintGbar(); assert.equal(btn().hasAttribute('data-idle'), false); assert.equal(btn().inert, false);
    let kept = false;
    for (const h of heard) if (h.t === btn()) h.fn({ type: h.type, stopPropagation() {}, preventDefault() { kept ||= h.type === 'mousedown'; } });
    assert.equal(swaps, 1); assert.ok(kept, 'the press leaves the keyboard where it is');
  } finally { delete globalThis.WosAppRail; }
});

test('the view: after a swap the chats list stays docked beside its chat; the app gives up the room the two need (wizard-ux issue 3306)', async () => {
  const at = async (width, folded = false) => {
    const { w, store } = deskWorld(); if (folded) store.folded = true; w.html.dataset.appRailChats = 'right'; w.html.dataset.aadSplit = 'on';
    globalThis.WosAppRail = { width: () => width };
    const stage = new El('div'); stage.id = 'stage'; w.html.children[0].append(stage);
    try { (await layout()).default(w.api); return [w.html.dataset.aadSide, w.html.style.getPropertyValue('--aad-app-px')]; } finally { delete globalThis.WosAppRail; }
  };
  assert.equal((await at(null))[0], 'open', 'not swapped: the list as it was');
  assert.deepEqual(await at(600), ['open', '600px'], 'room for all three: the divider holds');
  assert.deepEqual(await at(808), ['open', `${1440 - 56 - 320 - 360}px`], 'the list and its chat keep what they need');
  assert.deepEqual(await at(808, true), ['rail', '808px'], 'folded by the owner: folded, and the divider holds');
});

test('the list\'s key folds the list where it shows beside a split, and saves nothing with one app at a time (wizard-ux issue 3306)', async () => {
  const press = async chats => {
    const { w, store, keys } = deskWorld(); if (chats) w.html.dataset.appRailChats = chats; else delete w.html.dataset.appRailChats;
    const stage = new El('div'); stage.id = 'stage'; w.html.children[0].append(stage);
    (await layout()).default(w.api);
    for (const k of keys) k.down?.({ code: 'KeyL', altKey: true, shiftKey: false, ctrlKey: false, metaKey: false, repeat: false, preventDefault() {}, stopPropagation() {} });
    return [w.html.dataset.aadSide, store.folded];
  };
  assert.deepEqual(await press(null), ['open', undefined], 'one app at a time: the next split shows the list');
  assert.deepEqual(await press('left'), ['rail', true]);
});
