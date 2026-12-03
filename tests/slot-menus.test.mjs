// wizard-ux issue 2232 (on for everyone; the switch wizard/slot-menus is gone): the Apps menu (web/app-appspanel.js) is
// the one app menu of both right-hand slots of the phone bar. Run in node:vm with the panel's own fixture
// (tests/fixtures/apps-panel.mjs). The menu knows which slot opened it, a pick in the Messenger slot's menu pins that app
// to the slot (never opens it in Apps), the app each slot holds is marked, and a long press opens this menu (letting go
// on a row picks it, on nothing closes it); the nine bubbles are gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { harness } from './fixtures/apps-panel.mjs';

const nap = ms => new Promise(r => setTimeout(r, ms));
function on(h) {
  const pins = [], P = h.ctx.window.WizCore.phoneSections, menus = [];
  h.ctx.window.WizCore.phoneSections = { ...P, pin: id => pins.push(id), menu: (n, open) => menus.push(`${n}:${open}`) };
  return { pins, menus };
}
// A finger on a tile: down, then (after the hold) lifted over `over` (a panel control, or nothing).
function finger(h, over) {
  const panel = h.panel;
  panel.contains = el => !!el && el.inPanel;
  h.ctx.document.elementFromPoint = () => over ? { inPanel: true, closest: () => over } : null;
  const tile = { closest: () => tile, dataset: { sec: 'apps' }, getBoundingClientRect: () => ({ left: 300, right: 380, top: 780, bottom: 830, width: 80, height: 50 }) };
  return { tile, ev: type => ({ type, clientX: 10, clientY: 10, target: tile }) };
}
const row = (h, id) => {
  const b = { tagName: 'BUTTON', dataset: { apopen: id }, classList: { add() {}, remove() {}, contains: () => false }, closest: () => b,
    click: () => h.panel.listeners.click.forEach(f => f({ target: b })) };
  return b;
};

test('the Messenger slot\'s menu pins the app it picks to that slot; the Apps slot is left alone', () => {
  const h = harness(), { pins, menus } = on(h);
  assert.equal(h.A.openFor('slot', 'tap'), true);
  assert.equal(h.A.target(), 'slot'); assert.ok(h.A.isOpen());
  assert.deepEqual(menus, ['slot:true'], 'the Messenger slot is lit while its menu is up');
  assert.equal(h.A.view().cur, 'messenger', 'the app the slot holds is the one marked');
  h.click({ apopen: 'calendar' });
  assert.deepEqual(pins, ['calendar']);
  assert.ok(!h.opened.includes('tap:calendar'), 'never opened in Apps');
  assert.ok(!h.A.isOpen()); assert.deepEqual(menus, ['slot:true', 'slot:false']);
});

test('the Apps slot\'s menu opens the app in Apps, as before; its own app is marked', () => {
  const h = harness(), { pins } = on(h);
  h.A.openFor('apps', 'tap');
  assert.equal(h.A.target(), 'apps');
  assert.match(h.panel.querySelector('[data-apbody]').innerHTML, /class="ap-row ap-cur" data-aprow="notes"/);
  h.click({ apopen: 'music' });
  assert.deepEqual(h.opened, ['tap:music']); assert.deepEqual(pins, []);
});

test('a long press opens the same menu; letting go on a row picks it, on nothing closes it; no nine bubbles', async () => {
  const h = harness(), { pins } = on(h);
  const api = h.api;
  let f = finger(h, row(h, 'calendar'));
  api.appsPanelHold(f.ev('pointerdown'), 'slot'); await nap(400);
  assert.ok(h.A.isOpen() && h.A.target() === 'slot' && h.A.view().hold, 'held open for the Messenger slot');
  assert.equal(h.ctx.window.WizCore.appsPanel.view().hold, true);
  assert.equal(api.appsPanelHoldMove(f.ev('pointermove')), true, 'the menu owns the finger');
  assert.equal(api.appsPanelHoldEnd(f.ev('pointerup')), true);
  assert.deepEqual(pins, ['calendar'], 'let go on Calendar: in the slot'); assert.ok(!h.A.isOpen());
  f = finger(h, null);
  api.appsPanelHold(f.ev('pointerdown'), 'apps'); await nap(400);
  assert.ok(h.A.isOpen() && h.A.target() === 'apps');
  assert.equal(api.appsPanelHoldEnd(f.ev('pointerup')), true);
  assert.ok(!h.A.isOpen(), 'let go on nothing: closed'); assert.deepEqual(h.opened, [], 'nothing opened');
});

test('a tap that lifts before the hold leaves the finger to the tile (the menu stays as it was)', async () => {
  const h = harness(); on(h);
  const f = finger(h, null);
  h.api.appsPanelHold(f.ev('pointerdown'), 'apps'); await nap(50);
  assert.equal(h.api.appsPanelHoldEnd(f.ev('pointerup')), false);
  await nap(400); assert.ok(!h.A.isOpen(), 'no menu from a tap\'s timer');
});

test('no switch: the catalog no longer lists wizard/slot-menus; a hold on the Apps tile opens the menu, never the nine bubbles', async () => {
  const cat = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(!cat.tweaks.includes('wizard/slot-menus'));
  assert.ok(Object.entries(cat.bundles || {}).every(([k, m]) => k !== 'wizard/slot-menus' && !m.includes('wizard/slot-menus')));
  const h = harness(), f = finger(h, null);
  h.A.openFor('slot', 'tap');
  assert.equal(h.A.target(), 'slot', 'with no bar of its own: still the Messenger slot\'s menu'); h.A.close();
  h.api.appsPanelHold(f.ev('pointerdown')); await nap(400);
  assert.ok(h.A.isOpen() && h.A.target() === 'apps', 'held: the Apps menu');
  assert.equal(h.A.nine, undefined, 'no nine bubbles');
  assert.equal(h.api.appsPanelHoldEnd(f.ev('pointerup')), true); assert.ok(!h.A.isOpen());
});

test('the Messenger slot\'s menu lists only apps the slot can hold (no Chats, no agent chats); Apps lists them as before', () => {
  const agent = { id: 'agent:claude', name: 'Claude', kind: 'chats', agent: 'claude' };
  const h = harness({ extra: [agent], recent: ['wizard', 'agent:claude', 'notes', 'music'] }), { pins } = on(h);
  h.A.openFor('apps', 'tap'); h.click({ apall: true });
  const apps = h.rows();
  h.A.close(); h.A.openFor('slot', 'tap');
  assert.ok(!h.rows().some(r => /wizard|agent:/.test(r)), 'Recent: no Chats or agent rows ' + JSON.stringify(h.rows()));
  h.click({ apall: true });
  const slot = h.rows();
  assert.ok(apps.includes('agent:claude') && !slot.includes('agent:claude'), JSON.stringify({ apps, slot }));
  assert.ok(slot.includes('notes') && slot.includes('messenger'));
  h.click({ apopen: 'agent:claude' }); assert.deepEqual(pins, [], 'never pinned');
});

test('issue 2304: only the apps menu is three quarters wide; the AI chats menu keeps the panel width', () => {
  const css = readFileSync(new URL('../web/core/phone-sections.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const wide = [...css.matchAll(/([^{}]+)\{[^}]*\bwidth:\s*75%/g)].map(m => m[1].trim());
  assert.ok(wide.length > 0, 'the apps menu is still 75% wide');
  for (const sel of wide) assert.match(sel, /\.ap-panel:not\(\.cs-ap\)|#appsPanel/, `75% never reaches the AI chats menu: ${sel}`);
  assert.doesNotMatch(css, /#chatsSwitch[^{]*\{[^}]*\bwidth:\s*75%/, 'no 75% on #chatsSwitch');
});
