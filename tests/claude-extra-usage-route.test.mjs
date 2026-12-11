// Issue 2838: Hermes' native Claude route (`anthropic`) bills the account's extra usage, not the Claude plan. The
// picker labelled it "Claude subscription · Hermes pool" and gave it every Claude slot, so once extra usage ran out
// every send failed in ~2 s while the subscription route still answered.
// Run: node --test tests/claude-extra-usage-route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const source = readFileSync(new URL('../web/core/chat-models.js', import.meta.url), 'utf8');
const SUB = 'claude-subscription-directsdk-experimental';
const catalogue = (sub = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], native = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']) => ({
  provider: 'openai-codex', model: 'gpt-6.1-sol', providers: [
    { slug: 'openai-codex', authenticated: true, models: ['gpt-6.1-sol'] },
    { slug: SUB, authenticated: true, models: sub },
    { slug: 'anthropic', authenticated: true, models: native }] });
async function load(nativeStatus, payload = catalogue()) {
  const window = {};
  const connection = { accounts: [{ id: 'legacy-claude-code', status: 'ready' }, { id: 'acct-2', status: nativeStatus }] };
  const fetch = async url => ({ ok: true, status: 200, json: async () => url.includes('wizard-claude') ? connection : url.includes('model/options') ? payload : null });
  vm.runInNewContext(source, { window, fetch, AbortSignal, console });
  await window.WosModels.load();
  return window.WosModels;
}
const slot = (M, f) => M.popHtml({ mode: 'new', cur: { model: 'gpt-6.1-sol', provider: 'openai-codex' } }).list.find(o => M.family(o.value, o.provider) === `claude:${f}`);

test('every Claude slot runs on the subscription, ready or exhausted native pool; native is labelled extra usage', async () => {
  for (const status of ['ready', 'connected', 'exhausted', 'rate_limited']) {
    const M = await load(status);
    for (const f of ['opus', 'sonnet', 'haiku']) assert.equal(slot(M, f).provider, SUB, `${status} ${f}`);
    const native = M.options.filter(o => o.provider === 'anthropic');
    assert.equal(native.length, 3, 'the native route stays listed for an on-purpose pick');
    for (const o of native) assert.equal(o.description, 'Claude extra usage · billed beyond your plan');
    assert(M.options.filter(o => o.provider === SUB).every(o => o.description === 'Claude subscription'));
    assert.equal(slot(M, 'sonnet').provider, SUB);
    // An explicit native thread pick keeps its route.
    assert.equal(M.visible('claude-sonnet-5-5', 'anthropic').find(o => M.family(o.value, o.provider) === 'claude:sonnet').provider, 'anthropic');
  }
});

test('an exhausted native pool never wins a family, even with a newer version than the subscription lists', async () => {
  const lag = catalogue(['claude-sonnet-5[1m]'], ['claude-sonnet-5-5']);
  for (const status of ['exhausted', 'rate_limited']) assert.equal(slot(await load(status, lag), 'sonnet').provider, SUB, status);
  // A usable pool with a model the subscription catalogue lacks still offers it (owner-correction 1043), labelled.
  const ready = slot(await load('ready', lag), 'sonnet');
  assert.equal(ready.provider, 'anthropic'); assert.equal(ready.value, 'claude-sonnet-5-5');
  assert.equal(ready.description, 'Claude extra usage · billed beyond your plan');
  // Full usage meters on a connected native account count as out too.
  const fetchedAt = new Date().toISOString();
  const window = {};
  const connection = { accounts: [{ id: 'acct-2', status: 'ok', usage: { fetchedAt, limits: [{ id: 'weekly_all:weekly', usedPercent: 100, remainingPercent: 0 }] } }] };
  const fetch = async url => ({ ok: true, status: 200, json: async () => url.includes('wizard-claude') ? connection : url.includes('model/options') ? lag : null });
  vm.runInNewContext(source, { window, fetch, AbortSignal, console });
  await window.WosModels.load();
  assert.equal(slot(window.WosModels, 'sonnet').provider, SUB);
});

test('an out-of-extra-usage failure names it and offers Choose another model before Retry', () => {
  const window = { WosAgents: { lock: () => '' } };
  const document = { documentElement: { dataset: { tweaks: '' } } };
  vm.runInContext(source, modelContext({ window, document, localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({}), console }));
  const M = window.WosModels;
  const buttons = html => [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map(m => m[1]);
  const message = "HTTP 400: You're out of extra usage. Add more at claude.ai/settings/usage and keep going.";
  // provider_quota from a current Agent Service, unknown from one that predates the fix: both read the same.
  for (const code of ['provider_quota', 'unknown']) {
    const s = { id: 's1', status: 'failed', model: 'claude-sonnet-5-5', provider: 'anthropic', preview: 'hi', runError: { code, provider: 'anthropic', message } };
    const html = M.failureHtml({ s, busy: '', retryLabel: 'Retry', canRetry: true });
    assert.match(html, /Claude extra usage used up/, code);
    assert.match(html, /subscription models still work/);
    assert.match(html, / model-first/);
    const b = buttons(html);
    assert(b.findIndex(x => /another model/i.test(x)) < b.indexOf('Retry'), `${code}: ${b}`);
  }
  // Other quota failures keep their own words.
  const other = M.failureHtml({ s: { id: 's2', status: 'failed', model: 'gpt-6-sol', provider: 'openai-codex', runError: { code: 'provider_quota', provider: 'openai-codex', message: 'usage_limit_reached' } }, busy: '', retryLabel: 'Retry', canRetry: true });
  assert.match(other, /ChatGPT usage limit reached/);
  assert.doesNotMatch(other, /extra usage/);
});
