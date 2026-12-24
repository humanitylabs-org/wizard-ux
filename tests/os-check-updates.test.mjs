// Check for updates in Settings › About & updates (humanitylabs-org/wizard-os#1111, on for everyone).
// The real core/os-updates.js against a fake App Manager: GET answers its cached status, POST {"action":"check"} the
// channel read again. Run: node --test tests/os-check-updates.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/os-updates.js', import.meta.url), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));
const CACHED = { mode: 'ask', chosen: true, channel: 'latest', installed: '0.3.495', latest: '0.3.495', stable: '0.3.480', update_available: false, unpinned: false, checked: true, installing: false };
const NEWER = { ...CACHED, latest: '0.3.499', update_available: true };

async function load({ reply }) {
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
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' }, documentElement: { dataset: { tweaks: 'wizard/desktop-chats' } } };
  const localStorage = { setItem() {}, getItem() { return null; } };
  new Function('window', 'document', 'fetch', 'location', 'localStorage', 'CustomEvent', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' }, localStorage, class { constructor(t, d) { Object.assign(this, d); } });
  await tick(); await tick();
  return { U: window.WosUpdates, calls };
}
const btn = osu => ({ closest: sel => (sel === '[data-osu]' ? { dataset: { osu } } : null) });
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const insight = h => h.replace(/<div class="osr-body">.*?<\/div><\/details>|<div class="osr-body">.*<\/div><\/div><\/details>/gs, '</details>');
const ctx = () => { const t = []; return { t, toast: (...a) => t.push(a), render() {}, haptic() {} }; };
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };   // with mocked timers

test('Check for updates finds the newer release on the channel and offers Update now', async () => {
  let state = CACHED;
  const { U, calls } = await load({ reply: (m, b) => {
    if (m === 'GET') return [200, state];
    if (b?.action === 'check') { state = NEWER; return [200, { ...NEWER, checked_at: 1795000000 }]; }
    return [405, {}];
  } });
  let h = U.html();
  assert.equal(text(insight(h)), 'WizardOS is up to date 0.3.495 installed Details Check for updates WizardOS updates Installation Automatic Ask me Schedule Only when you tap Update now Release channel For testers For everyone');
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
  assert.match(h, /<div class="osr" data-osr="os" data-tone="todo" data-settings-version="server" data-osu-card="behind">/);
  assert.equal(text(insight(h)), 'WizardOS 0.3.499 is ready 0.3.495 installed Details Update now WizardOS updates Installation Automatic Ask me Schedule Only when you tap Update now Release channel For testers For everyone');
  assert.doesNotMatch(h, /data-osu="check"/, 'the card has the next step: no second button');
  assert.deepEqual(c.t, [['↻', 'Update available: 0.3.499', 2600]]);
  // Update now is the same install as always.
  U.act(btn('apply'), ctx()); await settle();
  assert.deepEqual(calls.filter(x => x.method === 'POST').map(x => x.body), [{ action: 'check' }, { action: 'apply' }]);
});

test('nothing newer says Up to date · checked just now', async () => {
  const { U } = await load({ reply: (m) => [200, m === 'GET' ? CACHED : { ...CACHED, checked_at: 1 }] });
  const c = ctx();
  U.act(btn('check'), c); await settle();
  assert.equal(text(insight(U.html())), 'WizardOS is up to date 0.3.495 installed checked just now Details Check for updates WizardOS updates Installation Automatic Ask me Schedule Only when you tap Update now Release channel For testers For everyone');
  assert.deepEqual(c.t, [['✓', 'Up to date · 0.3.495 is the newest', 2600]]);
});

test('a check that fails says so and keeps the last status', async () => {
  let down = false;
  const { U } = await load({ reply: (m) => (m === 'POST' && down ? 'down' : m === 'POST' ? [502, { error: 'bad gateway' }] : [200, CACHED]) });
  for (const d of [false, true]) {
    down = d; const c = ctx();
    U.act(btn('check'), c); await settle();
    assert.deepEqual(c.t, [['!', 'Couldn’t check for updates', 2600]]);
    assert.equal(text(insight(U.html())), 'WizardOS is up to date 0.3.495 installed Details Check for updates WizardOS updates Installation Automatic Ask me Schedule Only when you tap Update now Release channel For testers For everyone');
  }
});

test('an older App Manager without the check action gets a fresh read instead', async () => {
  let state = CACHED;
  const { U, calls } = await load({ reply: (m) => (m === 'POST' ? [400, { error: 'send {"mode": ...}' }] : [200, state]) });
  state = NEWER;   // its own cache ran out meanwhile
  const gets = calls.filter(x => x.method === 'GET').length;
  U.act(btn('check'), ctx()); await settle();
  assert.ok(calls.filter(x => x.method === 'GET').length > gets, 'read again');
  assert.match(U.html(), /WizardOS 0\.3\.499 is ready/);
});


test('an older App Manager that has nothing newer is never reported as a fresh Up to date', async () => {
  const { U } = await load({ reply: (m) => (m === 'POST' ? [400, { error: 'send {"mode": ...}' }] : [200, CACHED]) });
  const c = ctx();
  U.act(btn('check'), c); await settle();
  assert.deepEqual(c.t, [['!', 'This Wizard can’t check right now · it looks again within 10 minutes', 3200]]);
  assert.doesNotMatch(U.html(), /Checked just now/);
});

test('a status read asked before the check cannot put the stale answer back', async () => {
  const slow = [];
  const window = { WosSettings: { register() {}, refresh() {} }, dispatchEvent() {} };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' }, documentElement: { dataset: { tweaks: 'wizard/desktop-chats' } } };
  let first = true;
  const fetch = async (url, opts = {}) => {
    if ((opts.method || 'GET') === 'POST') return { ok: true, status: 200, json: async () => ({ ...NEWER, checked_at: 1 }) };
    if (first) { first = false; return { ok: true, status: 200, json: async () => CACHED }; }
    return new Promise(ok => slow.push(() => ok({ ok: true, status: 200, json: async () => CACHED })));   // the cache's answer, late
  };
  new Function('window', 'document', 'fetch', 'location', 'localStorage', 'CustomEvent', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' }, { setItem() {}, getItem() { return null; } }, class {});
  await settle();
  const U = window.WosUpdates;
  const pending = U.load(true);            // a read on its way when the owner taps
  await settle();
  U.act(btn('check'), ctx()); await settle();
  assert.match(U.html(), /WizardOS 0\.3\.499 is ready/);
  slow.forEach(f => f()); await pending; await settle();
  assert.match(U.html(), /WizardOS 0\.3\.499 is ready/, 'the older read does not undo the check');
});

test('a check that never answers gives up and frees the button', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = [];
  const window = { WosSettings: { register() {}, refresh() {} }, dispatchEvent() {} };
  const document = { currentScript: { src: 'https://box.ts.net/wizard-os-home/core/os-updates.js' }, documentElement: { dataset: { tweaks: 'wizard/desktop-chats' } } };
  const fetch = async (url, opts = {}) => {
    if ((opts.method || 'GET') === 'GET') return { ok: true, status: 200, json: async () => CACHED };
    return new Promise((ok, no) => { pending.push(opts.signal); opts.signal?.addEventListener('abort', () => no(new Error('aborted'))); });
  };
  new Function('window', 'document', 'fetch', 'location', 'localStorage', 'CustomEvent', src)(window, document, fetch, { href: 'https://box.ts.net/wizard-os-home/' }, { setItem() {}, getItem() { return null; } }, class {});
  await flush();
  const U = window.WosUpdates, c = ctx();
  U.act(btn('check'), c); await flush();
  assert.match(U.html(), /Checking…/);
  t.mock.timers.tick(20e3); await flush();
  assert.equal(pending.length, 1);
  assert.deepEqual(c.t, [['!', 'Couldn’t check for updates', 2600]]);
  assert.match(U.html(), /data-osu="check">Check for updates<\/button>/);
});
