// wizard-ux issue 2238: the phone's bar in the desktop's narrower window (switch wizard/desktop-phone-bar, off by
// default). core/phone-bar.js is the one bar both shells draw (its tiles and the Messenger slot's rule) and
// layouts/ai-apps/desktop-phonebar.js says when the desktop draws it and what each tile does there. Both run here: the
// real files in node:vm / as a module, against fakes. The browser run is tests/qa-desktop-phone-bar.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { phonebarPart, PHONE_BAR } from '../web/layouts/ai-apps/desktop-phonebar.js';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function core({ pin = '', tweaks = '' } = {}) {
  const local = new Map(pin ? [['wos.phone.slot.v1', pin]] : []);
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: { tweaks } } }, localStorage: { getItem: k => local.has(k) ? local.get(k) : null, setItem: (k, v) => local.set(k, String(v)) }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return { PB: ctx.window.WizCore.phoneBar, local };
}
const app = (id, name, extra = {}) => ({ id, name, url: `/${id}/`, kind: 'wizard', ...extra });
const registry = list => ({ APP: Object.fromEntries(list.map(a => [a.id, a])), APPS: list });

test('the Messenger slot: the pinned app, else Messenger, else the first chat app; a pin no longer installed falls back', () => {
  const r = registry([app('notes', 'Notes'), app('signal', 'Signal'), app('messenger', 'Messenger')]);
  assert.equal(core().PB.slotId(r.APP, r.APPS, 'wizard'), 'messenger');
  assert.equal(core({ pin: 'notes' }).PB.slotId(r.APP, r.APPS, 'wizard'), 'notes');
  assert.equal(core({ pin: 'gone' }).PB.slotId(r.APP, r.APPS, 'wizard'), 'messenger');
  const noM = registry([app('notes', 'Notes'), app('signal', 'Signal')]);
  assert.equal(core().PB.slotId(noM.APP, noM.APPS, 'wizard'), 'signal');
  assert.equal(core().PB.slotId(registry([app('notes', 'Notes')]).APP, [app('notes', 'Notes')], 'wizard'), '');
});

test('the tiles: Home and Chats left of the orb, the Messenger slot and Apps right; the lit one, the open menu, badges', () => {
  const { PB } = core(), CHATS_APP = { id: 'wizard', name: 'Chats' };
  const t = PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), appsApp: app('notes', 'Notes'), badge: id => ({ wizard: '4', messenger: '2' })[id] || '' });
  const { left, right } = PB.html(t, { here: 'apps' });
  assert.deepEqual([...left.matchAll(/data-sec="(\w+)"/g)].map(m => m[1]), ['home', 'chats']);
  assert.deepEqual([...right.matchAll(/data-sec="(\w+)"/g)].map(m => m[1]), ['slot', 'apps']);
  assert.deepEqual([...(left + right).matchAll(/<span class="sec-nm">([^<]+)</g)].map(m => m[1]), ['Home', 'Chats', 'Messenger', 'Notes']);
  assert.match(right, /class="sec-tile on" type="button" data-sec="apps" aria-label="Notes" aria-current="page"/);
  assert.match(left, /aria-label="Chats, 4 waiting"/); assert.match(right, /aria-label="Messenger, 2 waiting"/);
  // a menu open: that tile is the lit one, and says so
  const m = PB.html(t, { here: 'apps', menu: 'slot' });
  assert.match(m.right, /class="sec-tile on sec-menu" type="button" data-sec="slot"[^>]*aria-expanded="true"/);
  assert.match(m.right, /class="sec-tile" type="button" data-sec="apps"[^>]*aria-expanded="false" aria-current="page"/);
  // nothing in the slots yet: the phone's empty Messenger and Apps
  const e = PB.html(PB.tiles({ CHATS_APP }), {});
  assert.match(e.right, /sec-empty/); assert.match(e.right, /sec-grid/); assert.match(e.right, /aria-label="Apps"/);
  // a pinned app keeps no Messenger badge; AI / Humans (wizard/phone-chat-bar) names the two lists
  const p = PB.html(PB.tiles({ CHATS_APP, slotApp: app('notes', 'Notes'), isPinned: true, badge: () => '7', named: true }), {});
  assert.doesNotMatch(p.right, /waiting/); assert.match(p.left, /sec-short">AI<.*sec-long">AI chats</);
});

// The layout part, as desktop.js calls it: when the desktop draws the phone bar and what its tiles do.
function part({ width = 800, tweaks = PHONE_BAR, split = true } = {}) {
  const root = { dataset: { tweaks } }, calls = [], made = [];
  const aadVars = { pane: null, chatThread: null, oneList: true };
  const gap = { id: 'gap' }, vt = { querySelector: s => s === '.aad-vtorb' ? gap : null };
  const listeners = {};
  globalThis.WizCore = { phoneBar: { desktop: o => { made.push(o); return { paint: () => calls.push('paint'), dispose: () => calls.push('dispose') }; } } };
  const p = phonebarPart({ aadVars, api: { listen: (t, e, f) => { (listeners[e] ||= []).push(f); }, after: (_, f) => f() }, badgeText: id => id === 'wizard' ? '3' : '',
    behindThread: () => 'thread-1', goApp: id => calls.push('app:' + id), goHome: () => calls.push('home'), one: () => width < 1100, oneSplit: () => split, orbBox: { id: 'orb' }, root,
    side: { querySelector: s => s === '[data-chswitch]' ? { id: 'title' } : null }, toast: () => {}, vtList: { parentNode: vt } });
  p.bindLate({ hidePanel: () => calls.push('hidePanel'), paintTop: () => calls.push('paintTop') });
  return { p, root, calls, made, aadVars, listeners, setWidth: w => { width = w; } };
}

test('switch off, or a wide window: nothing is drawn and the root is not marked', () => {
  for (const h of [part({ tweaks: '' }), part({ width: 1440 })]) {
    h.p.paintPhoneBar();
    assert.equal(h.made.length, 0); assert.equal(h.root.dataset.aadPhoneBar, undefined); assert.deepEqual(h.calls, []);
  }
});

test('switch on in the narrower window: the phone bar, its tiles wired to Home, Chats and the apps; wide again unmarks it', () => {
  const h = part();
  h.p.paintPhoneBar();
  assert.equal(h.made.length, 1); assert.equal(h.root.dataset.aadPhoneBar, ''); assert.deepEqual(h.calls, ['paint']);
  const o = h.made[0];
  assert.equal(o.on(), true); assert.equal(o.gap.id, 'gap'); assert.equal(o.orb.id, 'orb'); assert.equal(o.chatsTitle().id, 'title'); assert.equal(o.badge('wizard'), '3');
  // what is in front
  assert.equal(o.front(), ''); assert.equal(o.chatsFront(), null, 'the list beside Home\'s new chat: one screen for both');
  h.aadVars.chatThread = 'thread-1'; assert.equal(o.chatsFront(), true);
  h.aadVars.pane = { id: 'notes', desk: 2 }; assert.equal(o.front(), 'notes'); assert.equal(o.chatsFront(), false);
  // AI chats from an app: the chats as they were (the chat behind), the app panel hidden
  h.calls.length = 0; o.chats(); assert.deepEqual(h.calls, ['hidePanel']); assert.equal(h.aadVars.oneList, false);
  // Home, an app, the App Store
  h.calls.length = 0; o.home(); o.app('messenger'); o.store(); assert.deepEqual(h.calls, ['home', 'app:messenger', 'app:app-store']);
  // wide again: the root mark goes (the bar's own paint takes its tiles away)
  h.setWidth(1440); h.calls.length = 0; h.p.paintPhoneBar();
  assert.equal(h.root.dataset.aadPhoneBar, undefined); assert.deepEqual(h.calls, ['paint']); assert.equal(o.on(), false);
});

test('narrower than the split: AI chats from Home\'s new chat shows the list alone; the list is Chats, the new chat Home', () => {
  const h = part({ split: false });
  h.p.paintPhoneBar(); const o = h.made[0];
  h.aadVars.oneList = false; assert.equal(o.chatsFront(), false);
  o.chats(); assert.deepEqual(h.calls.slice(1), ['paintTop']); assert.equal(h.aadVars.oneList, true); assert.equal(o.chatsFront(), true);
  h.calls.length = 0; o.chats(); assert.deepEqual(h.calls, [], 'already the list: nothing more');
});

test('the switch flipped while narrow: the bar follows at once', () => {
  const h = part({ tweaks: '' });
  h.p.paintPhoneBar(); assert.equal(h.made.length, 0);
  h.root.dataset.tweaks = PHONE_BAR; h.listeners['wos:experience'].forEach(f => f());
  assert.equal(h.made.length, 1); assert.equal(h.root.dataset.aadPhoneBar, '');
  h.root.dataset.tweaks = ''; h.listeners['wos:tweak-choice'].forEach(f => f());
  assert.equal(h.root.dataset.aadPhoneBar, undefined);
});

test('the view unmounted: the bar is disposed once, and a later paint makes a new one', () => {
  const h = part();
  h.p.paintPhoneBar(); h.calls.length = 0;
  h.p.disposePhoneBar(); h.p.disposePhoneBar();
  assert.deepEqual(h.calls, ['dispose']);
  h.p.paintPhoneBar(); assert.equal(h.made.length, 2);
});
