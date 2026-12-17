import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// A fresh Mac signs Claude in during setup as Hermes' own Anthropic sign-in (wizard-setup hermes_brain.py claudetoken:
// ANTHROPIC_TOKEN, model.provider anthropic, default claude-opus-5-5). The Claude Code program inside the engine has no
// login. The picker used to move the Opus default onto the subscription route (issue 2838) anyway, so the first Opus
// chat failed with "Claude Code ... Not logged in" after three attempts (~11 s), while Fable and Sonnet, left on the
// native route, answered. Payloads below are the real shapes read from the 0.3.839 engine image and Claude app 0.2.26.
const source = readFileSync(new URL('../web/core/chat-models.js', import.meta.url), 'utf8');
const SUB = 'claude-subscription-directsdk-experimental';
const payload = { model: 'claude-opus-5-5', provider: 'anthropic', providers: [
  { slug: 'anthropic', authenticated: true, is_current: true, models: ['claude-opus-5', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1', 'claude-fable-5-2'] },
  { slug: SUB, authenticated: true, is_current: false, models: ['claude-sonnet-5[1m]', 'claude-opus-5-5[1m]', 'claude-opus-5[1m]', 'claude-fable-5-1[1m]'] },
] };
// Claude app (wizard-claude 0.2.26) on a fresh Mac: the native pool row is the setup sign-in; Claude Code is signed out.
const fresh = { accounts: [{ id: '6e18e13819cc1323bc9dee2a', status: 'ready', credentials: [{ name: 'ANTHROPIC_TOKEN', managed: false }] }],
  legacyStatus: 'not_connected', legacySignin: false, alongside: false };
function harness(accounts, signedIn = null, extra = {}) {
  const window = { ...(signedIn === null ? {} : { WosUsage: { signedIn: () => signedIn } }), ...extra };
  const fetch = async url => url.includes('wizard-claude') ? { ok: true, status: 200, json: async () => accounts }
    : url.includes('model/options') ? { ok: true, status: 200, json: async () => payload } : { ok: false, status: 404, json: async () => null };
  vm.runInNewContext(source, { window, fetch, AbortSignal, console, document: { documentElement: { dataset: {} } }, location: { href: 'http://x/' } });
  return window.WosModels;
}
const opus = M => M.visible('', '', true).find(o => M.family(o.value, o.provider) === 'claude:opus');

test('fresh Mac (Claude Code signed out): the default Opus stays on the signed-in native route', async () => {
  const M = harness(fresh); await M.load();
  assert.deepEqual({ v: M.defaultOption().value, p: M.defaultOption().provider }, { v: 'claude-opus-5-5', p: 'anthropic' });
  assert.equal(opus(M).provider, 'anthropic');
  for (const o of M.visible('', '', true)) assert.notEqual(o.provider, SUB, `${o.value} must not offer the signed-out route`);
  assert(M.options.some(o => o.provider === SUB), 'the route stays reachable under More models');
});

test('a Claude Code login present keeps the issue 2838 subscription default', async () => {
  for (const accounts of [
    { ...fresh, legacyStatus: 'connected', accounts: [{ id: 'legacy-claude-code', source: 'legacy-claude-code', status: 'connected' }, ...fresh.accounts] },
    { ...fresh, legacyStatus: 'same-as-agent' },
    { accounts: fresh.accounts },  // older Claude app without legacyStatus: unchanged behaviour
  ]) {
    const M = harness(accounts); await M.load();
    assert.equal(M.defaultOption().provider, SUB, JSON.stringify(accounts.legacyStatus));
    assert.equal(opus(M).provider, SUB);
  }
});

test('a signed-out subscription-route failure keeps its reason even while native Claude reads signed in', async () => {
  const run = { id: 's1', status: 'failed', model: 'claude-opus-5-5[1m]', provider: SUB,
    runError: { code: 'provider_auth', provider: 'claude', message: 'Claude Code is installed but has no usable login in the environment Hermes runs it in.' } };
  const M = harness(fresh, true); await M.load();
  const html = M.failureHtml({ s: run, busy: '', canRetry: true });
  assert.match(html, /data-chreason="provider_auth"/);
  // Miguel, 17 Dec 2026: the owner gets Sign in with Claude, never the box's raw login advice.
  assert.match(html, /data-chreconnect="wizard-claude"[^>]*>Sign in with Claude</);
  assert.doesNotMatch(html, /no usable login|claude auth login|CLAUDE_CODE_OAUTH_TOKEN/);
  assert.doesNotMatch(html, /The last request didn’t finish/);
  // Native route signed back in (issue 1799) still reads as a plain failed send.
  const M2 = harness({ ...fresh, legacyStatus: 'connected' }, true); await M2.load();
  assert.doesNotMatch(M2.failureHtml({ s: run, busy: '', canRetry: true }), /data-chreason=/);
});

test('main versus routed threads: routed agents keep their own Claude route and their own sign-in reading', async () => {
  const kinds = ['host-profile', 'container', 'restricted'];
  const agents = Object.fromEntries(kinds.map(k => [k, { id: k, kind: k, label: k, model: { provider: SUB, model: 'claude-opus-5-5[1m]', allowed_models: ['claude-opus-5-5[1m]'] } }]));
  const allows = (a, m) => a.model.allowed_models.includes(m);
  const WosAgents = { isOther: id => id in agents, get: id => agents[id] || null, allows,
    route: (a, m) => ({ model: m && allows(a, m) ? m : a.model.model, provider: a.model.provider, agent: a.id }) };
  const WizLive = { session: () => null, agentOf: sid => sid.replace(/^thread-/, ''), ownerOf: s => s.agent || '' };
  const M = harness(fresh, true, { WosAgents, WizLive }); await M.load();
  // Main agent: the fresh-box fix keeps Opus on the signed-in native route.
  assert.deepEqual({ ...M.snapshot('') }, { model: 'claude-opus-5-5', provider: 'anthropic' });
  assert.equal((await M.resolveRoute(M.snapshot(''))).provider, 'anthropic');
  const failed = agent => ({ id: `thread-${agent || 'main'}`, status: 'failed', model: 'claude-opus-5-5[1m]', provider: SUB, ...(agent ? { agent } : {}),
    runError: { code: 'provider_auth', provider: 'claude', message: 'Claude Code is installed but has no usable login in the environment Hermes runs it in.' } });
  assert.match(M.failureHtml({ s: failed(''), busy: '', canRetry: true }), /data-chreason="provider_auth"/);
  for (const k of kinds) {
    // Routed agents run their own engine: their pinned subscription route is untouched...
    assert.deepEqual({ ...M.snapshot('', null, k) }, { model: 'claude-opus-5-5[1m]', provider: SUB, agent: k }, `new ${k} chat`);
    assert.deepEqual({ ...M.snapshot(`thread-${k}`) }, { model: 'claude-opus-5-5[1m]', provider: SUB, agent: k }, `routed ${k} thread`);
    assert.equal((await M.resolveRoute(M.snapshot('', null, k))).provider, SUB);
    // ...and the main engine's missing Claude Code login says nothing about theirs (issue 1799 behaviour stays).
    assert.doesNotMatch(M.failureHtml({ s: failed(k), busy: '', canRetry: true }), /data-chreason=/, `${k} failure`);
  }
});
