// Archive is the last Chats section on desktop and phone (James, 6 Nov 2026). Miguel's "Archive on top" switch
// (miguel/archive-top) that put it first was dropped and removed (wizard-ux issue 2072): nothing moves Archive up now,
// and a saved choice for it is cleared. The JS renders the real list; qa-archive-top.cjs renders it in a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { listFixture, sectionKeys } from './fixtures/chats-list-render.mjs';
import { withWebParts } from './fixtures/web-parts.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { styles } from './fixtures/w5-css.mjs';
import { experienceRuntime, skinsRuntime } from './fixtures/skin-palettes-harness.mjs';

const root = new URL('../', import.meta.url);
const read = f => withWebParts(readFileSync(new URL(f, root), 'utf8'));

test('stock Chats: Archive is the last section in By status and By day', () => {
  // The real list renderer (tests/fixtures/chats-list-render.mjs) with a row in every section.
  for (const status of [false, true]) {
    const keys = sectionKeys(listFixture({ status }).render(''));
    assert.ok(keys.length >= 5, keys.join());
    assert.equal(keys.at(-1), 'archive', `${status ? 'By status' : 'By day'} ends with Archive`);
  }
});

// The real list (By status or By day) in a mini DOM under the Chats list, styled by the real CSS: each section's order.
function sectionOrders({ status = true, sheets = [], skin = '', tweaks = '' } = {}) {
  const doc = createDocument();
  if (skin) doc.documentElement.setAttribute('data-skin', skin);
  if (tweaks) doc.documentElement.setAttribute('data-tweaks', tweaks);
  doc.body.innerHTML = `<div class="ch-list${status ? ' by-status' : ''}"><div class="ch-scroll">${listFixture({ status }).render('')}</div></div>`;
  const css = [read('web/core/chats.css'), ...sheets.map(read)];
  const secs = doc.querySelectorAll('section[data-sec]');
  assert.ok(secs.length >= 5, 'the list drew its sections');
  return { orders: Object.fromEntries(secs.map(s => [s.dataset.sec, +(styles(s, css).order || 0)])), scroll: styles(doc.querySelector('.ch-scroll'), css) };
}
const lastIsArchive = orders => Object.entries(orders).every(([k, v]) => k === 'archive' || orders.archive > v);

test('stock Chats CSS: By status orders Archive last, and no skin moves it up', () => {
  const { orders } = sectionOrders();
  assert.ok(orders.archive > 0, 'after every unordered section (order 0) too');
  assert.ok(lastIsArchive(orders), JSON.stringify(orders));
  // no skin moves Archive up on its own (each skin's CSS on, as worn)
  const { S } = skinsRuntime(), skins = S.families.flatMap(f => [...f.palettes]).filter(d => existsSync(new URL(`web/skins/${d}/skin.css`, root)));
  assert.ok(skins.length >= 2, 'skins found');
  for (const d of skins) assert.ok(lastIsArchive(sectionOrders({ sheets: [`web/skins/${d}/skin.css`], skin: d }).orders), `${d} leaves Archive's position alone`);
});

test('Archive on top is gone: no switch, no package, no help entry, and its old id moves nothing', async () => {
  const ID = 'miguel/archive-top', cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!cat.tweaks.includes(ID) && !(cat.defaults || []).includes(ID), 'not in the catalog');
  assert.equal(existsSync(new URL('web/tweaks/miguel/archive-top', root)), false, 'no package');
  const miguel = JSON.parse(read('web/tweaks/miguel/profile.json'));
  assert.ok(!miguel.tweaks.includes(ID) && !miguel.off.includes(ID), "not in Miguel's profile");
  const help = JSON.parse(read('skill/help.json'));
  assert.ok(!Object.values(help).some(g => g && typeof g === 'object' && Object.hasOwn(g, ID)), 'no help entry');
  const { E } = experienceRuntime(); await E.refresh();
  assert.equal(E.state.tweaks.find(t => t.id === ID), undefined, 'not offered under Try new features');
  // an <html data-tweaks> still naming the old id (a stale page) leaves Archive last in By status and By day
  for (const status of [true, false]) {
    const old = sectionOrders({ status, tweaks: 'wizard/unified-inbox miguel/archive-top' });
    assert.ok(status ? lastIsArchive(old.orders) : old.orders.archive === 0, `${status ? 'By status' : 'By day'}: Archive not moved up`);
  }
});

test('a saved Archive on top choice is cleared from the device, other switches kept', () => {
  const store = new Map([['wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix: { 'miguel/archive-top': true, 'miguel/send-and-go': true } })]]);
  const w = { WosSkinHost: { personalState: { ready: false }, tweakState: [], loadTweaks: async () => {} }, WosSkin: { current: 'nebula', familyOf: () => 'wizard' }, addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(read('web/core/experience.js'), { window: w, Event, URL, AbortSignal, setTimeout() {},
    document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, fetch: async () => ({ ok: false }) });
  assert.deepEqual(JSON.parse(store.get('wos.skin-tweaks.v1')).mix, { 'miguel/send-and-go': true });
});

test('AI apps layout: Archive is always the last section', async () => {
  const { SECTIONS } = await import(new URL('web/layouts/ai-apps/parts.js', root).href);
  assert.deepEqual(SECTIONS.map(x => x[0]), ['working', 'snoozed', 'ready', 'archive']);
  // the phone drawer draws SECTIONS (ai-apps-view.test.mjs runs it, with the old id on <html> too); the desktop
  // sidebar's sections are the pane's shared Chats list since wizard-ux issue 1966 (below)
  assert.deepEqual(await deskSections('wizard/unified-inbox'), [], 'desktop: no sections of the sidebar\'s own');
});

// The real desktop AI apps view (tests/fixtures/ai-apps-world.mjs) with `tweaks` on <html>: its sidebar's section keys.
async function deskSections(tweaks) {
  const { deskWorld, layout } = await import('./fixtures/ai-apps-world.mjs');
  const { w } = deskWorld(); w.html.setAttribute('data-shell', 'desktop'); w.html.setAttribute('data-layout', 'ai-apps'); w.html.dataset.tweaks = tweaks;
  (await layout()).default(w.api);
  return w.qa('.aad-sec').map(h => h.dataset.sec);
}

// The desktop sidebar's Working, Inbox, Snoozed and Archived are the pane's shared Chats list since wizard-ux issue 1966
// (one design with the phone): Archive last there exactly as on the phone's Chats list; the sidebar draws no sections
// of its own, also with the removed archive-top id left on <html>.
test('AI apps desktop sidebar: no sections of its own (the shared list orders them, issue 1966)', async () => {
  assert.deepEqual(await deskSections('wizard/unified-inbox'), []);
  assert.deepEqual(await deskSections('wizard/unified-inbox miguel/archive-top'), []);
});
