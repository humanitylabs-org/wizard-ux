// ux#2979: every place that connects a phone (the banner and onboarding pane, Settings › Devices, the Setup app) asks
// the box the same way, WizPhoneConnect.boxApi(): the Agent Service first; on a Mac before its Tailscale sign-in the
// Service answers 'unavailable' and the Mac setup page (/wizard/mac-setup/phone, the Mac window's door) answers a
// real step, which is then used for status and start. Reset is always the Service's. Runs the real phone-connect.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web/core/phone-connect.js', import.meta.url), 'utf8');

// A fake box: `service` and `mac` are what each answers (a status number for an HTTP error, null for 404).
function box({ service, mac }) {
  const requests = [];
  const reply = a => a == null ? { ok: false, status: 404, json: async () => ({}) }
    : typeof a === 'number' ? { ok: false, status: a, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ ...a }) };
  const s = { console, setTimeout, clearTimeout, AbortController, JSON, Date, Promise, String, Object, Array, Math, Set, Map, URL, encodeURIComponent };
  s.window = s;
  s.document = { visibilityState: 'visible', addEventListener() {}, createElement: () => ({}), body: { appendChild() {} } };
  s.addEventListener = () => {};
  s.fetch = async (url, init = {}) => {
    requests.push((init.method || 'GET') + ' ' + url);
    if (url.startsWith('/wizard/mac-setup/phone')) return reply(f.mac);
    if (url.startsWith('/wizard/v1/setup/phone')) return reply(f.service);
    return reply(null);
  };
  const f = { s, requests, service, mac };
  vm.runInNewContext(source, s);
  f.PC = s.WizPhoneConnect;
  return f;
}

test('Service unavailable, Mac setup off: boxApi answers the Mac setup and starts there; reset goes to the Service', async () => {
  const b = box({ service: { step: 'unavailable', error: null, phones: [] }, mac: { step: 'off', signin: false, phones: [] } });
  assert.equal(typeof b.PC.boxApi, 'function', 'WizPhoneConnect.boxApi exists');
  const api = b.PC.boxApi();
  const r = await api('status');
  assert.equal(r.kind, 'ok');
  assert.equal(r.data.step, 'off', 'the Mac setup\'s answer, not the Service\'s unavailable');
  assert.deepEqual(b.requests, ['GET /wizard/v1/setup/phone', 'GET /wizard/mac-setup/phone']);
  b.requests.length = 0;
  await api('start');
  assert.deepEqual(b.requests, ['POST /wizard/mac-setup/phone/start'], 'once the Mac setup answered, start goes there');
  b.requests.length = 0;
  await api('reset');
  assert.deepEqual(b.requests, ['POST /wizard/v1/setup/phone/reset'], 'reset is always the Service\'s');
});

test('Service has a real step: boxApi returns it and never asks the Mac setup', async () => {
  const b = box({ service: { step: 'serving', wizard_url: 'https://w.tail1.ts.net', phones: [] }, mac: { step: 'off' } });
  const r = await b.PC.boxApi()('status');
  assert.equal(r.data.step, 'serving');
  assert.deepEqual(b.requests, ['GET /wizard/v1/setup/phone']);
});

test('both unavailable or missing: the Service\'s answer stays; the page shows the plain note', async () => {
  const b = box({ service: { step: 'unavailable' }, mac: null });
  const r = await b.PC.boxApi()('status');
  assert.equal(r.data.step, 'unavailable');
  const c = box({ service: null, mac: { step: 'unavailable' } });
  assert.equal((await c.PC.boxApi()('status')).kind, 'missing');
});

test('the Mac door goes away (404): boxApi asks the Service again', async () => {
  const b = box({ service: { step: 'unavailable' }, mac: { step: 'signin', signin_url: 'https://login.tailscale.com/a/x' } });
  const api = b.PC.boxApi();
  assert.equal((await api('status')).data.step, 'signin');
  b.mac = null; b.service = { step: 'serving', wizard_url: 'https://w.tail1.ts.net' };
  assert.equal((await api('status')).data.step, 'serving');
});

test('a custom Service base path (the Setup app) keeps the fallback', async () => {
  const b = box({ service: { step: 'unavailable' }, mac: { step: 'off' } });
  assert.equal((await b.PC.boxApi('/wizard/v1/setup/phone')('status')).data.step, 'off');
});

test('the component\'s default API is boxApi: Settings (no api given) shows Sign in to Tailscale, not the note', async () => {
  const b = box({ service: { step: 'unavailable', error: null }, mac: { step: 'off', phones: [] } });
  const pc = b.PC.create({ active: () => false, startLabel: 'Sign in to Tailscale' });
  const el = { innerHTML: '', dataset: {}, isConnected: true, classList: { add() {} }, setAttribute() {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  pc.attach(el); pc.refresh();
  for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0));
  assert.match(el.innerHTML, /data-pc="start"[^>]*>Sign in to Tailscale/);
  assert.doesNotMatch(el.innerHTML, /can’t be set up/);
});

// wizard-ux issue 3336: only `managed: 'host'` says Wizard can't turn device access off on this box.
test('managed stays in the view; a Mac setup answer (no helper there) is host-managed; a helper box is not', async () => {
  const host = box({ service: { step: 'serving', managed: 'host', wizard_url: 'https://w.tail1.ts.net' }, mac: null });
  assert.equal(host.PC.norm((await host.PC.boxApi()('status')).data).managed, 'host');
  const helper = box({ service: { step: 'serving', wizard_url: 'https://w.tail1.ts.net' }, mac: null });
  assert.equal(helper.PC.norm((await helper.PC.boxApi()('status')).data).managed, '');
  const mac = box({ service: { step: 'unavailable' }, mac: { step: 'off' } });
  const api = mac.PC.boxApi();
  assert.equal(mac.PC.norm((await api('status')).data).managed, 'host');
  mac.mac = { step: 'phone_seen', address: 'w.tail1.ts.net', phones: [] };
  assert.equal(mac.PC.norm((await api('status')).data).managed, 'host', 'also on later checks');
});
