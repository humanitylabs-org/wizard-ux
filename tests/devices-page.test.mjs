// Settings › Devices (humanitylabs-org/wizard-ux#2825, switch wizard/devices-page, off by default). James chose a
// Settings page called Devices: paired phones with name and last seen, Unpair on each phone, Pair another phone
// opening the web/phone/ pane. Runs the real settings.js and phone-connect.js against a fake Phone Setup answer.
// Browser proof on both shells: tests/qa-devices-page.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const settingsSource = withSettingsParts(fs.readFileSync(new URL('../web/core/settings.js', import.meta.url), 'utf8'));
const connectSource = fs.readFileSync(new URL('../web/core/phone-connect.js', import.meta.url), 'utf8');
const coreSource = fs.readFileSync(new URL('../web/core/core.js', import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const NOW = Date.parse('2026-12-13T12:00:00Z');
const PHONES = [
  { name: 'anas-pixel', os: 'android', online: true, last_seen: null },
  { name: 'old-iphone', os: 'iOS', online: false, last_seen: '2026-12-13T09:00:00Z' },
  { name: 'tab', os: 'android', online: false, last_seen: null },
];

async function harness({ on = true, shell = 'desktop', pane = true } = {}) {
  const calls = { pane: [], closed: 0 };
  class FixedDate extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }
  const s = { console, Map, Set, Date: FixedDate, String, Promise, JSON, Math, Object, Array, AbortController, setTimeout, clearTimeout, setImmediate, CSS: { escape: String },
    navigator: { userAgent: 'Desktop' }, location: { host: 'example.test' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  s.window = s; s.self = s;
  s.document = { activeElement: null, visibilityState: 'visible', documentElement: { dataset: { shell, tweaks: on ? 'wizard/devices-page' : '' } },
    addEventListener() {}, createElement: () => ({ style: {} }), body: { appendChild() {} } };
  s.addEventListener = () => {};
  s.WizBrand = { html: 'W' };
  s.fetch = async url => ({ ok: true, status: 200, json: async () => (String(url).includes('setup/phone')
    ? { step: 'phone_seen', wizard_url: 'https://wizard-5.example.ts.net/', device_name: 'wizard-5.example.ts.net', phones: PHONES } : {}) });
  if (pane) s.WosChatOnboarding = { openPhonePane: async o => { calls.pane.push(o); return true; } };
  vm.runInNewContext(coreSource, s);
  s.WizCore.refreshApps = async () => {};
  vm.runInNewContext(connectSource, s);
  vm.runInNewContext(settingsSource, s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell, live: { ok: true }, helpSub: 'Help', toast() {}, close: () => { calls.closed++; } });
  view.focus('phones');
  for (let i = 0; i < 6; i++) await tick();
  view.render();
  const act = (st, data = {}) => view.dispatch({ closest: sel => sel === '[data-settings-feature]' ? { dataset: { settingsFeature: 'phones' } }
    : sel === '[data-st]' ? { dataset: { st } } : sel === '[data-device]' ? { dataset: data } : null });
  return { s, root, view, act, calls };
}

test('switch off: the page is Phones & devices exactly as before (no Unpair, no Pair another phone)', async () => {
  const h = await harness({ on: false });
  assert.match(h.root.innerHTML, /Phones &amp; devices|Phones & devices/);
  assert.match(h.root.innerHTML, /Remove a device/);
  assert.match(h.root.innerHTML, /Android · Online</);
  assert.doesNotMatch(h.root.innerHTML, /Unpair|Pair another phone|Last seen|data-device-row/);
});

test('switch on: the page is Devices, one row per phone with name, kind and last seen, Unpair on each', async () => {
  const h = await harness();
  const html = h.root.innerHTML;
  assert.match(html, /<h2[^>]*>Devices<|>Devices</);
  assert.doesNotMatch(html, /Phones &amp; devices|Remove a device/);
  assert.match(html, /<b>anas-pixel<\/b><small>Android · Online now<\/small>/);
  assert.match(html, /<b>old-iphone<\/b><small>iPhone · Last seen 3 hours ago<\/small>/);
  assert.match(html, /<b>tab<\/b><small>Android · Offline<\/small>/, 'no last-seen time from the Wizard: just Offline');
  assert.equal((html.match(/data-st="device-unpair"/g) || []).length, 3);
  assert.match(html, /data-st="device-pair"[^]*Pair another phone/);
  assert.match(html, /<div class="st-group" hidden><h4>Device access<\/h4><div class="st-pc" data-phone-connect><\/div><\/div>/,
    'a paired Wizard shows the list; the component stays attached (hidden) so it keeps checking');
});

test('Unpair names the phone and leads to it on the owner\'s Tailscale account; Cancel and Back close it', async () => {
  const h = await harness();
  h.act('device-unpair', { device: 'old-iphone' });
  assert.match(h.root.innerHTML, /<h3 id="device-unpair-title">Unpair old-iphone\?<\/h3>/);
  assert.match(h.root.innerHTML, /href="https:\/\/login\.tailscale\.com\/admin\/machines\?q=old-iphone" target="_blank" rel="noopener noreferrer">Unpair in Tailscale</);
  h.act('device-unpair-cancel');
  assert.doesNotMatch(h.root.innerHTML, /device-unpair-title/);
  h.act('device-unpair', { device: 'tab' });
  assert.equal(h.view.back(), true);
  assert.doesNotMatch(h.root.innerHTML, /device-unpair-title/);
});

test('Pair another phone on the desktop opens the web/phone/ pane on its connect steps, then closes Settings', async () => {
  const h = await harness();
  h.act('device-pair');
  for (let i = 0; i < 4; i++) await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.pane)), [{ another: true }]);
  assert.equal(h.calls.closed, 1);
});

test('Pair another phone on a phone (or without the pane) shows the same phone-connect steps in place', async () => {
  for (const opts of [{ shell: 'phone' }, { pane: false }]) {
    const h = await harness(opts);
    h.act('device-pair');
    for (let i = 0; i < 4; i++) await tick();
    h.view.render();
    assert.equal(h.calls.pane.length, 0);
    assert.equal(h.calls.closed, 0);
    assert.match(h.root.innerHTML, /<div class="st-group"><h4>Device access<\/h4><div class="st-pc" data-phone-connect>/, 'the component shows for its connect-another steps');
    assert.doesNotMatch(h.root.innerHTML, /data-st="device-unpair"/);
  }
});

test('phone-connect keeps each phone\'s last_seen from Phone Setup', () => {
  const s = { console, setTimeout, clearTimeout, AbortController, JSON, Date, Promise, String, Object, Array, Math, Set, Map };
  s.window = s; s.document = { visibilityState: 'visible', addEventListener() {} }; s.addEventListener = () => {};
  vm.runInNewContext(connectSource, s);
  const v = s.WizPhoneConnect.norm({ step: 'phone_seen', wizard_url: 'https://w.example.ts.net/', phones: PHONES });
  assert.deepEqual(JSON.parse(JSON.stringify(v.phones.map(p => p.last_seen))), ['', '2026-12-13T09:00:00Z', '']);
});
