// Reply shortcuts in the text selection menu (wizard-ux issue 2186, on for everyone; its switch was removed).
// The owner's list is kept on the box (ui-preferences replyShortcuts) and every edit in Settings › Text selection menu is
// one item operation after a seed (the defaults are stored only when the box holds no list yet), so a phone that never
// pulled and a computer editing at the same moment never erase each other's edits (AGENTS.md "Synced across devices").
// Here the real core/sel-menu.js Settings code runs on two devices, each with the real live.js preferences code and its
// own localStorage, against one fake box, with and without the Agent Service's PATCH. The browser proof (two rows, the
// 360 px fit, quoting with Undo, nothing sent, Save, a second device, main and routed threads) is
// tests/qa-reply-shortcuts.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { stale, simultaneous, sharedBox, liveDevice, tick } from './two-devices.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/reply-shortcuts', CHIPS = 'wos.selmenu.chips.v1';

test('no switch left: a saved on/off for it is cleared from the device and it is never offered or loaded', async () => {
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest'],
    ['wos.skin-tweaks.v1', JSON.stringify({ version: 1, off: {}, preset: 'none', mix: { [ID]: true, 'miguel/send-and-go': true }, defaultsMigrated: true, machinesHomeMoved: true, miguelLayoutMoved: true })]]);
  let active = [];
  const window = { WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active; }, loadTweaks: async ids => { active = ids; } },
    addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(read('web/core/experience.js'), { window, setTimeout, document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} }, Event, URL, AbortSignal, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read('web/' + url.pathname.split('/wizard-os-home/')[1])) }) });
  await window.WosExperience.refresh();
  const now = JSON.parse(storage.get('wos.skin-tweaks.v1'));
  assert.equal(Object.hasOwn(now.mix, ID), false); assert.equal(now.mix['miguel/send-and-go'], true, 'other choices kept');
  assert.ok(!active.includes(ID));
  assert.ok(!window.WosExperience.state.tweaks.some(t => t.id === ID), 'not offered as a switch');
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
function menuOn(dev, { tweaks = '' } = {}) {
  const listeners = {};
  const document = { readyState: 'complete', documentElement: { dataset: { tweaks } }, addEventListener: (t, f) => { listeners[t] = f; }, querySelector: () => null, getElementById: () => null };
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

test('the Save choice is a box preference; Settings and the menu offer shortcuts and Save for everyone', async () => {
  const box = sharedBox({}), dev = liveDevice(box); await tick();
  const S = menuOn(dev);
  S.act(el({ 'data-savepick': 'notes' })); await dev.prefOps([]); await tick();
  assert.equal(box.state.saveTo, 'notes');
  const h = S.html();
  assert.ok(h.includes('data-selchips') && h.includes('data-selsave') && h.includes('data-smset="save"'), 'shortcuts, Save-to and the Save row in Settings');
  assert.deepEqual(J(S.enabled()), ['copy', 'share', 'save', 'quote', 'lookup', 'search', 'all'], 'Save is a tool right after Share');
  // A device that still carries the old switch in data-tweaks behaves the same.
  assert.deepEqual(J(menuOn(dev, { tweaks: ID }).enabled()), J(S.enabled()));
  // A list saved on a device that never offered Save (switch off then) gets Save on, its own choices kept.
  dev.ctx.localStorage.setItem('wos.selmenu', JSON.stringify(['copy', 'quote']));
  dev.ctx.localStorage.setItem('wos.selmenu.known', JSON.stringify(['copy', 'share', 'quote', 'lookup', 'search', 'all']));
  assert.deepEqual(J(menuOn(dev).enabled()), ['copy', 'save', 'quote']);
});

test('Save on a cold start: an empty app list is not cached, and the apps arriving asks them at once', async () => {
  const store = new Map(), listeners = {}, asked = [];
  let apps = [];
  const window = { addEventListener: (t, f) => { (listeners[t] ||= []).push(f); }, getSelection: () => null,
    WizCore: { apps: () => ({ APPS: apps }) },
    fetch: async url => { asked.push(url); return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ schema: 'wizard.saved-text/1', name: 'Notes' }) }; } };
  window.window = window;
  const ctx = { window, document: { readyState: 'complete', documentElement: { dataset: {} }, addEventListener() {}, querySelector: () => null, getElementById: () => null },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    location: { origin: 'https://box.test', pathname: '/wizard-os-home/', href: 'https://box.test/wizard-os-home/' },
    CSS: { escape: s => s }, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame() {}, AbortController, console, Promise, JSON, Date, Math, Map, Set, URL };
  vm.createContext(ctx); vm.runInContext(read('web/core/sel-menu.js'), ctx);
  const M = window.WosSelMenu;
  assert.deepEqual(J(await M.findSavers()), []);
  assert.equal(store.has('wos.selmenu.savers.v1'), false, 'nothing cached while the app list is still empty');
  // Real app addresses start with /wizard- (Notes is /wizard-notes/); the box's own /wizard/ routes are never asked.
  apps = [{ id: 'wizard-notes', name: 'Notes', source: 'apps.json', url: '/wizard-notes/' }, { id: 'own-view', name: 'Own', source: 'apps.json', url: '/wizard/views/own-view/' }];
  for (const f of listeners['wizard:apps'] || []) f();
  await tick(); await tick();
  assert.deepEqual(asked, ['/wizard-notes/api/saved-text']);
  assert.deepEqual(J(M.saveTarget()), { id: 'wizard-notes', name: 'Notes', base: '/wizard-notes/' });
  // A stale cached registry (only Notes) was scanned first; the fresh one adds MindFeed: it is asked at once, not in 6 hours.
  apps = [...apps, { id: 'mindfeed', name: 'MindFeed', source: 'apps.json', url: '/mindfeed/' }];
  for (const f of listeners['wizard:apps'] || []) f();
  await tick(); await tick();
  assert.deepEqual(asked, ['/wizard-notes/api/saved-text', '/wizard-notes/api/saved-text', '/mindfeed/api/saved-text']);
  assert.deepEqual(J(await M.findSavers()).map(x => x.id), ['wizard-notes', 'mindfeed']);
  assert.equal(asked.length, 3, 'nothing new installed: the cached answer stands');
});
