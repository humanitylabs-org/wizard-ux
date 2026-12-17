import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// Miguel, 17 Dec 2026: a Mac signed in with ChatGPT only during setup. Hermes lists the Claude subscription route as
// authenticated whenever its plugin is installed (inventory: authenticated = not skeleton), so the picker offered Fable,
// Opus, Sonnet and Haiku, and a Fable "hi" failed with the box's raw `claude auth login` advice. A provider that isn't
// signed in now shows only its Sign in row, and every picker ends with Add a provider or model.
const source = readFileSync(new URL('../web/core/chat-models.js', import.meta.url), 'utf8');
const SUB = 'claude-subscription-directsdk-experimental';
// The live openai-codex catalogue this box's ChatGPT sign-in returns (17 Dec 2026, /api/model/options).
const CODEX = ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6.1-sol-900k', 'gpt-6-astra', 'gpt-6-astra-900k',
  'gpt-6-sol', 'gpt-6-sol-900k', 'gpt-6-luna', 'gpt-6-luna-900k', 'gpt-5.6-luna', 'gpt-5.6-luna-900k'];
const chatgptOnly = (model = 'gpt-6.3-astra') => ({ model, provider: 'openai-codex', providers: [
  { slug: 'openai-codex', authenticated: true, is_current: true, models: CODEX },
  { slug: SUB, authenticated: true, is_current: false, models: ['claude-fable-5-2[1m]', 'claude-opus-5-5[1m]', 'claude-sonnet-5-5[1m]', 'claude-haiku-5-5'] },
] });
// The Claude app with nothing signed in: no accounts, no Claude Code login.
const noClaude = { accounts: [], legacyStatus: 'not_connected', legacySignin: false, alongside: false };
function harness(payload, accounts, extra = {}) {
  const window = { ...extra };
  const fetch = async url => url.includes('wizard-claude') ? { ok: true, status: 200, json: async () => accounts }
    : url.includes('model/options') ? { ok: true, status: 200, json: async () => payload } : { ok: false, status: 404, json: async () => null };
  vm.runInNewContext(source, { window, fetch, AbortSignal, console, document: { documentElement: { dataset: {} } }, location: { href: 'http://x/' } });
  return window.WosModels;
}

test('ChatGPT only: no Claude models, a Sign in with Claude row, and Add a provider or model', async () => {
  const M = harness(chatgptOnly(), noClaude); await M.load();
  assert.equal(M.connected('claude'), false);
  assert.equal(M.connected('chatgpt'), true);
  const vis = M.visible('', '', false);
  assert(!vis.some(o => o.provider === SUB), 'signed-out Claude route is not offered');
  for (const html of [M.popHtml({ mode: 'new', cur: null }).html, M.sheetHtml({ mode: 'new', cur: null }).html]) {
    assert.doesNotMatch(html, />(Fable|Opus|Sonnet|Haiku)</);
    assert.match(html, /data-msignin="wizard-claude"[^>]*>Sign in with Claude</);
    assert.doesNotMatch(html, /Sign in with ChatGPT/);
    assert.match(html, /data-maddprovider href="\/wizard-os-home\/store\/index.html\?kind=connections"[^>]*>Add a provider or model</);
  }
});

test('ChatGPT only: the default and the Astra row are GPT Astra 6.3, the newest Astra', async () => {
  const M = harness(chatgptOnly(), noClaude); await M.load();
  assert.deepEqual({ v: M.defaultOption().value, p: M.defaultOption().provider }, { v: 'gpt-6.3-astra', p: 'openai-codex' });
  const astra = M.visible('', '', false).find(o => M.family(o.value, o.provider) === 'gpt:astra');
  assert.equal(astra.value, 'gpt-6.3-astra');
  // Even on a box still configured with Luna, Astra in the picker is 6.3, never the older 6 or 6.2.
  const L = harness(chatgptOnly('gpt-6-luna'), noClaude); await L.load();
  assert.equal(L.visible('', '', false).find(o => L.family(o.value, o.provider) === 'gpt:astra').value, 'gpt-6.3-astra');
});

test('Claude only: a Sign in with ChatGPT row; both signed in: no sign-in rows', async () => {
  const claudeOnly = { model: 'claude-opus-5-5', provider: 'anthropic', providers: [
    { slug: 'anthropic', authenticated: true, is_current: true, models: ['claude-opus-5-5', 'claude-fable-5-2'] },
    { slug: 'openai-codex', authenticated: false, models: CODEX }] };
  const ready = { accounts: [{ id: 'a1', status: 'ready' }], legacyStatus: 'same-as-agent' };
  const C = harness(claudeOnly, ready); await C.load();
  const html = C.popHtml({ mode: 'new', cur: null }).html;
  assert.match(html, /data-msignin="wizard-chatgpt"[^>]*>Sign in with ChatGPT</);
  assert.doesNotMatch(html, /Sign in with Claude/);
  assert.match(html, /Add a provider or model/);
  const B = harness({ ...chatgptOnly(), providers: chatgptOnly().providers }, ready); await B.load();
  const both = B.popHtml({ mode: 'new', cur: null }).html;
  assert.doesNotMatch(both, /data-msignin/);
  assert.match(both, /Add a provider or model/);
  assert.match(both, />Opus</);
});

test('Fable on a signed-out Claude: plain Sign in with Claude, no CLI text', async () => {
  const M = harness(chatgptOnly(), noClaude); await M.load();
  const s = { id: 't1', status: 'failed', model: 'claude-fable-5-2[1m]', provider: SUB, runError: { code: 'provider_auth', provider: SUB,
    message: 'Claude Code is installed but has no usable login in the environment Hermes runs it in. Run `claude auth login` as the user Hermes runs as, set CLAUDE_CODE_OAUTH_TOKEN (from `claude setup-token`) in ~/.hermes/.env' } };
  const html = M.failureHtml({ s, busy: '', canRetry: true });
  assert.match(html, /Claude isn’t available: signed out or sign-in expired/);
  assert.match(html, /<button type="button" data-chreconnect="wizard-claude" data-recovery-run="">Sign in with Claude<\/button>/);
  assert.match(html, /data-chretrymodel/);
  assert.doesNotMatch(html, /claude auth login|CLAUDE_CODE_OAUTH_TOKEN|setup-token|\.env|no usable login|tap Retry/);
});

test('an API-key route signed out keeps Retry, never a subscription sign-in', async () => {
  const M = harness(chatgptOnly(), noClaude); await M.load();
  for (const provider of ['anthropic', 'openai', 'openrouter']) {
    const s = { id: 'k', status: 'failed', model: 'claude-opus-5-5', provider, runError: { code: 'provider_auth', provider, message: 'Invalid API key' } };
    const html = M.failureHtml({ s, busy: '', canRetry: true });
    assert.doesNotMatch(html, /data-chreconnect|Sign in with/, provider);
    assert.match(html, /data-chretry/, provider);
  }
  // Anthropic signed in through the Claude app (a fresh Mac's setup sign-in): the Claude app is the way back in.
  const N = harness(chatgptOnly(), { accounts: [{ id: 'n1', status: 'ready' }], legacyStatus: 'not_connected' }); await N.load();
  const s = { id: 'n', status: 'failed', model: 'claude-opus-5-5', provider: 'anthropic', runError: { code: 'provider_auth', provider: 'anthropic', message: 'x' } };
  assert.match(N.failureHtml({ s, busy: '', canRetry: true }), /data-chreconnect="wizard-claude"[^>]*>Sign in with Claude</);
});

test('other failures keep their message, except raw CLI advice', async () => {
  const M = harness(chatgptOnly(), noClaude); await M.load();
  const net = { id: 't2', status: 'failed', model: 'gpt-6.3-astra', provider: 'openai-codex', runError: { code: 'network', provider: 'openai-codex', message: 'Connection reset by peer' } };
  assert.match(M.failureHtml({ s: net, busy: '', canRetry: true }), /Connection reset by peer/);
  const cli = { ...net, runError: { code: 'unknown', provider: 'openai-codex', message: 'Run `hermes model` to pick another.' } };
  assert.doesNotMatch(M.failureHtml({ s: cli, busy: '', canRetry: true }), /hermes model/);
});
