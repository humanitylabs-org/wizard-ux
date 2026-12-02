// Try new features sections you can see and jump to (wizard-ux issue 2288; its switch wizard/try-features-index was folded
// into wizard/feature-groups, 2 Dec 2026). Miguel, 2 Dec 2026: "make the sections more indexable ... see the headings
// easily and navigate easily between the sections". With wizard/feature-groups on, each group heading is a pinned bar with
// its count and how many are off, and one row of chips (same order) jumps to each section. Off: one list, no sections,
// nothing new. Runs the real Settings renderer and dispatch (core/settings.js).
// Browser run on the real shells (sticky, one-line chips, jumps, 390 / 1280 px): tests/qa-try-features-index.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const settings = withSettingsParts(read('web/core/settings.js'));
const GROUPS = 'wizard/feature-groups';

function harness({ on }) {
  const tweaks = [
    { id: 'wizard/skins-look-only', name: 'Skins are look only', author: 'wizard', area: 'settings', on: true },
    { id: 'miguel/archive-top', name: 'Archive on top', author: 'miguel', area: 'chats', on: false },
    { id: 'wizard/smart-inbox', name: 'Smart inbox', author: 'wizard', area: 'chats', on: true },
    { id: 'wizard/archive-hold', name: 'Archive stays archived', author: 'wizard', area: 'chats', on: false },
    { id: 'miguel/send-and-go', name: 'Send and go', author: 'miguel', area: 'desktop', on: true },
    { id: 'wizard/update-bug-reports', name: 'Tell the team about failed updates', author: 'wizard', area: 'behind-the-scenes', on: false },
    { id: GROUPS, name: 'Tidier Try new features', author: 'wizard', area: 'settings', on },
  ];
  const cat = { switches: [
    { kind: 'app', id: 'wizard-calendar:week-numbers', name: 'Week numbers', app_name: 'Calendar', on: true },
    { kind: 'app', id: 'wizard-calendar:drag-events', name: 'Drag events', app_name: 'Calendar', on: false },
  ], apps: [{ id: 'wizard-calendar', name: 'Calendar', ok: true }] };
  const fetch = async url => String(url).endsWith('store-install/_feature-switches')
    ? { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(cat)) } : { ok: false, status: 404, json: async () => ({}) };
  const toggled = [];
  const E = { lookOnly: true, installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'miguel', busy: false, error: '', channel: 'latest', locked: false, tweaks, active: [], shell: 'phone' },
    toggle: async id => { toggled.push(id); const t = tweaks.find(x => x.id === id); t.on = !t.on; } };
  const docEl = { dataset: { get tweaks() { return tweaks.filter(t => t.on).map(t => t.id).join(' '); } } };
  const document = { activeElement: null, documentElement: docEl, body: { appendChild() {} }, baseURI: 'https://box.test/wizard-os-home/',
    createElement: () => ({}), addEventListener() {}, querySelectorAll: () => [], visibilityState: 'visible' };
  const s = { console, URL, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: 'Android' }, document,
    location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' }, WizCore: {}, WosExperience: E,
    WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    localStorage: { getItem: () => 'decline', setItem() {} }, fetch, matchMedia: q => ({ matches: false, media: q }) };
  s.window = s;
  vm.runInNewContext(settings, s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', live: { ok: true } });
  const page = () => { view.focus('try-features'); return view.page === 'try-features' ? root.innerHTML : ''; };
  return { page, view, toggled, tweaks, ctx: s };
}
const tick = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
// Each switch row exactly as drawn (the rows must look as they do today).
const rows = html => [...html.matchAll(/<button type="button" class="st-row[^]*?<\/button>/g)].map(m => m[0]).sort();
const heads = html => [...html.matchAll(/<div class="tw-area tw-ix" data-try-area="([^"]+)"[^>]*><h5 class="tw-ix-h" tabindex="-1"><span>([^<]*)<\/span><small>([^<]*)<\/small><\/h5>/g)]
  .map(m => ({ key: m[1], title: m[2], count: m[3] }));
const chips = html => [...html.matchAll(/<button type="button" class="tw-chip" data-try-jump="([^"]+)"><span>([^<]*)<\/span><\/button>/g)].map(m => ({ key: m[1], title: m[2] }));
async function settled(h) { h.page(); await tick(); return h.page(); }

test('switch on: a pinned heading per group with its count and how many are off, chips in the same order', async () => {
  const html = await settled(harness({ on: true }));
  const hs = heads(html);
  assert.deepEqual(hs.map(x => x.title), ['Chats', 'Desktop', 'Settings', 'Calendar'], 'no Behind the scenes section: those switches are not rows here');
  assert.deepEqual(hs.map(x => x.count), [' · 3 · 2 off', ' · 1', ' · 2', ' · 2 · 1 off'], 'count, and "N off" only when some are off');
  assert.match(html, /<nav class="tw-jump" data-try-jump-bar aria-label="Jump to a section"><div class="tw-jump-in">/);
  assert.deepEqual(chips(html), hs.map(({ key, title }) => ({ key, title })), 'one chip per section, same order');
  assert.ok(html.indexOf('data-try-jump-bar') < html.indexOf('data-try-area'), 'the chip row comes before the sections');
});

test('switch on: the shell rows are exactly the rows drawn with it off (app switches are added)', async () => {
  const on = await settled(harness({ on: true }));
  const off = await settled(harness({ on: false }));
  const strip = list => list.filter(r => !r.includes(`"${GROUPS}"`) && !r.includes('data-chat-tweak'));
  assert.deepEqual(strip(rows(on)), strip(rows(off)));
  assert.ok(rows(off).length >= 6);
});

test('switch off: no sections, no headings, no chips', async () => {
  const html = await settled(harness({ on: false }));
  assert.doesNotMatch(html, /tw-jump|tw-ix|data-try-jump|data-try-area/);
});

test('a chip tap scrolls the page so its section sits right under the pinned chips, and focuses its heading', async () => {
  const h = harness({ on: true });
  await settled(h);
  const calls = [];
  // The page scroller: 8 px top padding (the phone sheet), its top edge at 63; the chip row is 48 px tall.
  const sc = { scrollHeight: 9000, clientHeight: 700, clientTop: 0, getBoundingClientRect: () => ({ top: 63 }), scrollBy: o => calls.push(['scrollBy', o.top, o.behavior]), style: { overflowY: 'auto', paddingTop: '8px' } };
  const list = { scrollHeight: 9000, clientHeight: 9000, parentElement: sc, style: { overflowY: 'visible', paddingTop: '0px' } };
  const area = (key, top) => ({ dataset: { tryArea: key }, parentElement: list, getBoundingClientRect: () => ({ top }), scrollIntoView: () => calls.push(['scrollIntoView', key]), querySelector: () => ({ focus: o => calls.push(['focus', key, o.preventScroll]) }) });
  const bar = { offsetHeight: 48 };
  const box = { querySelectorAll: () => [area('chats', 300), area('desktop', 2400), area('app:wizard-calendar', 5000)], querySelector: sel => sel === '[data-try-jump-bar]' ? bar : null };
  h.ctx.getComputedStyle = n => n.style;
  const tap = key => { const chip = { dataset: { tryJump: key }, closest: sel => sel === '[data-try-features]' ? box : null };
    return h.view.dispatch({ closest: sel => sel === '[data-try-jump]' ? chip : sel === '[data-settings-feature]' ? { dataset: { settingsFeature: 'try-features' } } : null }); };
  assert.equal(tap('app:wizard-calendar'), true);
  assert.deepEqual(calls, [['scrollBy', 5000 - (63 + 8 + 48), 'smooth'], ['focus', 'app:wizard-calendar', true]]);
  // Reduced motion: no smooth scroll.
  h.ctx.matchMedia = () => ({ matches: true }); calls.length = 0;
  tap('chats');
  assert.deepEqual(calls[0], ['scrollBy', 300 - 119, 'auto']);
  // No scrolling page found: the section scrolls into view on its own.
  list.parentElement = null; calls.length = 0;
  tap('desktop');
  assert.deepEqual(calls, [['scrollIntoView', 'desktop'], ['focus', 'desktop', true]]);
  assert.deepEqual(h.toggled, [], 'a chip never flips a switch');
  const sw = { dataset: { tweakToggle: 'miguel/archive-top' }, getAttribute: () => null };
  assert.equal(h.view.dispatch({ closest: sel => sel === '[data-tweak-toggle]' ? sw : sel === '[data-settings-feature]' ? { dataset: { settingsFeature: 'try-features' } } : null }), true);
  await tick();
  assert.deepEqual(h.toggled, ['miguel/archive-top']);
});
