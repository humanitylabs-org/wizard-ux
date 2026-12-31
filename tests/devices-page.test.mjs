// Settings › Devices (humanitylabs-org/wizard-ux#2825, on for everyone since 15 Dec 2026). James chose a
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

async function harness({ shell = 'desktop', pane = true, answer = null, banner = false, tweaks = '' } = {}) {
  const calls = { pane: [], closed: 0, posts: [], toasts: [] };
  class FixedDate extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }
  const s = { console, Map, Set, Date: FixedDate, String, Promise, JSON, Math, Object, Array, AbortController, setTimeout, clearTimeout, setImmediate, CSS: { escape: String },
    navigator: { userAgent: 'Desktop' }, location: { host: 'example.test' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  s.window = s; s.self = s;
  s.document = { activeElement: null, visibilityState: 'visible', documentElement: { dataset: { shell, tweaks } },
    addEventListener() {}, createElement: () => ({ style: {} }), body: { appendChild() {} } };
  s.addEventListener = () => {};
  s.WizBrand = { html: 'W' };
  s.fetch = async (url, o = {}) => (o.method === 'POST' && calls.posts.push(String(url)), { ok: true, status: 200, json: async () => (String(url).includes('setup/phone')
    ? (answer || { step: 'phone_seen', wizard_url: 'https://wizard-5.example.ts.net/', device_name: 'wizard-5.example.ts.net', phones: PHONES }) : {}) });
  // The onboarding's three steps (core/phone-banner.js), ready on the desktop shell's top window.
  if (banner) s.WizPhoneBanner = { ready: true, mount: () => true, unmount() {} };
  if (pane) s.WosChatOnboarding = { openPhonePane: async o => { calls.pane.push(o); return true; } };
  vm.runInNewContext(coreSource, s);
  s.WizCore.refreshApps = async () => {};
  vm.runInNewContext(connectSource, s);
  vm.runInNewContext(settingsSource, s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell, live: { ok: true }, helpSub: 'Help', toast: (icon, text) => calls.toasts.push(text), close: () => { calls.closed++; } });
  view.focus('phones');
  for (let i = 0; i < 6; i++) await tick();
  view.render();
  const act = (st, data = {}) => view.dispatch({ closest: sel => sel === '[data-settings-feature]' ? { dataset: { settingsFeature: 'phones' } }
    : sel === '[data-st]' ? { dataset: { st } } : sel === '[data-device]' ? { dataset: data } : null });
  return { s, root, view, act, calls };
}

test('the page is Devices, one row per phone with name, kind and last seen, Unpair on each', async () => {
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

// Turn off device access (wizard-ux issue 3336): a box whose installer runs Tailscale can't turn it off, so Settings
// leads to Tailscale and never resets or claims it did. Browser proof: tests/qa-devices-page.cjs case desktop-host.
test('host-managed box: Turn off device access leads to Tailscale, with no reset and no claim', async () => {
  for (const shell of ['desktop', 'phone']) {
    const h = await harness({ shell, answer: { step: 'phone_seen', managed: 'host', wizard_url: 'https://wizard-5.example.ts.net/', phones: PHONES } });
    assert.match(h.root.innerHTML, /Turn off device access[^]*Remove devices in Tailscale\. Your chats stay here\./);
    assert.doesNotMatch(h.root.innerHTML, /Disconnects this Wizard/);
    h.act('phones-off');
    const sheet = h.root.innerHTML.slice(h.root.innerHTML.indexOf('phones-off-title'));
    assert.match(sheet, /<h3 id="phones-off-title">Turn off device access<\/h3>/);
    assert.match(sheet, /This Wizard can’t turn off device access by itself\. Your devices reach it through your Tailscale account: remove the ones that should lose access in Tailscale\. Your chats stay here\./);
    assert.match(sheet, /href="https:\/\/login\.tailscale\.com\/admin\/machines" target="_blank" rel="noopener noreferrer">Open Tailscale</);
    assert.doesNotMatch(sheet, /data-st="phones-off-confirm"|loses access/);
    h.act('phones-off-confirm'); // a sheet drawn before the box said so: still no reset
    h.act('phones-off-go');
    await new Promise(r => setTimeout(r, 5));
    assert.doesNotMatch(h.root.innerHTML, /phones-off-title/, 'the sheet closes when the link is followed');
    assert.deepEqual(h.calls.posts, []);
    assert.deepEqual(h.calls.toasts, []);
  }
});

test('box with the helper: Turn off device access resets and says so, as before', async () => {
  const h = await harness();
  assert.match(h.root.innerHTML, /Disconnects this Wizard from Tailscale\. Your chats stay here\./);
  h.act('phones-off');
  assert.match(h.root.innerHTML, /<h3 id="phones-off-title">Turn off device access\?<\/h3><p id="phones-off-text">Every device loses access to this Wizard until you connect one again\. Your chats stay here\.<\/p>/);
  assert.doesNotMatch(h.root.innerHTML, /Open Tailscale/);
  h.act('phones-off-confirm');
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(h.calls.posts.length, 1);
  assert.match(h.calls.posts[0], /\/wizard\/v1\/setup\/phone\/reset$/);
  assert.deepEqual(h.calls.toasts, ['Device access is off']);
});

// Switch wizard/devices-setup-steps (wizard-ux issue 2980): before a phone opened this Wizard the desktop page is the
// onboarding's three steps, and the Settings list says Not set up / Setting up instead of Off. Browser proof:
// tests/qa-devices-page.cjs cases mac, mac-switch-off, phone-off.
const ON = 'wizard/devices-setup-steps';
const STEPS_HOST = /<p class="st-setup-note">Phone access isn’t set up yet\.<\/p><div class="st-steps" data-devices-steps><\/div>/;
for (const [step, row] of [['off', 'Not set up'], ['signin', 'Setting up'], ['https', 'Setting up'], ['serving', 'Setting up']]) {
  test(`desktop, box at ${step}: the three steps, row ${row}`, async () => {
    const h = await harness({ tweaks: ON, banner: true, answer: { step, phones: [], wizard_url: step === 'serving' ? 'https://wizard-5.example.ts.net/' : null } });
    assert.match(h.root.innerHTML, STEPS_HOST);
    assert.doesNotMatch(h.root.innerHTML, /Your phones|Connect a device/);
    assert.equal(h.s.WosSettings.pageSubtitle('phones'), row);
  });
}

test('desktop, serving with phones already listed: today\'s phone list stays (Unpair kept)', async () => {
  const h = await harness({ tweaks: ON, banner: true, answer: { step: 'serving', phones: PHONES, wizard_url: 'https://wizard-5.example.ts.net/' } });
  assert.doesNotMatch(h.root.innerHTML, /data-devices-steps/);
  assert.match(h.root.innerHTML, /Your phones/);
});

test('phone_seen: today\'s page, no steps host', async () => {
  const h = await harness({ tweaks: ON, banner: true });
  assert.doesNotMatch(h.root.innerHTML, /data-devices-steps/);
  assert.equal(h.s.WosSettings.pageSubtitle('phones'), '3 devices');
});

test('phone shell, box at off: today\'s page, the row says Not set up (never Off)', async () => {
  const h = await harness({ tweaks: ON, shell: 'phone', banner: true, answer: { step: 'off', phones: [] } });
  assert.doesNotMatch(h.root.innerHTML, /data-devices-steps/);
  assert.match(h.root.innerHTML, /data-phone-connect/);
  assert.equal(h.s.WosSettings.pageSubtitle('phones'), 'Not set up');
});

test('no three-step panel here (a pinned app\'s frame): today\'s page', async () => {
  const h = await harness({ tweaks: ON, answer: { step: 'off', phones: [] } });
  assert.doesNotMatch(h.root.innerHTML, /data-devices-steps/);
  assert.equal(h.s.WosSettings.pageSubtitle('phones'), 'Not set up');
});

for (const [step, row] of [['off', 'Off'], ['signin', 'Setting up'], ['serving', 'On']]) {
  test(`switch off, box at ${step}: today's page and row (${row})`, async () => {
    const h = await harness({ banner: true, answer: { step, phones: [], wizard_url: step === 'serving' ? 'https://wizard-5.example.ts.net/' : null } });
    assert.doesNotMatch(h.root.innerHTML, /data-devices-steps|Phone access isn’t set up yet/);
    assert.match(h.root.innerHTML, /<h4>Device access<\/h4><div class="st-pc" data-phone-connect>/);
    assert.equal(h.s.WosSettings.pageSubtitle('phones'), row);
  });
}
