// wizard-ux issue 2271 (on for everyone; the switch wizard/apps-menu-list is gone): the phone apps menu's contents in
// Robert's round 28 layout. The real web/app-appspanel.js runs in node:vm (tests/fixtures/apps-panel.mjs): Pinned (pin
// mark), a pin beside each Recent X, and the long press puts Add to home screen first then Pin / Unpin. The fixed
// bottom row (View all apps, App Store) and All apps' Installed-only list are issue 2631, also on for everyone
// (tests/apps-menu-store.test.mjs); the general Available/Get list that view used to show is gone (tests/
// phone-bar-messenger-slot.test.mjs keeps the Get Messenger offer's own coverage). tests/qa-apps-menu-list.cjs is the
// browser proof (390 px, two skins, the header without its buttons, the three-quarter width).
import test from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';

import { harness } from './fixtures/apps-panel.mjs';

const body = h => h.panel.querySelector('[data-apbody]').innerHTML;
// A heading's own words: the text after its last tag (a Back button or the pin mark come first).
const heads = h => [...body(h).matchAll(/class="ap-ht">(.*?)<\/span>(?=<|$)/gs)].map(m => m[1].split('>').pop().trim());
const nap = () => new Promise(r => setTimeout(r, 0));

function withMenu(h) {
  const menus = [];
  let t = 0; h.ctx.Date = { now: () => (t += 1000) };
  h.ctx.window.WosContextMenu = { open: o => menus.push(o) };
  h.ctx.window.WizHomeScreenApps = { canOffer: a => !!a && a.kind === 'wizard' && !!a.url, offer: () => true };
  const press = id => {
    const btn = { dataset: { apopen: id }, getBoundingClientRect: () => ({ left: 10, top: 100, right: 300, bottom: 144 }) };
    h.panel.listeners.contextmenu.forEach(f => f({ target: { closest: () => btn }, preventDefault() {} }));
    return menus.at(-1);
  };
  return { press, labels: m => Array.from(m.items, i => i.label), pick: (m, label) => m.items.find(i => i.label === label).action() };
}

test('no switch: the catalog no longer lists wizard/apps-menu-list and the menu is Pinned and Recent for everyone', () => {
  const cat = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(!cat.tweaks.includes('wizard/apps-menu-list'));
  const h = harness({ favs: ['calendar'] });
  h.api.appsPanelOpen();
  assert.deepEqual(h.rows(), ['h:Pinned', 'calendar', 'h:Recent', 'x:notes', 'x:music', 'x:podcasts', 'x:maps']);
  const top = h.panel.innerHTML;
  assert.ok(!/data-apget[^-]|aria-label="All apps"/.test(top), 'the header is the search field alone (no + or four-squares button)');
});

test('Pinned with a pin mark, a pin beside each Recent X; View all apps is the fixed bottom row (issue 2631), not under Pinned', () => {
  const h = harness({ favs: ['calendar'] });
  h.api.appsPanelOpen();
  const html = body(h);
  assert.deepEqual(heads(h), ['Pinned', 'Recent']);
  assert.match(html, /class="ap-pinmark"><svg/, 'the pin icon on Pinned');
  assert.match(html, /data-apedit aria-label="Edit pinned apps"/, 'Edit stays');
  assert.ok(!/ap-viewall/.test(html), 'View all apps is not under Pinned any more');
  assert.match(h.panel.querySelector('[data-apfoot]').innerHTML, /data-apall>View all apps/, 'it is the fixed bottom row instead');
  const pins = [...html.matchAll(/data-appin="([^"]+)"/g)].map(m => m[1]), xs = [...html.matchAll(/data-apx="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(pins, ['notes', 'music', 'podcasts', 'maps']); assert.deepEqual(pins, xs, 'one pin beside each X');
  // Pin: one tap moves it to Pinned (one box operation); X still only takes it off Recent.
  h.click({ appin: 'music' });
  assert.deepEqual(h.A.favorites(), ['calendar', 'music']); assert.ok(!h.A.recent().includes('music'));
  assert.deepEqual(h.puts.at(-1), { op: 'add', key: 'appFavorites', item: 'music' });
  h.click({ apx: 'notes' });
  assert.ok(!h.A.recent().includes('notes') && !h.A.favorites().includes('notes'));
  // No pinned apps yet: the empty line speaks of pins; the bottom row is still there.
  const e = harness({}); e.api.appsPanelOpen();
  assert.match(body(e), /Pin apps to keep them here/); assert.match(e.panel.querySelector('[data-apfoot]').innerHTML, /data-apall>View all apps/);
  // Editing hides the bottom row; Add (All apps with pins) uses pins.
  h.click({ apedit: '' }); assert.equal(h.panel.querySelector('[data-apfoot]').hidden, true, 'the bottom row hides while editing');
  h.click({ apadd: '' }); assert.match(body(h), /Pin apps/); assert.match(body(h), /aria-label="Unpin Calendar"/);
});

test('a long press offers Add to home screen first, then Pin or Unpin', () => {
  const h = harness({ favs: ['calendar'], extra: [{ id: 'agent:phil', name: 'Phil', kind: 'chats', agent: 'phil' }] });
  h.api.appsPanelOpen();
  const m = withMenu(h);
  assert.deepEqual(m.labels(m.press('calendar')), ['Add to home screen', 'Unpin']);
  assert.deepEqual(m.labels(m.press('notes')), ['Add to home screen', 'Pin']);
  m.pick(m.press('notes'), 'Pin'); assert.deepEqual(h.A.favorites(), ['calendar', 'notes']);
  assert.deepEqual(m.labels(m.press('agent:phil')), ['Pin'], 'nothing to add to the home screen: Pin alone');
});
