// Allow inside the asking app (wizard-social issue 11): an app that asked the Google app for access gets Wizard's own
// sheet over its window; the owner taps Allow there and never leaves the app. The real app-services.js runs in a vm
// with a stand-in boundary, a stand-in Google app owner route and a stand-in dialog.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withServicesParts } from './fixtures/app-services-parts.mjs';

const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));

function shell({ appId = 'wizard-social', google = true, visible = true, waiting = true, accounts = [{ id: 'acc1', email: 'me@example.com' }] } = {}) {
  const origin = 'https://wizard.example', calls = [], sheets = [];
  const requests = waiting ? [{ id: 'rq1', label: 'Wizard social', reason: 'Follow your YouTube channels', account: null,
    operations: [{ id: 'youtube.subscriptions', label: 'See the channels you subscribe to', writes: false }] }] : [];
  // A sandboxed app frame (the boundary): the shell cannot read its location, exactly as in a real browser.
  const win = { get location() { throw new Error('SecurityError: Blocked a frame with origin "null"'); } };
  const frame = { tagName: 'IFRAME', isConnected: true, src: origin + '/' + appId + '/', contentWindow: win, addEventListener() {}, removeEventListener() {},
    hasAttribute: n => n === 'sandbox', getAttribute: () => frame.src };
  const APPS = [{ id: appId, kind: 'wizard', name: 'Wizard Social', url: '/' + appId + '/', source: 'apps.json' }];
  if (google) APPS.push({ id: 'wizard-google', kind: 'wizard', name: 'Google', url: '/wizard-google/', source: 'apps.json' });
  let served = null;
  const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => clone(body) });
  // A dialog stand-in: the test taps its buttons through the same click listener a real tap reaches.
  const dialog = () => {
    const on = {}, d = { className: '', innerHTML: '', open: false, attrs: {}, setAttribute(k, v) { d.attrs[k] = v; },
      addEventListener(k, fn) { (on[k] ||= []).push(fn); }, showModal() { d.open = true; }, remove() { d.removed = true; },
      close() { d.open = false; (on.close || []).forEach(fn => fn()); }, querySelector: () => null,
      tap(sel) { (on.click || []).forEach(fn => fn({ target: { closest: s => (s === sel ? {} : null) } })); } };
    sheets.push(d); return d;
  };
  const c = { URL, console, JSON, Date, Promise, location: new URL(origin + '/wizard-os-home/'),
    document: { readyState: 'complete', hidden: false, documentElement: { dataset: {} }, querySelectorAll: () => [frame], addEventListener() {},
      createElement: () => dialog(), body: { appendChild() {} } },
    MutationObserver: class { observe() {} disconnect() {} }, WizCore: { apps: () => ({ APPS }) }, navigator: {}, dispatchEvent() {},
    CustomEvent: class {}, setInterval() {}, setTimeout, clearTimeout() {}, addEventListener() {},
    WizBrowserBoundary: { enabled: true, attach: () => () => {}, serve: fn => { served = fn; }, ready: () => true, gen: () => 1, onReset() {}, owns: () => true, notice() {} },
    fetch: async (url, init = {}) => {
      calls.push([init.method || 'GET', url, init.headers?.['X-Wizard-App-Access'] || '', init.body || '', init.headers?.['X-CSRF-Token'] || init.headers?.['X-Wizard-Request'] || '']);
      if (url === origin + '/wizard-google/api/session' && init.method === 'POST') return reply(201, { csrf: 'csrf1' });
      if (!url.startsWith(origin + '/wizard-google/api/panel/requests')) return reply(404, {});
      if (init.method === 'POST') { requests.splice(0); return reply(200, { requests: [], accounts }); }
      return reply(200, { name: 'Google', requests, accounts });
    } };
  c.window = c; vm.createContext(c);
  vm.runInContext(withServicesParts(read('core/app-services.js')), c);
  const view = { visible };
  c.WizAppServices.attach(frame, { appId, path: '/' + appId + '/', isVisible: () => view.visible });
  const call = (args, ctx = { tapped: true }) => Promise.resolve().then(() => served(frame, 'access.allow', args, ctx));
  const until = async fn => { for (let i = 0; i < 50 && !fn(); i++) await new Promise(r => setTimeout(r, 2)); };
  return { calls, sheets, call, view, until };
}

test('a tap shows Wizard\'s own sheet; Allow records it for this app on the Google app, without leaving', async () => {
  const s = shell();
  const answer = s.call({ app: 'wizard-google' });
  await s.until(() => s.sheets.length);
  const sheet = s.sheets[0];
  assert.equal(sheet.open, true);
  assert.match(sheet.innerHTML, /Allow Wizard Social\?/);
  assert.match(sheet.innerHTML, /See the channels you subscribe to/);
  assert.match(sheet.innerHTML, /Follow your YouTube channels/);
  assert.match(sheet.innerHTML, /me@example\.com/);
  sheet.tap('[data-allow-yes]');
  assert.equal(await answer, 'allowed');
  // The decision carries the Google app's own session and CSRF token, opened just before it, like its own Approve.
  assert.deepEqual(s.calls.map(x => [x[0], x[1], x[2], x[4]]), [
    ['GET', 'https://wizard.example/wizard-google/api/panel/requests?app=wizard-social', '1', ''],
    ['POST', 'https://wizard.example/wizard-google/api/session', '', 'bootstrap'],
    ['POST', 'https://wizard.example/wizard-google/api/panel/requests/rq1', '1', 'csrf1']]);
  assert.deepEqual(JSON.parse(s.calls[2][3]), { app: 'wizard-social', approve: true });
  assert.equal(sheet.removed, true);
});

test('Not now or an outside tap answers not_now and records nothing', async () => {
  for (const how of ['[data-allow-no]', null]) {
    const s = shell();
    const answer = s.call({ app: 'wizard-google' });
    await s.until(() => s.sheets.length);
    if (how) s.sheets[0].tap(how); else s.sheets[0].close();
    assert.equal(await answer, 'not_now');
    assert.equal(s.calls.filter(x => x[0] === 'POST').length, 0);
  }
});

test('only after a tap, only while visible, only known account apps, and only this window\'s own app id', async () => {
  const s = shell();
  await assert.rejects(s.call({ app: 'wizard-google' }, { tapped: false }), /needs a tap/);
  s.view.visible = false;
  await assert.rejects(s.call({ app: 'wizard-google' }), /Open the app first/);
  s.view.visible = true;
  assert.equal(await s.call({ app: 'messenger' }), 'unavailable');
  assert.equal(await s.call({ app: 'wizard-social' }), 'unavailable');
  assert.equal(s.calls.length, 0);
  // The page can't name another app: the shell always asks for the verified window's own id.
  const other = s.call({ app: 'wizard-google', from: 'notes' });
  await s.until(() => s.sheets.length);
  s.sheets[0].tap('[data-allow-no]');
  await other;
  assert.equal(s.calls[0][1], 'https://wizard.example/wizard-google/api/panel/requests?app=wizard-social');
  assert.equal(await shell({ google: false }).call({ app: 'wizard-google' }), 'unavailable');
  const none = shell({ waiting: false });
  assert.equal(await none.call({ app: 'wizard-google' }), 'nothing_waiting');
  assert.equal(none.sheets.length, 0);
});

test('with several accounts the owner picks one on the sheet', async () => {
  const s = shell({ accounts: [{ id: 'acc1', email: 'a@example.com' }, { id: 'acc2', email: 'b@example.com' }] });
  const answer = s.call({ app: 'wizard-google' });
  await s.until(() => s.sheets.length);
  assert.match(s.sheets[0].innerHTML, /name="wos-allow-account" value="acc1" checked/);
  assert.match(s.sheets[0].innerHTML, /value="acc2"/);
  s.sheets[0].querySelector = () => ({ value: 'acc2' });
  s.sheets[0].tap('[data-allow-yes]');
  assert.equal(await answer, 'allowed');
  assert.deepEqual(JSON.parse(s.calls[2][3]), { app: 'wizard-social', approve: true, account: 'acc2' });
});

test('two asks from the same tap open one sheet; the second answers unavailable', async () => {
  const s = shell();
  const first = s.call({ app: 'wizard-google' }), second = s.call({ app: 'wizard-google' });
  assert.equal(await second, 'unavailable');
  await s.until(() => s.sheets.length);
  s.sheets[0].tap('[data-allow-yes]');
  assert.equal(await first, 'allowed');
  assert.equal(s.sheets.length, 1);
});
