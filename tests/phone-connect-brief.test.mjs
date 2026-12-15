// Mac setup's phone step said four paragraphs before its one button (try-wizard#327: "it should be: Get the app (QR) +
// Connect (one button), nothing else"). With `brief`, every state is one short line plus its button, and the longer
// words stay under a small "More". Without it (Settings, the Setup app) the wording is what it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../web/core/phone-connect.js', import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function load() {
  const s = { console, setTimeout, clearTimeout, AbortController, JSON, Date, Promise, String, Object, Array, Math, Set, Map, URL, encodeURIComponent };
  s.window = s;
  s.document = { visibilityState: 'visible', addEventListener() {}, createElement: () => ({}), body: { appendChild() {} } };
  s.addEventListener = () => {};
  vm.runInNewContext(source, s);
  return s.WizPhoneConnect;
}
function element() {
  return { innerHTML: '', dataset: {}, isConnected: true, classList: { add() {} }, setAttribute() {}, addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [] };
}
const STATES = {
  off: { step: 'off' },
  signin: { step: 'signin', auth_url: 'https://login.tailscale.com/a/abc', this_device: 'bob' },
  https: { step: 'https', https_enable_url: 'https://login.tailscale.com/f/serve', this_device: 'bob' },
  serving: { step: 'serving', wizard_url: 'https://bob.tail1.ts.net' },
  phone_seen: { step: 'phone_seen', wizard_url: 'https://bob.tail1.ts.net', phones: [{ name: 'iPhone', os: 'iOS', online: true }] },
  unavailable: { step: 'unavailable' },
};
async function render(PC, data, options) {
  const pc = PC.create({ api: async () => ({ kind: 'ok', data }), active: () => false, ...options });
  const el = element();
  pc.attach(el); pc.refresh(); await tick(); await tick();
  return el.innerHTML;
}
// The words a person reads without opening More: tags and the folded part removed, buttons left out.
const shownWords = html => html.replace(/<details[\s\S]*?<\/details>/g, '').replace(/<button[\s\S]*?<\/button>/g, '')
  .replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, "'").split(/\s+/).filter(Boolean).length;

test('brief: every state is one short line and its button; the rest is under More', async () => {
  const PC = load();
  for (const [name, data] of Object.entries(STATES)) {
    const html = await render(PC, data, { brief: true });
    assert.ok(shownWords(html) <= 10, `${name} shows ${shownWords(html)} words: ${html}`);
  }
  const off = await render(PC, STATES.off, { brief: true });
  assert.match(off, /data-pc="start"[^>]*>Connect a device</, 'one Connect button');
  assert.match(off, /<details class="pc-more"><summary>More<\/summary>[\s\S]*free private network/, 'the Tailscale explanation is kept under More');
  const signin = await render(PC, STATES.signin, { brief: true });
  assert.match(signin, /data-kind="signin"/);
  assert.match(signin, /data-pc="copy" data-text="https:\/\/login\.tailscale\.com\/a\/abc"/, 'the sign-in link stays as a copy row');
  assert.match(signin, /<details class="pc-more">[\s\S]*separate from any Tailscale app/, 'the explanation is under More');
  const serving = await render(PC, STATES.serving, { brief: true });
  assert.match(serving, /class="pc-qr" data-qr="wizard:\/\/connect\?origin=/, 'the connect QR stays in view');
  assert.equal((serving.match(/class="pc-qr"/g) || []).length, 1, 'one QR code only');
  assert.match(serving, /<details class="pc-more">[\s\S]*pc-copy-t[^>]*>bob\.tail1\.ts\.net</, 'the address + Copy sit under More (Miguel, 8 Dec)');
  assert.ok(!/pc-copy[\s\S]*<details class="pc-more">/.test(serving), 'no copy row above More');
  assert.match(serving, /<details class="pc-more">[\s\S]*Get Tailscale/);
});

test('brief: a Wizard that stopped answering is one line and Try again, the advice under More', async () => {
  const PC = load();
  let up = true;
  const pc = PC.create({ brief: true, active: () => false, api: async () => (up ? { kind: 'ok', data: STATES.serving } : { kind: 'neterr' }) });
  const el = element();
  pc.attach(el); pc.refresh(); await tick(); await tick();
  up = false;
  pc.refresh(); await tick(); await tick(); pc.refresh(); await tick(); await tick();
  assert.equal(pc.lost, true);
  assert.ok(shownWords(el.innerHTML) <= 10, el.innerHTML);
  assert.match(el.innerHTML, /data-pc="retry"/);
  assert.match(el.innerHTML, /<details class="pc-more">[\s\S]*Tailscale is on/);
});

test('without brief the wording is unchanged', async () => {
  const PC = load();
  assert.match(await render(PC, STATES.off), /Your Wizard joins <b>Tailscale<\/b>[\s\S]*Connect a device/);
  assert.doesNotMatch(await render(PC, STATES.off), /pc-more/);
  assert.match(await render(PC, STATES.serving), /Open the companion app on your device, tap <b>Scan QR code<\/b>/);
  assert.match(await render(PC, STATES.phone_seen), /Open the companion app on your device any time\./);
  // ux#2979: no promised update; it says plainly that phone access can't be set up here.
  assert.match(await render(PC, STATES.unavailable), /Phone access can’t be set up on this Wizard\./);
  assert.match(await render(PC, STATES.unavailable, { brief: true }), /Phone access can’t be set up here\./);
  assert.doesNotMatch(source, /update brings|Wizard update|nothing you need to do/i);
});
