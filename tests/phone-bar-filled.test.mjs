// Filled phone bar (wizard-ux issue 2484, switch wizard/phone-bar-filled, off by default): core/phone-bar.js, the one
// bar both shells draw, gives its four tiles filled shapes and the names Home, Agents, Messages, Apps while the switch
// is on. Runs the real file in node:vm against a fake page (its data-tweaks), switch on and off. The browser run, with
// the bar's height, sizes, colours and the orb's mic, is tests/qa-phone-bar-filled.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
const ID = 'wizard/phone-bar-filled';
function core({ pin = '', tweaks = '' } = {}) {
  const local = new Map(pin ? [['wos.phone.slot.v1', pin]] : []);
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: { tweaks } } }, localStorage: { getItem: k => local.has(k) ? local.get(k) : null, setItem: (k, v) => local.set(k, String(v)) }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return ctx.window.WizCore.phoneBar;
}
const app = (id, name) => ({ id, name, url: `/${id}/`, kind: 'wizard' });
const CHATS_APP = { id: 'wizard', name: 'Chats' };
const names = m => [...(m.left + m.right).matchAll(/<span class="sec-nm">([^<]+)</g)].map(x => x[1]);
const shapes = m => [...(m.left + m.right).matchAll(/data-pbf="(\w+)"/g)].map(x => x[1]);

test('switch on: filled shapes and the names Home, Agents, Messages, Apps; the count stays on Agents', () => {
  const PB = core({ tweaks: 'wizard/other ' + ID });
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), badge: id => ({ wizard: '12', messenger: '2' })[id] || '' }), { here: 'chats' });
  assert.deepEqual(names(m), ['Home', 'Agents', 'Messages', 'Apps']);
  assert.deepEqual(shapes(m), ['home', 'chats', 'slot', 'apps']);
  // filled, no outline: every shape takes its tile's sheen, none is stroked; no app sigil or per-app colour
  for (const n of ['home', 'chats', 'slot', 'apps']) assert.match(m.left + m.right, new RegExp(`<linearGradient id="pbf-${n}"[^>]*>.*?currentColor 85%, white.*?currentColor 91%, black.*?<g fill="url\\(#pbf-${n}\\)" stroke="none">`));
  assert.doesNotMatch(m.left + m.right, /sgi|--c:|sec-empty|sec-grid/);
  assert.match(m.left, /aria-label="Agents, 12 waiting"[^>]*aria-current="page"/);
  assert.match(m.left, /<b class="sec-bg">12<\/b>/);
  assert.match(m.right, /aria-label="Messages, 2 waiting"/);
  // no Messenger installed: still Messages (its menu offers to get it)
  assert.deepEqual(names(PB.html(PB.tiles({ CHATS_APP }), {})), ['Home', 'Agents', 'Messages', 'Apps']);
});

test('switch on: an app pinned into the third slot, or open in Apps, keeps its own icon and name', () => {
  const PB = core({ tweaks: ID, pin: 'notes' });
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('notes', 'Notes'), isPinned: true, appsApp: app('wizard-calendar', 'Calendar'), badge: () => '3' }), {});
  assert.deepEqual(names(m), ['Home', 'Agents', 'Notes', 'Calendar']);
  assert.deepEqual(shapes(m), ['home', 'chats']);
  assert.doesNotMatch(m.right, /waiting/, 'a pinned app carries no Messages count');
});

test('switch on with AI and Humans (wizard/phone-chat-bar): its names win, the icons are the filled ones', () => {
  const PB = core({ tweaks: `${ID} wizard/phone-chat-bar` });
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), named: true }), {});
  assert.match(m.left, /sec-short">AI<.*sec-long">AI chats</);
  assert.match(m.right, /sec-short">Humans<.*sec-long">Human chats</);
  assert.deepEqual(shapes(m), ['home', 'chats', 'slot', 'apps']);
});

test('switch off: today\'s tiles, byte for byte', () => {
  const PB = core({ tweaks: 'wizard/phone-bar-big' }), MAIN = core({ tweaks: '' });
  const opts = { CHATS_APP, slotApp: app('messenger', 'Messenger'), appsApp: null, badge: id => id === 'wizard' ? '4' : '' };
  const m = PB.html(PB.tiles(opts), { here: 'home' });
  assert.deepEqual(names(m), ['Home', 'Chats', 'Messenger', 'Apps']);
  assert.deepEqual(shapes(m), []);
  assert.match(m.left, /sg-home/); assert.match(m.right, /sec-grid/);
  assert.equal(JSON.stringify(m), JSON.stringify(MAIN.html(MAIN.tiles(opts), { here: 'home' })));
  // (no page at all, as in a worker: off)
  const ctx = { window: { WizCore: {} }, JSON, Object, String }; ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  const W = ctx.window.WizCore.phoneBar;
  assert.deepEqual(names(W.html(W.tiles({ CHATS_APP }), {})), ['Home', 'Chats', 'Messenger', 'Apps']);
});
