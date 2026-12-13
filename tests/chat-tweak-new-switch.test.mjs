// A chat switch card for a switch that shipped after the page loaded (wizard-ux issue 2858). The real
// web/core/experience.js over a fake box: the page's own reads answer with the catalog it loaded with (on a phone the
// service worker answers its release-stamped copy for good); only a no-store read reaches the box's current catalog.
// seek(id) looks for an unknown id there once, takes in the new switch, and says 'missing' only when the box lacks it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const NEW = 'wizard/qa-shipped-later', MISSING = 'wizard/qa-never-shipped';
const catalog = JSON.parse(read('web/tweaks/catalog.json'));
const settle = () => new Promise(r => setTimeout(r, 20));

function box({ shipped = true, down = false, manifestDown = false } = {}) {
  const storage = new Map([['wos.skin', 'obsidian'], ['wos.channel.v1', 'latest']]), docListeners = {}, reads = { page: 0, fresh: 0 };
  let changes = 0;
  const state = { shipped, down, manifestDown };
  const window = { WosSkin: { current: 'obsidian', families: [], familyOf: () => 'mizel' },
    WosSkinHost: { personalState: { ready: false }, tweakState: [], loadTweaks: async () => {}, setStandardLayout() {}, layouts: [] },
    addEventListener() {}, dispatchEvent: e => { if (e.type === 'wos:experience') changes++; } };
  const document = { baseURI: 'https://wizard.test/wizard-os-home/', hidden: false, documentElement: { dataset: { shell: 'phone' } },
    addEventListener: (k, f) => { (docListeners[k] ||= []).push(f); } };
  const fetch = async (url, opts = {}) => {
    const f = new URL(url).pathname.split('/wizard-os-home/')[1], fresh = opts.cache === 'no-store';
    if (f === 'tweaks/catalog.json') reads[fresh ? 'fresh' : 'page']++;
    if (fresh && state.down) return { ok: false, status: 502, json: async () => ({}) };
    if (f === 'tweaks/catalog.json') return { ok: true, json: async () => (fresh && state.shipped ? { ...catalog, tweaks: [...catalog.tweaks, NEW] } : catalog) };
    if (f === `tweaks/${NEW}/manifest.json`) return state.shipped && !state.manifestDown ? { ok: true, json: async () => ({ id: NEW, name: 'Shipped later', version: '1.0.0', author: 'wizard', apiVersion: 1 }) } : { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, json: async () => JSON.parse(read('web/' + f)) };
  };
  vm.runInNewContext(read('web/core/experience.js'), { window, document, fetch, setTimeout, clearTimeout, Event, CustomEvent: class extends Event { constructor(t, o) { super(t); this.detail = o?.detail; } }, URL, AbortSignal,
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) } });
  const show = () => { for (const f of docListeners.visibilitychange || []) f(); };
  return { E: window.WosExperience, reads, state, show, changes: () => changes };
}
const has = (E, id) => E.state.tweaks.some(t => t.id === id);

test('a switch the box added after the page loaded is found with one fresh read and can be switched on', async () => {
  const { E, reads } = box();
  await E.refresh();
  assert.equal(has(E, NEW), false, 'the page loaded before it shipped');
  assert.equal(E.seek(NEW), 'looking');
  assert.equal(E.seek(NEW), 'looking', 'asking again while looking starts no second read');
  await settle(); await E.whenReady();
  assert.equal(has(E, NEW), true, 'Settings and the card list it now');
  assert.equal(E.seek(NEW), '', 'known now');
  assert.equal(reads.fresh, 1);
  await E.toggle(NEW);
  assert.equal(E.state.tweaks.find(t => t.id === NEW).on, true, 'the card toggles it');
});

test('"not installed" only once the box\'s current catalog lacks it too, and the page is left as it was', async () => {
  const { E, reads, changes } = box({ shipped: false });
  await E.refresh();
  const before = E.state.tweaks.length, seen = changes();
  assert.equal(E.seek(MISSING), 'looking');
  await settle();
  assert.equal(E.seek(MISSING), 'missing');
  assert.ok(changes() > seen, 'the card repaints when the answer lands');
  assert.equal(E.state.tweaks.length, before, 'nothing new: no switch list change');
  assert.equal(E.seek(MISSING), 'missing'); assert.equal(reads.fresh, 1, 'one read per id until the page shows again');
  assert.equal(E.seek('not a switch id'), '', 'not a switch id: nothing to look for');
});

test('an unreadable box says so, and the page shown again looks once more', async () => {
  const b = box({ down: true }), { E } = b;
  await E.refresh();
  E.seek(NEW); await settle();
  assert.equal(E.seek(NEW), 'unreadable');
  b.state.down = false; b.show();
  assert.equal(E.seek(NEW), 'looking');
  await settle(); await E.whenReady();
  assert.equal(has(E, NEW), true);
});

test('a listed switch whose manifest could not be read says so, never "not installed", and is read again', async () => {
  const b = box({ manifestDown: true }), { E } = b;
  await E.refresh();
  E.seek(NEW); await settle(); await E.whenReady();
  assert.equal(has(E, NEW), false);
  assert.equal(E.seek(NEW), 'unreadable');
  b.state.manifestDown = false; b.show();
  assert.equal(E.seek(NEW), 'looking', 'shown again: its switches are read again');
  await settle(); await E.whenReady();
  assert.equal(has(E, NEW), true);
  assert.equal(E.seek(NEW), '');
});

test('Try new features and the page shown again read the box at most once a minute', async () => {
  const b = box(), { E, reads } = b;
  await E.refresh();
  assert.equal(await E.freshen(), true, 'a new switch was taken in');
  await E.whenReady();
  assert.equal(has(E, NEW), true);
  await E.freshen(); b.show(); await settle();
  assert.equal(reads.fresh, 1, 'throttled');
});
