// humanitylabs-org/wizard-ux#3154: Resources › AI accounts leads each account with its service (from provider
// metadata only), puts the identifier under it, shares one reset line when every window resets together, and keeps
// non-reading accounts under "Account status", each said once. Settings' html() stays as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../web/core/usage.js', import.meta.url), 'utf8');
const boot = () => { const ctx = vm.createContext({ window: { WizConfig: { timeZone: () => 'Europe/Paris' } }, Intl, Date }); vm.runInContext(source, ctx); return ctx.window.WosUsage; };
const now = Date.parse('2026-12-19T06:00:00Z'), at = h => new Date(now + h * 36e5).toISOString();
const w = (id, label, used, h) => ({ id, label, usedPercent: used, resetsAt: at(h) });
const payload = { fetchedAt: at(0), providers: [
  { id: 'chatgpt', name: 'ChatGPT', accounts: [
    { id: 'chatgpt:a', name: 'owner@example.test', email: 'owner@example.test', status: 'ok', fetchedAt: at(0), limits: [w('5h', '5 hour', 20, 2), w('week', 'Weekly', 40, 90)] },
    { id: 'chatgpt:b', name: 'ChatGPT subscription', email: 'work@example.test', status: 'ok', fetchedAt: at(0), limits: [w('week', 'Weekly', 10, 90), w('codex', 'Weekly · GPT-5 Codex', 5, 90)] }] },
  { id: 'claude', name: 'Claude', accounts: [
    { id: 'claude:x', name: 'me@example.test', email: 'me@example.test', plan: 'Max', status: 'ok', fetchedAt: at(0), limits: [w('s', 'Session', 30, 1), w('fable', 'Weekly · Fable', 60, 30)] },
    { id: 'claude:y', name: 'Claude', status: 'unavailable', limits: [], error: { code: 'provider_error', message: 'Usage unavailable' } },
    { id: 'claude:z', name: 'old@example.test', email: 'old@example.test', status: 'unavailable', limits: [], error: { code: 'provider_error', message: 'Rate limited by Anthropic' } }] },
  { id: 'acct-77', name: 'someone@example.test', status: 'ok', fetchedAt: at(0), limits: [w('weekly', 'Weekly', 50, 30)] },
  { id: 'tinfoil', name: 'Tinfoil', status: 'unavailable', limits: [], error: { code: 'signed_out', message: "Tinfoil isn't signed in." } }] };
const render = (U, p = payload) => { U.snap = U.normalize(p); return U.html(now, { accounts: true }); };
const blocks = h => [...h.matchAll(/<section class="us-acct[^"]*" data-usage-account="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)].map(m => ({ id: m[1], html: m[2], svc: m[2].match(/class="us-svc">([^<]*)</)[1], who: (m[2].match(/class="us-who"[^>]*>([^<]*)</) || [])[1] || '' }));
const statusOf = (h, id) => (h.match(new RegExp(`data-usage-status="${id}">([\\s\\S]*?)</div>`)) || [])[1] || '';
const text = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('service comes from provider metadata only, never from an address or a model', () => {
  const U = boot(), s = U.normalize(payload);
  assert.deepEqual(s.providers.map(p => p.service), ['ChatGPT', 'ChatGPT', 'Claude', 'Claude', 'Claude', '', 'Tinfoil']);
  assert.equal(U.normalize({ providers: [{ id: 'claude:1', provider: 'claude', name: 'a@b.test', limits: [] }] }).providers[0].service, 'Claude');
  assert.equal(U.normalize({ providers: [{ id: 'x:1', provider: 'x', name: 'Fable', limits: [] }] }).providers[0].service, '', 'an account name is not a service');
});

test('each account block leads with its service, then the identifier, then its windows', () => {
  const b = blocks(render(boot()));
  assert.deepEqual(b.map(x => x.svc), ['ChatGPT', 'ChatGPT', 'Claude', 'Unknown service']);
  assert.deepEqual(b.map(x => x.who), ['owner@example.test', 'work@example.test', 'me@example.test · Max', 'someone@example.test']);
  const labels = x => [...x.html.matchAll(/<div class="us-t"><b>([^<]*)<\/b><span class="us-p">(\d+)% used/g)].map(m => `${m[1]}=${m[2]}`);
  assert.deepEqual(b.map(labels), [['5 hour=20', 'Weekly=40'], ['Weekly=10', 'Weekly · GPT-5 Codex=5'], ['Session=30', 'Weekly · Fable=60'], ['Weekly=50']]);
  for (const x of b) assert.match(x.html, /class="us-bar" role="meter"/);
});

test('one reset line when every window resets at the same instant, else one per window', () => {
  const b = blocks(render(boot()));
  const own = x => (x.html.match(/<small class="us-r">/g) || []).length, all = x => (x.html.match(/us-r-all/g) || []).length;
  assert.deepEqual(b.map(own), [2, 0, 2, 1]);
  assert.deepEqual(b.map(all), [0, 1, 0, 0]);
  assert.match(b[1].html, /All windows: Resets in 3d 18h · Wed 01:00/, 'exact moment in the configured zone');
});

test('non-reading accounts sit under Account status, each said once, Reconnect kept', () => {
  const h = render(boot());
  assert.match(h, /<div class="us-status" role="group" aria-label="Account status"><h5>Account status<\/h5>/);
  const un = text(statusOf(h, 'claude:y'));
  assert.equal(un, 'Claude Usage unavailable');
  assert.equal(text(statusOf(h, 'claude:z')), 'Claude old@example.test Usage unavailable Rate limited by Anthropic', 'useful detail stays');
  assert.match(text(statusOf(h, 'tinfoil')), /^Tinfoil Disconnected · reconnect to read usage$/);
  assert.match(h, /<div class="us-fix"><button type="button" class="us-reconnect" data-res-signin="wizard-tinfoil" data-res-reconnect="1">Reconnect Tinfoil<\/button>/);
  assert.doesNotMatch(h, /couldn’t read usage/);
});

test('footer keeps freshness and drops the raw zone id; Settings html() is unchanged', () => {
  const U = boot(), h = render(U), foot = h.match(/<p class="st-note">([^<]*)<\/p><\/div>$/)[1];
  assert.match(foot, /^Updated /); assert.doesNotMatch(h, /Europe\/Paris|times in/);
  const settings = U.html(now);
  assert.match(settings, /times in Europe\/Paris/);
  assert.match(settings, /owner@example\.test · 5 hour/);
  assert.doesNotMatch(settings, /us-acct|Account status/);
});

test('paid usage lines stay with their account, values unchanged', () => {
  const p = { providers: [{ id: 'chatgpt', name: 'ChatGPT', status: 'ok', fetchedAt: at(0), limits: [w('s', 'Session', 30, 1)], paid: { type: 'spend', enabled: true, usedMinor: 1234, limitMinor: 5000, exponent: 2, currency: 'USD' } }] };
  const h = render(boot(), p);
  assert.match(blocks(h)[0].html, /<p class="st-note us-paid">Extra usage: \$12\.34 of \$50\.00<\/p>/);
});
