import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { between } from './fixtures/source-slice.mjs';

// wizard-ux issue 3221: after a 34 s connection drop James's open thread kept "Saved copy · can't reach Wizard" and the
// old transcript, while the Inbox already had the reply: the thread's own read was still stuck on the dead path, its
// retry was skipped because the copy on screen still counted as loaded, and nothing told the window Wizard answered
// again. A 409 list answer also counted as "can't reach Wizard". The browser run is tests/qa-saved-copy-recovers.cjs.
const outbox = readFileSync(new URL('../web/core/chats-outbox.js', import.meta.url), 'utf8');
const live = readFileSync(new URL('../web/live.js', import.meta.url), 'utf8');
const recoverCode = between(outbox, '  function retryRead(', '  function threadErrHtml(');

function chats(wins) {
  const CH = {}, W = {}, loads = [], cleared = [], timers = [];
  let onAnswer = null;
  for (const [id, thread, c] of wins) { W[id] = { id, thread }; CH[id] = c; }
  const ctx = { CH, W, ch: id => CH[id], INC: { active: () => false }, LIVE: { onAnswer: fn => { onAnswer = fn; } },
    loadThread: (w, force) => { const c = CH[w.id]; loads.push([w.id, force, c.loading]); c.loading = { sid: w.thread, recovery: !!c.recovering }; c.recovering = false; }, /* the read it starts, like loadThread */ clearTimeout: t => cleared.push(t), setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } };
  const retryRead = vm.runInNewContext(`${recoverCode}; retryRead`, ctx);
  return { CH, W, loads, cleared, timers, retryRead, answered: sid => onAnswer(sid) };
}

test('Wizard answers again: a window showing a saved copy re-reads at once, dropping its read stuck on the dead path', () => {
  const stuck = { sid: 'A', nav: 1 };
  const o = chats([
    ['w1', 'A', { savedFor: 'A', loadedFor: 'A', loading: stuck, retryT: 7 }], // the copy kept after a failed read
    ['w2', 'B', { savedFor: 'B', cachedFor: 'B', loading: false }], // another thread's saved copy
    ['w3', 'C', { loadedFor: 'C', loading: false }], // a live thread: left alone
    ['w4', 'D', { noSavedFor: 'D', loading: false }], // "no saved copy on this device yet"
    ['w5', 'E', { err: 'Couldn’t load this thread', errStatus: 0, failFor: 'E', loading: false }],
    ['w6', 'F', { err: 'Wizard sign-in needed', errStatus: 403, failFor: 'F', loading: false }],
  ]);
  o.answered('A'); // a read of thread A landed (the Inbox preload)
  assert.deepEqual(o.loads, [['w1', true, false]], 'only thread A, forced, its stuck read dropped');
  assert.ok(o.cleared.includes(7), 'its pending retry is replaced');
  o.loads.length = 0;
  for (const id of ['w1']) o.CH[id].loading = false; // that recovery read landed
  o.answered(''); // a list read answered
  assert.deepEqual(o.loads.map(l => l[0]), ['w1', 'w2', 'w4', 'w5'], 'every saved copy or dropped-read error, never a live thread or a sign-in error');
});

test('the answer of a read it replaced never restarts the recovery read (no endless re-reads)', () => {
  const o = chats([['w1', 'A', { savedFor: 'A', loadedFor: 'A', loading: { sid: 'A', nav: 1 } }]]);
  o.answered(''); // a list read answered: the stuck read is replaced by a recovery read
  assert.equal(o.loads.length, 1); assert.equal(o.CH.w1.loading.recovery, true);
  o.answered('A'); o.answered('A'); o.answered(''); // the replaced read's own answer, and more list answers, land meanwhile
  assert.equal(o.loads.length, 1, 'the recovery read keeps running');
});

test('a window whose own read just landed (label already gone) is not read again', () => {
  const o = chats([['w1', 'A', { loadedFor: 'A', savedFor: '', loading: false }]]);
  o.answered('A'); o.answered('');
  assert.equal(o.loads.length, 0);
});

test('a copy kept on screen after a failed read keeps retrying', () => {
  const o = chats([['w1', 'A', { savedFor: 'A', loadedFor: 'A', readNav: 1, loading: false }]]);
  o.retryRead(o.W.w1, 'A', 1, 1);
  assert.equal(o.timers[0].ms, 1000); o.timers[0].fn();
  assert.deepEqual(o.loads, [['w1', true, false]]);
  const fresh = chats([['w1', 'A', { savedFor: '', loadedFor: 'A', readNav: 1, loading: false }]]);
  fresh.retryRead(fresh.W.w1, 'A', 1, 1); fresh.timers[0].fn();
  assert.equal(fresh.loads.length, 0, 'a live copy needs no retry');
});

test('Wizard refusing a list read (409 snapshot expired) is never "can’t reach Wizard"', () => {
  const code = between(live, '  L.offlineKnown = () => {', '  // Out of reach for painting');
  const store = new Map();
  const ctx = { L: {}, DOWN_KEY: 'k', DOWN_KEEP_MS: 3600e3, localStorage: { getItem: k => store.get(k) ?? null }, Date };
  vm.runInNewContext(code, ctx);
  Object.assign(ctx.L, { error: 'offline', errorAnswered: true });
  assert.equal(ctx.L.offlineKnown(), false, '409');
  store.set('k', String(Date.now()));
  assert.equal(ctx.L.offlineKnown(), false, '409 even with an older "unreachable" note');
  Object.assign(ctx.L, { error: 'offline', errorAnswered: false });
  assert.equal(ctx.L.offlineKnown(), true, 'no answer at all (or a gateway 5xx) is out of reach');
});
