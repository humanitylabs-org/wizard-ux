import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// wizard-ux issue 2950: a new chat sent with a picked model (Astra) showed the default (Opus) on its chip until the box's
// list named the thread's model. The outbox's new item carries the route it was sent with; chat-models.js holds the
// thread's chip on it until the box's row names a model, then the box's word wins. Browser check: qa-new-chat-picked-model.cjs.
const source = readFileSync(new URL('../web/core/chat-models.js', import.meta.url), 'utf8');
const ASTRA = { model: 'gpt-6.3-astra', provider: 'openai-codex' }, OPUS = { value: 'claude-opus-5-5', provider: 'claude-sub' };
function models() {
  const rows = new Map(), hooks = [];
  const ctx = { console, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, document: { addEventListener() {} },
    WizLive: { session: id => rows.get(id) || null, agentOf: () => '' }, WosOutbox: { onNew: fn => { hooks.push(fn); return () => {}; } } };
  ctx.window = ctx; vm.runInNewContext(source, ctx);
  const M = ctx.WosModels; M.defaultOption = () => OPUS;
  return { M, rows, announce: it => hooks.forEach(fn => fn(it, {})), hooks };
}
const route = (M, sid) => { const r = M.currentRoute(sid); return `${r.model}/${r.provider}`; };

test('a new chat sent on a picked model shows that model while the box lists it without one', () => {
  const { M, rows, announce, hooks } = models();
  assert.equal(hooks.length, 1, 'chat-models.js follows the outbox\'s new chats');
  rows.set('wizard_1', { id: 'wizard_1', status: 'running' }); // listed, no model yet
  assert.equal(route(M, 'wizard_1'), 'claude-opus-5-5/claude-sub', 'baseline: no route known falls back to the default');
  announce({ kind: 'new', sessionId: 'wizard_1', ...ASTRA });
  assert.equal(route(M, 'wizard_1'), 'gpt-6.3-astra/openai-codex');
  M.reconcile([rows.get('wizard_1')]);
  assert.equal(route(M, 'wizard_1'), 'gpt-6.3-astra/openai-codex', 'a row with no model keeps the sent route');
});

test('the box\'s row wins once it names a model, even a different one', () => {
  const { M, rows, announce } = models();
  announce({ kind: 'new', sessionId: 'wizard_2', ...ASTRA });
  rows.set('wizard_2', { id: 'wizard_2', model: 'gpt-6.1-sol', provider: 'openai-codex' });
  M.reconcile([rows.get('wizard_2')]);
  assert.equal(M.selections.has('wizard_2'), false);
  assert.equal(route(M, 'wizard_2'), 'gpt-6.1-sol/openai-codex');
});

test('only new chats with a full route, and never over a pick made in the thread', () => {
  const { M, announce } = models();
  announce({ kind: 'reply', sessionId: 'wizard_3', ...ASTRA });
  announce({ kind: 'new', sessionId: 'wizard_4', model: 'gpt-6.3-astra', provider: '' });
  assert.equal(M.selections.size, 0);
  M.selections.set('wizard_5', { model: 'claude-sonnet-5-5', provider: 'claude-sub', version: 3 });
  announce({ kind: 'new', sessionId: 'wizard_5', ...ASTRA });
  assert.equal(M.selections.get('wizard_5').model, 'claude-sonnet-5-5');
});
