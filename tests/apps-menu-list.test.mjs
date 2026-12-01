// wizard-ux issue 2271 (switch wizard/apps-menu-list, off by default): the phone apps menu's contents in Robert's
// round 28 layout. The real web/app-appspanel.js runs in node:vm (tests/fixtures/apps-panel.mjs). Off: today's menu,
// byte for byte. On: Pinned (pin mark) ending in a text-only View all apps row, a pin beside each Recent X, the long
// press puts Add to home screen first then Pin / Unpin, and All apps is Installed (App Store a row) then Available
// from the App Store's listing with Get. tests/qa-apps-menu-list.cjs is the browser proof (390 px, two skins, the
// header, the width, Get's ring then Open).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { harness } from './fixtures/apps-panel.mjs';

const ID = 'wizard/apps-menu-list';
const body = h => h.panel.querySelector('[data-apbody]').innerHTML;
const heads = h => [...body(h).matchAll(/class="ap-ht">(.*?)<\/span>(?=<|$)/gs)].map(m => m[1].replace(/<[^>]*>/g, '').trim());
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

test('switch off: today\'s menu (Favorites, star empty line, Recent with X only, All apps, Favorites long press)', () => {
  const h = harness({ favs: ['calendar'] });
  h.api.appsPanelOpen();
  assert.deepEqual(h.rows(), ['h:Favorites', 'calendar', 'h:Recent', 'x:notes', 'x:music', 'x:podcasts', 'x:maps']);
  assert.ok(!/data-appin|data-apall|ap-viewall|ap-pinmark/.test(body(h)), 'no pin, no View all apps');
  h.click({ apall: '' });
  assert.ok(!/Installed|Available|data-apget-app/.test(body(h)), 'All apps is the one list of installed apps');
  const m = withMenu(h);
  assert.deepEqual(m.labels(m.press('calendar')), ['Remove from Favorites', 'Add to Home Screen']);
});

test('switch on: Pinned with a pin mark, View all apps last under Pinned, a pin beside each Recent X', () => {
  const h = harness({ favs: ['calendar'], tweaks: `wizard/slot-menus ${ID}` });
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
  const e = harness({ tweaks: ID }); e.api.appsPanelOpen();
  assert.match(body(e), /Pin apps to keep them here/); assert.match(body(e), /data-apall>View all apps/);
  // Editing hides View all apps; Add (All apps with pins) uses pins.
  h.click({ apedit: '' }); assert.ok(!/ap-viewall/.test(body(h)), 'no View all apps while editing');
  h.click({ apadd: '' }); assert.match(body(h), /Pin apps/); assert.match(body(h), /aria-label="Unpin Calendar"/);
});

test('switch on: a long press offers Add to home screen first, then Pin or Unpin', () => {
  const h = harness({ favs: ['calendar'], tweaks: ID, extra: [{ id: 'agent:phil', name: 'Phil', kind: 'chats', agent: 'phil' }] });
  h.api.appsPanelOpen();
  const m = withMenu(h);
  assert.deepEqual(m.labels(m.press('calendar')), ['Add to home screen', 'Unpin']);
  assert.deepEqual(m.labels(m.press('notes')), ['Add to home screen', 'Pin']);
  m.pick(m.press('notes'), 'Pin'); assert.deepEqual(h.A.favorites(), ['calendar', 'notes']);
  assert.deepEqual(m.labels(m.press('agent:phil')), ['Pin'], 'nothing to add to the home screen: Pin alone');
});

test('switch on: All apps is Installed (App Store a row) then Available from the App Store listing, each with Get', async () => {
  const reads = [];
  const listing = [['notes', 'Notes'], ['photos', 'Photos'], ['health', 'Health'], ['dup', 'Dup'], ['dup', 'Dup two'], ['shell-bit', 'Bit']]
    .map(([id, name]) => ({ id, name, type: 'view', repo: 'humanitylabs-org/wizard-' + id, commit: 'a'.repeat(40), source: 'index', category: id === 'shell-bit' ? 'interface' : 'x' }));
  listing.push({ id: 'agentish', name: 'Agentish', type: 'agent' });
  const fetch = async u => { reads.push(String(u)); return { ok: true, json: async () => ({ apps: listing, next_offset: null }) }; };
  const h = harness({ tweaks: ID, fetch });
  h.api.appsPanelOpen(); await nap(); await nap();
  assert.equal(reads.length, 1, 'the listing is read ahead when the menu opens');
  assert.match(reads[0], /\/wizard-os-home\/store-data\/wizard\/v1\/index\/search\?limit=100&offset=0$/);
  h.click({ apall: '' }); await nap();
  assert.deepEqual(heads(h), ['All apps', 'Installed', 'Available']);
  const html = body(h), inst = html.slice(0, html.indexOf('>Available<')), avail = html.slice(html.indexOf('>Available<'));
  assert.match(inst, /data-apopen="app-store"/, 'App Store is an installed row');
  assert.match(inst, /data-apopen="notes"/);
  assert.deepEqual([...avail.matchAll(/data-apget-app="([^"]+)" data-state="get"[^>]*>Get</g)].map(m => m[1]), ['photos', 'health'],
    'not installed, with a screen, one listing each (two listings of one app stay in the App Store), never the shell');
  assert.equal(reads.length, 1, 'read once a minute at most');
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

test('switch on: an unreachable App Store leaves Installed whole and says so under Available', async () => {
  let n = 0;
  const h = harness({ tweaks: ID, fetch: async () => (n++, { ok: false, status: 502, json: async () => ({}) }) });
  h.api.appsPanelOpen(); h.click({ apall: '' }); for (let i = 0; i < 4; i++) await nap();
  assert.match(body(h), /data-apopen="app-store"/); assert.match(body(h), /The App Store could not be reached/);
  h.click({ apback: '' }); h.click({ apall: '' }); await nap();
  assert.equal(n, 1, 'a failed read is not retried on every paint (once a minute)');
});

test('the switch is a catalogued, issue-linked shell tweak; its CSS hides the header buttons and widens the menu', () => {
  const cat = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(cat.tweaks.includes(ID)); assert.ok(!cat.defaults.includes(ID), 'off by default');
  const man = JSON.parse(readFileSync(new URL('../web/tweaks/wizard/apps-menu-list/manifest.json', import.meta.url), 'utf8'));
  assert.equal(man.id, ID); assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2271']);
  const css = readFileSync(new URL('../web/tweaks/wizard/apps-menu-list/tweak.css', import.meta.url), 'utf8');
  assert.match(css, /html\[data-tweaks~="wizard\/apps-menu-list"\] \.ap-panel \.ap-top > \.ap-ib \{ display: none; \}/);
  assert.match(css, /:not\(\[data-shell="desktop"\]\) \.ap-panel \{ width: 75%; \}/);
  for (const line of css.split('\n').filter(l => /\{/.test(l) && !/^@|^\s|^\/\*/.test(l))) assert.match(line, /^html\[data-tweaks~="wizard\/apps-menu-list"\]/, line);
});
