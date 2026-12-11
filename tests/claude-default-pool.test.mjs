import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
// Issue 2838: Hermes' native Claude route (`anthropic`) bills the account's extra usage, not the plan. New chats
// stay on (or move to) the subscription route's same model; explicit thread picks and pool-less boxes stay.
const source = readFileSync(new URL('../web/core/chat-models.js', import.meta.url), 'utf8');
const SUB = 'claude-subscription-directsdk-experimental';
const options = ({ nativeAuth = true, nativeModels = ['claude-opus-5-5', 'claude-sonnet-5-5'] } = {}) => ({
  provider: SUB, model: 'claude-opus-5-5[1m]', providers: [
    { slug: SUB, authenticated: true, models: ['claude-opus-5-5[1m]', 'claude-sonnet-5-5'] },
    { slug: 'openai-codex', authenticated: true, models: ['gpt-6.1-sol'] },
    { slug: 'anthropic', authenticated: nativeAuth, models: nativeModels },
  ] });
async function load(connection, opts = {}, fail = false, extra = {}) {
  const window = { ...extra };
  const fetch = async url => {
    if (url.includes('wizard-claude')) { if (fail) throw Error('offline'); return { ok: true, json: async () => connection }; }
    return { ok: true, json: async () => (url.includes('model/options') ? options(opts) : null) };
  };
  vm.runInNewContext(source, { window, fetch, AbortSignal, console });
  await window.WosModels.load();
  return window.WosModels;
}
const native = { accounts: [{ id: 'legacy-claude-code', status: 'ready' }, { id: 'acct-2', status: 'ready' }] };
const opus = M => M.visible().find(o => M.family(o.value, o.provider) === 'claude:opus');

test('subscription default + ready native pool: new chats, the Opus slot and send stay on the subscription', async () => {
  const M = await load(native);
  assert.equal(M.defaultOption().provider, SUB);
  assert.equal(M.defaultOption().value, 'claude-opus-5-5[1m]');
  assert.deepEqual({ ...M.snapshot('') }, { model: 'claude-opus-5-5[1m]', provider: SUB });
  assert.equal((await M.resolveRoute(M.snapshot(''))).provider, SUB);
  assert.equal(opus(M).provider, SUB);
  assert.equal(M.options.filter(o => o.isGlobalDefault).length, 1);
  // The native route stays available under More models, labelled as extra usage.
  const pooled = M.options.find(o => o.provider === 'anthropic' && o.value === 'claude-opus-5-5');
  assert.equal(pooled.description, 'Claude extra usage · billed beyond your plan');
  assert(!M.options.some(o => /Claude subscription · Hermes pool/.test(o.description)));
});

test('a native default moves to the subscription twin; without a twin it stays', async () => {
  const opt = (over = {}) => ({ provider: 'anthropic', model: 'claude-sonnet-5-5', providers: [
    { slug: SUB, authenticated: true, models: ['claude-opus-5-5', 'claude-sonnet-5-5'] },
    { slug: 'anthropic', authenticated: true, models: ['claude-opus-5-5', 'claude-sonnet-5-5'] }, ...(over.extra || [])] });
  const M = (await load(native)), list = M.normalize(opt(), true);
  const def = list.filter(o => o.isGlobalDefault);
  assert.equal(def.length, 1); assert.equal(def[0].provider, SUB); assert.equal(def[0].value, 'claude-sonnet-5-5');
  const lone = M.normalize({ ...opt(), providers: [opt().providers[1]] }, true).find(o => o.isGlobalDefault);
  assert.equal(lone.provider, 'anthropic');
});

test('an explicit legacy pick is never rewritten', async () => {
  const M = await load(native);
  const pick = { model: 'claude-opus-5-5[1m]', provider: SUB };
  assert.deepEqual({ ...M.snapshot('', pick) }, pick);
  assert.equal((await M.resolveRoute(pick)).provider, SUB);
  assert.equal(M.visible(pick.model, pick.provider).find(o => M.family(o.value, o.provider) === 'claude:opus').provider, SUB);
});

test('no ready pool keeps the legacy default', async () => {
  for (const c of [null, { accounts: [] }, { accounts: [{ id: 'legacy-claude-code', status: 'ready' }] }, { accounts: [{ id: 'acct-2', status: 'expired' }] }]) {
    const M = await load(c);
    assert.equal(M.defaultOption().provider, SUB, JSON.stringify(c));
    assert.equal(M.snapshot('').provider, SUB);
  }
  assert.equal((await load(native, {}, true)).defaultOption().provider, SUB);
});

test('pool without the same model, or not signed in to Hermes, keeps the legacy default', async () => {
  assert.equal((await load(native, { nativeModels: ['claude-sonnet-5-5'] })).defaultOption().provider, SUB);
  assert.equal((await load(native, { nativeModels: ['claude-opus-5-6'] })).defaultOption().provider, SUB);
  assert.equal((await load(native, { nativeAuth: false })).defaultOption().provider, SUB);
});

test('routed agents (host-profile, container, restricted) keep their own legacy Claude route', async () => {
  const kinds = ['host-profile', 'container', 'restricted'];
  const agents = Object.fromEntries(kinds.map(k => [k, { id: k, kind: k, label: k, model: { provider: SUB, model: 'claude-opus-5-5[1m]', allowed_models: ['claude-opus-5-5[1m]'] } }]));
  const allows = (a, m) => a.model.allowed_models.includes(m);
  const WosAgents = { isOther: id => id in agents, get: id => agents[id] || null, allows,
    route: (a, m) => ({ model: m && allows(a, m) ? m : a.model.model, provider: a.model.provider, agent: a.id }) };
  const WizLive = { session: () => null, agentOf: sid => sid.replace(/^thread-/, '') };
  const M = await load(native, {}, false, { WosAgents, WizLive });
  assert.equal(M.snapshot('').provider, SUB); // main agent: subscription, not extra usage
  for (const k of kinds) {
    assert.deepEqual({ ...M.snapshot('', null, k) }, { model: 'claude-opus-5-5[1m]', provider: SUB, agent: k }, `new ${k} chat`);
    assert.deepEqual({ ...M.snapshot(`thread-${k}`) }, { model: 'claude-opus-5-5[1m]', provider: SUB, agent: k }, `routed ${k} thread`);
    assert.equal((await M.resolveRoute(M.snapshot('', null, k))).provider, SUB);
  }
});
