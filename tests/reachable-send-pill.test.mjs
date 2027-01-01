import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withParts } from './fixtures/chats-parts.mjs'; // chats.js parts moved out verbatim (issue 1665)

// Exercise the production renderer, not a second implementation of its branches.
const source = withParts(readFileSync(new URL('../web/core/chats.js', import.meta.url), 'utf8'));
const reachSource = readFileSync(new URL('../web/core/reach.js', import.meta.url), 'utf8');
const reachCtx = { navigator: { onLine: true }, location: { hostname: 'synthetic.test' }, AbortController, Event, setTimeout, clearTimeout, dispatchEvent() {}, fetch: async () => { throw new Error('not used'); } };
reachCtx.window = reachCtx; vm.runInNewContext(reachSource, reachCtx);
const start = source.indexOf('  function sendPill(items, w) {');
const end = source.indexOf('\n  // Rotate one storage write:', start);
assert.ok(start >= 0 && end > start);
function render(items, diagnosis = { layer: 'send', short: 'Reconnecting…' }) {
  const ctx = { ch: () => ({}), LIVE: { ok: true, session: () => ({ title: 'Synthetic chat' }) },
    OUTBOX: { canRetry: () => true, quarantined: () => false }, H: {},
    reach: () => diagnosis, reachLabel: (operation, count) => reachCtx.WizReach.label(operation, { count, diagnosis }), troubleshoot: '<button data-chtroubleshoot>Open Troubleshooter</button>',
    esc: s => String(s), clip: s => s, CHECK_SVG: '', setTimeout, clearTimeout };
  vm.runInNewContext(source.slice(start, end) + '\nthis.render = sendPill;', ctx);
  const before = JSON.stringify(items);
  const html = ctx.render(items, { id: 'synthetic-window' });
  assert.equal(JSON.stringify(items), before, 'rendering preserves original message custody');
  return html;
}
test('healthy probes leave a visible, actionable saved-message card, not a connection claim', () => {
  const html = render([{ id: 'synthetic-one', kind: 'reply', sessionId: 'synthetic-thread', state: 'waiting' }]);
  assert.match(html, /Message not sent · retrying/);
  assert.match(html, /data-sendpill="1"/);
  assert.match(html, /data-obretry="synthetic-one"/);
  assert.match(html, /data-chtroubleshoot/);
  assert.doesNotMatch(html, /Wizard reachable/);
});
test('several waiting messages retain their count and Retry all action', () => {
  const html = render(['one', 'two'].map(id => ({ id, kind: 'reply', state: 'waiting' })));
  assert.match(html, /2 messages not sent · retrying/);
  assert.match(html, /data-obretryall/);
});
test('an actual diagnosed outage still names the connection failure in the saved-message card', () => {
  assert.match(render([{ id: 'synthetic', state: 'waiting' }], { layer: 'tailscale', short: 'Can’t reach Wizard · retrying' }), /Can’t reach Wizard · retrying/);
});
test('permanent and unconfirmed failures keep their distinct, actionable custody feedback', () => {
  assert.match(render([{ id: 'synthetic', state: 'failed' }]), /Not sent/);
  assert.match(render([{ id: 'synthetic', state: 'unconfirmed' }]), /Could not confirm · originals kept/);
});

// wizard-ux issue 3393: a message held while WizardOS updates is not being sent, and has not failed.
const LINE = 'Waiting while WizardOS updates · sends when it’s done';
function pill(items, { paused = true, state = {}, records = {} } = {}) {
  const ctx = { ch: () => state, LIVE: { ok: true, session: () => null }, H: {}, reachLabel: () => 'Message not sent · retrying', troubleshoot: '',
    OUTBOX: { canRetry: () => true, quarantined: () => false, get: id => records[id] || null, updateHold: it => paused && ['queued', 'waiting'].includes(it.state) ? LINE : '' },
    esc: s => String(s), clip: s => s, CHECK_SVG: '', setTimeout: () => 0, clearTimeout };
  vm.runInNewContext(source.slice(start, end) + '\nthis.render = sendPill;', ctx);
  return ctx.render(items, { id: 'synthetic-window' });
}
test('held while WizardOS updates: the pill says so with a clock, no dots and no button', () => {
  for (const state of ['queued', 'waiting']) {
    const html = pill([{ id: 'one', kind: 'new', state }]);
    assert.ok(html.includes(LINE), html);
    assert.match(html, /class="ob-clock"/);
    assert.doesNotMatch(html, /Sending|class="dots"|<button/);
  }
  const two = pill(['one', 'two'].map(id => ({ id, kind: 'new', state: 'queued' })));
  assert.match(two, /2 messages · sends when it’s done/); assert.doesNotMatch(two, /Sending|class="dots"|<button/);
});
test('with no update the same message still reads Sending, and a failed one keeps its Retry during an update', () => {
  const html = pill([{ id: 'one', kind: 'new', state: 'queued' }], { paused: false });
  assert.match(html, /Sending · New chat/); assert.match(html, /class="dots"/);
  assert.match(pill([{ id: 'one', kind: 'new', state: 'failed' }]), /Not sent · New chat.*data-obretry/);
});
test('a deleted message flashes no Sent; a sent one still does', () => {
  const gone = records => pill([], { state: { pillIds: 'one' }, records });
  assert.equal(gone({ one: { state: 'sent', compact: true, withdrawn: true } }), '');
  assert.match(gone({ one: { state: 'sent' } }), /Sent/);
});
