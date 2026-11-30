// Check for updates in Settings › About & updates (humanitylabs-org/wizard-os#1111, switch wizard/os-check-updates).
// The real core/os-updates.js against a fake App Manager: GET answers its cached status, POST {"action":"check"} the
// channel read again. Run: node --test tests/os-check-updates.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));
const SW = 'wizard/os-check-updates';
const CACHED = { mode: 'ask', chosen: true, channel: 'latest', installed: '0.3.495', latest: '0.3.495', stable: '0.3.480', update_available: false, unpinned: false, checked: true, installing: false };
const NEWER = { ...CACHED, latest: '0.3.499', update_available: true };

async function load({ on = true, reply }) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    const body = opts.body && JSON.parse(opts.body);
    calls.push({ url, method: opts.method || 'GET', body, headers: opts.headers });
    const r = reply(opts.method || 'GET', body);
    if (r === 'down') throw new TypeError('Failed to fetch');
    const [status, json] = r;
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  const window = { WosSettings: { register() {}, refresh() {} }, dispatchEvent() {} };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' }, documentElement: { dataset: { tweaks: on ? `wizard/desktop-chats ${SW}` : 'wizard/desktop-chats' } } };
  const localStorage = { setItem() {}, getItem() { return null; } };
  new Function('window', 'document', 'fetch', 'location', 'localStorage', 'CustomEvent', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' }, localStorage, class { constructor(t, d) { Object.assign(this, d); } });
  await tick(); await tick();
  return { U: window.WosUpdates, calls };
}
const btn = osu => ({ closest: sel => (sel === '[data-osu]' ? { dataset: { osu } } : null) });
const ctx = () => { const t = []; return { t, toast: (...a) => t.push(a), render() {}, haptic() {} }; };
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };

test('switch off: no button, the same words as before, and a stray check tap asks nothing', async () => {
  const { U, calls } = await load({ on: false, reply: () => [200, NEWER] });
  const h = U.html();
  assert.doesNotMatch(h, /data-osu="check"|Check for updates|Update available/);
  assert.match(h, /<b data-osu-title>WizardOS update<\/b><span>Takes 10–20 minutes<\/span><\/div><button type="button" class="osu-go" data-osu="apply" >Install<\/button>/);
  assert.match(h, /WizardOS \(server\) 0\.3\.495<\/b><\/span><span class="st-val">Installed on your Wizard<\/span>/);
  assert.equal(U.act(btn('check'), ctx()), true); await settle();
  assert.deepEqual(calls.filter(c => c.method === 'POST'), [], 'nothing posts a check with the switch off');
});

test('switch on: Check for updates finds the newer release on the channel and offers Update now', async () => {
  let state = CACHED;
  const { U, calls } = await load({ reply: (m, b) => {
    if (m === 'GET') return [200, state];
    if (b?.action === 'check') { state = NEWER; return [200, { ...NEWER, checked_at: 1795000000 }]; }
    return [405, {}];
  } });
  let h = U.html();
  assert.match(h, /WizardOS \(server\) 0\.3\.495<\/b><\/span><span class="st-val">Up to date<\/span><\/div><button type="button" class="st-wide wz-button secondary" data-osu="check">Check for updates<\/button>/);
  const c = ctx();
  assert.equal(U.act(btn('check'), c), true);
  assert.match(U.html(), /data-osu="check" disabled aria-busy="true">Checking…<\/button>/, 'Checking… while it asks');
  await settle();
  const post = calls.filter(x => x.method === 'POST');
  assert.equal(post.length, 1);
  assert.deepEqual(post[0].body, { action: 'check' });
  assert.equal(post[0].url, 'https://box.ts.net/wizard-os-home/store-install/_updates');
  assert.equal(post[0].headers['X-Wizard-Store'], '1');
  h = U.html();
  assert.match(h, /<div class="osu-card" data-osu-card="behind" role="status"><div class="osu-tx"><b data-osu-title>Update available: 0\.3\.499<\/b><span>Takes 10–20 minutes<\/span><\/div><button type="button" class="osu-go" data-osu="apply" >Update now<\/button>/);
  assert.match(h, /WizardOS \(server\) 0\.3\.495<\/b><small data-osu-checked>Checked just now<\/small><\/span><span class="st-val">Installed on your Wizard<\/span>/);
  assert.doesNotMatch(h, /data-osu="check"/, 'the card has the next step: no second button');
  assert.deepEqual(c.t, [['↻', 'Update available: 0.3.499', 2600]]);
  // Update now is the same install as always.
  U.act(btn('apply'), ctx()); await settle();
  assert.deepEqual(calls.filter(x => x.method === 'POST').map(x => x.body), [{ action: 'check' }, { action: 'apply' }]);
});

test('switch on: nothing newer says Up to date · checked just now', async () => {
  const { U } = await load({ reply: (m) => [200, m === 'GET' ? CACHED : { ...CACHED, checked_at: 1 }] });
  const c = ctx();
  U.act(btn('check'), c); await settle();
  assert.match(U.html(), /WizardOS \(server\) 0\.3\.495<\/b><small data-osu-checked>Checked just now<\/small><\/span><span class="st-val">Up to date<\/span><\/div><button type="button" class="st-wide wz-button secondary" data-osu="check">Check for updates<\/button>/);
  assert.deepEqual(c.t, [['✓', 'Up to date · 0.3.495 is the newest', 2600]]);
});

test('switch on: a check that fails says so and keeps the last status', async () => {
  let down = false;
  const { U } = await load({ reply: (m) => (m === 'POST' && down ? 'down' : m === 'POST' ? [502, { error: 'bad gateway' }] : [200, CACHED]) });
  for (const d of [false, true]) {
    down = d; const c = ctx();
    U.act(btn('check'), c); await settle();
    assert.deepEqual(c.t, [['!', 'Couldn’t check for updates', 2600]]);
    assert.match(U.html(), /WizardOS \(server\) 0\.3\.495<\/b><\/span><span class="st-val">Up to date<\/span><\/div><button type="button" class="st-wide wz-button secondary" data-osu="check">Check for updates<\/button>/);
  }
});

test('switch on: an older App Manager without the check action gets a fresh read instead', async () => {
  let state = CACHED;
  const { U, calls } = await load({ reply: (m) => (m === 'POST' ? [400, { error: 'send {"mode": ...}' }] : [200, state]) });
  state = NEWER;   // its own cache ran out meanwhile
  const gets = calls.filter(x => x.method === 'GET').length;
  U.act(btn('check'), ctx()); await settle();
  assert.ok(calls.filter(x => x.method === 'GET').length > gets, 'read again');
  assert.match(U.html(), /Update available: 0\.3\.499/);
});

