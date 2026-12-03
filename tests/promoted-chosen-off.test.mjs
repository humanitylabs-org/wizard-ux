// wizard-ux issue 2322: a switch promoted to a default (catalog `promotedDefaults`) stays off on a device whose owner had
// already turned it off and let look sync send that off (so look sync's queue is empty and the off lives only in the
// device's `chosenOff`), when the device starts before look sync answers (offline). Loads the real core/experience.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const catalog = JSON.parse(read('web/tweaks/catalog.json'));
const ID = catalog.promotedDefaults.find(id => catalog.defaults.includes(id));

function box(saved, lookSync) {
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest']]);
  if (saved) storage.set('wos.skin-tweaks.v1', JSON.stringify(saved));
  if (lookSync) storage.set('wos.look-sync.v1', JSON.stringify(lookSync));
  let active = [];
  const window = { WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' }, WosSkinHost: { personalState: { ready: false }, get tweakState() { return active; }, loadTweaks: async ids => { active = ids; } },
    addEventListener() {}, dispatchEvent() {} };
  vm.runInNewContext(read('web/core/experience.js'), { window, setTimeout, document: { baseURI: 'https://wizard.test/wizard-os-home/', addEventListener() {} }, Event, URL, AbortSignal, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read('web/' + url.pathname.split('/wizard-os-home/')[1])) }) });
  return { E: window.WosExperience, saved: () => JSON.parse(storage.get('wos.skin-tweaks.v1')), active: () => Array.from(active) };
}

const before = extra => ({ version: 1, off: {}, preset: 'none', mix: {}, defaultsMigrated: true, machinesHomeMoved: true, miguelLayoutMoved: true, ...extra });

test('there is a promoted default to try this on', () => assert.ok(ID, 'catalog promotedDefaults has an id that is a default'));

test('an off already chosen and synced (chosenOff, empty queue), offline start: it lands in defaultsOff and does not load', async () => {
  const b = box(before({ chosenOff: [ID] }), { pending: { tweaks: {} }, synced: true });
  await b.E.refresh();
  const s = b.saved();
  assert.ok(s.defaultsOff.includes(ID), 'the owner\'s off is kept as a release-wide off');
  assert.ok(s.promotedMigrated.includes(ID), 'the promotion is done once');
  assert.ok(!b.active().includes(ID), 'the package does not load');
  assert.equal(b.E.defaultChoices[ID], false);
});

test('control: no chosenOff and no queued off: the promotion applies as before', async () => {
  const b = box(before({}), { pending: { tweaks: {} } });
  await b.E.refresh();
  const s = b.saved();
  assert.ok(!(s.defaultsOff || []).includes(ID)); assert.ok(s.promotedMigrated.includes(ID));
  assert.ok(b.active().includes(ID), 'the new default loads');
});

test('a queued off still counts, and a queued on (newer than an old chosenOff) wins', async () => {
  const q = box(before({}), { pending: { tweaks: { [ID]: { on: false, at: 5 } } } });
  await q.E.refresh();
  assert.ok(q.saved().defaultsOff.includes(ID)); assert.ok(!q.active().includes(ID));
  const on = box(before({ chosenOff: [ID] }), { pending: { tweaks: { [ID]: { on: true, at: 9 } } } });
  await on.E.refresh();
  assert.ok(!(on.saved().defaultsOff || []).includes(ID)); assert.ok(on.active().includes(ID));
});

test('a device that already migrated the promotion is left as it is', async () => {
  const b = box(before({ chosenOff: [ID], promotedMigrated: [ID], defaultsOff: [] }), { pending: { tweaks: {} } });
  await b.E.refresh();
  assert.ok(!(b.saved().defaultsOff || []).includes(ID)); assert.ok(b.active().includes(ID));
});
