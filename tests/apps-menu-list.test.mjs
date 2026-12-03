// wizard-ux issue 2271 (on for everyone; the switch wizard/apps-menu-list is gone): the phone apps menu's contents in
// Robert's round 28 layout. The real web/app-appspanel.js runs in node:vm (tests/fixtures/apps-panel.mjs): Pinned (pin mark) ending in a text-only View all apps row, a pin beside each Recent X, the long
// press puts Add to home screen first then Pin / Unpin, and All apps is Installed (App Store a row) then Available
// from the App Store's listing with Get. tests/qa-apps-menu-list.cjs is the browser proof (390 px, two skins, the
// header without its buttons, the three-quarter width, Get's ring then Open).
import test from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';

import { harness } from './fixtures/apps-panel.mjs';

const body = h => h.panel.querySelector('[data-apbody]').innerHTML;
// A heading's own words: the text after its last tag (a Back button or the pin mark come first).
const heads = h => [...body(h).matchAll(/class="ap-ht">(.*?)<\/span>(?=<|$)/gs)].map(m => m[1].split('>').pop().trim());
const nap = () => new Promise(r => setTimeout(r, 0));

function withMenu(h) {
  const menus = [];
  let t = 0; h.ctx.Date = { now: () => (t += 1000) };
  h.ctx.window.WosContextMenu = { open: o => menus.push(o) };
  h.ctx.window.WizHomeScreenApps = { canOffer: a => !!a && a.kind === 'wizard' && !!a.url, offer: () => true };
  const press = id => {
    const btn = { dataset: { apopen: id }, getBoundingClientRect: () => ({ left: 10, top: 100, right: 300, bottom: 144 }) };
    h.panel.listeners.contextmenu.forEach(f => f({ target: { closest: () => btn }, preventDefault() {} }));
    return menus.at(-1);
  };
  return { press, labels: m => Array.from(m.items, i => i.label), pick: (m, label) => m.items.find(i => i.label === label).action() };
}

test('no switch: the catalog no longer lists wizard/apps-menu-list and the menu is Pinned and Recent for everyone', () => {
  const cat = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(!cat.tweaks.includes('wizard/apps-menu-list'));
  const h = harness({ favs: ['calendar'] });
  h.api.appsPanelOpen();
  assert.deepEqual(h.rows(), ['h:Pinned', 'calendar', 'h:Recent', 'x:notes', 'x:music', 'x:podcasts', 'x:maps']);
  const top = h.panel.innerHTML;
  assert.ok(!/data-apget[^-]|aria-label="All apps"/.test(top), 'the header is the search field alone (no + or four-squares button)');
});

test('Pinned with a pin mark, View all apps last under Pinned, a pin beside each Recent X', () => {
  const h = harness({ favs: ['calendar'] });
  h.api.appsPanelOpen();
  const html = body(h);
  assert.deepEqual(heads(h), ['Pinned', 'Recent']);
  assert.match(html, /class="ap-pinmark"><svg/, 'the pin icon on Pinned');
  assert.match(html, /data-apedit aria-label="Edit pinned apps"/, 'Edit stays');
  const favEnd = html.indexOf('</div>', html.indexOf('data-apfavs')), all = html.indexOf('class="ap-viewall"'), rec = html.indexOf('>Recent<');
  assert.ok(favEnd > 0 && all > favEnd && all < rec, 'View all apps ends Pinned, before Recent');
  assert.match(html, /<button class="ap-viewall" type="button" data-apall>View all apps<\/button>/, 'text only, no icon');
  const pins = [...html.matchAll(/data-appin="([^"]+)"/g)].map(m => m[1]), xs = [...html.matchAll(/data-apx="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(pins, ['notes', 'music', 'podcasts', 'maps']); assert.deepEqual(pins, xs, 'one pin beside each X');
  // Pin: one tap moves it to Pinned (one box operation); X still only takes it off Recent.
  h.click({ appin: 'music' });
  assert.deepEqual(h.A.favorites(), ['calendar', 'music']); assert.ok(!h.A.recent().includes('music'));
  assert.deepEqual(h.puts.at(-1), { op: 'add', key: 'appFavorites', item: 'music' });
  h.click({ apx: 'notes' });
  assert.ok(!h.A.recent().includes('notes') && !h.A.favorites().includes('notes'));
  // No pinned apps yet: the empty line speaks of pins and View all apps is still there.
  const e = harness({}); e.api.appsPanelOpen();
  assert.match(body(e), /Pin apps to keep them here/); assert.match(body(e), /data-apall>View all apps/);
  // Editing hides View all apps; Add (All apps with pins) uses pins.
  h.click({ apedit: '' }); assert.ok(!/ap-viewall/.test(body(h)), 'no View all apps while editing');
  h.click({ apadd: '' }); assert.match(body(h), /Pin apps/); assert.match(body(h), /aria-label="Unpin Calendar"/);
});

test('a long press offers Add to home screen first, then Pin or Unpin', () => {
  const h = harness({ favs: ['calendar'], extra: [{ id: 'agent:phil', name: 'Phil', kind: 'chats', agent: 'phil' }] });
  h.api.appsPanelOpen();
  const m = withMenu(h);
  assert.deepEqual(m.labels(m.press('calendar')), ['Add to home screen', 'Unpin']);
  assert.deepEqual(m.labels(m.press('notes')), ['Add to home screen', 'Pin']);
  m.pick(m.press('notes'), 'Pin'); assert.deepEqual(h.A.favorites(), ['calendar', 'notes']);
  assert.deepEqual(m.labels(m.press('agent:phil')), ['Pin'], 'nothing to add to the home screen: Pin alone');
});

test('All apps is Installed (App Store a row) then Available from the App Store listing, each with Get', async () => {
  const reads = [];
  const listing = [['notes', 'Notes'], ['photos', 'Photos'], ['health', 'Health'], ['dup', 'Dup'], ['dup', 'Dup two'], ['shell-bit', 'Bit']]
    .map(([id, name]) => ({ id, name, type: 'view', repo: 'humanitylabs-org/wizard-' + id, commit: 'a'.repeat(40), source: 'index', category: id === 'shell-bit' ? 'interface' : 'x' }));
  listing.push({ id: 'agentish', name: 'Agentish', type: 'agent' }, { id: 'svc', name: 'Svc', type: 'service', has_view: true, repo: 'r/svc', commit: 'b'.repeat(40), source: 'index' });
  // Two pages: the second is read too (Codex P2: never stop at a fixed page count while next_offset goes on).
  const fetch = async u => { reads.push(String(u)); const off = +new URL(u).searchParams.get('offset');
    return { ok: true, json: async () => off ? { apps: listing.slice(4), next_offset: null } : { apps: listing.slice(0, 4), next_offset: 4 } }; };
  const h = harness({ fetch });
  h.api.appsPanelOpen(); await nap(); await nap();
  assert.equal(reads.length, 2, 'the listing is read ahead when the menu opens, every page');
  assert.match(reads[0], /\/wizard-os-home\/store-data\/wizard\/v1\/index\/search\?limit=100&offset=0$/);
  assert.match(reads[1], /offset=4$/);
  h.click({ apall: '' }); await nap();
  assert.deepEqual(heads(h), ['All apps', 'Installed', 'Available']);
  const html = body(h), inst = html.slice(0, html.indexOf('>Available<')), avail = html.slice(html.indexOf('>Available<'));
  assert.match(inst, /data-apopen="app-store"/, 'App Store is an installed row');
  assert.match(inst, /data-apopen="notes"/);
  assert.deepEqual([...avail.matchAll(/data-apget-app="([^"]+)" data-state="get"[^>]*>Get</g)].map(m => m[1]), ['photos', 'health', 'svc'],
    'not installed, with a screen (a service with a view too), one listing each (two listings of one app stay in the App Store), never the shell');
  assert.equal(reads.length, 2, 'read once a minute at most');
  // Get: the ring at once; here the Store's install module cannot load, so it says why and offers Get again.
  h.click({ apgetApp: 'photos' });
  assert.match(body(h), /data-apget-app="photos" data-state="busy"/);
  assert.match(body(h).slice(0, body(h).indexOf('>Available<')), /^(?![\s\S]*data-apopen="photos")/);
  for (let i = 0; i < 5; i++) await nap();
  assert.match(body(h), /data-apget-app="photos" data-state="get"/);
  assert.equal(h.toasts.length, 1, 'a failed Get says so');
  // Back returns to Pinned and Recent.
  h.click({ apback: '' }); assert.deepEqual(heads(h).slice(0, 1), ['Pinned']);
});

test('an unreachable App Store leaves Installed whole and says so under Available', async () => {
  let n = 0;
  const h = harness({ fetch: async () => (n++, { ok: false, status: 502, json: async () => ({}) }) });
  h.api.appsPanelOpen(); h.click({ apall: '' }); for (let i = 0; i < 4; i++) await nap();
  assert.match(body(h), /data-apopen="app-store"/); assert.match(body(h), /The App Store could not be reached/);
  h.click({ apback: '' }); h.click({ apall: '' }); await nap();
  assert.equal(n, 1, 'a failed read is not retried on every paint (once a minute)');
});

// Codex on the switch removal (PR 2385): a Get from the menu is followed by the shell's install tracker like a Get in
// the App Store (so a reload keeps its ring), and a listing whose id is installed here from another repository is a
// source conflict: neither Get nor counted as installed (the App Store, where the owner picks the source, handles it).
test('Get starts the shell install tracker; a reload keeps the ring; another repository\'s copy is neither Get nor installed', async () => {
  const listing = [['photos', 'humanitylabs-org/wizard-photos'], ['health', 'humanitylabs-org/wizard-health'], ['calendar', 'humanitylabs-org/wizard-calendar'], ['music', 'humanitylabs-org/wizard-music']]
    .map(([id, repo]) => ({ id, name: id[0].toUpperCase() + id.slice(1), type: 'view', repo, commit: 'a'.repeat(40), source: 'index', category: 'x' }));
  const fetch = async () => ({ ok: true, json: async () => ({ apps: listing, next_offset: null }) });
  const h = harness({ fetch }), starts = [];
  h.ctx.window.WizCore.appRepo = id => ({ calendar: 'someone/other-calendar', music: 'humanitylabs-org/wizard-music' })[id] || '';
  h.ctx.window.WizCore.installs = { start: d => starts.push(d), list: () => [{ id: 'health', state: 'installing' }] };
  h.api.appsPanelOpen(); await nap(); await nap();
  h.click({ apall: '' }); await nap();
  const avail = () => body(h).slice(body(h).indexOf('>Available<'));
  assert.deepEqual([...avail().matchAll(/data-apget-app="([^"]+)" data-state="([a-z]+)"/g)].map(m => m[1] + ':' + m[2]), ['photos:get', 'health:busy'],
    'Music (same repository) is installed; Calendar (another repository) is a conflict, left to the App Store; Health still installing after a reload');
  h.click({ apgetApp: 'calendar' }); await nap();
  assert.deepEqual(starts, [], 'no install for a conflicting listing'); assert.ok(!h.opened.length, 'and the other copy is not opened as this one');
  h.click({ apgetApp: 'photos' });
  assert.deepEqual(JSON.parse(JSON.stringify(starts)), [{ id: 'photos', job: 'photos', name: 'Photos', view: true }], 'the tracker follows the Get');
});
