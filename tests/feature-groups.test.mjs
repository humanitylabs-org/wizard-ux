// Try new features in groups (wizard-ux issue 2073, on for everyone since 9 Dec 2026). Miguel, 29 Nov 2026:
// A to Z splits related switches apart. Chats, Phone, Desktop, Settings, one group per app by its display name (the
// App Manager's app switches), then Behind the scenes for a missing or unknown area; A to Z inside each group (off
// first, folded into this feature 2 Dec 2026). Switches whose area is behind-the-scenes are not rows on this page at
// all (Miguel, 2 Dec 2026). Runs the real Settings renderer and dispatch (core/settings.js).
// Browser run on the real shells: tests/qa-try-features-groups.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const settings = withSettingsParts(read('web/core/settings.js'));

function harness({ channel = 'latest', appFails = false } = {}) {
  const tweaks = [
    { id: 'wizard/skins-look-only', name: 'Skins are look only', author: 'wizard', area: 'settings', on: true },
    { id: 'miguel/archive-top', name: 'Archive on top', author: 'miguel', area: 'chats', on: false },
    { id: 'wizard/smart-inbox', name: 'Smart inbox', author: 'wizard', area: 'chats', on: false },
    { id: 'wizard/update-bug-reports', name: 'Zoom in on pictures', author: 'wizard', area: 'chats', on: false },
    { id: 'miguel/send-and-go', name: 'Send and go', author: 'miguel', area: 'desktop', on: false },
    { id: 'miguel/sample-card', name: 'Calm offline card', author: 'miguel', area: 'phone', on: false },
    { id: 'wizard/update-bug-reports', name: 'Tell the team about failed updates', author: 'wizard', area: 'behind-the-scenes', on: false },
    { id: 'wizard/no-area', name: 'A switch without an area', author: 'wizard', on: false },
    { id: 'wizard/odd-area', name: 'Zed odd area', author: 'wizard', area: 'kitchen', on: false },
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
  return { page, tap, fetched, toggled, cat, tweaks, root };
}
const tick = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
const groups = html => [...html.matchAll(/<div class="tw-area[^"]*" data-try-area="([^"]+)"[^>]*><h5[^>]*>(?:<span>)?([^<]*)(?:<\/span><small>[^<]*<\/small>)?<\/h5>([^]*?)(?=<div class="tw-area|<\/div><\/div>$|$)/g)]
  .map(m => ({ key: m[1], title: m[2], names: [...m[3].matchAll(/<b>([^<]*)<\/b>/g)].map(x => x[1]) }));
const names = html => [...html.matchAll(/data-(?:tweak-toggle|chat-tweak)="[^"]*"[^>]*><span class="st-tx"><b>([^<]*)<\/b>/g)].map(m => m[1]);

test('Chats, Phone, Desktop, Settings, the apps by name, Behind the scenes (unknown areas only); A to Z in each', async () => {
  const h = harness();
  h.page(); await tick();
  const g = groups(h.page());
  assert.deepEqual(g.map(x => x.title), ['Chats', 'Phone', 'Desktop', 'Settings', 'Calendar', 'Messenger', 'Behind the scenes']);
  assert.deepEqual(g.map(x => x.key), ['chats', 'phone', 'desktop', 'settings', 'app:wizard-calendar', 'app:messenger', 'behind-the-scenes']);
  assert.deepEqual(g[0].names, ['Archive on top', 'Smart inbox', 'Zoom in on pictures']);
  assert.deepEqual(g[3].names, ['Skins are look only']);
  assert.deepEqual(g[4].names, ['Drag events', 'Week numbers'], 'an app\'s switches under its display name, A to Z');
  assert.deepEqual(g[5].names, ['Photo groups'], 'app name from the App Manager\'s app list when the switch has none');
  assert.deepEqual(g[6].names, ['A switch without an area', 'Zed odd area'], 'missing and unknown areas fall back here');
  assert.ok(!names(h.page()).includes('Tell the team about failed updates'), 'a behind-the-scenes switch is no row on this page');
  assert.equal(names(h.page()).filter(n => n === 'Smart inbox').length, 1, 'a shell switch the App Manager also lists shows once');
});

test('an app switch shows its live state and flips through the App Manager from this page', async () => {
  const h = harness();
  h.page(); await tick();
  assert.match(h.page(), /data-chat-tweak="wizard-calendar:week-numbers" role="switch" aria-checked="true"/);
  assert.match(h.page(), /data-chat-tweak="wizard-calendar:drag-events" role="switch" aria-checked="false"/);
  assert.equal(h.tap({ 'chat-tweak': 'wizard-calendar:drag-events', checked: false }), true);
  await tick();
  assert.ok(h.fetched.includes('POST https://box.test/wizard-os-home/store-install/_feature-switches') || h.fetched.some(f => f.startsWith('POST') && f.endsWith('store-install/_feature-switches')));
  assert.equal(h.cat.switches.find(x => x.id === 'wizard-calendar:drag-events').on, true);
  assert.match(h.page(), /data-chat-tweak="wizard-calendar:drag-events" role="switch" aria-checked="true"/);
  // A shell switch on the grouped page still flips through WosExperience.
  assert.equal(h.tap({ 'tweak-toggle': 'miguel/archive-top' }), true); await tick();
  assert.deepEqual(h.toggled, ['miguel/archive-top']);
});

test('App Manager unreachable: the shell groups still show, with no app groups', async () => {
  const h = harness({ appFails: true });
  h.page(); await tick();
  assert.deepEqual(groups(h.page()).map(x => x.title), ['Chats', 'Phone', 'Desktop', 'Settings', 'Behind the scenes']);
});

test('For everyone: no Try new features list, grouped or not', async () => {
  const h = harness({ channel: 'stable' });
  assert.doesNotMatch(h.page(), /data-try-area|data-try-features/);
});

test('the mounted page redraws itself once the App Manager catalog read lands, with no new focus', async () => {
  const h = harness();
  const first = h.page(); // opens the page: the first read is still in flight, so no app rows yet
  assert.doesNotMatch(first, /data-chat-tweak="wizard-calendar/, 'app rows not painted before the read answers');
  await tick(); // the read answers; paintTweakCards repaints the mounted page on its own
  assert.match(h.root.innerHTML, /data-chat-tweak="wizard-calendar:week-numbers"/, 'the open page now shows the app switches, without a new focus() call');
});

const AREAS = ['chats', 'phone', 'desktop', 'settings', 'behind-the-scenes'];
// static-rule: every switch in the shell catalog names where the owner notices it (issue 2073); a new one without fails
test('every Try new features switch in the catalog has a known area in its manifest', () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  const missing = catalog.tweaks.filter(id => !AREAS.includes(JSON.parse(read(`web/tweaks/${id}/manifest.json`)).area));
  assert.deepEqual(missing, [], `add "area": one of ${AREAS.join(', ')} to these manifests`);
});

test('the box switch wizard/disk-space is a row in Try new features (wizard-app-manager issue 1887)', () => {
  const h = harness(), { id, name, author, area } = JSON.parse(read('web/tweaks/wizard/disk-space/manifest.json'));
  h.tweaks.push({ id, name, author, area, on: false });
  assert.ok(names(h.page()).includes('Keep the disk from filling up'));
});
