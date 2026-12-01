// Pick one where switches clash (wizard-ux issue 2269, switch wizard/switch-choices, off by default). Miguel, 1 Dec 2026:
// several switches claim the same spot and the loser silently does nothing, so the screen doesn't match what the list says
// is on. A manifest `choice` names the spot (catalog `choices`); with the switch on, Try new features draws each group
// as one radio row (Shell view's markup) with "Neither (the standard look)" last, a pick turns the other members off in
// one look.json write, a look set with two on keeps the newest one (`at`) and writes the others off once, and a bundle
// never brings a member whose group already has a pick. Off: nothing changes.
// Runs the real experience.js, look-sync.js and settings.js. Browser run on the phone: tests/qa-switch-choices.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { fixture } from './fixtures/tweaks.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';
import { coreClashes, coreSources, cssClashes, tweakCss } from './fixtures/switch-clashes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/switch-choices', KEY = 'wos.skin-tweaks.v1';
const BOTTOM = 'wizard/phone-bottom-tabs', PILL = 'wizard/ai-chats-pill-bar', TOP = 'wizard/top-tabs';
const CAPSULE = 'wizard/phone-bar-capsule', LIT = 'wizard/phone-bar-lit', TG = 'wizard/tg-list-header', ICON = 'wizard/search-icon';
const catalog = JSON.parse(read('web/tweaks/catalog.json'));
const manifest = id => JSON.parse(read(`web/tweaks/${id}/manifest.json`));

// ---- 1, 4: the groups, declared in the manifests and the catalog ----
// static-rule: the switch is in the catalog, off by default, linked to its issue (an inventory, not a feature)
test('the switch ships off, linked to its issue, in Settings', () => {
  const m = manifest(ID);
  assert.ok(catalog.tweaks.includes(ID));
  assert.ok(!catalog.defaults.includes(ID) && !(catalog.promotedDefaults || []).includes(ID), 'off by default');
  assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2269']);
  assert.equal(m.area, 'settings');
});

// static-rule: a manifest `choice` names a catalog group with two shipped members (an inventory of the groups)
test('the three groups of the issue, each member naming its group in its manifest', () => {
  const want = { 'ai-chats-tabs': [BOTTOM, PILL, TOP], 'phone-bar-selected': [CAPSULE, LIT], 'chats-search': [TG, ICON] };
  assert.deepEqual(Object.keys(catalog.choices), Object.keys(want));
  for (const [g, ids] of Object.entries(want)) {
    assert.ok(catalog.choices[g].name && catalog.choices[g].hint, g + ' has a name and a hint');
    assert.ok(['chats', 'phone', 'desktop', 'settings'].includes(catalog.choices[g].area), g + ' sits in a Try new features area');
    const members = catalog.tweaks.filter(id => manifest(id).choice === g);
    assert.deepEqual(members.sort(), [...ids].sort(), g);
  }
  for (const id of catalog.tweaks) { const g = manifest(id).choice; if (g !== undefined) assert.ok(Object.hasOwn(catalog.choices, g), `${id}: choice "${g}" is not in catalog choices`); }
  for (const g of Object.keys(catalog.choices)) assert.ok(catalog.tweaks.filter(id => manifest(id).choice === g).length >= 2, g + ' has two members');
});

// ---- 5: a clash is declared, never found later ----
// Existing overlaps that are one switch building on another (not two looks for one spot), reviewed for issue 2269.
const LAYERED = {
  'wizard/settings-home + wizard/try-features-menu': 'the Try new features menu entry lives on the Settings home pages (a bundle)',
  'wizard/chats-messenger-view + wizard/desktop-dials': 'both drag a column edge; the same grabbing cursor rule',
  'wizard/attention-triage + wizard/attention-votes': 'votes sit inside the triage action row',
  'wizard/ai-chats + wizard/phone-chat-bar': 'the phone chat bar fits the AI chats header on one line',
  'wizard/phone-chat-bar + wizard/twin-chats': 'twin chats draws the AI chats header the phone bar fits',
  'wizard/ai-chats + wizard/twin-chats': 'twin chats builds on the AI chats header',
  'wizard/app-rail + wizard/desktop-dials': 'the rail and the dock dial share the stage edge',
};
const sameChoice = p => { const [a, b] = p.split(' + '); const g = manifest(a).choice; return !!g && g === manifest(b).choice; };

test('the scan finds the clashes the issue measured (it reads what really decides the screen)', () => {
  const core = coreClashes(coreSources(ROOT)).map(x => x.pair);
  assert.ok(core.includes([BOTTOM, PILL].sort().join(' + ')), 'chats-listpaint.js: botOn loses to !pillOn');
  const css = cssClashes(tweakCss(ROOT, catalog.tweaks), catalog.tweaks).map(x => x.pair);
  assert.ok(css.includes([CAPSULE, LIT].sort().join(' + ')), 'phone-bar-lit removes the capsule');
  // And it flags a new one: a core read decided by another switch being off, and a rule set two ways.
  const fresh = coreClashes({ 'x.js': "const A = 'wizard/new-a';\n  const aOn = t.includes(A);\n  const bOn = t.includes('wizard/new-b');\n  const drawA = aOn && !bOn;\n" });
  assert.deepEqual(fresh.map(x => x.pair), ['wizard/new-a + wizard/new-b']);
  const ids = ['wizard/new-a', 'wizard/new-b'];
  const twice = cssClashes({ [ids[0]]: 'html[data-tweaks~="wizard/new-a"] #dock .tab { color: red }', [ids[1]]: 'html[data-tweaks~="wizard/new-b"] #dock .tab:not(#_) { color: blue }' }, ids);
  assert.deepEqual(twice.map(x => x.pair), ['wizard/new-a + wizard/new-b']);
  // A rule both switches share on purpose, or the same value twice, is not a clash.
  assert.deepEqual(cssClashes({ [ids[0]]: 'html[data-tweaks~="wizard/new-a"] .x, html[data-tweaks~="wizard/new-b"] .x { color: red }', [ids[1]]: 'html[data-tweaks~="wizard/new-b"] .y { color: red }' }, ids), []);
});

// static-rule: two switches that decide the same core read, or set one element two ways, share a manifest `choice`
test('every clash between two switches is declared as a choice (or reviewed as one building on the other)', () => {
  const found = [...coreClashes(coreSources(ROOT)), ...cssClashes(tweakCss(ROOT, catalog.tweaks), catalog.tweaks)];
  const open = found.filter(x => !sameChoice(x.pair) && !Object.hasOwn(LAYERED, x.pair));
  assert.deepEqual(open.map(x => `${x.pair} (${x.where})`), [],
    'these switches take over the same spot: give both manifests the same "choice" (catalog choices), so Try new features shows them as one pick-one row');
});

// ---- 2, 3, 4: the real experience.js ----
async function device(mix, { channel = 'latest' } = {}) {
  const f = fixture(), requested = [], events = [];
  f.host.loadTweaks = async ids => { requested.splice(0, requested.length, ...ids); };
  f.lsMap.set(KEY, JSON.stringify({ version: 1, preset: 'none', off: {}, mix, machinesHomeMoved: true }));
  f.lsMap.set('wos.channel.v1', channel);
  f.ctx.window.addEventListener = () => {};
  f.ctx.window.dispatchEvent = e => { if (e?.type === 'wos:tweak-choice') events.push([e.detail.id, e.detail.on]); return true; };
  f.ctx.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  f.ctx.AbortSignal = AbortSignal;
  f.ctx.fetch = async url => ({ ok: true, json: async () => JSON.parse(read('web/' + new URL(url).pathname.replace('/wizard-os-home/', ''))) });
  vm.runInNewContext(read('web/core/experience.js'), f.ctx);
  const E = f.ctx.window.WosExperience;
  await E.refresh();
  assert.equal(E.state.error, '');
  return { E, requested, events };
}
const has = (list, ...ids) => ids.every(id => list.includes(id));

test('switch off: nothing changes (both clashing switches load, no groups, no choice on the switches)', async () => {
  const { E, requested } = await device({ [BOTTOM]: true, [PILL]: true, [CAPSULE]: true, [LIT]: true });
  assert.ok(has(requested, BOTTOM, PILL, CAPSULE, LIT));
  assert.deepEqual(JSON.parse(JSON.stringify(E.choices)), []);
  assert.ok(E.state.tweaks.filter(t => [BOTTOM, PILL].includes(t.id)).every(t => t.on && !t.choice));
});

test('switch on: one member per group loads; the rows show it; For everyone shows no rows', async () => {
  const { E, requested } = await device({ [ID]: true, [BOTTOM]: true, [PILL]: true, [CAPSULE]: true, [LIT]: true });
  assert.equal([BOTTOM, PILL, TOP].filter(id => requested.includes(id)).length, 1, 'one AI chats tabs switch');
  assert.equal([CAPSULE, LIT].filter(id => requested.includes(id)).length, 1, 'one selected-tab look');
  const rows = Object.fromEntries(E.choices.map(c => [c.id, c]));
  assert.deepEqual(Object.keys(rows), ['ai-chats-tabs', 'phone-bar-selected', 'chats-search']);
  assert.ok(requested.includes(rows['ai-chats-tabs'].picked), 'the row shows the one that loads');
  assert.equal(rows['chats-search'].picked, '', 'Neither');
  assert.deepEqual([...rows['ai-chats-tabs'].members.map(m => m.id)].sort(), [BOTTOM, PILL, TOP].sort());
  const st = E.state.tweaks.filter(t => t.choice === 'ai-chats-tabs');
  assert.deepEqual([...st.filter(t => t.on).map(t => t.id)], [rows['ai-chats-tabs'].picked]);
  const stable = await device({ [ID]: true, [BOTTOM]: true, [PILL]: true }, { channel: 'stable' });
  assert.equal(stable.E.choices.length, 0);
});

test('a pick turns it on and every other member off; Neither turns them all off', async () => {
  const { E, requested, events } = await device({ [ID]: true, [PILL]: true });
  await E.choose('ai-chats-tabs', BOTTOM);
  assert.ok(requested.includes(BOTTOM) && !requested.includes(PILL) && !requested.includes(TOP));
  assert.equal(E.choices.find(c => c.id === 'ai-chats-tabs').picked, BOTTOM);
  assert.deepEqual(events.filter(([, on]) => on).map(([id]) => id), [BOTTOM], 'one on');
  assert.ok(has(events.filter(([, on]) => !on).map(([id]) => id), PILL, TOP), 'the others off (shared through look sync)');
  assert.equal(E.mix[BOTTOM], true); assert.notEqual(E.mix[PILL], true);
  await E.choose('ai-chats-tabs', '');
  assert.ok(![BOTTOM, PILL, TOP].some(id => requested.includes(id)), 'the standard look');
  assert.equal(E.choices.find(c => c.id === 'ai-chats-tabs').picked, '');
  // A chat card's switch (toggle) on a member is a pick too.
  await E.toggle(LIT); await E.toggle(CAPSULE);
  assert.ok(requested.includes(CAPSULE) && !requested.includes(LIT));
  // Not a member, or the switch off: nothing happens.
  const before = [...requested]; await E.choose('ai-chats-tabs', 'wizard/feature-groups'); assert.deepEqual(requested, before);
});

test('bundles: Matched Chats never brings a member whose group already has a pick, nor one picked away', async () => {
  // Alone, the bundle still brings its members (no other member on).
  const alone = await device({ [ID]: true, 'wizard/matched-chats': true });
  assert.ok(has(alone.requested, TG, TOP));
  // The owner's search icon wins over the bundle's TG header.
  const icon = await device({ [ID]: true, 'wizard/matched-chats': true, [ICON]: true });
  assert.ok(icon.requested.includes(ICON) && !icon.requested.includes(TG));
  assert.equal(icon.E.choices.find(c => c.id === 'chats-search').picked, ICON);
  // Picking Neither in AI chats tabs keeps the bundle's top tabs off.
  await alone.E.choose('ai-chats-tabs', '');
  assert.ok(!alone.requested.includes(TOP) && alone.requested.includes('wizard/matched-chats'));
  // Switch off: the bundle brings TG beside the icon, as today.
  const off = await device({ 'wizard/matched-chats': true, [ICON]: true });
  assert.ok(has(off.requested, ICON, TG));
});

// ---- 2, 3: look sync keeps one member on in the shared set ----
const L = (() => { const window = {}; vm.runInNewContext(read('web/core/look-sync.js'), { window, JSON, Object, Date, Math, Number, Error, setTimeout, clearTimeout }); return window.WosLookSync; })();
function lookDevice(doc, groups) {
  const box = { text: JSON.stringify(doc), puts: 0 };
  const req = async (url, init = {}) => {
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) });
    if ((init.method || 'GET') === 'GET') return reply(200, { exists: true, text: box.text, version: 'v' + box.puts });
    const body = JSON.parse(init.body); if (body.version !== 'v' + box.puts) return reply(409, { current: { exists: true, text: box.text, version: 'v' + box.puts } });
    box.puts++; box.text = body.text; return reply(200, { version: 'v' + box.puts });
  };
  const d = { mix: {}, timers: [] };
  const exp = { get mix() { return { ...d.mix }; }, adopt(m) { d.mix = { ...m }; }, get state() { return { busy: false, tweaks: [] }; }, // today's catalog has no shell view: the choice groups alone must settle
    get choices() { return groups.map(g => ({ id: g[0], members: g.slice(1).map(id => ({ id })) })); } };
  const store = new Map();
  d.sync = L.create({ req, store: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, exp, skin: { chosen: null, current: 'nebula', has: () => true, set() {} },
    later: (f, ms) => { const t = { f, ms }; d.timers.push(t); return t; }, cancel: t => { const i = d.timers.indexOf(t); if (i >= 0) d.timers.splice(i, 1); } });
  d.flush = async () => { while (d.timers.length) { await d.timers.shift().f(); for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); } };
  d.box = () => JSON.parse(box.text); d.puts = () => box.puts;
  return d;
}
const GROUPS = [['ai-chats-tabs', TOP, BOTTOM, PILL], ['phone-bar-selected', CAPSULE, LIT]];

test('a look set with two members on (today\'s boxes): the newest stays, the others are written off once', async () => {
  const doc = { version: 1, skin: null, tweaks: { [ID]: { on: true, at: 3 }, [BOTTOM]: { on: true, at: 5 }, [PILL]: { on: true, at: 9 }, [CAPSULE]: { on: true, at: 7 }, [LIT]: { on: true, at: 4 } } };
  const a = lookDevice(doc, GROUPS);
  await a.sync.sync();
  assert.ok(a.mix[PILL] && !a.mix[BOTTOM], 'the pill bar was switched on last');
  assert.ok(a.mix[CAPSULE] && !a.mix[LIT], 'the capsule was switched on last');
  a.sync.settle(); await a.flush();
  const box = a.box().tweaks;
  assert.equal(box[BOTTOM].on, false); assert.equal(box[LIT].on, false);
  assert.equal(box[PILL].on, true); assert.equal(box[CAPSULE].on, true);
  assert.equal(a.puts(), 1, 'one write fixes it');
  a.sync.settle(); await a.flush(); await a.sync.sync();
  assert.equal(a.puts(), 1, 'once');
});

test('a pick is one look.json write that turns the other members off for every device', async () => {
  const a = lookDevice({ version: 1, skin: null, tweaks: { [PILL]: { on: true, at: 9 } } }, GROUPS);
  await a.sync.sync();
  // WosExperience.choose: the others off, then the pick on (each a wos:tweak-choice).
  a.sync.tweakChoice(PILL, false); a.sync.tweakChoice(TOP, false); a.sync.tweakChoice(BOTTOM, true);
  await a.flush();
  const box = a.box().tweaks;
  assert.equal(a.puts(), 1);
  assert.deepEqual([TOP, BOTTOM, PILL].filter(id => box[id]?.on), [BOTTOM]);
  const b = lookDevice(a.box(), GROUPS); await b.sync.sync();
  assert.deepEqual(Object.keys(b.mix).filter(id => b.mix[id]), [BOTTOM], 'the other device follows');
});

test('switch off (no groups): look sync leaves two members on as they are', async () => {
  const a = lookDevice({ version: 1, skin: null, tweaks: { [BOTTOM]: { on: true, at: 5 }, [PILL]: { on: true, at: 9 } } }, []);
  await a.sync.sync(); a.sync.settle(); await a.flush();
  assert.ok(a.mix[BOTTOM] && a.mix[PILL]); assert.equal(a.puts(), 0);
});

// ---- 2: the row in Try new features (real settings.js) ----
function settingsPage({ on, grouped = false, channel = 'latest' }) {
  const tweaks = [
    { id: 'wizard/smart-inbox', name: 'Smart inbox', author: 'wizard', area: 'chats', on: false },
    { id: BOTTOM, name: 'Chat tabs at the bottom', author: 'wizard', area: 'phone', on: true, ...(on ? { choice: 'ai-chats-tabs' } : {}) },
    { id: PILL, name: 'AI chats pill bar', author: 'wizard', area: 'chats', on: !on, filedBy: 'James', ...(on ? { choice: 'ai-chats-tabs' } : {}) },
    { id: 'miguel/calm-offline', name: 'Calm offline card', author: 'miguel', area: 'phone', on: false },
    { id: ID, name: 'Pick one where switches clash', author: 'wizard', area: 'settings', on },
    ...(grouped ? [{ id: 'wizard/feature-groups', name: 'Try new features in groups', author: 'wizard', area: 'settings', on: true }] : []),
  ];
  const chosen = [];
  const choices = () => on && channel === 'latest' ? [{ id: 'ai-chats-tabs', name: 'AI chats tabs', hint: 'Where the tabs sit', area: 'chats', picked: tweaks.find(t => t.choice && t.on)?.id || '',
    members: tweaks.filter(t => t.choice).map(t => ({ id: t.id, name: t.name, description: '', author: t.author, filedBy: t.filedBy || '' })) }] : [];
  const E = { installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'miguel', busy: false, error: '', channel, locked: channel === 'stable', tweaks, active: [], shell: 'phone' },
    get choices() { return choices(); },
    choose: async (g, id) => { chosen.push([g, id]); for (const t of tweaks) if (t.choice === g) t.on = t.id === id; },
    toggle: async () => {} };
  const docEl = { dataset: { get tweaks() { return tweaks.filter(t => t.on).map(t => t.id).join(' '); } } };
  const document = { activeElement: null, documentElement: docEl, body: { appendChild() {} }, baseURI: 'https://box.test/wizard-os-home/', createElement: () => ({}), addEventListener() {}, querySelectorAll: () => [], visibilityState: 'visible' };
  const s = { console, URL, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: 'Android' }, document, location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' },
    WizCore: {}, WosExperience: E, WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    localStorage: { getItem: () => 'decline', setItem() {} }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
  s.window = s;
  vm.runInNewContext(withSettingsParts(read('web/core/settings.js')), s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', live: { ok: true } });
  const page = () => { view.focus('try-features'); return view.page === 'try-features' ? root.innerHTML : ''; };
  const tap = attrs => view.dispatch({ closest: sel => { const m = /^\[data-([a-z-]+)\]$/.exec(sel); if (!m || !(m[1] in attrs)) return null;
    const ds = {}; for (const [k, v] of Object.entries(attrs)) ds[k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v; return { dataset: ds, disabled: false, getAttribute: () => null, setAttribute() {}, querySelector: () => null }; } });
  return { page, tap, chosen };
}
const radios = html => [...html.matchAll(/data-choice-pick="([^"]*)" role="radio" aria-checked="(true|false)"[^>]*><span class="st-tx"><b>([^<]*)<\/b>/g)].map(m => ({ id: m[1], on: m[2] === 'true', name: m[3] }));

test('switch off: Try new features is today\'s list (no pick-one row, both switches as switches)', () => {
  const html = settingsPage({ on: false }).page();
  assert.doesNotMatch(html, /data-try-choice|data-choice-pick/);
  assert.match(html, new RegExp(`data-tweak-toggle="${BOTTOM}"`)); assert.match(html, new RegExp(`data-tweak-toggle="${PILL}"`));
});

test('switch on: one radio row (members A to Z, then Neither), the members leave the plain list; a tap picks', async () => {
  const h = settingsPage({ on: true });
  const html = h.page();
  assert.match(html, /<div class="tw-choice" data-try-choice="ai-chats-tabs"><div class="st-row static tw-row"><span class="st-tx"><b>AI chats tabs<\/b><small>Where the tabs sit<\/small>/);
  assert.match(html, /role="radiogroup" aria-label="AI chats tabs"/);
  assert.deepEqual(radios(html), [{ id: PILL, on: false, name: 'AI chats pill bar' }, { id: BOTTOM, on: true, name: 'Chat tabs at the bottom' }, { id: '', on: false, name: 'Neither (the standard look)' }]);
  assert.match(html, /by James/, 'who filed each');
  assert.doesNotMatch(html, new RegExp(`data-tweak-toggle="(${BOTTOM}|${PILL})"`), 'not also as switches');
  // In the flat A-to-Z list the row sits by its name.
  const order = [...html.matchAll(/<b>(AI chats tabs|Calm offline card|Pick one where switches clash|Smart inbox)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(order, ['AI chats tabs', 'Calm offline card', 'Pick one where switches clash', 'Smart inbox']);
  assert.equal(h.tap({ 'settings-feature': 'try-features', 'choice-pick': PILL, 'choice-group': 'ai-chats-tabs' }), true);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(h.chosen, [['ai-chats-tabs', PILL]]);
  assert.deepEqual(radios(h.page()).filter(r => r.on).map(r => r.id), [PILL]);
  h.tap({ 'settings-feature': 'try-features', 'choice-pick': '', 'choice-group': 'ai-chats-tabs' });
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(radios(h.page()).filter(r => r.on).map(r => r.id), ['']);
});

test('switch on with feature groups: the row sits in its area (Chats)', () => {
  const html = settingsPage({ on: true, grouped: true }).page();
  const chats = /data-try-area="chats"[^>]*><h5>Chats<\/h5>([^]*?)(?=<div class="tw-area"|$)/.exec(html)?.[1] || '';
  assert.match(chats, /data-try-choice="ai-chats-tabs"/);
  const phone = /data-try-area="phone"[^>]*><h5>Phone<\/h5>([^]*?)(?=<div class="tw-area"|$)/.exec(html)?.[1] || '';
  assert.doesNotMatch(phone, /data-choice-pick|Chat tabs at the bottom/);
});
