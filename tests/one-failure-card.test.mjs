// Regression (wizard-ux issue 3119): one failed reply showed three errors in AI Chats: Hermes' generic "Your request
// was not processed" bubble, a "Reply not sent" notice with the box's words, and a "Needs retry" card that said only
// "didn't finish". The card is the only error: it carries the box's reason and "Your message is saved", and orders its
// buttons by what can help. Browser check on phone and desktop: tests/qa-one-failure-card.cjs.
// Run: node --test tests/one-failure-card.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withLiveParts } from './fixtures/live-parts.mjs';
import { withParts } from './fixtures/chats-parts.mjs';
import { between, runRecording } from './fixtures/source-slice.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
function models() {
  const window = { WosAgents: { lock: () => '' } };
  const document = { documentElement: { dataset: { tweaks: '' } } };
  vm.runInContext(read('web/core/chat-models.js'), modelContext({ window, document, localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({}), console }));
  return window.WosModels;
}
const buttons = html => [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map(m => m[1]);
const UNNAMED = 'Stopped with this error: “HTTP 400: invalid_request_error: tool_use ids must be unique”. Your message is saved: tap Retry, or choose another model.';
const failed = extra => ({ id: 's1', status: 'failed', model: 'claude-opus-4-6', provider: 'anthropic', ...extra });

test('the card says the box\'s reason once, saved message, and orders its buttons', () => {
  const M = models();
  const rejected = M.failureHtml({ s: failed({ safeError: UNNAMED }), busy: '', canRetry: true });
  assert.match(rejected, /Reply not sent/);
  assert.match(rejected, /tool_use ids must be unique”\. Your message is saved\. Retry on the same model will fail again/);
  assert.equal((rejected.match(/Your message is saved/g) || []).length, 1);
  assert.deepEqual(buttons(rejected), ['Choose another model', 'Retry', 'Dismiss']);
  const net = M.failureHtml({ s: failed({ safeError: 'Stopped with this error: “Connection reset by peer”. Your message is saved: tap Retry, or choose another model.' }), busy: '', canRetry: true });
  assert.match(net, /Connection reset by peer”\. Your message is saved\. Retry sends it again/);
  assert.deepEqual(buttons(net), ['Retry', 'Choose another model', 'Dismiss']);
  // No words from the box: the plain Needs retry card as before.
  const plain = M.failureHtml({ s: failed(), busy: '', canRetry: true });
  assert.match(plain, /Needs retry/); assert.deepEqual(buttons(plain), ['Retry', 'Choose another model', 'Dismiss']);
  // A provider error with no known reason that the same model rejects again: another model first.
  const re = M.runError(failed({ runError: { code: 'unknown', provider: 'anthropic', message: 'HTTP 400: invalid_request_error' } }));
  assert.equal(re.line, 'Claude rejected this request'); assert.equal(re.modelFirst, true);
  assert.equal(M.runError(failed({ runError: { code: 'unknown', provider: 'anthropic', message: 'HTTP 529: overloaded' } })).modelFirst, undefined);
});

function threadMsgs(s, { card, dismissed = false }) {
  const chats = withParts(read('web/core/chats.js'));
  const code = between(chats, '      const runErr = !working && !!window.WosModels?.runError?.(s);', '\n    }\n    // The Daily view');
  const turns = [];
  const ctx = runRecording('let msgs;\n' + code + '\nthis.msgs = msgs;', { window: { WosModels: models() }, s, working: false, held: false, pend: [], shown: [{ u: { text: 'Plan my week' } }], all: [], from: 0,
    c: { show: 20 }, isNew: false, w: { id: 'w1', thread: s.id }, TAG: '', esc: String, PW: { failCard: () => card }, needsMark: undefined, replyStd: undefined, turnAt: () => 0, KIT: { time: { dayKey: () => '', day: () => '' } },
    turnHtml: (c, tn, last, working, helper, quiet) => { turns.push(!!quiet); return `<div class="turn">${quiet ? '' : '<div class="failed_turn">Your request was not processed.</div>'}</div>`; },
    approvalHtml: () => '', pendingHtml: () => '', STI: {}, globalThis: { WosErrors: { dismissed: () => dismissed } } });
  return { html: ctx.msgs, quiet: turns };
}

test('while the card shows, the thread draws no generic bubble and no Reply not sent notice', () => {
  const s = failed({ safeError: UNNAMED });
  const t = threadMsgs(s, { card: true });
  assert.deepEqual(t.quiet, [true]); assert.doesNotMatch(t.html, /failed_turn|Reply not sent/);
  // Dismissed: the error is cleared, so its notice does not come back either.
  assert.doesNotMatch(threadMsgs(s, { card: false, dismissed: true }).html, /Reply not sent/);
  // A thread that isn't failed keeps the notice for words the box sends with it.
  const idle = threadMsgs({ ...s, status: 'idle' }, { card: false });
  assert.match(idle.html, /Reply not sent/); assert.deepEqual(idle.quiet, [false]);
});

// Agent chat parity (AGENTS.md): the same unnamed failure on the main agent and on a routed host-profile, container and
// restricted agent normalizes through the real live.js normalize() (detail and compact list rows) and draws the same
// one card: the same reason, the same buttons in the same order.
function normalizer() {
  const live = withLiveParts(read('web/live.js')), a = live.indexOf('  const READY_OR_ATTENTION'), b = live.indexOf('  /* ---- thread-seen');
  const context = modelContext({}); vm.runInContext(`${live.slice(a, b)}\nthis.normalize = normalize;`, context);
  return context.normalize;
}
const detailRow = agent => ({ id: `s-${agent || 'main'}`, title: 'Plan my week', status: 'failed', wizard_last_run_status: 'failed', model: 'claude-opus-4-6', provider: 'anthropic',
  last_user_message: { role: 'user', content: 'Plan my week' }, wizard_safe_error: UNNAMED, ...(agent ? { agent } : {}) });
const compactRow = agent => ({ listVersion: 1, id: `s-${agent || 'main'}`, title: 'Plan my week', status: 'failed', runId: '', lastRunStatus: 'failed', model: 'claude-opus-4-6', provider: 'anthropic',
  preview: 'Plan my week', agent: agent || '', safeError: UNNAMED });

test('main and routed threads (host-profile, container, restricted) draw the same one card', () => {
  const normalize = normalizer(), M = models();
  const render = s => { const html = M.failureHtml({ s, busy: '', canRetry: true }); return { reason: /tool_use ids must be unique/.test(html), saved: (html.match(/Your message is saved/g) || []).length, buttons: buttons(html) }; };
  const want = { reason: true, saved: 1, buttons: ['Choose another model', 'Retry', 'Dismiss'] };
  assert.deepEqual(render(normalize(detailRow(''))), want, 'main detail');
  assert.deepEqual(render(normalize(compactRow(''))), want, 'main compact');
  for (const kind of ['host-profile', 'container', 'restricted']) {
    const d = normalize(detailRow(kind)), c = normalize(compactRow(kind));
    assert.equal(d.agent, kind); assert.equal(c.agent, kind);
    assert.equal(d.safeError, UNNAMED, `${kind} detail keeps the box's words`); assert.equal(c.safeError, UNNAMED, `${kind} compact keeps the box's words`);
    assert.deepEqual(render(d), want, `${kind} detail render`);
    assert.deepEqual(render(c), want, `${kind} compact render`);
    // The thread draws only that card for a routed agent too.
    const t = threadMsgs(d, { card: true });
    assert.deepEqual(t.quiet, [true], `${kind}: no generic bubble`); assert.doesNotMatch(t.html, /Reply not sent/, `${kind}: no second notice`);
  }
});
