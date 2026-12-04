// An archived chat stays archived when every list read is refused (wizard-ux issue 2427).
// The real web/live.js code in a vm: patchSnap (an accepted Archive / Restore / Snooze also lands in the list this
// device stored, which writeSnap only rewrites after a read that worked) and holdApply (a stored row never ends the
// wizard/archive-hold hold). The browser proof on a box whose proxy refuses list reads (414) is
// tests/qa-archive-stays-2427.cjs (phone + desktop, switch on and off, reopening the app).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const live = readFileSync(new URL('../web/live.js', import.meta.url), 'utf8');
const cut = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };

function snapHarness(rows, deferred = {}) {
  const store = {};
  const ctx = vm.createContext({
    SCOPE: 'test', JSON, Object, Array, isFinite, Date, WeakSet,
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    AG: () => null, otherAgent: a => !!a && a !== 'hermes', seenKeyOf: s => `direct:${s.id}`,
  });
  vm.runInContext(cut(live, '  const SNAP_KEY =', '  /* A Space is an explicit membership list') + '\nthis.S = { readSnap, writeSnap, patchSnap, STORED_ROWS, SNAP_KEY };', ctx);
  store[ctx.S.SNAP_KEY] = JSON.stringify({ schema: 1, at: 1000, sessions: rows, deferred });
  return { S: ctx.S, store, snap: () => JSON.parse(store[ctx.S.SNAP_KEY]) };
}

test('an accepted Archive reaches the stored list while no list read works (cached, writeSnap does nothing)', () => {
  const t = snapHarness([{ id: 'a', title: 'Archive me', archived: false }, { id: 'b', title: 'Keep me', archived: false }]);
  const store = { ok: true, cached: true, sessions: [], deferred: {} };
  t.S.writeSnap(store);
  assert.equal(t.snap().sessions[0].archived, false, 'precondition: writeSnap skips a cached list (the bug)');
  t.S.patchSnap(store, { id: 'a', archived: true, deferred: false }, ['archived', 'deferred', 'deferredAt', 'restoredAt']);
  const v = t.snap();
  assert.equal(v.sessions[0].archived, true, 'stored row now archived');
  assert.equal(v.sessions[0].deferred, false);
  assert.equal('deferredAt' in v.sessions[0], false, 'unset fields are removed, never written as undefined');
  assert.equal(v.sessions[1].archived, false, 'other rows untouched');
  assert.equal(v.at, 1000, 'the stored list keeps its read time: it still says Updating, never claims a fresh read');
});

test('Restore and Snooze reach the stored list too, with the snooze record', () => {
  const t = snapHarness([{ id: 'a', archived: true }], { 'direct:old': { deferred: true, updatedAt: '2026-11-01T00:00:00Z' } });
  const at = '2026-12-04T10:00:00.000Z';
  t.S.patchSnap({ deferred: {} }, { id: 'a', archived: false, deferred: false, restoredAt: at }, ['archived', 'deferred', 'deferredAt', 'restoredAt']);
  assert.equal(t.snap().sessions[0].archived, false);
  assert.equal(t.snap().sessions[0].restoredAt, at);
  const rec = { deferred: true, updatedAt: at };
  t.S.patchSnap({ deferred: { 'direct:a': rec } }, { id: 'a', archived: false, deferred: true, deferredAt: at }, ['archived', 'deferred', 'deferredAt', 'restoredAt']);
  assert.deepEqual(t.snap().deferred['direct:a'], rec, 'the snooze record is stored with the row');
  assert.ok(t.snap().deferred['direct:old'], 'other records kept');
});

test('a private agent\'s chat and a chat the stored list does not hold are left alone', () => {
  const t = snapHarness([{ id: 'a', archived: false }]);
  const before = JSON.stringify(t.snap());
  t.S.patchSnap({ deferred: {} }, { id: 'a', agent: 'private-1', archived: true }, ['archived']);
  t.S.patchSnap({ deferred: {} }, { id: 'zz', archived: true }, ['archived']);
  assert.equal(JSON.stringify(t.snap()), before);
});

function holdHarness() {
  const store = {}, clock = { now: Date.parse('2026-12-04T10:00:00Z') };
  const ctx = vm.createContext({
    Date: class extends Date { static now() { return clock.now; } },
    document: { documentElement: { dataset: { tweaks: 'wizard/archive-hold' } } },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
    PEND: new Map(), WORKING: new Set(['submitting', 'queued', 'running', 'stopping']), inWorking: () => false,
    needsApproval: s => ['waiting_for_approval', 'unknown'].includes(s.status), titleScope: s => `${s.agent || 'hermes'}:${s.id}`,
    DAY: 864e5, J: {}, aq: () => '', req: () => Promise.resolve({ ok: true }), STORED_ROWS: new WeakSet(),
    setTimeout: fn => fn(), isFinite, JSON, Math, Object, Map,
  });
  vm.runInContext(cut(live, '  const ARCHIVE_HOLD =', '  const STOPPING = new Map();') + '\nthis.H = { holdStart, holdApply, HOLD };', ctx);
  const iso = ms => new Date(ms).toISOString(), t0 = clock.now;
  const row = (fields = {}) => ({ id: 's1', status: 'completed', runId: 'run-1', archived: false, lastUserAt: iso(t0 - 600e3), lastAssistantAt: iso(t0 - 500e3), ...fields });
  return { ctx, H: ctx.H, clock, row, iso };
}

test('archive-hold: a stored (not freshly read) row keeps the chat archived and the hold alive past 60 s', () => {
  const t = holdHarness();
  t.H.holdStart({ id: 's1', status: 'completed', runId: 'run-1' });
  t.clock.now += 5 * 60e3;
  const stored = t.row(); t.ctx.STORED_ROWS.add(stored); t.H.holdApply(stored);
  assert.equal(stored.archived, true, 'the stale stored row stays archived');
  assert.ok(t.H.HOLD['hermes:s1'], 'the hold is not ended by a stored row');
  // A fresh read of the box still decides as before (#2063): un-archived with nothing new = restored elsewhere.
  const fresh = t.row(); t.H.holdApply(fresh);
  assert.equal(fresh.archived, false);
  assert.equal(t.H.HOLD['hermes:s1'], undefined);
});

test('archive-hold: his own send still brings a stored row back', () => {
  const t = holdHarness();
  t.H.holdStart({ id: 's1', status: 'completed', runId: 'run-1' });
  t.clock.now += 5 * 60e3;
  const stored = t.row({ lastUserAt: t.iso(t.clock.now - 1000) }); t.ctx.STORED_ROWS.add(stored); t.H.holdApply(stored);
  assert.equal(stored.archived, false);
});

test('wiring: the boot paint marks stored rows; _act and rename store accepted actions', () => {
  assert.match(live, /for \(const s of L\.sessions\) \{ STORED_ROWS\.add\(s\); applyLocal\(s\); \}/);
  assert.match(live, /entry\.settled = Date\.now\(\); if \(typeof patchSnap === 'function'\) patchSnap\(this, s, \['archived', 'deferred', 'deferredAt', 'restoredAt'\]\)/);
  assert.match(live, /patchSnap\(this, s, \['title'\]\)/);
});
