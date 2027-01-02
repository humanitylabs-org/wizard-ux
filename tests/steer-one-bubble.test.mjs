// wizard-ux#3461: a steer showed twice while its run went on, as an ordinary sent message (the Agent Service's copy) and
// as the steer receipt (Hermes' row). Browser proof: qa/scripts/qa-steer-receipt.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(new URL(`../web/core/${f}`, import.meta.url), 'utf8');
const ctx = { window: {}, document: {}, location: { href: 'https://wizard.test/', origin: 'https://wizard.test' }, URL };
vm.runInNewContext(read('chat-kit.js'), ctx); ctx.KIT = ctx.window.WosChat;
const src = read('chats-outbox.js'), landed = [];
ctx.OUTBOX = { items: [], forThread() { return this.items; }, landed: id => landed.push(id) };
vm.runInNewContext(`${src.slice(src.indexOf('function echoed(turns, p)'), src.indexOf('function pendingState('))}; this.echoed = echoed; this.reconcileSent = reconcileSent; this.retireLanded = retireLanded;`, ctx);
const parse = ctx.KIT.parseRows, plain = x => JSON.parse(JSON.stringify(x));

const T = 1_798_860_000;
const MARK = t => `[OUT-OF-BAND USER MESSAGE — a direct message from the user]\n${t}\n[/OUT-OF-BAND USER MESSAGE]`;
const start = { id: 1, role: 'user', content: 'Start', timestamp: T };
const work = (id, at) => [{ id, role: 'assistant', content: '', timestamp: at, tool_calls: [{ id: `c${id}`, function: { name: 'terminal' } }] }, { id: id + 1, role: 'tool', content: 'ok', timestamp: at + 1, tool_call_id: `c${id}` }];
const copy = (text, at) => ({ id: `queue-r-${at}`, role: 'user', content: text, timestamp: at, wizard_queue: { status: 'steered', reason: '', public_run_id: `r-${at}` } });
const taken = (text, at) => ({ id: at, role: 'user', display_kind: 'steer', content: MARK(text), timestamp: at });
const item = (text, at, extra = {}) => ({ id: `ob-${at}`, state: 'sent', steered: true, text, files: [], createdAt: at * 1000 - 500, sentAt: at * 1000, attempts: 1, runId: 'r', ...extra });
const steers = turns => plain(turns.flatMap(t => t.steers.map(s => [s.text, !!s.waiting])));
const A = 'We can use the other provider for training', B = 'Call it Wizard Reader';

test('the Agent Service\'s copy is a waiting steer in the running turn, never a message of its own', () => {
  const turns = parse([start, ...work(2, T + 5), copy(A, T + 10), ...work(4, T + 20)]);
  assert.equal(turns.length, 1);
  assert.deepEqual(steers(turns), [[A, true]]);
});

test('Hermes\' row takes the place of the copy, also when it holds two steers', () => {
  assert.deepEqual(steers(parse([start, ...work(2, T + 5), copy(A, T + 10), ...work(4, T + 20), taken(A, T + 30)])), [[A, false]]);
  assert.deepEqual(steers(parse([start, ...work(2, T + 5), copy(A, T + 10), copy(B, T + 11), taken(`${A}\n${B}`, T + 30)])), [[`${A}\n${B}`, false]]);
});

test('a steer still waiting stays beside one already read', () => {
  assert.deepEqual(steers(parse([start, copy('yes please check', T + 10), taken('yes please check', T + 20), copy('yes', T + 21)])), [['yes please check', false], ['yes', true]]);
  assert.deepEqual(steers(parse([start, taken('yes', T + 20), copy('yes', T + 60)])), [['yes', false], ['yes', true]], 'the same word again, later');
});

test('two photos sent with the same words both stay until each is read', () => {
  const chip = id => `Check this\n\n[WIZARD_FILE_CHIPS_V1]\n${JSON.stringify([{ id, filename: 'a.jpg', mime: 'image/jpeg', bytes: 1 }])}\n[/WIZARD_FILE_CHIPS_V1]`;
  const ids = rows => plain(parse(rows).flatMap(t => t.steers.map(s => [s.files[0].id, !!s.waiting])));
  assert.deepEqual(ids([start, copy(chip('drop_1'), T + 10), copy(chip('drop_2'), T + 12)]), [['drop_1', true], ['drop_2', true]]);
  assert.deepEqual(ids([start, copy(chip('drop_1'), T + 10), copy(chip('drop_2'), T + 12), taken(chip('drop_1'), T + 14)]), [['drop_2', true], ['drop_1', false]]);
});

test('this device\'s own copy never doubles the steer: waiting, read minutes later, or read together with another', () => {
  for (const [rows, want] of [
    [[start, ...work(2, T + 5)], [[A, true]]],
    [[start, ...work(2, T + 5), copy(A, T + 10)], [[A, true]]],
    [[start, ...work(2, T + 5), taken(A, T + 900)], [[A, false]]],
    [[start, ...work(2, T + 5), taken(`${B}\n${A}`, T + 30)], [[`${B}\n${A}`, false]]],
  ]) assert.deepEqual(steers(ctx.reconcileSent(parse(rows), [item(A, T + 10)], null)), want);
});

test('only Hermes\' row retires the saved message; the service\'s copy goes when the run ends', () => {
  ctx.OUTBOX.items = [item(A, T + 10)];
  assert.equal(ctx.retireLanded('s', parse([start, copy(A, T + 10)])), false);
  assert.equal(ctx.retireLanded('s', parse([start, taken(A, T + 30)])), true);
  assert.deepEqual(landed, [`ob-${T + 10}`]);
});

test('a steer replayed as a later message of its own retires the saved one', () => {
  const turns = parse([start, { id: 9, role: 'assistant', content: 'Done.', timestamp: T + 300 }, { id: 10, role: 'user', content: A, timestamp: T + 320 }]);
  assert.deepEqual(steers(ctx.reconcileSent(turns, [item(A, T + 10)], null)), []);
});
