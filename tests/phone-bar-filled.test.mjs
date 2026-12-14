// Filled phone bar (wizard-ux issue 2484, on for everyone since 6 Dec 2026, approved shapes since issue 2901, 14 Dec
// 2026): core/phone-bar.js, the one bar both shells draw, always gives its four tiles flat filled shapes and the
// names Home, AI chats, Messages, Apps. Runs the real file in node:vm against a fake page. The browser run, with the
// bar's height, sizes, colours and the orb's mic, is tests/qa-phone-bar-filled.cjs. The approved shapes themselves
// (the robot AI Chats bubble, the double Messages bubble, the hat) are tests/phone-nav-approved.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function core({ pin = '', tweaks = '' } = {}) {
  const local = new Map(pin ? [['wos.phone.slot.v1', pin]] : []);
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: tweaks ? { tweaks } : {} } }, localStorage: { getItem: k => local.has(k) ? local.get(k) : null, setItem: (k, v) => local.set(k, String(v)) }, JSON, Object, String };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return ctx.window.WizCore.phoneBar;
}
const app = (id, name) => ({ id, name, url: `/${id}/`, kind: 'wizard' });
const CHATS_APP = { id: 'wizard', name: 'Chats' };
const names = m => [...(m.left + m.right).matchAll(/<span class="sec-nm">([^<]+)</g)].map(x => x[1]);
const shapes = m => [...(m.left + m.right).matchAll(/data-pbf="(\w+)"/g)].map(x => x[1]);

test('filled shapes and the names Home, AI chats, Messages, Apps; the count stays on the chats tile', () => {
  const PB = core();
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), badge: id => ({ wizard: '12', messenger: '2' })[id] || '' }), { here: 'chats' });
  assert.deepEqual(names(m), ['Home', 'AI Chats', 'Messages', 'Apps']);
  assert.deepEqual(shapes(m), ['home', 'chats', 'slot', 'apps']);
  // flat, no outline: every shape takes its tile's own colour, none is stroked or shaded; no app sigil or per-app colour
  for (const n of ['home', 'chats', 'slot', 'apps']) assert.match(m.left + m.right, new RegExp(`data-pbf="${n}" data-pbf-nav=""><svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none">`));
  assert.doesNotMatch(m.left + m.right, /sgi|--c:|sec-empty|sec-grid/);
  assert.match(m.left, /aria-label="AI Chats, 12 waiting"[^>]*aria-current="page"/);
  assert.match(m.left, /<b class="sec-bg">12<\/b>/);
  assert.match(m.right, /aria-label="Messages, 2 waiting"/);
  // no Messenger installed: still Messages (its menu offers to get it)
  assert.deepEqual(names(PB.html(PB.tiles({ CHATS_APP }), {})), ['Home', 'AI Chats', 'Messages', 'Apps']);
});

// owner-correction: humanitylabs-org/wizard-ux#2586 · 2026-12-08 · "Rename it to \"AI chats\" in the main navigation"
test('AI chats in the bar (wizard-ux issue 2586, on for everyone since 8 Dec 2026): the chats tile reads AI chats, badge unchanged', () => {
  const tiles = PB => PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), badge: id => ({ wizard: '12', messenger: '2' })[id] || '' }), { here: 'chats' });
  const on = tiles(core({ tweaks: 'wizard/image-zoom' }));
  assert.deepEqual(names(on), ['Home', 'AI Chats', 'Messages', 'Apps']);
  assert.match(on.left, /aria-label="AI Chats, 12 waiting"[^>]*aria-current="page"/);
  assert.match(on.left, /<b class="sec-bg">12<\/b>/);
  assert.deepEqual(shapes(on), ['home', 'chats', 'slot', 'apps']);
  // no tweaks at all: still AI chats, same badge (there is no off path any more)
  const bare = tiles(core());
  assert.deepEqual(names(bare), ['Home', 'AI Chats', 'Messages', 'Apps']);
  assert.match(bare.left, /aria-label="AI Chats, 12 waiting"/);
  assert.equal(on.left, bare.left);
  assert.equal(on.right, bare.right);
  // with AI and Humans on as well, that switch's own AI / AI chats words show as before
  const PB = core();
  assert.match(PB.html(PB.tiles({ CHATS_APP, named: true }), {}).left, /sec-short">AI<.*sec-long">AI Chats</);
});

// owner-correction: humanitylabs-org/wizard-ux#2605 · 2026-12-08 · "Capitalize C in Chats"
test('AI Chats with a capital C (wizard-ux issue 2605): the tile, its spoken name and the wide AI / Humans words', () => {
  const PB = core();
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), badge: id => (id === 'wizard' ? '3' : '') }), {});
  assert.equal(names(m)[1], 'AI Chats');
  assert.match(m.left, /aria-label="AI Chats, 3 waiting"/);
  const wide = PB.html(PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), named: true }), {});
  assert.deepEqual([...(wide.left + wide.right).matchAll(/sec-long">([^<]+)</g)].map(x => x[1]), ['AI Chats', 'Human Chats']);
  assert.doesNotMatch(m.left + m.right + wide.left + wide.right, /AI chats|Human chats/);
});

test('an app pinned into the third slot, or open in Apps, keeps its own icon and name', () => {
  const PB = core({ pin: 'notes' });
  const m = PB.html(PB.tiles({ CHATS_APP, slotApp: app('notes', 'Notes'), isPinned: true, appsApp: app('wizard-calendar', 'Calendar'), badge: () => '3' }), {});
  assert.deepEqual(names(m), ['Home', 'AI Chats', 'Notes', 'Calendar']);
  assert.deepEqual(shapes(m), ['home', 'chats']);
  assert.doesNotMatch(m.right, /waiting/, 'a pinned app carries no Messages count');
});

test('no page at all, as in a worker: still filled', () => {
  const ctx = { window: { WizCore: {} }, JSON, Object, String }; ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  const W = ctx.window.WizCore.phoneBar;
  assert.deepEqual(names(W.html(W.tiles({ CHATS_APP }), {})), ['Home', 'AI Chats', 'Messages', 'Apps']);
});

test('a link page or preview in Apps (no installed app: no id) leaves the tile Apps, never the page title (wizard-ux issue 2723)', () => {
  const PB = core();
  const page = { name: 'WizardOS · Importer: bring your AI · mockup', icon: '◇', url: '/morning-previews/bring-exports-later/' };
  const t = PB.tiles({ CHATS_APP, slotApp: app('messenger', 'Messenger'), appsApp: page });
  assert.equal(t.apps.label, 'Apps'); assert.equal(t.apps.full, 'Apps');
  const m = PB.html(t, { here: 'apps' });
  assert.deepEqual(names(m), ['Home', 'AI Chats', 'Messages', 'Apps']);
  assert.deepEqual(shapes(m), ['home', 'chats', 'slot', 'apps']);
  assert.doesNotMatch(m.left + m.right, /Importer/);
  // a real app in Apps still names the tile
  assert.equal(PB.tiles({ CHATS_APP, appsApp: app('notes', 'Notes') }).apps.label, 'Notes');
});
