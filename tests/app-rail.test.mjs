// owner-correction: humanitylabs-org/wizard-ux#2257 · 2026-12-01 · "Something has completely redesigned the entire app rail, the entire background, the entire top bar… change the background opacity and change how windows tile and everything else about the desktop UX? Where did these changes come from?"
// App rail on the left (wizard-ux issues 2237 and 2257, switch wizard/app-rail, off by default): runs the real
// web/core/experience.js in a vm. Off: the desktop wears its view as before, no html[data-app-rail], no boot hint.
// On: the desktop still wears the view it wore (AI apps stays AI apps: issue 2257), html[data-app-rail] is marked and
// the boot hint kept for the first paint; the dials and their marks stay as they are. The phone never wears it.
// Browser proof (the AI apps view kept, rail, hover, split view, locks, Back, two skins): tests/qa-app-rail.cjs.
// Run: node --test tests/app-rail.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './fixtures/tweaks.mjs';

const KEY = 'wos.skin-tweaks.v1', RAIL = 'wizard/app-rail', HINT = 'wos.app-rail.v1', DIALS = 'wizard/desktop-dials';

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

test('switch off: the desktop view as before, no rail mark, no boot hint', async () => {
  const b = box(); await b.E.refresh();
  assert.equal(b.s.WosSkinHost.layout, 'ai-apps');
  assert.equal('appRail' in b.html.dataset, false);
  assert.equal(b.E.appRail, false);
  assert.equal(b.storage.has(HINT), false);
});

test('switch on: the AI apps view stays the AI apps view, with the rail marked for the shell and the first paint', async () => {
  const b = box({ mix: { [RAIL]: true } }); await b.E.refresh();
  assert.match(b.html.dataset.tweaks, /wizard\/app-rail/);
  assert.equal(b.s.WosSkinHost.layout, 'ai-apps', 'the view James wears is kept, never swapped for Desks');
  assert.equal(b.E.desktopView, 'ai-apps');
  assert.equal(b.html.dataset.appRail, '');
  assert.equal(b.E.appRail, true);
  assert.equal(b.storage.get(HINT), '1', 'the boot marks the rail at once');
});

test('the rail leaves the dials as they are; the boot hint goes with the switch', async () => {
  const storage = new Map();
  const b = box({ storage, mix: { [RAIL]: true, [DIALS]: true } }); await b.E.refresh();
  assert.ok(b.E.dials, 'the dials still drive the desktop while the rail is on');
  assert.equal(b.html.dataset.appRail, '');
  const off = box({ storage, mix: { [DIALS]: true } }); await off.E.refresh();
  assert.equal('appRail' in off.html.dataset, false);
  assert.equal(storage.has(HINT), false, 'the boot hint goes with the switch');
  assert.ok(off.E.dials, 'the dials again');
});

test('the phone never wears the rail', async () => {
  const b = box({ shell: 'phone', mix: { [RAIL]: true } }); await b.E.refresh();
  assert.equal('appRail' in b.html.dataset, false);
  assert.equal(b.E.appRail, false);
  assert.equal(b.storage.has(HINT), false);
});
