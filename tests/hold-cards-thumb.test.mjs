// wizard-ux issue 2630 (switch wizard/hold-cards-thumb, off by default): the phone's hold cards put their most used
// rows last, right above the icon the thumb holds. core/phone-bar.js thumb() decides (the phone with the switch on,
// never the desktop); the AI chats card (web/app-chatsswitch.js) then draws Folders and Agents on top and Inbox · Sent
// · Archived as a fixed block under them, and the Apps card (web/app-appspanel.js) opens scrolled to Recent. Each part
// runs here in node:vm; off, both draw exactly what they drew before. Browser proof (320 and 393 px, two skins, switch
// off and on): tests/qa-hold-cards-thumb.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { harness } from './fixtures/apps-panel.mjs';

const read = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');
const ID = 'wizard/hold-cards-thumb';

function bar({ tweaks = '', shell = 'phone' } = {}) {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: { tweaks, shell } } }, localStorage: { getItem: () => null }, JSON, Object, String, Math };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(read('core/phone-bar.js'), ctx);
  return ctx.window.WizCore.phoneBar;
}

test('thumb() is on only on the phone with the switch in the mix', () => {
  assert.equal(bar({ tweaks: `miguel/send-and-go ${ID}` }).thumb(), true);
  assert.equal(bar({ tweaks: 'miguel/send-and-go' }).thumb(), false, 'off by default');
  assert.equal(bar({ tweaks: `${ID}-x` }).thumb(), false, 'a different id');
  assert.equal(bar({ tweaks: ID, shell: 'desktop' }).thumb(), false, 'the desktop keeps its menus');
});

// The phone's Chats menu part, with a fake bar and a fake Chats (as tests/chats-switcher.test.mjs drives it).
function chats({ thumb = false, views = ['inbox', 'sent', 'archived', '#work', '#home', '#@agent:claude'] } = {}) {
  const node = () => ({ listeners: {}, dataset: {}, style: { setProperty() {} }, hidden: false, innerHTML: '', className: '', classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener(t, f, cap) { (this.listeners[t] ||= []).push({ f, cap: !!cap }); }, setAttribute() {}, append() {}, querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 800, bottom: 915, left: 0, right: 412, width: 412, height: 115 }) });
  const dock = node(), device = node(), made = [], w = { id: 'c', app: 'chats' };
  let cur = 'inbox';
  const S = { views: () => ({ cur, base: views.filter(k => !k.startsWith('#')).map(key => ({ key, label: key[0].toUpperCase() + key.slice(1) })), grid: views.filter(k => k.startsWith('#')).map(key => ({ key, kind: key.includes('@agent') ? 'agent' : 'tag', label: key.slice(1), emoji: '#', sigil: '' })) }),
    view: () => cur, go: (win, key) => { cur = key; return true; } };
  const body = { scrollTop: 0, scrollHeight: 640 }, foot = {}, timers = [];
  const ctx = {
    window: { WizCore: { appParts: {}, workspaceNav: { label: () => '' }, phoneBar: { thumb: () => thumb, point() {} }, phoneSections: { on: () => true, current: () => 'chats', sections: () => ({ chats: 'dc' }), go() {}, menu() {} } } },
    document: { documentElement: { dataset: { shell: 'phone', tweaks: '' } }, createElement: () => { const e = node(); made.push(e); return e; }, elementFromPoint: () => null },
    localStorage: { getItem: () => null, setItem() {} }, setTimeout: f => timers.push(f), clearTimeout: id => { timers[id - 1] = null; }, requestAnimationFrame: f => f(), MutationObserver: class { observe() {} }, addEventListener() {}, Date, Math, JSON, Object, Array, String, console,
  };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(read('app-chatsswitch.js'), ctx);
  ctx.window.WizCore.appParts.chatsswitch({ $: s => (s === '#dock' ? dock : null), appVars: { desks: [{ id: 'dc', wins: ['c'] }], W: { c: w }, sheet: null }, CHATS: { switcher: S, ch: () => ({}) }, CHATS_APP: { id: 'wizard' },
    device, esc: s => String(s), mainChats: x => x === w, phoneBack: { watch() {} }, vib() {} });
  const sheet = made.find(e => e.id === 'chatsSwitch');
  sheet.querySelector = s => (s === '.ap-body' ? body : s === '[data-csfoot]' && sheet.innerHTML.includes('data-csfoot') ? foot : null);
  const order = () => [...sheet.innerHTML.matchAll(/data-csview="([^"]+)"|class="(ap-body|cs-foot)"/g)].map(m => m[1] || '[' + m[2] + ']');
  // A finger on the AI chats tile: down, held past the hold time, then lifted (on the tile: nothing under it).
  const tile = { dataset: { sec: 'chats' }, setPointerCapture() {} }; tile.closest = s => (s.includes('[data-sec="chats"]') ? tile : null);
  const fire = (type, init = {}) => { for (const l of dock.listeners[type] || []) l.f({ type, target: tile, pointerId: 1, clientX: 50, clientY: 880, timeStamp: 0, isPrimary: true, stopPropagation() {}, preventDefault() {}, ...init }); };
  const holdAndLift = () => { fire('pointerdown', { timeStamp: 1000 }); timers.splice(0).forEach(f => f?.()); fire('pointerup', { timeStamp: 1900 }); };
  return { open: () => ctx.window.WizCore.chatsSwitcher.open('hold'), isOpen: () => ctx.window.WizCore.chatsSwitcher.isOpen(), holdAndLift, sheet, body, order, order2: () => JSON.parse(JSON.stringify(ctx.window.WizCore.chatsSwitcher.order())) };
}

test('switch off: the AI chats card is today\'s (Inbox, Sent, Archived first, then Folders and Agents)', () => {
  const h = chats(); h.open();
  assert.deepEqual(h.order(), ['[ap-body]', 'inbox', 'sent', 'archived', '#work', '#home', '#@agent:claude']);
  assert.doesNotMatch(h.sheet.innerHTML, /cs-foot|data-csfoot/);
  assert.equal(h.body.scrollTop, 0, 'opens at its top as before');
});

test('switch on: Folders and Agents on top, Inbox · Sent · Archived last in a block of their own, the list at its end', () => {
  const h = chats({ thumb: true }); h.open();
  assert.deepEqual(h.order(), ['[ap-body]', '#work', '#home', '#@agent:claude', '[cs-foot]', 'inbox', 'sent', 'archived']);
  assert.match(h.sheet.innerHTML, /<div class="ap-h"><span class="ap-ht">Folders<\/span><\/div>/, 'the Folders wording stays');
  assert.match(h.sheet.innerHTML, /<div class="cs-foot" data-csfoot><div class="ap-list" role="group" aria-label="Inbox, Sent and Archived">/);
  assert.equal(h.body.scrollTop, 640, 'the folder list opens at its end, next to Inbox · Sent');
  assert.deepEqual(h.order2(), ['inbox', 'sent', 'archived', '#work', '#home', '#@agent:claude'], 'the bar\'s swipe order stays');
});

test('switch on with no folders or agents: one plain list, no empty block', () => {
  const h = chats({ thumb: true, views: ['inbox', 'sent'] }); h.open();
  assert.deepEqual(h.order(), ['[ap-body]', 'inbox', 'sent']);
});

test('the Apps card opens on Recent with the switch on, at its top with it off; the rows are the same', () => {
  const rows = {};
  for (const on of [false, true]) {
    const h = harness();
    h.ctx.window.WizCore.phoneBar = { thumb: () => on, point() {} };
    const body = h.panel.querySelector('[data-apbody]'); body.scrollHeight = 900; body.scrollTop = 0;
    h.A.openFor('slot', 'hold');
    assert.equal(body.scrollTop, on ? 900 : 0, on ? 'on: scrolled to its end (Recent)' : 'off: its top');
    rows[on] = h.rows();
    assert.ok(rows[on].indexOf('h:Recent') > rows[on].indexOf('h:Pinned'), 'Recent is the lower section');
    h.q('no'); assert.equal(body.scrollTop, 0, 'a search still starts at the top');
  }
  assert.deepEqual(rows.true, rows.false, 'the card lists the same rows in the same order');
});

test('a hold opens the AI chats card; let go on nothing: on, it stays open (waiting for a tap); off, it closes as before', () => {
  for (const on of [false, true]) {
    const h = chats({ thumb: on });
    h.holdAndLift();
    assert.equal(h.isOpen(), on, on ? 'on: still open after the finger lifts' : 'off: closed as before');
  }
});

test('a hold opens the Apps card; let go on nothing: on, it stays open; off, it closes; let go on a row picks either way', () => {
  for (const on of [false, true]) {
    const h = harness();
    h.ctx.window.WizCore.phoneBar = { thumb: () => on, point() {} };
    const timers = []; h.ctx.setTimeout = f => timers.push(f);
    h.api.appsPanelHold({ clientX: 300, clientY: 880 }, 'slot'); timers.splice(0).forEach(f => f());
    assert.equal(h.A.isOpen(), true, 'the hold opened it');
    assert.equal(h.api.appsPanelHoldEnd({ type: 'pointerup', clientX: 300, clientY: 880 }), true, 'the card had the finger');
    assert.equal(h.A.isOpen(), on, on ? 'on: stays open' : 'off: closed');
  }
});
