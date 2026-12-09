// Chats right of the orb (wizard-ux issue 2641, switch wizard/phone-bar-order): core/phone-bar.js, the one bar the
// phone, its app screens and the desktop's narrow window draw, puts Home and Apps left of the orb and Messages and AI
// chats right of it while the switch is on; off, the order is Home, AI chats | Messages, Apps as before. Runs the real
// file in node:vm against a fake page. The browser run (order by position, badges, lit tile, menus and their pointers at
// 320-430 px) is tests/qa-phone-bar-order.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function core(tweaks = '') {
  const root = { dataset: tweaks ? { tweaks } : {} };
  const ctx = { window: { WizCore: {} }, document: { documentElement: root }, localStorage: { getItem: () => null, setItem() {} }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return { PB: ctx.window.WizCore.phoneBar, root };
}
const app = (id, name) => ({ id, name, url: `/${id}/`, kind: 'wizard' });
const CHATS_APP = { id: 'wizard', name: 'Chats' };
const secs = s => [...s.matchAll(/data-sec="(\w+)"/g)].map(x => x[1]);
const draw = (PB, o = {}) => PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), appsApp: o.appsApp || null, badge: id => ({ wizard: '3', messenger: '2' })[id] || '' }), { here: o.here || 'chats', menu: o.menu || '' });

test('switch on: Home, Apps | orb | Messages, AI chats; each tile keeps its badge, lit state and menu state', () => {
  const { PB } = core('wizard/phone-bar-bubbles-small wizard/phone-bar-order');
  const m = draw(PB);
  assert.deepEqual(secs(m.left), ['home', 'apps']);
  assert.deepEqual(secs(m.right), ['slot', 'chats']);
  // AI chats is the far-right tile, lit, with its count; Messages beside it with its own
  assert.match(m.right, /data-sec="chats" aria-label="AI Chats, 3 waiting" aria-current="page">.*<b class="sec-bg">3<\/b><\/button>$/);
  assert.match(m.right, /^<button class="sec-tile" type="button" data-sec="slot" aria-label="Messages, 2 waiting">/);
  // the app open in Apps keeps its own name, now next to Home; a menu open on it lights it there
  const a = draw(PB, { appsApp: app('notes', 'Notes'), here: 'apps', menu: 'apps' });
  assert.match(a.left, /data-sec="apps" aria-label="Notes" aria-expanded="true" aria-current="page">/);
  assert.match(a.left, /class="sec-tile on sec-menu"[^>]*data-sec="apps"/);
});

test('switch off: the order is unchanged, byte for byte the same tiles', () => {
  const off = core('wizard/phone-bar-bubbles-small'), on = core('wizard/phone-bar-order');
  const mOff = draw(off.PB), mOn = draw(on.PB);
  assert.deepEqual(secs(mOff.left), ['home', 'chats']);
  assert.deepEqual(secs(mOff.right), ['slot', 'apps']);
  assert.equal(draw(core().PB).left + draw(core().PB).right, mOff.left + mOff.right);
  // the same four tiles, only placed differently
  const tilesOf = m => (m.left + m.right).split('</button>').filter(Boolean).sort();
  assert.deepEqual(tilesOf(mOn), tilesOf(mOff));
  // turned off again (data-tweaks changes live): back to the old order
  on.root.dataset.tweaks = '';
  assert.deepEqual(secs(draw(on.PB).left), ['home', 'chats']);
});
