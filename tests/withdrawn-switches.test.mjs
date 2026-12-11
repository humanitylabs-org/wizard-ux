// Withdrawn switches leave Try new features at once (Miguel, 11 Dec 2026): Settings asks the App Manager's
// store-install/_withdrawn-switches and hides a withdrawn switch that is off; one that is on stays so its owner can
// turn it off; an App Manager without the route hides nothing. Runs the real Settings renderer (core/settings.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const settings = withSettingsParts(fs.readFileSync(new URL('../web/core/settings.js', import.meta.url), 'utf8'));

function harness({ withdrawn = null } = {}) {
  const tweaks = [
    { id: 'wizard/tg-sizing', name: 'TG style sizing', author: 'wizard', area: 'chats', on: false },
    { id: 'wizard/matched-chats', name: 'Matched pair', author: 'wizard', area: 'chats', on: true },
    { id: 'wizard/working-in-inbox', name: 'Working chats in Inbox', author: 'wizard', area: 'chats', on: false },
  ];
  const fetched = [];
  const fetch = async (url, init = {}) => {
    fetched.push(String(url));
    if (String(url) === '/wizard-os-home/store-install/_withdrawn-switches' && withdrawn)
      return { ok: true, status: 200, json: async () => ({ withdrawn }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const E = { lookOnly: true, installedReady: true, installed: async () => [], defaults: async () => ({}),
    state: { owner: 'miguel', busy: false, error: '', channel: 'latest', locked: false, tweaks, active: [], shell: 'phone' },
    toggle: async () => {} };
  const document = { activeElement: null, documentElement: { dataset: { tweaks: '' } }, body: { appendChild() {} },
    baseURI: 'https://box.test/wizard-os-home/', createElement: () => ({}), addEventListener() {}, querySelectorAll: () => [],
    visibilityState: 'visible' };
  const s = { console, URL, setTimeout, clearTimeout, Date, CSS: { escape: String }, navigator: { userAgent: 'Android' }, document,
    location: { host: 'box.test', href: 'https://box.test/wizard-os-home/' }, WizCore: {}, WosExperience: E,
    WosSkin: { current: 'nebula', list: [], families: [], familyOf: () => 'wizard' }, WosMySkin: { recipes: [], active: null, previews: [], on() {} },
    localStorage: { getItem: () => 'decline', setItem() {} }, fetch };
  s.window = s;
  vm.runInNewContext(settings, s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell: 'phone', live: { ok: true } });
  const page = () => { view.focus('try-features'); return root.innerHTML; };
  return { page, fetched };
}
const tick = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
const names = html => [...html.matchAll(/data-tweak-toggle="[^"]*"[^>]*><span class="st-tx"><b>([^<]*)<\/b>/g)].map(m => m[1]).sort();

test('a withdrawn switch that is off leaves Try new features; one that is on stays', async () => {
  const h = harness({ withdrawn: ['wizard/tg-sizing', 'wizard/matched-chats'] });
  h.page(); await tick();
  assert.deepEqual(names(h.page()), ['Matched pair', 'Working chats in Inbox']);
  assert.ok(h.fetched.includes('/wizard-os-home/store-install/_withdrawn-switches'));
});

test('an App Manager without the route hides nothing, and the list is not asked again within 30 s', async () => {
  const h = harness();
  h.page(); await tick(); h.page(); await tick();
  assert.deepEqual(names(h.page()), ['Matched pair', 'TG style sizing', 'Working chats in Inbox']);
  assert.equal(h.fetched.filter(u => u.endsWith('_withdrawn-switches')).length, 1);
});
