// The dropped wizard/desktop-dials switch (wizard-ux issue 2147, James said no, cleanup humanitylabs-org/wizard-ux#2676):
// a saved on/off for the removed switch is cleared, and its per-device dock/pinned choice (wos.desktop-dials.v1) goes
// too, on both shells. Runs the real web/core/experience.js in a vm.
// Run: node --test tests/desktop-dials-removed.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './fixtures/tweaks.mjs';

const KEY = 'wos.skin-tweaks.v1', DIALS = 'wizard/desktop-dials', HINT = 'wos.desktop-dials.v1';

function box({ shell = 'desktop', storage = new Map(), mix = {} } = {}) {
  storage.set(KEY, JSON.stringify({ version: 1, preset: 'none', off: {}, mix }));
  const html = { dataset: { shell } };
  const s = { console, Map, Set, Date, String, URL, Event, AbortSignal, CSS: { escape: String }, setTimeout, clearTimeout, setInterval, clearInterval, JSON,
    document: { activeElement: null, documentElement: html, baseURI: 'https://box.test/wizard-os-home/', addEventListener() {}, querySelector: () => null },
    navigator: { userAgent: 'Desktop' }, location: { host: 'box.test', href: 'https://box.test/wizard-os-home/index.html', origin: 'https://box.test' },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) } };
  s.window = s; s.addEventListener = () => {}; s.dispatchEvent = () => {}; s.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
  s.WizCore = { refreshApps: async () => {} };
  s.WizChatsHost = { defaultId: () => 'wizard-chats', installed: () => [] };
  s.WosSkin = { current: 'nebula', list: ['nebula'], families: [], familyOf: () => null };
  let active = [];
  s.WosSkinHost = { layouts: [{ id: 'ai-apps', name: 'AI apps' }], personalState: { ready: false }, get tweakState() { return active; }, layout: 'classic', setLayout() {}, setStandardLayout(id) { this.layout = id; },
    loadTweaks: async ids => { active = [...ids]; html.dataset.tweaks = ids.join(' '); } };
  s.fetch = async url => {
    const path = String(url.pathname || url).split('/wizard-os-home/')[1] || '';
    if (/^tweaks\/|^core\/(slots|core-features)\.json/.test(path)) return { ok: true, status: 200, json: async () => JSON.parse(read('web/' + path.replace(/\?.*$/, ''))) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  vm.runInNewContext(read('web/core/experience.js'), s);
  return { s, html, storage, E: s.WosExperience };
}

test('no switch, no stored dock/pinned choice, not offered any more', async () => {
  const b = box(); await b.E.refresh();
  assert.equal(b.E.dials, undefined, 'the getter itself is gone');
  assert.equal('dock' in b.html.dataset, false); assert.equal('pinned' in b.html.dataset, false);
  assert.equal(b.storage.has(HINT), false);
  assert.ok(!b.E.state.tweaks.some(t => t.id === DIALS), 'not offered as a switch');
});

test('a saved on for the removed switch is cleared, the per-device dock/pinned choice goes', async () => {
  const storage = new Map([[HINT, JSON.stringify({ dock: 'left', pinned: 'both', on: true })]]);
  const b = box({ storage, mix: { [DIALS]: true } }); await b.E.refresh();
  assert.equal(Object.hasOwn(JSON.parse(storage.get(KEY)).mix, DIALS), false, 'the saved on is cleared');
  assert.doesNotMatch(b.html.dataset.tweaks || '', /wizard\/desktop-dials/, 'its package is never loaded');
  assert.equal(storage.has(HINT), false, 'the per-device dock/pinned choice is gone');
  assert.equal('dock' in b.html.dataset, false); assert.equal('pinned' in b.html.dataset, false);
});

test('the phone: nothing changes', async () => {
  const storage = new Map([[HINT, JSON.stringify({ dock: 'top', pinned: 'ai', on: true })]]);
  const b = box({ shell: 'phone', storage, mix: { [DIALS]: true } }); await b.E.refresh();
  assert.equal('dock' in b.html.dataset, false); assert.equal('pinned' in b.html.dataset, false);
  assert.equal(b.storage.has(HINT), false);
});
