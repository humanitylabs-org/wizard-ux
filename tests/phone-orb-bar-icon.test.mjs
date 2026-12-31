// The phone orb wears the lit bar tile's icon from the same resolver (wizard-ux issue 2635): the orb drew Messenger's
// old store glyph while the bar showed the Messages bubble. Runs the real core/phone-bar.js and the real
// app-desks.js paintOrbApp (tests/fixtures/phone-dock-harness.mjs) in node:vm. The browser walk through the bar at
// 320/393/412 px in two skins is tests/qa-phone-orb-bar-icon.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { phoneDock } from './fixtures/phone-dock-harness.mjs';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
const app = (id, name) => ({ id, name, url: `/${id}/`, kind: 'wizard' });
const APPS = [app('messenger', 'Messenger'), app('notes', 'Notes'), app('plain', 'Plain')];
const APP = Object.fromEntries(APPS.map(a => [a.id, a]));
const CHATS_APP = { id: 'wizard', name: 'Chats' };
// a stand-in WizSigil: `glyphs` the custom icons (a fixture a test may change), an app with none gets the fallback
function bar({ src = barSrc, pin = '', glyphs = { messenger: 'sg-old-chats', notes: 'sg-notes' } } = {}) {
  const local = new Map(pin ? [['wos.phone.slot.v1', pin]] : []);
  const html = a => `<i class="sgi ${glyphs[a.id] || 'sg-apps'}" aria-hidden="true"></i>`;
  const ctx = { window: { WizCore: { apps: () => ({ APP, APPS }) }, WizSigil: { of: () => ({ color: '#123' }), html } }, document: { documentElement: { dataset: {} } },
    localStorage: { getItem: k => local.has(k) ? local.get(k) : null, setItem: (k, v) => local.set(k, String(v)) }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(src, ctx);
  return ctx.window.WizCore.phoneBar;
}
// the orb on a desk whose window in front is app `id`
function orb(PB, id) {
  const d = phoneDock({ idx: 1, count: 2, apps: [1], phoneBar: PB, winApp: w => APP[w.appId] });
  d.ctx.appVars.W.w1 = { app: 'frame', appId: id }; d.render();
  return d.els.orbApp.innerHTML;
}
const paths = h => [...h.matchAll(/ d="([^"]+)"/g)].map(m => m[1]);
const glyph = h => (/class="sgi ([^"]+)"/.exec(h) || [])[1] || '';

test('Messages: the orb draws the bar tile\'s Messages bubble, white, never the app\'s old store glyph', () => {
  const PB = bar(), t = PB.tiles({ CHATS_APP, slotApp: APP.messenger });
  const o = orb(PB, 'messenger');
  assert.ok(paths(t.slot.icon).length, 'the bar draws a shape');
  assert.deepEqual(paths(o), paths(t.slot.icon), 'the same path as the lit Messages tile');
  assert.match(o, /<g fill="white"/, 'white in the orb');
  assert.doesNotMatch(o, /sg-old-chats|linearGradient|id="/, 'no store glyph, no second gradient id in the page');
});

test('an app in a slot: the orb and the tile show one icon; an app with no custom icon the same non-blank fallback', () => {
  const PB = bar();
  for (const id of ['notes', 'plain']) {
    const t = PB.tiles({ CHATS_APP, slotApp: APP.messenger, appsApp: APP[id] });
    assert.ok(glyph(t.apps.icon), id + ': the tile has an icon');
    assert.equal(glyph(orb(PB, id)), glyph(t.apps.icon), id + ': the orb shows the same one');
  }
  assert.equal(glyph(orb(PB, 'plain')), 'sg-apps');
  // Messenger pinned into the slot by the owner: the slot shows its own icon, and so does the orb
  const P = bar({ pin: 'messenger' }), t = P.tiles({ CHATS_APP, slotApp: APP.messenger, isPinned: true });
  assert.equal(glyph(orb(P, 'messenger')), glyph(t.slot.icon)); assert.equal(glyph(t.slot.icon), 'sg-old-chats');
});

test('an icon changed once in the shared resolver changes the bar and the orb together', () => {
  // a new Messages silhouette in phone-bar.js SHAPES
  const old = /slot: '<path d="([^"]+)"/.exec(barSrc)[1], next = 'M3 3H21V17H8L3 21Z';
  const PB = bar({ src: barSrc.replace(old, next) });
  assert.deepEqual(paths(PB.tiles({ CHATS_APP, slotApp: APP.messenger }).slot.icon), [next]);
  assert.deepEqual(paths(orb(PB, 'messenger')), [next]);
  // a new app icon
  const N = bar({ glyphs: { notes: 'sg-notes-v2' } });
  assert.equal(glyph(N.tiles({ CHATS_APP, appsApp: APP.notes }).apps.icon), 'sg-notes-v2');
  assert.equal(glyph(orb(N, 'notes')), 'sg-notes-v2');
});

test('switching apps repaints the orb at once with the new app\'s icon, Home leaves it for the mic', () => {
  const PB = bar(), d = phoneDock({ idx: 1, count: 3, apps: [1, 2], phoneBar: PB, winApp: w => APP[w.appId] });
  d.ctx.appVars.W.w1 = { app: 'frame', appId: 'messenger' }; d.ctx.appVars.W.w2 = { app: 'frame', appId: 'notes' };
  for (const [idx, want] of [[1, 'slot'], [2, 'sg-notes'], [1, 'slot'], [0, ''], [2, 'sg-notes']]) {
    d.ctx.appVars.idx = idx; d.render(); const h = d.els.orbApp.innerHTML;
    assert.equal(want === 'slot' ? (/data-pbf="slot"/.test(h) ? 'slot' : h) : glyph(h), want, `desk ${idx}`);
  }
});

test('a tile\'s menu open over an app (it is the lit tile then): the orb wears that tile\'s icon; closed, the app\'s again', () => {
  const PB = bar(), d = phoneDock({ idx: 1, count: 2, apps: [1], phoneBar: PB, winApp: w => APP[w.appId], section: 'slot' });
  d.ctx.appVars.W.w1 = { app: 'frame', appId: 'messenger' };
  d.ctx.menu = 'apps'; d.render();
  assert.deepEqual(paths(d.els.orbApp.innerHTML), paths(PB.tiles({ CHATS_APP }).apps.icon), 'the Apps grid, like the lit Apps tile');
  assert.equal(d.els.orbApp.attrs['data-orb-app'], 'messenger', 'a take still goes to the app in front');
  d.ctx.menu = ''; d.render();
  assert.match(d.els.orbApp.innerHTML, /data-pbf="slot"/, 'menu closed: the Messages bubble again');
});

test('a page in Apps that is no installed app: its tile stays Apps, and the orb wears that grid, never an icon guessed from the title', () => {
  const PB = bar({ glyphs: { undefined: 'sg-projects' } }), page = { name: 'Project board', url: '/project-board/42' };
  const d = phoneDock({ idx: 1, count: 2, apps: [1], phoneBar: PB, winApp: w => APP[w.appId] || page, section: 'apps' });
  const grid = PB.tiles({ CHATS_APP, slotApp: APP.messenger, appsApp: page }).apps.icon;
  assert.match(grid, /data-pbf="apps"/, 'the bar leaves the tile Apps');
  d.ctx.appVars.W.w1 = { app: 'frame', appId: 'link' }; d.render();
  assert.equal(d.els.orbApp.innerHTML, PB.orbOf(grid));
  d.ctx.appVars.W.w1 = { app: 'frame', appId: 'notes' }; d.render();
  assert.match(d.els.orbApp.innerHTML, /data-mark-app="notes"/, 'a real app in front keeps its own icon');
  d.ctx.appVars.W.w1 = { app: 'frame', appId: 'link' }; d.render();
  assert.equal(d.els.orbApp.innerHTML, PB.orbOf(grid), 'back on the page: the grid again');
});

test('at rest every lit tile is mirrored: Home, AI chats, Messages, Apps; no bar leaves the mic', () => {
  const PB = bar(), t = PB.tiles({ CHATS_APP });
  for (const sec of ['home', 'chats', 'slot', 'apps']) {
    const d = phoneDock({ idx: 0, count: 2, apps: [1], phoneBar: PB, section: sec }); d.render();
    assert.deepEqual(paths(d.els.orbApp.innerHTML), paths(t[sec].icon), sec);
  }
  const d = phoneDock({ idx: 0, count: 2, apps: [1], phoneBar: PB }); d.render();
  assert.equal(d.els.orbApp.innerHTML, '');
});

test('a chat hosted over the app in front: the take goes to that chat, so the orb keeps the mic (wizard-ux issue 2580)', () => {
  const PB = bar(), d = phoneDock({ idx: 1, count: 2, apps: [1], phoneBar: PB, winApp: w => APP[w.appId], section: 'apps' });
  d.ctx.appVars.W.w1 = { app: 'frame', appId: 'notes' }; d.ctx.CHATS.isHosted = () => true; d.render();
  assert.equal(d.els.orbApp.innerHTML, '');
});

// wizard-ux issue 3024: Robert's approved Messages art (a short lower-left tail on the rear bubble, a wider gap) is the
// one vector the bar tile, the orb and the desktop's Apps column mask all draw.
test('Messages: the approved short-tail, wider-gap vector reaches the bar, the orb and the desktop mask', () => {
  const APPROVED = 'M3.12 13.27C3.18 14.17 2.36 15.69 1.94 17.13Q1.75 17.71 2.35 17.50C3.64 17.08 4.70 16.64 6.04 15.86ZM15.7648851 6.4979629A7.448 7.448 0 1 0 5.9419794 16.3198447A8.463 8.463 0 0 1 15.7648851 6.4979629ZM17.497 21.541A7.448 7.448 0 1 1 20.985 18.053L22.471 22.436A0.465 0.465 0 0 1 21.881 23.026Z';
  const PB = bar();
  assert.deepEqual(paths(PB.tiles({ CHATS_APP, slotApp: APP.messenger }).slot.icon), [APPROVED], 'the bar tile');
  assert.deepEqual(paths(orb(PB, 'messenger')), [APPROVED], 'the resting orb');
  assert.deepEqual(paths(PB.orbShape('slot')), [APPROVED], 'orbShape');
  const mask = decodeURIComponent(/^url\("data:image\/svg\+xml,(.*)"\)$/.exec(PB.navMask('slot'))[1]);
  assert.match(mask, /viewBox="0 0 24 24"/);
  assert.deepEqual(paths(mask), [APPROVED], 'the desktop Apps column mask');
});
