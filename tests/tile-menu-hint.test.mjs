// Menu hint on the Messages tile (humanitylabs-org/wizard-ux#2923, switch wizard/tile-menu-hint, off by default):
// core/phone-bar.js, run in node:vm against a fake page. With the switch off the bar's markup is exactly what it was,
// also while the slot's app has a menu; on, the Messages tile whose app handed Wizard a menu (WizAppServices.menu.tile)
// shows a ▾ after its name and the app's label after a dot; a tile with no menu is unchanged. The browser run (the real
// Messenger, the one-tap ▾ from another section, truncation at 412 px) is tests/qa-tile-menu-hint.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function core(tweaks = '', menus = { messenger: { label: 'Unread' } }) {
  const el = { dataset: tweaks ? { tweaks } : {} };
  const ctx = { window: { WizCore: {}, WizAppServices: { menu: { tile: id => menus[id] || null } } }, document: { documentElement: el }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return { PB: ctx.window.WizCore.phoneBar, el };
}
const app = (id, name) => ({ id, name, url: `/${id}/`, kind: 'wizard' });
const CHATS_APP = { id: 'wizard', name: 'Chats' };
const bar = (PB, slot = app('messenger', 'Messenger')) => PB.html(PB.tiles({ CHATS_APP, slotApp: slot, appsApp: app('wizard-mail', 'Mail'), badge: id => ({ messenger: '3' })[id] || '' }), { here: 'apps' });
const ON = 'wizard/image-zoom wizard/tile-menu-hint';

test('switch off: the bar draws exactly as with no menu at all', () => {
  const off = bar(core('wizard/image-zoom').PB), none = bar(core('', {}).PB);
  assert.equal(off.left + off.right, none.left + none.right);
  assert.doesNotMatch(off.right, /sec-chev|sec-hint|aria-haspopup/);
});

test('switch on: "Messages · Unread ▾" on the slot tile, its ▾ the one-tap target; the rest unchanged', () => {
  const m = bar(core(ON).PB), off = bar(core('wizard/image-zoom').PB);
  assert.equal(m.left, off.left, 'Home and AI Chats untouched');
  assert.match(m.right, /<span class="sec-nm sec-hint"><span class="sec-nm-a">Messages<\/span><span class="sec-dot"> · <\/span><span class="sec-sub">Unread<\/span><span class="sec-chev" data-sec-chev="" aria-hidden="true">▾<\/span><\/span>/);
  assert.match(m.right, /data-sec="slot" aria-label="Messages, Unread, 3 waiting" aria-haspopup="menu"/);
  assert.match(m.right, /<b class="sec-bg">3<\/b>/, 'the count stays');
  const apps = x => x.right.slice(x.right.indexOf('<button class="sec-tile on" type="button" data-sec="apps"'));
  assert.equal(apps(m), apps(off), 'Apps tile unchanged'); assert.ok(apps(m).length > 40);
});

test('switch on: no label is the name and ▾; a label is escaped; no menu leaves the tile as before', () => {
  assert.match(bar(core(ON, { messenger: { label: '' } }).PB).right, /<span class="sec-nm-a">Messages<\/span><span class="sec-chev"/);
  const esc = bar(core(ON, { messenger: { label: '<b>x</b>' } }).PB).right;
  assert.match(esc, /<span class="sec-sub">&lt;b&gt;x&lt;\/b&gt;</); assert.doesNotMatch(esc, /<b>x<\/b>/);
  const plain = bar(core(ON, {}).PB), off = bar(core('', {}).PB);
  assert.equal(plain.right, off.right);
  assert.equal(bar(core(ON).PB, null).right, bar(core('', {}).PB, null).right, 'no app in the slot: unchanged');
});

test('the tile name length (--nm-n) counts the name and the ▾, not the label that is cut with …', () => {
  const { PB } = core(ON), m = bar(PB);
  const props = {}, nmA = { textContent: 'Messages', classList: { contains: c => c === 'sec-nm-a' } };
  const tile = { style: { setProperty: (k, v) => { props[k] = v; } }, querySelector: s => s === '.sec-nm-a' ? nmA : null };
  PB.put({ children: [tile], set innerHTML(v) {} }, m.right);
  assert.equal(props['--nm-n'], 10);
});

test('the ▾ is one tap: chevTap knows a tap on it (only with the switch on); menuSoon opens the menu once the app is in front', async () => {
  const run = (tweaks, menus) => {
    const el = { dataset: tweaks ? { tweaks } : {} };
    const ctx = { window: { WizCore: {}, WizAppServices: { menu: { tile: () => null, of: id => menus[id] || null } } }, document: { documentElement: el }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String, Date, setTimeout };
    ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
    return ctx.window;
  };
  const tap = chev => ({ target: { closest: s => (s === '[data-sec-chev]' ? (chev ? {} : null) : s === '.sec-tile' ? {} : null) } });
  const on = run(ON, {}), off = run('wizard/image-zoom', {});
  assert.equal(on.WizCore.phoneBar.chevTap(tap(true)), true, 'a tap on the ▾');
  assert.equal(on.WizCore.phoneBar.chevTap(tap(false)), false, 'a tap on the name or icon');
  assert.equal(off.WizCore.phoneBar.chevTap(tap(true)), false, 'switch off: never the ▾ path');
  // the app comes to the front a little later and hands over its menu: the menu opens once, then stops looking
  const menus = {}, w = run(ON, menus); let front = false, opened = 0;
  w.WizCore.appsPanel = { isOpen: () => opened > 0 };
  w.WizCore.phoneBar.menuSoon('messenger', () => front, () => { opened++; return true; });
  await new Promise(r => setTimeout(r, 120)); assert.equal(opened, 0, 'not before the app is in front with its menu');
  front = true; menus.messenger = { items: [] };
  await new Promise(r => setTimeout(r, 200)); assert.equal(opened, 1, 'opened once');
});
