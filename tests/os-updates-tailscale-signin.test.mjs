// About & updates on a Wizard signed out of Tailscale (humanitylabs-org/wizard-ux#2518): the App Manager refuses
// `_updates` because it can't tell who the owner is, so the section offers the Tailscale sign-in Phone Setup already
// has (core/phone-connect.js) instead of a Try again that keeps failing, and loads by itself once signed in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const pcSrc = readFileSync(new URL('../web/core/phone-connect.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const SIGNIN = 'https://login.tailscale.com/a/2518abc';
const NO_OWNER = { error: 'store installs need Tailscale (no owner login known)' };
const STATUS = { mode: 'ask', chosen: true, channel: 'stable', installed: '0.3.613', latest: '0.3.613', update_available: false, unpinned: false, checked: true, installing: false };

async function load(box) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    const u = String(url), method = opts.method || 'GET'; calls.push({ url: u, method });
    const [status, body] = u.endsWith('/store-install/_updates') ? box.updates : u.startsWith('/wizard/v1/setup/phone') ? box.phone : [404, {}];
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  // The Settings section is on screen, so the sign-in wait looks again by itself.
  const shown = { getClientRects: () => [1] };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' }, visibilityState: 'visible',
    querySelectorAll: sel => (sel === '[data-osu-group]' ? [shown] : []), addEventListener() {} };
  const window = { WosSettings: { register() {}, refresh() {} }, addEventListener() {} };
  if (box.phoneConnect !== false) new Function('window', 'document', 'fetch', 'addEventListener', pcSrc)(window, document, fetch, () => {});
  new Function('window', 'document', 'fetch', 'location', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' });
  await settle();
  return { U: window.WosUpdates, calls };
}
const btn = osu => ({ closest: sel => (sel === '[data-osu]' ? { dataset: { osu } } : null) });

test('fails on main: a 403 with a Phone Setup sign-in link offers Sign in to Tailscale with that link, no Try again', async () => {
  const { U, calls } = await load({ updates: [403, NO_OWNER], phone: [200, { step: 'signin', auth_url: SIGNIN, this_device: 'wizard-mac' }] });
  const h = U.html();
  assert.ok(calls.some(c => c.url === '/wizard/v1/setup/phone' && c.method === 'GET'), 'asks Phone Setup once');
  assert.match(h, /<b>This Wizard is signed out of Tailscale\.<\/b>/);
  assert.match(h, /Sign in to manage updates and reach Wizard from your phone\. Approve the device called <b>wizard-mac<\/b>\./);
  assert.ok(h.includes(`<a class="st-wide wz-button primary" data-osu="ts-signin" href="${SIGNIN}" target="_blank" rel="noopener noreferrer">Sign in to Tailscale</a>`), h);
  assert.doesNotMatch(h, /data-osu="retry"|Try again|could not be verified/);
  // Tapped: the link leaves on its own, and the section waits for the sign-in.
  assert.equal(U.act(btn('ts-signin'), {}), true);
  await new Promise(r => setTimeout(r, 80));
  const w = U.html();
  assert.match(w, /Waiting for the sign-in in your browser…/);
  assert.match(w, />Open the sign-in page again<\/a>/);
});

test('when Phone Setup turns signed in, the server section loads without a tap', async () => {
  const box = { updates: [403, NO_OWNER], phone: [200, { step: 'signin', auth_url: SIGNIN, this_device: 'wizard-mac' }] };
  const { U } = await load(box);
  assert.match(U.html(), /signed out of Tailscale/);
  box.phone = [200, { step: 'serving', wizard_url: 'https://wizard-mac.example.ts.net', this_device: 'wizard-mac' }];
  box.updates = [200, STATUS];
  await new Promise(r => setTimeout(r, 3400)); await settle();
  const h = U.html();
  assert.equal(U.issue, '');
  assert.match(h, /WizardOS \(server\) 0\.3\.613/);
  assert.doesNotMatch(h, /signed out of Tailscale|data-osu="retry"/);
});

test('a 403 without a sign-in link keeps the old text, shows the App Manager’s reason and Try again', async () => {
  for (const box of [
    { updates: [403, { error: 'owner only' }], phone: [403, { error: 'owner only' }] },
    { updates: [403, { error: 'owner only' }], phone: [200, { step: 'serving', wizard_url: 'https://w.example.ts.net' }] },
    { updates: [403, { error: 'owner only' }], phone: [200, { step: 'off', error: 'tailscale_not_installed' }] },
    { updates: [403, { error: 'owner only' }], phoneConnect: false, phone: [404, {}] },
  ]) {
    const { U } = await load(box);
    const h = U.html();
    assert.match(h, /Sign in as this Wizard’s owner to manage server updates\./);
    assert.match(h, /<p class="st-hint" data-osu-why>Reason: this device isn’t signed in as this Wizard’s owner \(owner only\)\.<\/p>/);
    assert.match(h, /data-osu="retry"/);
    assert.doesNotMatch(h, /signed out of Tailscale|ts-signin|ts-start/);
  }
});

test('Tailscale off (no link yet): Sign in to Tailscale runs Phone Setup’s start', async () => {
  const box = { updates: [403, NO_OWNER], phone: [200, { step: 'off', this_device: 'wizard-mac' }] };
  const { U, calls } = await load(box);
  const h = U.html();
  assert.match(h, /signed out of Tailscale/);
  assert.match(h, /<button type="button" class="st-wide wz-button primary" data-osu="ts-start">Sign in to Tailscale<\/button>/);
  box.phone = [200, { step: 'signin', auth_url: SIGNIN, this_device: 'wizard-mac' }];
  assert.equal(U.act(btn('ts-start'), {}), true);
  await settle();
  assert.ok(calls.some(c => c.url === '/wizard/v1/setup/phone/start' && c.method === 'POST'));
});

test('the start’s own answer opens the sign-in, even when the next status read fails', async () => {
  const box = { updates: [403, NO_OWNER], phone: [200, { step: 'off', this_device: 'wizard-mac' }] };
  const { U } = await load(box);
  box.phone = [200, { step: 'signin', auth_url: SIGNIN, this_device: 'wizard-mac' }];   // what start answers
  U.act(btn('ts-start'), {});
  await settle();
  box.phone = [502, {}];   // later status reads fail
  const h = U.html();
  assert.match(h, /Waiting for the sign-in in your browser…/);
  assert.match(h, />Open the sign-in page again<\/a>/);
  assert.doesNotMatch(h, /Starting Tailscale…/);
});

test('a Tailscale error after the sign-in link is not taken for a sign-in', async () => {
  const box = { updates: [403, NO_OWNER], phone: [200, { step: 'signin', auth_url: SIGNIN, this_device: 'wizard-mac' }] };
  const { U } = await load(box);
  box.phone = [200, { step: 'off', error: 'helper_error' }];
  await new Promise(r => setTimeout(r, 3400)); await settle();
  const h = U.html();
  assert.doesNotMatch(h, /Finishing setup|Signed in to Tailscale|signed out of Tailscale/);
  assert.match(h, /Reason: this Wizard isn’t signed in to Tailscale, so it can’t tell who its owner is/);
  assert.match(h, /data-osu="retry"/);
});
