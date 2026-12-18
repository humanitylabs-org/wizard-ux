// wizard-ux issue 3140 (tester receipt): with the phone offline, a reply written meanwhile must not say "Can't reach
// Wizard · retrying", offer Retry now / Open Troubleshooter or hold the thread in Working with a spinner. "The device
// is offline" is one reach state (WizReach.offline/failure/label, web/core/reach.js) every chat surface follows, and a
// send saved offline keeps the thread's own status (live.js applyPend). Back online it is Sending/Working as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withWebParts } from './fixtures/web-parts.mjs';
import { withParts } from './fixtures/chats-parts.mjs';

const read = p => withWebParts(readFileSync(new URL('../web/' + p, import.meta.url), 'utf8'));

function reach(offline) {
  const calls = [];
  const ctx = { document: { documentElement: { dataset: {} }, hidden: false, addEventListener() {} }, navigator: { onLine: true },
    location: { hostname: 'wizard.example.com' }, Event, AbortController, Date, console, dispatchEvent() {}, addEventListener() {},
    setTimeout: () => 0, clearTimeout() {}, WosPoll: { offline: () => offline.on },
    fetch: async url => { calls.push(url); return { ok: true, status: 200, json: async () => ({ status: 'ok', checks: [], overall: 'ok' }) }; } };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInNewContext(read('core/reach.js'), ctx);
  return { api: ctx.WizReach, calls };
}

test('offline: failure() and label() say saved / offline, never "Can\'t reach" or retrying, and diagnose nothing', () => {
  const offline = { on: true }, h = reach(offline);
  const before = h.calls.length;
  assert.equal(h.api.offline(), true);
  const f = h.api.failure();
  assert.equal(f.layer, 'offline');
  assert.equal(f.short, 'You’re offline');
  assert.doesNotMatch(f.message + f.short, /can.t reach|retrying/i);
  assert.equal(h.api.label('send'), 'Saved · sends when you’re back online');
  assert.equal(h.api.label('send', { count: 3 }), '3 messages saved · send when you’re back online');
  assert.equal(h.api.label('read'), 'You’re offline');
  assert.equal(h.calls.filter(u => String(u).startsWith('/troubleshoot/')).length - before, 0, 'no connection diagnosis while offline');
  // Back online: the usual wording returns (a fresh diagnosis is pending, so "Reconnecting…").
  offline.on = false;
  assert.equal(h.api.offline(), false);
  assert.notEqual(h.api.failure().layer, 'offline');
  assert.doesNotMatch(h.api.label('send'), /back online/);
});

test('live.js: a send saved offline keeps the thread\'s own status; back online it is held in Working again', async () => {
  const live = read('live.js');
  const start = live.indexOf('  const PEND = new Map()'), end = live.indexOf('  const commandId =', start);
  const { runWithChatsModel } = await import('./fixtures/chats-list-model.mjs');
  const offline = { on: true }, events = [];
  const row = { id: 'wizard_a', status: 'completed', runId: '' };
  const L = { sessions: [row], agentSessions: {} };
  const item = { id: 'ob1', kind: 'reply', sessionId: 'wizard_a', state: 'waiting', text: 'Written offline', createdAt: Date.now() };
  const OB = { _items: new Map([[item.id, item]]) };
  const c = { L, OB, WORKING: new Set(['submitting', 'queued', 'running', 'stopping']), otherAgent: () => false, AGENT_OF: new Map(), Date,
    WosPoll: { offline: () => offline.on }, queueMicrotask: fn => fn(), dispatchEvent: e => events.push(e.type), Event };
  c.globalThis = c;
  runWithChatsModel(live.slice(start, end) + '\nthis.api = { syncPending, applyPend, PEND };', c);
  assert.equal(c.api.syncPending(OB), true);
  assert.equal(row.status, 'completed', 'not Working while the phone is offline');
  assert.equal(row.pend, 'offline');
  assert.equal(row.pendText, 'Written offline');
  assert.deepEqual(events, ['wizreachchange'], 'the open thread repaints whole (header, Stop, composer)');
  // A new chat this device made while offline: listed, but nothing runs in it yet.
  const fresh = { id: 'ob2', kind: 'new', sessionId: 'wizard_new', state: 'queued', text: 'New one', createdAt: Date.now() + 1 };
  OB._items.set(fresh.id, fresh); c.api.syncPending(OB);
  const synthetic = L.sessions.find(s => s.id === 'wizard_new');
  assert.ok(synthetic, 'the new chat is listed');
  assert.equal(c.WORKING.has(synthetic.status), false, 'a new chat saved offline is not Working');
  // Back online: the outbox sends it, and the thread is held in Working from then on, as before.
  offline.on = false; item.state = 'sending'; OB._items.delete(fresh.id);
  assert.equal(c.api.syncPending(OB), true);
  assert.equal(row.status, 'submitting');
  assert.equal(row.pend, 'sending');
  assert.equal(events.length, 3, 'one repaint per change of the saved-offline set (send, new chat, back online)');
});

test('chat surfaces: the pending row and the send pill wait calmly offline, with no Retry now or Troubleshooter', () => {
  const chats = withParts(read('core/chats.js'));
  const outbox = chats.slice(chats.indexOf('  function pendingState(p, s) {'), chats.indexOf('  const CLOCK_SVG'));
  const ctx = { window: { WizReach: { offline: () => true, savedOffline: 'Saved · sends when you’re back online' }, WizConfig: { agent: () => 'Wizard' } },
    OUTBOX: { quarantined: () => false, offlineReplies: () => false, voiceWait: () => '' }, H: {}, esc: s => String(s), CLOCK_SVG: '<svg class="ob-clock"></svg>',
    reachLabel: () => 'Can’t reach Wizard · retrying', troubleshoot: '<button data-chtroubleshoot>Open Troubleshooter</button>' };
  vm.runInNewContext(outbox + '\nthis.pendingState = pendingState;', ctx);
  for (const state of ['waiting', 'queued']) {
    const html = ctx.pendingState({ id: 'ob1', state, text: 'Hi' }, null);
    assert.match(html, /Saved · sends when you’re back online/, state);
    assert.match(html, /ob-clock/, state);
    assert.doesNotMatch(html, /Retry|Troubleshoot|can.t reach/i, state);
  }
  // Online, a waiting send keeps today's Retry now and Troubleshooter.
  ctx.window.WizReach.offline = () => false;
  assert.match(ctx.pendingState({ id: 'ob1', state: 'waiting', text: 'Hi' }, null), /Retry now.*Open Troubleshooter/);
  // The Chats list's send pill (core/chats-drafts.js sendPill), run as the production renderer.
  const start = chats.indexOf('  function sendPill(items, w) {'), end = chats.indexOf('\n  // Rotate one storage write:', start);
  const pill = { ch: () => ({}), LIVE: { ok: true, session: () => ({ title: 'Synthetic chat' }) }, OUTBOX: { canRetry: () => true, quarantined: () => false }, H: {},
    WizReach: { offline: () => true }, reachLabel: (op, n) => (n > 1 ? `${n} messages saved · send when you’re back online` : 'Saved · sends when you’re back online'),
    troubleshoot: '<button data-chtroubleshoot>Open Troubleshooter</button>', esc: s => String(s), clip: s => s, CHECK_SVG: '', setTimeout, clearTimeout };
  vm.runInNewContext(chats.slice(start, end) + '\nthis.render = sendPill;', pill);
  for (const items of [[{ id: 'a', kind: 'reply', sessionId: 't', state: 'waiting' }], ['a', 'b'].map(id => ({ id, kind: 'reply', state: 'waiting' }))]) {
    const html = pill.render(items, { id: 'w' });
    assert.match(html, /saved · send|Saved · sends/);
    assert.match(html, /ob-clock/, 'a still clock');
    assert.doesNotMatch(html, /class="dots"|data-chtroubleshoot|data-obretry|can.t reach/i);
  }
});
