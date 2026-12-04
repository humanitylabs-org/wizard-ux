// wizard-os issue 1337: the phone Chats list said "Not up to date · last updated 2 min ago · Troubleshoot" way too often.
// Runs live.js's own statements: calmStatus (a failed read being retried says nothing until reads really fail) and
// freshAt (on a box that answers the change number, a quiet answer counts as "the list is current").
// The browser run is tests/qa-chats-sync-calm.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/live.js', import.meta.url), 'utf8');
const line = start => { const a = src.indexOf(start); assert.ok(a > 0, start); return src.slice(a, src.indexOf('\n', a)); };
const CALM = line('  const RETRY_MS = ') + '\n' + line('  const calmStatus = ');
const fa = src.indexOf('    freshAt() {'), fb = src.indexOf('\n    },', fa) + 6;
assert.ok(fa > 0 && fb > fa, 'freshAt');
const FRESH = src.slice(fa, fb);

function run(now, poll) {
  const ctx = { Date: { now: () => now }, globalThis: { WosPoll: poll } };
  vm.runInNewContext(`${CALM}\nthis.calmStatus = calmStatus; this.RETRY_MS = RETRY_MS; this.L = {${FRESH}};`, ctx);
  return ctx;
}
const NOW = 1_800_000_000_000;

test('one or two failed reads in a row are retried quietly; the third, or 45 s of failing, says Not up to date', () => {
  const { calmStatus, RETRY_MS } = run(NOW);
  assert.deepEqual([...RETRY_MS], [2000, 5000, 10000], 'retries come quickly, not on the ~2 minute safety beat');
  const one = calmStatus({ ok: true, error: 'offline', fails: 1, failSince: NOW - 1000, at: NOW - 30000 });
  assert.equal(one.error, '', 'one missed read: no notice');
  assert.equal(one.retrying, true);
  assert.equal(one.ok, true, 'the threads stay on screen');
  assert.equal(calmStatus({ ok: true, error: 'offline', fails: 2, failSince: NOW - 8000 }).error, '');
  assert.equal(calmStatus({ ok: true, error: 'offline', fails: 3, failSince: NOW - 18000 }).error, 'offline', 'stuck: 3 in a row');
  assert.equal(calmStatus({ ok: true, error: 'offline', fails: 1, failSince: NOW - 46000 }).error, 'offline', 'stuck: failing for 45 s');
  assert.equal(calmStatus({ ok: false, error: 'access', fails: 1, failSince: NOW }).error, 'access', 'a lost sign-in shows at once');
  assert.equal(calmStatus({ ok: true, error: '', at: NOW }).retrying, undefined, 'healthy stays healthy');
  assert.equal(calmStatus({ ok: false, error: 'offline', at: NOW }).error, 'offline', 'an agent whose status is error is not retried: it shows as not reachable');
  assert.equal(calmStatus({ ok: true, error: 'offline', fails: 1, failSince: NOW, held: true }).error, 'offline', 'a list that answers 404 is held back, not retried: no quiet');
});

test('on a box with the change number, a quiet answer keeps an idle list current', () => {
  const live = { changes: { live: () => true, at: () => NOW - 2000 } };
  const { L } = run(NOW, live);
  Object.assign(L, { at: NOW - 110000, listAskedAt: NOW - 110500, listChangedAt: 0, error: '' });
  assert.equal(L.freshAt(), NOW - 2000, 'the box said nothing changed 2 s ago');
  L.listChangedAt = NOW - 5000;
  assert.equal(L.freshAt(), NOW - 110000, 'a change the list has not read yet: the last read counts');
  L.listChangedAt = 0; L.error = 'offline';
  assert.equal(L.freshAt(), NOW - 110000, 'a failed read: the last read counts');
  L.error = '';
  const off = run(NOW, { changes: { live: () => false, at: () => NOW } }).L;
  Object.assign(off, { at: NOW - 70000 });
  assert.equal(off.freshAt(), NOW - 70000, 'a box without the change number polls every 15 s: the last read counts');
  const none = run(NOW, undefined).L; none.at = NOW - 70000;
  assert.equal(none.freshAt(), NOW - 70000);
});

test('pull to refresh repaints the list when its read settles (the Up to date flash, or the row again)', () => {
  const pull = readFileSync(new URL('../web/core/chats-pull.js', import.meta.url), 'utf8');
  const line = pull.split('\n').find(l => l.includes("c.ptrState = st.error || st.retrying ? '' : 'done';"));
  assert.ok(line, 'the settle line');
  assert.match(line.split('//')[0], /repaintList\(wid\);/, 'repaintList runs (it is not inside a comment)');
});
