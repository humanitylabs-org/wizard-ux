// wizard-ux issue 3006: Home counts Claude accounts, not saved sign-ins. Runs the real WosUsage (web/core/usage.js) in a
// vm and feeds it the Agent Service /wizard/ai-usage account shape (server/ai-usage.mjs connectionRow). Synthetic only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/core/usage.js', import.meta.url), 'utf8');
function load() { const window = {}; vm.runInNewContext(src, { window, globalThis: window, CustomEvent: class {}, fetch: () => Promise.reject(new Error('offline')), Intl, Date }); return window.WosUsage; }
const U = load();
const now = '2026-12-16T02:00:00.000Z';
const known = (id, email, used) => ({ id: `claude:${id}`, providerId: 'claude', providerName: 'Claude', name: 'Claude', email, plan: 'Max', status: 'ok', fetchedAt: now, limits: [{ id: 'weekly', label: 'Weekly', usedPercent: used }], paid: null, error: null });
const ready = { id: 'claude:default', providerId: 'claude', providerName: 'Claude', name: 'Claude', email: null, status: 'unavailable', fetchedAt: null, limits: [], paid: null, error: { code: 'provider_error', message: 'Usage unavailable' } };
const expired = id => ({ id: `claude:${id}`, providerId: 'claude', providerName: 'Claude', name: 'Claude', email: null, status: 'unavailable', fetchedAt: null, limits: [], paid: null, error: { code: 'expired', message: 'Claude sign-in needs reconnecting.' } });
const claude = accounts => ({ id: 'claude', name: 'Claude', accounts, status: 'ok', fetchedAt: now, limits: [], paid: null, error: null });
const gpt = { id: 'codex', name: 'ChatGPT', status: 'ok', fetchedAt: now, limits: [{ id: 'weekly', label: 'Weekly', usedPercent: 12 }], paid: null, error: null };
const home = providers => { const s = U.normalize({ providers }); return { s, h: U.homeAccounts(s) }; };
const count = (h, id) => h.counts.find(c => c.id === id)?.count;
const ids = (h, fam) => [...h.providers.filter(p => p.provider === fam).map(p => p.id)]; // vm arrays: copy into this realm

test('one identified account + ready and expired unidentified sign-ins: Claude 1, its weekly meter only', () => {
  const { s, h } = home([claude([known('a1', 'owner@example.com', 41), ready, expired('old')]), gpt]);
  assert.equal(s.providers.length, 4, 'the details snapshot keeps every sign-in');
  assert.equal(count(h, 'claude'), 1);
  assert.deepEqual(ids(h, 'claude'), ['claude:a1']);
  assert.equal(h.providers.find(p => p.id === 'claude:a1').limits[0].usedPercent, 41);
  assert.equal(count(h, 'chatgpt'), 1, 'ChatGPT unchanged');
});

test('two distinct identified accounts stay two, quota not merged', () => {
  const { h } = home([claude([known('a1', 'owner@example.com', 41), known('a2', 'second@example.com', 77)]), gpt]);
  assert.equal(count(h, 'claude'), 2);
  assert.deepEqual([...h.providers.filter(p => p.provider === 'claude').map(p => p.limits[0].usedPercent)], [41, 77]);
});

test('unidentified accounts that each have a reading are distinct subscriptions; names never merge them', () => {
  const a = { ...known('x1', null, 20) }, b = { ...known('x2', null, 60) };
  const { h } = home([claude([a, b, expired('old')])]);
  assert.equal(count(h, 'claude'), 2);
  assert.deepEqual(ids(h, 'claude'), ['claude:x1', 'claude:x2']);
});

test('an identified account that is signed out still counts (a real subscription)', () => {
  const out = { ...expired('o1'), email: 'owner@example.com' };
  const { h } = home([claude([known('a1', 'second@example.com', 30), out, ready])]);
  assert.equal(count(h, 'claude'), 2);
  assert.deepEqual(ids(h, 'claude'), ['claude:a1', 'claude:o1']);
});

test('no usable or identified account: one provider-level row, no count, unavailable while a sign-in is not signed out', () => {
  const { h } = home([claude([ready, expired('old')]), gpt]);
  assert.equal(count(h, 'claude'), null);
  const rows = h.providers.filter(p => p.provider === 'claude');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'unavailable');
  assert.equal(rows[0].signedOut, false);
  assert.equal(h.providers[1].provider, 'chatgpt', 'order kept');
});

test('every sign-in signed out: the fallback row reads signed out and Reconnect stays', () => {
  const { s, h } = home([claude([expired('x1'), expired('x2')])]);
  const rows = h.providers.filter(p => p.provider === 'claude');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].signedOut, true);
  U.snap = s;
  assert.equal(U.signedOut('claude')?.appId, 'wizard-claude');
});

test('an explicit empty inventory keeps its zero count', () => {
  const { h } = home([{ id: 'chatgpt', name: 'ChatGPT', accounts: [] }]);
  assert.equal(count(h, 'chatgpt'), 0);
  assert.equal(h.providers.length, 0);
});

test('a sign-in whose last-known reading Home still holds (extra-usage memo) keeps its own row in an outage', () => {
  const outage = { ...ready, id: 'claude:credits' };
  const { h } = home([claude([outage, expired('old')])]);
  assert.equal(count(h, 'claude'), null, 'without a held reading: one fallback row');
  const s = U.normalize({ providers: [claude([outage, expired('old')])] }), kept = U.homeAccounts(s, p => p.id === 'claude:credits');
  assert.equal(count(kept, 'claude'), 1);
  assert.deepEqual(ids(kept, 'claude'), ['claude:credits'], 'same account id, so its cached credit balance still shows');
});
