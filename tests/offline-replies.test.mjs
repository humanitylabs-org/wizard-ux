import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Offline replies (humanitylabs-org/wizard-ux#3133, switch wizard/offline-replies, off by default). The browser run is
// tests/qa-offline-replies.cjs; these pin the two pieces it rests on, with the switch on and off.
const SWITCH = 'wizard/offline-replies';

// 1. The model list survives offline: the last list the box gave is kept on the device and used when the box can't be
//    reached, so a voice reply written offline still gets its model route. Off: nothing is kept or read.
const models = readFileSync(new URL('../web/core/chat-models.js', import.meta.url), 'utf8');
function modelsCtx(tweaks, store, answer) {
  const fetch = async url => {
    if (!String(url).includes('/model/options')) return { ok: false, status: 404, json: async () => null };
    if (!answer) throw new TypeError('Failed to fetch');
    return { ok: true, status: 200, json: async () => ({ provider: 'anthropic', model: 'claude-opus-5-5', providers: [{ slug: 'anthropic', authenticated: true, models: ['claude-opus-5-5'] }] }) };
  };
  const ctx = { console, fetch, AbortSignal: { timeout: () => undefined }, Event: class { constructor(t) { this.type = t; } },
    setTimeout: () => 0, clearTimeout() {}, navigator: { onLine: !!answer },
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) },
    document: { documentElement: { dataset: { tweaks }, getAttribute: () => null }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    addEventListener() {}, dispatchEvent() {} };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(models, ctx);
  return ctx.WosModels;
}

test('switch on: the model list read online is used again after reopening offline', async () => {
  const store = new Map();
  const online = modelsCtx(SWITCH, store, true);
  await online.load(true);
  assert.ok(online.defaultOption()?.value, 'the box gave a default model');
  assert.ok(store.get('wos.models.offline.v1'), 'kept on this device');
  const offline = modelsCtx(SWITCH, store, false);
  await offline.load(true);
  assert.equal(offline.defaultOption()?.value, online.defaultOption().value, 'offline, the kept list routes the reply');
  assert.equal(offline.defaultOption()?.provider, online.defaultOption().provider);
});

test('switch off: nothing is kept, and offline there is no list (as on main)', async () => {
  const store = new Map();
  await modelsCtx('', store, true).load(true);
  assert.equal(store.size, 0);
  store.set('wos.models.offline.v1', JSON.stringify({ options: [{ value: 'claude-opus-5-5', provider: 'anthropic', isGlobalDefault: true }] }));
  const offline = modelsCtx('', store, false);
  await offline.load(true);
  assert.equal(offline.defaultOption(), null);
});

// 2. A reply waiting for the connection: "Waiting to send" with a clock, Edit (words only) and Delete, neither once its
//    request may have reached Wizard; repeated failures read "Couldn't send" with Retry and Delete. Off: main's words.
const outbox = readFileSync(new URL('../web/core/chats-outbox.js', import.meta.url), 'utf8');
function paint(on, item, { onLine = false } = {}) {
  const ctx = { console, navigator: { onLine }, globalThis: null };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.window.WizConfig = { agent: () => 'Wizard' };
  vm.createContext(ctx); vm.runInContext(outbox, ctx);
  const OUTBOX = {
    offlineReplies: () => on, quarantined: () => false, canRetry: () => true, voiceWait: () => '',
    offlineWaiting: it => on && (it.state === 'waiting' || (['queued', 'sending'].includes(it.state) && !onLine)),
    lateLabel: () => '', forThread: () => [],
  };
  const parts = ctx.WizCore.chatsParts.outbox({ OUTBOX, esc: s => String(s), H: {}, KIT: { reply: { clean: () => null }, tapsOf: t => ({ text: t, taps: [] }) },
    reachLabel: () => 'Can’t reach Wizard · retrying', troubleshoot: '<button data-chtroubleshoot>Open Troubleshooter</button>', md: s => s,
    replyCard: () => '', userMedia: () => '', MIC_SVG: '', CHECK_SVG: '' });
  return parts.pendingHtml(item, null, null);
}
const text = (state, extra = {}) => ({ id: 'wos-1', kind: 'reply', sessionId: 's', state, text: 'Hello', createdAt: 1, ...extra });

test('switch on: a reply waiting for the connection says Waiting to send, with Edit and Delete', () => {
  const html = paint(true, text('waiting'));
  assert.match(html, /class="ob-clock"/);
  assert.match(html, /Waiting to send/);
  assert.match(html, /data-obqedit="wos-1"/);
  assert.match(html, /data-obqdelete="wos-1"/);
  assert.doesNotMatch(html, /Troubleshooter|Retry now/);
  // A voice note, or a reply whose request may already have reached Wizard: Delete only.
  assert.doesNotMatch(paint(true, text('waiting', { audioType: 'audio/webm', text: '' })), /data-obqedit/);
  // Its request may already be with Wizard: neither Edit nor Delete (the retry settles it under the same key).
  assert.doesNotMatch(paint(true, text('waiting', { postLeft: true })), /data-obq/);
  assert.match(paint(true, text('waiting', { postLeft: true })), /Waiting to send/);
});

test('switch on: a reply that waited offline and kept failing says Couldn’t send with Retry and Delete', () => {
  const html = paint(true, text('failed', { error: 'Wizard was unavailable (502)', offlineQueued: true }));
  assert.match(html, /Couldn’t send · Wizard was unavailable \(502\)/);
  assert.match(html, /data-obretry="wos-1"/);
  assert.match(html, /data-obqdelete="wos-1"/);
  // If its request may still be with Wizard, Dismiss (keeps the original) instead of Delete.
  const left = paint(true, text('failed', { error: 'x', offlineQueued: true, postLeft: true }));
  assert.match(left, /data-obdismissfailed/);
  assert.doesNotMatch(left, /data-obqdelete|data-obqedit/);
  // Any other failed send keeps main's row (Not sent, Edit, Dismiss).
  const other = paint(true, text('failed', { error: 'x' }));
  assert.match(other, /Not sent · x/);
  assert.match(other, /data-obdismissfailed/);
  assert.doesNotMatch(other, /Couldn’t send|data-obq/);
});

test('switch off: the waiting and failed rows read exactly as on main', () => {
  const waiting = paint(false, text('waiting'));
  assert.match(waiting, /Can’t reach Wizard · retrying/);
  assert.match(waiting, /Retry now/);
  assert.doesNotMatch(waiting, /Waiting to send|data-obq/);
  const failed = paint(false, text('failed', { error: 'x' }));
  assert.match(failed, /Not sent · x/);
  assert.match(failed, /data-obdismissfailed/);
  assert.doesNotMatch(failed, /Couldn’t send|data-obq/);
});
