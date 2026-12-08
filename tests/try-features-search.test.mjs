// Search within Try new features (wizard-ux issue 2565, switch wizard/try-features-search, off by default). James,
// 8 Dec 2026: "search at the top of that section to search within try new features", not the main Settings search.
// Runs the real Settings renderer, its paint hooks and its input dispatch (core/settings.js) on a small DOM: the field
// sits on top of the page; typing narrows the rows by name, description, switch id or area/group name; empty groups,
// their jump chips and counts follow; nothing matching shows "No features match"; a flip keeps the text and the list;
// leaving the page clears it; the text never flips a switch. Off: no field and the page's markup as before.
// Browser run on the real phone and desktop shells: tests/qa-try-features-search.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const settings = withSettingsParts(read('web/core/settings.js'));
const ID = 'wizard/try-features-search', GROUPS = 'wizard/feature-groups';

function harness({ on, groups = false }) {
  const tweaks = [
    { id: 'wizard/skins-look-only', name: 'Skins are look only', author: 'wizard', area: 'settings', on: true },
    { id: 'wizard/chats-double-tap', name: 'Double-tap Chats for Inbox', description: 'Tap the Chats tab twice to go back to the top.', author: 'wizard', area: 'chats', on: false },
    { id: 'wizard/smart-inbox', name: 'Smart inbox', description: 'Only what needs you, in one list.', author: 'wizard', area: 'chats', on: false },
    { id: 'miguel/send-and-go', name: 'Send and go', author: 'miguel', area: 'desktop', on: true },
    { id: 'miguel/calm-offline', name: 'Calm offline card', description: 'A quiet card while the box is away.', author: 'miguel', area: 'phone', on: false },
    { id: ID, name: 'Search Try new features', author: 'wizard', area: 'settings', on },
    { id: GROUPS, name: 'Tidier Try new features', author: 'wizard', area: 'settings', on: groups },
  ];
  const toggled = [];
  const E = { lookOnly: true, installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'james', busy: false, error: '', channel: 'latest', locked: false, tweaks, active: [], shell: 'phone' },
    toggle: async id => { toggled.push(id); const t = tweaks.find(x => x.id === id); t.on = !t.on; } };
  const doc = createDocument();
  // The view reads the focused element's attributes to put the focus back after a repaint.
  const proto = Object.getPrototypeOf(doc.body);
  if (!('attributes' in proto)) Object.defineProperty(proto, 'attributes', { get() { return [...this.attrs].map(([name, value]) => ({ name, value })); } });
  Object.defineProperty(doc.documentElement, 'dataset', { get: () => ({ tweaks: tweaks.filter(t => t.on).map(t => t.id).join(' ') }) });
  const fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  const s = { console, URL, setTimeout, clearTimeout, CSS: { escape: String }, navigator: { userAgent: 'Android' }, document: doc,
    location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' }, WizCore: {}, WosExperience: E,
    WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    localStorage: { getItem: () => 'decline', setItem() {} }, fetch, addEventListener() {}, removeEventListener() {} };
  s.window = s;
  vm.runInNewContext(settings, s);
  const root = doc.createElement('div'); doc.body.appendChild(root);
  const view = s.WosSettings.mount(root, { shell: 'phone', live: { ok: true } });
  const box = () => root.querySelector('[data-try-features]');
  const shown = () => [...box().querySelectorAll('[data-tweak-toggle]')].filter(n => !n.hidden && !n.closest('[hidden]')).map(n => n.dataset.tweakToggle);
  const type = text => { const f = box().querySelector('[data-try-search]'); f.value = text; f.dispatchEvent({ type: 'input', bubbles: true }); };
  return { view, root, box, shown, type, toggled, tweaks, repaint: () => view.render(true) };
}
const tick = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
const none = h => { const p = h.box().querySelector('[data-try-none]'); return p && !p.hidden ? p.textContent : null; };

test('switch off: no search field and the same page as without this change', async () => {
  const h = harness({ on: false });
  h.view.focus('try-features'); await tick();
  assert.ok(h.box(), 'Try new features is open');
  assert.equal(h.box().querySelector('[data-try-search]'), null);
  assert.equal(h.box().querySelector('[data-try-none]'), null);
  assert.equal(h.shown().length, 7, 'every row shows');
});

test('switch on: the field is first on the page; a word from a name keeps only matching rows, on this page', async () => {
  const h = harness({ on: true });
  h.view.focus('try-features'); await tick();
  const first = h.box().firstElementChild;
  assert.ok(first.matches('.st-search') && first.querySelector('[data-try-search]'), 'the field is the first thing on the page, in the Settings search style');
  assert.equal(h.shown().length, 7);
  h.type('DOUBLE');
  assert.deepEqual(h.shown(), ['wizard/chats-double-tap'], 'any case');
  assert.equal(h.view.page, 'try-features', 'still on Try new features');
  h.type('twice');
  assert.deepEqual(h.shown(), ['wizard/chats-double-tap'], 'a word only in a description');
  h.type('calm-offline');
  assert.deepEqual(h.shown(), ['miguel/calm-offline'], 'a switch id');
  h.type('desktop');
  assert.deepEqual(h.shown(), ['miguel/send-and-go'], 'an area name (one list)');
  h.type('');
  assert.equal(h.shown().length, 7, 'empty text shows the whole page');
  assert.equal(none(h), null);
  assert.deepEqual(h.toggled, [], 'searching never flips a switch');
});

test('switch on: no match shows one line and no rows; a flip keeps the text and the list; leaving clears it', async () => {
  const h = harness({ on: true });
  h.view.focus('try-features'); await tick();
  h.type('zqxj');
  assert.deepEqual(h.shown(), []);
  assert.equal(none(h), 'No features match “zqxj”');
  h.type('inbox');
  assert.deepEqual(h.shown(), ['wizard/chats-double-tap', 'wizard/smart-inbox']);
  assert.equal(none(h), null);
  h.box().querySelector('[data-tweak-toggle="wizard/smart-inbox"]').click(); await tick();
  h.repaint();
  assert.deepEqual(h.toggled, ['wizard/smart-inbox'], 'the flip saves');
  assert.equal(h.box().querySelector('[data-try-search]').value, 'inbox', 'the text stays after the repaint');
  assert.deepEqual(h.shown(), ['wizard/chats-double-tap', 'wizard/smart-inbox'], 'the filtered list stays, in its order');
  assert.equal(h.box().querySelector('[data-tweak-toggle="wizard/smart-inbox"]').getAttribute('aria-checked'), 'true');
  h.view.back(); h.view.focus('try-features'); await tick();
  assert.equal(h.box().querySelector('[data-try-search]').value, '', 'a new visit starts empty');
  assert.equal(h.shown().length, 7);
});

test('switch on with groups: empty groups and their chips hide; headings count the rows left', async () => {
  const h = harness({ on: true, groups: true });
  h.view.focus('try-features'); await tick();
  const areas = () => [...h.box().querySelectorAll('[data-try-area]')].filter(g => !g.hidden).map(g => `${g.dataset.tryArea}${g.querySelector('.tw-ix-h small')?.textContent || ''}`);
  const chips = () => [...h.box().querySelectorAll('[data-try-jump]')].filter(c => !c.hidden).map(c => c.dataset.tryJump);
  assert.ok(h.box().querySelector('.st-search').nextElementSibling.matches('h4'), 'the field is above the heading and the jump chips');
  assert.deepEqual(areas(), ['chats · 2 · 2 off', 'phone · 1 · 1 off', 'desktop · 1', 'settings · 3']);
  h.type('double');
  assert.deepEqual(areas(), ['chats · 1 · 1 off']);
  assert.deepEqual(chips(), ['chats']);
  h.type('chats');
  assert.deepEqual(h.shown(), ['wizard/chats-double-tap', 'wizard/smart-inbox'], 'a group name matches its rows');
  h.type('zqxj');
  assert.deepEqual(areas(), [], 'no groups');
  assert.ok(h.box().querySelector('[data-try-jump-bar]').hidden);
  assert.equal(none(h), 'No features match “zqxj”');
  h.type('');
  assert.deepEqual(areas(), ['chats · 2 · 2 off', 'phone · 1 · 1 off', 'desktop · 1', 'settings · 3']);
});
