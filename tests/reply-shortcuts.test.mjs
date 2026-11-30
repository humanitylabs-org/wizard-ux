// Reply shortcuts in the text selection menu (wizard-ux issue 2186, switch wizard/reply-shortcuts, off by default).
// The owner's list is kept on the box (ui-preferences replyShortcuts) and every edit in Settings › Text selection menu is
// one item operation after a seed (the defaults are stored only when the box holds no list yet), so a phone that never
// pulled and a computer editing at the same moment never erase each other's edits (AGENTS.md "Synced across devices").
// Here the real core/sel-menu.js Settings code runs on two devices, each with the real live.js preferences code and its
// own localStorage, against one fake box, with and without the Agent Service's PATCH. The browser proof (two rows, the
// 360 px fit, quoting with Undo, nothing sent, Save, a second device, main and routed threads, switch off) is
// tests/qa-reply-shortcuts.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { stale, simultaneous, sharedBox, liveDevice, tick } from './two-devices.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/reply-shortcuts', CHIPS = 'wos.selmenu.chips.v1';

// static-rule: the switch's catalog, help and manifest entries (an inventory, not a feature)
test('its own switch: listed, off by default, in no bundle, linked to the issue', () => {
  const m = JSON.parse(read('web/tweaks/wizard/reply-shortcuts/manifest.json')), cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.equal(m.id, ID); assert.equal(m.area, 'chats'); assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2186']);
  assert.ok(cat.tweaks.includes(ID));
  assert.ok(!cat.defaults.includes(ID) && !cat.promotedDefaults.includes(ID), 'off by default');
  for (const [b, members] of Object.entries(cat.bundles || {})) assert.ok(b !== ID && !members.includes(ID), `not part of the ${b} bundle`);
  assert.ok(JSON.stringify(JSON.parse(read('skill/help.json'))).includes(`"${ID}"`), 'the help skill knows where it is');
});

// A fake element: closest(sel) answers for the attributes it carries ([data-x] or [data-x="v"]), like a Settings button.
function el(attrs, { form = null } = {}) {
  const node = { dataset: {}, disabled: false, hasAttribute: n => Object.hasOwn(attrs, n) };
  for (const [k, v] of Object.entries(attrs)) node.dataset[k.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
  node.closest = sel => { const m = /^\[([a-z-]+)\]$/.exec(sel); if (m && Object.hasOwn(attrs, m[1])) return node; if (sel === '[data-chipform]') return form; return null; };
  return node;
}
const formOf = (label, text) => ({ querySelector: s => s === '[data-chiplabel]' ? { value: label, focus() {} } : s === '[data-chiptext]' ? { value: text, focus() {} } : null });

// The real sel-menu.js on one device: its Settings act() writes through that device's live.js (WizLive.prefOps).
function menuOn(dev, { on = true } = {}) {
  const listeners = {};
  const document = { readyState: 'complete', documentElement: { dataset: { tweaks: on ? ID : '' } }, addEventListener: (t, f) => { listeners[t] = f; }, querySelector: () => null, getElementById: () => null };
  const window = { addEventListener() {}, WizLive: { prefOps: dev.prefOps, putPrefs: dev.putPrefs }, getSelection: () => null };
  const ctx = { window, document, localStorage: dev.ctx.localStorage, location: { origin: 'https://box.test', pathname: '/wizard-os-home/', href: 'https://box.test/wizard-os-home/' },
    CSS: { escape: s => s }, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame() {}, console, Promise, JSON, Date, Math, Map, Set, URL };
  window.window = window;
  vm.createContext(ctx);
  vm.runInContext(read('web/core/sel-menu.js'), ctx);
  return window.WosSelMenu;
}
const settle = async dev => { await dev.prefOps([]); await tick(); };
const labels = list => (list || []).map(c => c.label);
const J = v => JSON.parse(JSON.stringify(v)); // arrays made inside the vm are another realm's
const DEFAULTS = ['Expand', 'Clarify', 'Simplify', 'Evidence', 'Source', 'Example', 'Counter'];

async function addChip(dev, label, text) {
  const S = menuOn(dev);
  S.act(el({ 'data-chipadd': '' }));
  const save = el({ 'data-chipsave': '' }, { form: formOf(label, text) });
  S.act(save); await settle(dev);
}
async function removeChip(dev, id) { menuOn(dev).act(el({ 'data-chipdel': id })); await settle(dev); }
async function renameChip(dev, id, label, text) { const S = menuOn(dev); S.act(el({ 'data-chipedit': id })); S.act(el({ 'data-chipsave': '' }, { form: formOf(label, text) })); await settle(dev); }
async function moveUp(dev, id) { menuOn(dev).act(el({ 'data-chipup': id })); await settle(dev); }

const services = [['service with item operations', { patch: true }], ['older service (PUT only)', { patch: false }]];
for (const [svc, opt] of services) for (const [name, run] of [['stale device', stale], ['simultaneous edits', simultaneous]]) {
  test(`${name}, ${svc}: one device adds a shortcut, the other removes Simplify; the box keeps both, the defaults stored once`, async () => {
    const box = await run({ ...opt, initial: {}, first: a => addChip(a, 'Why', 'Why does this matter here?'), second: b => removeChip(b, 'simplify') });
    assert.deepEqual(labels(box.state.replyShortcuts), ['Expand', 'Clarify', 'Evidence', 'Source', 'Example', 'Counter', 'Why']);
  });
  test(`${name}, ${svc}: one device renames Expand, the other moves Counter up; both kept`, async () => {
    const box = await run({ ...opt, initial: {}, first: a => renameChip(a, 'expand', 'More', 'Say more.'), second: b => moveUp(b, 'counter') });
    assert.deepEqual(labels(box.state.replyShortcuts), ['More', 'Clarify', 'Simplify', 'Evidence', 'Source', 'Counter', 'Example']);
    assert.equal(box.state.replyShortcuts[0].text, 'Say more.');
  });
}

test('edit on one device, reload on another: the same list; Reset to defaults from there reaches the box', async () => {
  const box = sharedBox({});
  const phone = liveDevice(box); await tick();
  await addChip(phone, 'Why', 'Why does this matter here?'); await removeChip(phone, 'counter');
  const laptop = liveDevice(box); await laptop.pullPrefs(); await tick();
  assert.deepEqual(J(labels(menuOn(laptop).chips())), ['Expand', 'Clarify', 'Simplify', 'Evidence', 'Source', 'Example', 'Why']);
  menuOn(laptop).act(el({ 'data-chipreset': '' })); await settle(laptop);
  assert.deepEqual(labels(box.state.replyShortcuts), DEFAULTS);
  await phone.pullPrefs(); await tick();
  assert.deepEqual(J(labels(menuOn(phone).chips())), DEFAULTS, 'the phone shows the reset list after its next pull');
});

test('a list never edited is not stored; the shell shows the defaults with their exact lines', async () => {
  const box = sharedBox({}), dev = liveDevice(box); await tick();
  const S = menuOn(dev);
  assert.deepEqual(J(S.chips().map(c => [c.label, c.text])), [
    ['Expand', 'Expand on this.'],
    ['Clarify', 'What do you mean here? Plain words, no internal references.'],
    ['Simplify', 'Say this more simply.'],
    ['Evidence', 'How solid is this? Strongest evidence, real numbers, and whether it has serious pedigree.'],
    ['Source', 'Whose idea is this: a named thinker’s words, an existing framework, or your synthesis?'],
    ['Example', 'Give me a concrete example.'],
    ['Counter', 'What’s the strongest counterpoint?'],
  ]);
  assert.equal(box.state.replyShortcuts, undefined);
  // A shortcut with no name or no words is refused and nothing is sent.
  S.act(el({ 'data-chipadd': '' })); S.act(el({ 'data-chipsave': '' }, { form: formOf('  ', 'x') })); await settle(dev);
  assert.equal(box.state.replyShortcuts, undefined);
});

test('the Save choice is a box preference; with the switch off Settings and the menu are as before', async () => {
  const box = sharedBox({}), dev = liveDevice(box); await tick();
  menuOn(dev).act(el({ 'data-savepick': 'notes' })); await dev.prefOps([]); await tick();
  assert.equal(box.state.saveTo, 'notes');
  const off = menuOn(dev, { on: false });
  assert.ok(!off.html().includes('data-selchips') && !off.html().includes('data-smset="save"'), 'no shortcuts, no Save row');
  assert.deepEqual(J(off.enabled()), ['copy', 'share', 'quote', 'lookup', 'search', 'all'], 'the same tools as before');
  assert.equal(off.act(el({ 'data-chipdel': 'expand' })), false, 'shortcut edits do nothing while off');
});
