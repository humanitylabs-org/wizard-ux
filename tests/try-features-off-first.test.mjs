// Try new features: switches that are off sort to the top (wizard-ux issue 2287, switch wizard/off-first, off by default).
// Miguel, 2 Dec 2026: "anything that's unselected gets moved up to the top, just because I actually have almost all things
// selected." On: off switches first, then on ones, A to Z inside each part, in the one list and inside each group
// (wizard/feature-groups). The order is the state at the page's open: a flip moves no row until the page opens again.
// Off: today's one A-to-Z list. Runs the real Settings renderer and dispatch (core/settings.js).
// Browser run on the real shells: tests/qa-try-features-off-first.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const settings = withSettingsParts(read('web/core/settings.js'));
const ID = 'wizard/off-first';

function harness({ on, groups = false, channel = 'latest', appFails = false }) {
  const tweaks = [
    { id: 'wizard/skins-look-only', name: 'Skins are look only', author: 'wizard', area: 'settings', on: true },
    { id: 'miguel/archive-top', name: 'Archive on top', author: 'miguel', area: 'chats', on: true },
    { id: 'wizard/smart-inbox', name: 'Smart inbox', author: 'wizard', area: 'chats', on: false },
    { id: 'wizard/archive-hold', name: 'Archive stays archived', author: 'wizard', area: 'chats', on: true },
    { id: 'miguel/send-and-go', name: 'Send and go', author: 'miguel', area: 'desktop', on: true },
    { id: 'miguel/calm-offline', name: 'Calm offline card', author: 'miguel', area: 'phone', on: true },
    { id: 'wizard/update-bug-reports', name: 'Tell the team about failed updates', author: 'wizard', area: 'behind-the-scenes', on: false },
    { id: 'wizard/sample-chat-tags', name: 'Automatic chat tags', author: 'wizard', area: 'chats', on: true },
    { id: 'wizard/reply-card', name: 'Zed reply card', author: 'wizard', area: 'chats', on: false },
    { id: 'wizard/feature-groups', name: 'Try new features in groups', author: 'wizard', area: 'settings', on: groups },
    { id: ID, name: 'Switches that are off first', author: 'wizard', area: 'settings', on },
  ].map(t => channel === 'stable' ? { ...t, on: false, locked: true } : t);
  const cat = { switches: [
    { kind: 'app', id: 'wizard-calendar:week-numbers', name: 'Week numbers', app_name: 'Calendar', on: true },
    { kind: 'app', id: 'wizard-calendar:drag-events', name: 'Drag events', description: 'Move an event by dragging it', app_name: 'Calendar', on: false },
    { kind: 'app', id: 'messenger:line-photo-groups', name: 'Photo groups', on: false },
    { kind: 'shell', id: 'wizard/smart-inbox', name: 'Smart inbox', on: false },
  ], apps: [{ id: 'wizard-calendar', name: 'Calendar', ok: true }, { id: 'messenger', name: 'Messenger', ok: true }] };
  const fetched = [];
  const fetch = async (url, init = {}) => {
    fetched.push(`${init.method || 'GET'} ${url}`);
    if (String(url).endsWith('store-install/_feature-switches') && !appFails) {
      if (init.method === 'POST') { const b = JSON.parse(init.body); const s = cat.switches.find(x => x.id === b.id); s.on = b.on; }
      return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(cat)) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const toggled = [];
  const E = { lookOnly: true, installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'miguel', busy: false, error: '', channel, locked: channel === 'stable', tweaks, active: [], shell: 'phone' },
    toggle: async id => { toggled.push(id); const t = tweaks.find(x => x.id === id); t.on = !t.on; } };
  const docEl = { dataset: { get tweaks() { return channel === 'stable' ? '' : tweaks.filter(t => t.on).map(t => t.id).join(' '); } } };
  const document = { activeElement: null, documentElement: docEl, body: { appendChild() {} }, baseURI: 'https://box.test/wizard-os-home/',
    createElement: () => ({}), addEventListener() {}, querySelectorAll: () => [], visibilityState: 'visible' };
  const s = { console, URL, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: 'Android' }, document,
    location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' }, WizCore: {}, WosExperience: E,
    WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    localStorage: { getItem: () => 'decline', setItem() {} }, fetch };
  s.window = s;
  vm.runInNewContext(settings, s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', live: { ok: true } });
  const page = () => { view.focus('try-features'); return view.page === 'try-features' ? root.innerHTML : ''; };
  const tap = a => { const attrs = { 'settings-feature': 'try-features', ...a }; return view.dispatch({ closest: sel => {
    const m = /^\[data-([a-z-]+)\]$/.exec(sel); if (!m || !(m[1] in attrs)) return null;
    const ds = {}; for (const [k, v] of Object.entries(attrs)) ds[k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    return { dataset: ds, disabled: false, getAttribute: a => a === 'aria-checked' ? String(attrs.checked === true) : null, setAttribute() {}, querySelector: () => null };
  } }); };
  return { page, tap, fetched, toggled, cat, tweaks, view, root, again: () => { view.render(true); return root.innerHTML; }, back: () => view.back() };
}
const tick = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
const rows = html => [...html.matchAll(/data-(?:tweak-toggle|chat-tweak)="([^"]*)" role="switch" aria-checked="(true|false)"[^>]*><span class="st-tx"><b>([^<]*)<\/b>/g)].map(m => ({ id: m[1], on: m[2] === 'true', name: m[3] }));
const groups = html => [...html.matchAll(/<div class="tw-area" data-try-area="([^"]+)"[^>]*><h5>([^<]*)<\/h5>([^]*?)(?=<div class="tw-area"|<\/div><\/div>$|$)/g)]
  .map(m => ({ title: m[2], rows: rows(m[3]) }));
const az = a => [...a].sort((x, y) => x.localeCompare(y));
const offThenOn = (list, label) => {
  const k = list.findIndex(x => x.on), off = k < 0 ? list : list.slice(0, k), on = k < 0 ? [] : list.slice(k);
  assert.ok(on.every(x => x.on), `${label}: every off switch above every on switch`);
  assert.deepEqual(off.map(x => x.name), az(off.map(x => x.name)), `${label}: off part A to Z`);
  assert.deepEqual(on.map(x => x.name), az(on.map(x => x.name)), `${label}: on part A to Z`);
};

test('switch off: today\'s one A-to-Z list, off and on mixed', () => {
  const h = harness({ on: false });
  const n = rows(h.page()).map(x => x.name);
  assert.equal(n.length, 11);
  assert.deepEqual(n, az(n));
  assert.equal(n[0], 'Archive on top');
});

test('switch on: the switches that are off come first, then the on ones, A to Z in each part; rows look the same', () => {
  const h = harness({ on: true });
  const r = rows(h.page());
  assert.deepEqual(r.map(x => `${x.on ? 'on' : 'off'} ${x.name}`), [
    'off Smart inbox', 'off Tell the team about failed updates', 'off Try new features in groups', 'off Zed reply card',
    'on Archive on top', 'on Archive stays archived', 'on Automatic chat tags', 'on Calm offline card', 'on Send and go', 'on Skins are look only', 'on Switches that are off first']);
  offThenOn(r, 'one list');
  // Same row markup as with the switch off: only the order differs.
  const off = harness({ on: false }), cut = html => html.match(/<button[^]*?<\/button>/g).filter(b => !b.includes(ID)).sort();
  assert.deepEqual(cut(h.page()), cut(off.page().replace(/(data-tweak-toggle="wizard\/off-first" role="switch" aria-checked=")false/, '$1true')));
});

test('switch on: a flip on the open page moves no row; leaving and opening the page again re-sorts', async () => {
  const h = harness({ on: true });
  const first = rows(h.page());
  assert.equal(first[0].name, 'Smart inbox');
  assert.equal(h.tap({ 'tweak-toggle': 'wizard/smart-inbox' }), true); await tick();
  assert.deepEqual(h.toggled, ['wizard/smart-inbox']);
  const live = rows(h.again());
  assert.deepEqual(live.map(x => x.id), first.map(x => x.id), 'same order right after the flip');
  assert.equal(live[0].on, true, 'the flipped row shows its new state in place');
  // Another device turning a switch off while the page is open moves nothing either.
  h.tweaks.find(t => t.id === 'miguel/send-and-go').on = false;
  assert.deepEqual(rows(h.again()).map(x => x.id), first.map(x => x.id));
  // Back, then open Try new features again: sorted by the new state.
  h.back();
  const next = rows(h.page());
  offThenOn(next, 'reopened');
  assert.deepEqual(next.filter(x => !x.on).map(x => x.name), ['Send and go', 'Tell the team about failed updates', 'Try new features in groups', 'Zed reply card']);
});

test('switch on with groups: off first inside each group, app switches too', async () => {
  const h = harness({ on: true, groups: true });
  h.page(); await tick();
  const g = groups(h.page());
  assert.deepEqual(g.map(x => x.title), ['Chats', 'Phone', 'Desktop', 'Settings', 'Calendar', 'Messenger', 'Behind the scenes']);
  for (const x of g) offThenOn(x.rows, x.title);
  assert.deepEqual(g[0].rows.map(x => x.name), ['Smart inbox', 'Zed reply card', 'Archive on top', 'Archive stays archived', 'Automatic chat tags']);
  assert.deepEqual(g[4].rows.map(x => x.name), ['Drag events', 'Week numbers'], 'Calendar: Drag events is off, Week numbers on');
  // An app switch flipped from the page stays put until the page opens again.
  assert.equal(h.tap({ 'chat-tweak': 'wizard-calendar:drag-events', checked: false }), true); await tick();
  assert.deepEqual(groups(h.again())[4].rows.map(x => `${x.name}:${x.on}`), ['Drag events:true', 'Week numbers:true']);
});

test('switch off with groups: each group A to Z as today', async () => {
  const h = harness({ on: false, groups: true });
  h.page(); await tick();
  for (const x of groups(h.page())) assert.deepEqual(x.rows.map(r => r.name), az(x.rows.map(r => r.name)), x.title);
  assert.deepEqual(groups(h.page())[0].rows.map(x => x.name), ['Archive on top', 'Archive stays archived', 'Automatic chat tags', 'Smart inbox', 'Zed reply card']);
});
