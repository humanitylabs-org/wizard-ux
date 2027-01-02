// wizard-ux issue 2482: a chat whose agent set up a same-thread follow-up (an active watcher) and then ended its turn
// `done` still owes the owner a result, so it stays Working (Sent › Working's spinner, the row icon, the open thread's
// header) until the watcher completes, stops or needs him. Runs the real list model and the real chats.js status code.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withParts } from './fixtures/chats-parts.mjs';

const src = withParts(readFileSync(new URL('../web/core/chats.js', import.meta.url), 'utf8'));
const block = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from + ' → ' + to); return src.slice(a, b); };
const M = modelContext({}).WizChatsListModel;
const watcher = { active: true, count: 1, names: ['R2 verification'] };
// The issue's thread: the immediate turn is over and its status line said done.
const watched = { id: 't', status: 'completed', attention: { state: 'done', ask: 'A silent watcher reports back here' }, followUp: watcher };
// Main and routed threads (host-profile, container, restricted) follow one rule from their own row.
const KINDS = [['main', ''], ['host-profile', 'philosopher'], ['container', 'builder-box'], ['restricted', 'private-1']];

for (const [kind, agent] of KINDS) test(`${kind}: an active follow-up keeps that agent's finished chat Working, a cleared one does not`, () => {
  const row = { ...watched, agent };
  assert.equal(M.isListWorking(row), true);
  assert.equal(M.placeOf(row, [], { smart: true, working: s => M.isListWorking(s), needs: s => s.attention?.state === 'needs_you' }), 'sent');
  assert.equal(M.isListWorking({ ...row, followUp: null }), false);
  assert.equal(M.isListWorking({ ...row, attention: { state: 'check', ask: 'Is this what you meant?' } }), false);
});

test('an active follow-up keeps a finished chat Working', () => {
  assert.equal(M.isListWorking(watched), true);
  assert.equal(M.followUpWorking(watched), true);
  assert.equal(M.isListWorking({ ...watched, followUp: null }), false, 'without the watcher the chat is settled');
  assert.equal(M.isListWorking({ ...watched, followUp: { active: true, count: 0 } }), false, 'no watcher left');
  assert.equal(M.isListWorking({ ...watched, followUp: { active: false, count: 1 } }), false, 'a stopped watcher');
  // Smart inbox puts a working chat in Sent (Sent › Working, its spinner), not in Inbox with no mark.
  assert.equal(M.placeOf(watched, [], { smart: true, working: s => M.isListWorking(s), needs: s => s.attention?.state === 'needs_you' }), 'sent');
});

test('a chat that waits on the owner shows that, not Working', () => {
  for (const s of [
    { ...watched, attention: { state: 'needs_you', ask: 'Retry the upload or keep it local?' } },
    { ...watched, attention: { state: 'check', ask: 'Is this the layout you meant?' } },
    { ...watched, status: 'waiting_for_approval' },
    { ...watched, status: 'unknown' },
  ]) assert.equal(M.isListWorking(s), false, JSON.stringify(s));
});

test('Archive and Snooze stay his choices while a watcher runs', () => {
  assert.equal(M.isListWorking({ ...watched, archived: true }), false);
  assert.equal(M.isListWorking({ ...watched, deferred: true, deferredAt: '2026-12-06T10:00:00Z', lastUserAt: '2026-12-06T09:00:00Z' }), false);
});

test('a graceful restart does not count a watcher as work it would interrupt', () => {
  assert.equal(M.isRunWorking(watched), false);
  assert.equal(M.isRunWorking({ ...watched, status: 'running' }), true);
});

test('the row icon and the open thread read Working: one mark, no Done tick', () => {
  const c = modelContext({ snoozeLast: () => false, isWorking: s => !s.archived && ['submitting', 'queued', 'running', 'stopping'].includes(s.status), deferredOf: s => !!s.deferred,
    attOf: s => s.attention, window: {}, agentName: () => 'Agent', ago: () => 'now' });
  vm.runInContext(block('  function stiKind(', '  const stiBadge'), c);
  assert.equal(c.stiKind(watched), 'working');
  assert.equal(c.stiKind({ ...watched, followUp: null }), 'done', 'settled: its own status again');
  assert.equal(c.stiKind({ ...watched, attention: { state: 'needs_you', ask: 'Decide' } }), 'needs', 'a blocked result needs him');
  assert.equal(c.stiKind({ ...watched, attention: { state: 'check', ask: 'Is this it?' } }), 'check', 'his call shows as Your call');
  // The open thread's header mark follows the same rule (core/chats-threadpaint.js).
  const paint = readFileSync(new URL('../web/core/chats-threadpaint.js', import.meta.url), 'utf8');
  const head = paint.slice(paint.indexOf('const headMark = '), paint.indexOf('\n', paint.indexOf('const headMark = ')));
  const mark = vm.runInContext(`(working, s) => ${head.replace(/^const headMark = /, '').replace(/;$/, '')}`, vm.createContext({
    globalThis: { WizCore: { headMarkHtml: m => m }, WizChatsListModel: M }, isNew: false, NV: null, chanNeeds: s => s.attention?.state === 'needs_you', stiKind: s => c.stiKind(s) }));
  // Only its watcher waits here, no real work going on, so the header shows the clock, not the spinner
  // (humanitylabs-org/wizard-ux#3278, on for everyone).
  assert.equal(mark(false, watched), 'waiting');
  assert.equal(mark(false, { ...watched, followUp: null }), '');
  assert.equal(mark(false, { ...watched, attention: { state: 'needs_you', ask: 'Decide' } }), 'needs');
  assert.equal(mark(true, watched), 'working', 'real work wins over the watcher');
});
