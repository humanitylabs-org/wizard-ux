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
const DEFAULTS = ['Expand', 'Clarify', 'Explain', 'Simplify', 'Example'];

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
    assert.deepEqual(labels(box.state.replyShortcuts), ['Expand', 'Clarify', 'Explain', 'Example', 'Why']);
  });
  test(`${name}, ${svc}: one device renames Expand, the other moves Example up; both kept`, async () => {
    const box = await run({ ...opt, initial: {}, first: a => renameChip(a, 'expand', 'More', 'Say more.'), second: b => moveUp(b, 'example') });
    assert.deepEqual(labels(box.state.replyShortcuts), ['More', 'Clarify', 'Explain', 'Example', 'Simplify']);
    assert.equal(box.state.replyShortcuts[0].text, 'Say more.');
  });
}

test('edit on one device, reload on another: the same list; Reset to defaults from there reaches the box', async () => {
  const box = sharedBox({});
  const phone = liveDevice(box); await tick();
  await addChip(phone, 'Why', 'Why does this matter here?'); await removeChip(phone, 'example');
  const laptop = liveDevice(box); await laptop.pullPrefs(); await tick();
  assert.deepEqual(J(labels(menuOn(laptop).chips())), ['Expand', 'Clarify', 'Explain', 'Simplify', 'Why']);
  menuOn(laptop).act(el({ 'data-chipreset': '' })); await settle(laptop);
  assert.deepEqual(labels(box.state.replyShortcuts), DEFAULTS);
  await phone.pullPrefs(); await tick();
  assert.deepEqual(J(labels(menuOn(phone).chips())), DEFAULTS, 'the phone shows the reset list after its next pull');
});

// owner-correction: humanitylabs-org/wizard-ux#2545 · 2026-12-07 · "just have them be short phrases that basically say the word the user selected"
test('a list never edited is not stored; the shell shows the defaults with their exact lines', async () => {
  const box = sharedBox({}), dev = liveDevice(box); await tick();
  const S = menuOn(dev);
  assert.deepEqual(J(S.chips().map(c => [c.label, c.text])), [
    ['Expand', 'Expand on this.'],
    ['Clarify', 'Please clarify.'],
    ['Explain', 'Explain this.'],
    ['Simplify', 'Say this more simply.'],
    ['Example', 'Give me an example.'],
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

// wizard-ux#2327 then #2545: Counter, then Evidence and Source left the defaults, and Clarify, Example and the new Explain
// say their own word. A box still holding an untouched old list (the six or the seven with Counter) gets the new five on
// the next pull (item operations, so another device's edit is kept); an edited list stays exactly as the owner left it.
const OLD6 = [
  { id: 'expand', label: 'Expand', text: 'Expand on this.' },
  { id: 'clarify', label: 'Clarify', text: 'What do you mean here? Plain words, no internal references.' },
  { id: 'simplify', label: 'Simplify', text: 'Say this more simply.' },
  { id: 'evidence', label: 'Evidence', text: 'How solid is this? Strongest evidence, real numbers, and whether it has serious pedigree.' },
  { id: 'source', label: 'Source', text: 'Whose idea is this: a named thinker’s words, an existing framework, or your synthesis?' },
  { id: 'example', label: 'Example', text: 'Give me a concrete example.' },
];
const OLD7 = [...OLD6, { id: 'counter', label: 'Counter', text: 'What’s the strongest counterpoint?' }];
const NEW5 = [
  { id: 'expand', label: 'Expand', text: 'Expand on this.' },
  { id: 'clarify', label: 'Clarify', text: 'Please clarify.' },
  { id: 'explain', label: 'Explain', text: 'Explain this.' },
  { id: 'simplify', label: 'Simplify', text: 'Say this more simply.' },
  { id: 'example', label: 'Example', text: 'Give me an example.' },
];
const withMenu = dev => { dev.ctx.window.WosSelMenu = menuOn(dev); return dev; };
for (const [svc, opt] of services) {
  for (const [name, old] of [['old six', OLD6], ['old seven', OLD7]]) test(`${svc}: a box whose list is the untouched ${name} gets the new five after a pull; every device shows them`, async () => {
    const box = sharedBox({ replyShortcuts: old }, opt);
    const phone = withMenu(liveDevice(box, { [CHIPS]: JSON.stringify(old) }));
    assert.deepEqual(J(menuOn(phone).chips()), NEW5, 'the cached old list shows the new five at once');
    await phone.pullPrefs(); await tick(); await settle(phone);
    assert.deepEqual(box.state.replyShortcuts, NEW5);
    const laptop = withMenu(liveDevice(box)); await laptop.pullPrefs(); await tick(); await settle(laptop);
    assert.deepEqual(J(menuOn(laptop).chips()), NEW5);
    assert.deepEqual(box.state.replyShortcuts, NEW5, 'nothing more changed');
  });
  test(`${svc}: a shortcut another device added meanwhile is kept by the migration`, async () => {
    const box = sharedBox({ replyShortcuts: OLD6 }, opt);
    const phone = withMenu(liveDevice(box, { [CHIPS]: JSON.stringify(OLD6) }));
    const ops = J(menuOn(phone).retiredChipOps(OLD6));
    box.state.replyShortcuts = [...OLD6, { id: 'c-why', label: 'Why', text: 'Why?' }]; // the other device's edit lands first
    await phone.prefOps(ops); await tick(); await settle(phone);
    assert.deepEqual(labels(box.state.replyShortcuts), [...DEFAULTS, 'Why']);
  });
  for (const [what, list] of [
    ['a shortcut added', [...OLD7, { id: 'c-why', label: 'Why', text: 'Why does this matter here?' }]],
    ['Counter moved up', [OLD7[6], ...OLD7.slice(0, 6)]],
    ['Counter reworded', [...OLD7.slice(0, 6), { ...OLD7[6], text: 'Argue the other side.' }]],
    ['Simplify removed', OLD7.filter(c => c.id !== 'simplify')],
    ['the six with Clarify reworded', OLD6.map(c => c.id === 'clarify' ? { ...c, text: 'Huh?' } : c)],
    ['the six with Source removed', OLD6.filter(c => c.id !== 'source')],
  ]) test(`${svc}: an edited list (${what}) stays as it is`, async () => {
    const box = sharedBox({ replyShortcuts: list }, opt);
    const dev = withMenu(liveDevice(box, { [CHIPS]: JSON.stringify(list) }));
    await dev.pullPrefs(); await tick(); await settle(dev);
    assert.deepEqual(box.state.replyShortcuts, list);
    assert.deepEqual(J(menuOn(dev).chips()), list);
  });
}

test('Reset to defaults gives the new five, and its Settings line names them', async () => {
  const box = sharedBox({ replyShortcuts: [...OLD7, { id: 'c-why', label: 'Why', text: 'Why?' }] }), dev = withMenu(liveDevice(box)); await dev.pullPrefs(); await tick();
  menuOn(dev).act(el({ 'data-chipreset': '' })); await settle(dev);
  assert.deepEqual(box.state.replyShortcuts, NEW5);
  assert.deepEqual(J(menuOn(dev).DEFAULT_CHIPS), NEW5);
});

test('a box without shared preferences: the cached old list becomes the new five, and a later edit never brings the old ones back', async () => {
  const off = { req: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
  const dev = withMenu(liveDevice(off, { [CHIPS]: JSON.stringify(OLD7) })); await tick();
  assert.deepEqual(J(labels(menuOn(dev).chips())), DEFAULTS);
  assert.deepEqual(JSON.parse(dev.store.get(CHIPS)), NEW5, 'the cache itself is the new five');
  await addChip(dev, 'Why', 'Why does this matter here?');
  assert.deepEqual(J(labels(menuOn(dev).chips())), [...DEFAULTS, 'Why']);
});
