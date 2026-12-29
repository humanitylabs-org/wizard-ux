// wizard-ux issue 3339: a chat's saved-helper Needs you (Continue, Dismiss) stays while the list is read again and the
// saved-result check is slow, failed or unfinished, and goes only when the result is over. The real refresh, list
// normalizer and discovery out of live.js, against a stub box. Browser proof: tests/qa-saved-result-steady.cjs.
// Run: node --test tests/saved-result-steady.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withLiveParts } from './fixtures/live-parts.mjs';

const live = withLiveParts(readFileSync(new URL('../web/live.js', import.meta.url), 'utf8'));
const RID = 'bg_' + 'a'.repeat(32), REASON = 'A helper finished after this chat closed', T = Date.parse('2026-12-28T10:00:00Z');
const iso = ms => new Date(ms).toISOString();
const slim = (over = {}) => ({ listVersion: 1, id: 'old', status: 'completed', lastRunKey: 'k1', lastUserAt: iso(T), lastAssistantAt: iso(T + 1000), attention: { state: 'done', ask: 'All sent' }, ...over });
const found = { results: [{ id: RID, session_id: 'old', completed_at: T / 1000 + 60, reason: REASON }], scan_complete: true, scanning: false, available: true,
  sessions: [{ id: 'old', status: 'completed', wizard_background_result: { id: RID, session_id: 'old', reason: REASON }, wizard_attention: { state: 'needs_you', ask: REASON } }] };
const none = { results: [], sessions: [], scan_complete: true, scanning: false, available: true };
const scanning = { ...none, scan_complete: false, scanning: true };

function box() {
  const cut = (a, b) => live.slice(live.indexOf(a), live.indexOf(b));
  const h = { rows: [slim()], complete: true, answer: async () => found, onList: null };
  const ctx = modelContext({ document: { documentElement: { dataset: { tweaks: '' } }, hidden: true }, window: { addEventListener() {} }, Date, Map, Set, Array, setTimeout: () => 0, clearTimeout() {}, L: { refresh() {} }, listSignal: () => ({}),
    STALE_AFTER: 6e4, SNAP_EVERY: 6e4, FULL_EVERY: 6e4, AGENT_WAIT: 0, MAX: 100, OVER: new Map(), RETRY_MS: [], fetchDispositions: async () => ({}), fetchSeen: async () => ({ threads: {} }), otherAgent: a => !!a && a !== 'hermes', seenKeyOf: s => s.id,
    applyLocal() {}, addSynthetic() {}, readLocal: () => ({ threads: {} }), writeLocal() {}, resendSeen() {}, preload() {}, writeSnap() {} });
  vm.runInContext(cut('  const READY_OR_ATTENTION', '  /* ---- thread-seen'), ctx);
  ctx.merge = () => ({ threads: {} });
  ctx.req = async () => ({ json: h.answer });
  ctx.fetchSessions = async () => { await h.onList?.(); return { sessions: h.rows.map(r => ctx.normalize({ ...r })), complete: h.complete }; };
  vm.runInContext(`{ ${cut('  /* Saved background results', '  const FULL_EVERY')} this.store = { ${cut('    async refresh() {', '    /* Each non-default agent')} ${cut('    backgroundSettled(id) {', '    async refresh() {')} }; }`, ctx);
  vm.runInContext('this.normalize = normalize;', ctx);
  Object.assign(ctx.store, { ok: true, at: Date.now(), fullAt: Date.now(), snapAt: Date.now(), sessions: [], windows: {}, seen: { threads: {} }, emit() {}, refreshAgents: async () => {} });
  h.settle = () => new Promise(r => setTimeout(r, 3));
  h.read = async () => { await ctx.store.refresh(); await h.settle(); };
  h.store = ctx.store; h.row = () => ctx.store.sessions.find(s => s.id === 'old');
  h.shows = () => h.row()?.backgroundResult?.id === RID && h.row().attention?.ask === REASON;
  return h;
}
const opened = async () => { const h = box(); await h.read(); assert.ok(h.shows(), 'the box named a saved result'); return h; };

test('a list read that lands before the saved-result check, and a failed, unfinished or partial check, keep it', async () => {
  const h = await opened();
  let land; h.answer = () => new Promise(r => { land = r; });
  await h.read(); assert.ok(h.shows(), 'while the check is still out');
  land(found); await h.settle(); assert.ok(h.shows());
  for (const [name, answer] of [['failed', async () => { throw new Error('HTTP 503'); }], ['still scanning', async () => scanning], ['could not read everything', async () => ({ ...none, scan_complete: false })], ['unavailable', async () => ({ ...none, available: false })], ['no list in it', async () => ({})]]) {
    h.answer = answer; await h.read(); await h.read(); assert.ok(h.shows(), name);
  }
});

test('a thread the full list leaves out keeps its row while it holds a result', async () => {
  const h = await opened(); h.rows = [slim({ id: 'other' })]; h.answer = async () => scanning;
  await h.read(); assert.ok(h.shows());
});

test('a finished check without it ends it, and the thread has its own state back', async () => {
  const h = await opened(); h.answer = async () => none; await h.read();
  assert.equal(h.row().backgroundResult, null); assert.equal(h.row().attention.state, 'done');
  h.answer = async () => scanning; await h.read(); assert.ok(!h.shows());
});

test('a check slower than the list reads still lands on the list on screen', async () => {
  const h = await opened(); let land; h.answer = () => new Promise(r => { land = r; }); await h.read();
  const first = land; await h.read(); first(none); await h.settle();
  assert.equal(h.row().backgroundResult, null);
});

for (const [name, over] of [['a newer message of the owner', { lastUserAt: iso(T + 3600e3) }], ['a new run', { lastRunKey: 'k2' }], ['a run going', { status: 'running' }], ['a new ask of the agent', { attention: { state: 'needs_you', ask: 'Approve the release' } }], ['archived elsewhere', { archived: true }]])
  test(`${name} ends it, also while no check answers`, async () => {
    const h = await opened(); h.rows = [slim(over)]; h.answer = async () => scanning;
    await h.read(); assert.ok(!h.row().backgroundResult); assert.notEqual(h.row().attention?.ask, REASON);
  });

test('the box still naming a result the owner already wrote past does not bring it back', async () => {
  const h = await opened(); h.rows = [slim({ lastUserAt: iso(T + 3600e3) })];
  await h.read(); await h.read(); assert.ok(!h.row().backgroundResult);
});

for (const [name, over] of [['run', { lastRunKey: 'k2' }], ['ask', { attention: { state: 'needs_you', ask: 'Approve the release' } }]])
  test(`a first check that lands after a list read with a newer ${name} leaves that thread alone`, async () => {
    const h = box(); let land; h.answer = () => new Promise(r => { land = r; }); await h.read();
    const first = land; h.rows = [slim(over)]; await h.read(); first(found); await h.settle();
    assert.ok(!h.row().backgroundResult); assert.equal(h.row().attention.ask, over.attention?.ask || 'All sent');
  });

test('after a tap, a list read and a check asked before it change nothing', async () => {
  const h = await opened(); let land; h.answer = () => new Promise(r => { land = r; }); await h.read();
  // The list read in flight says Needs you in the box's own words, without naming the result.
  let go; h.onList = () => new Promise(r => { go = r; }); h.rows = [slim({ attention: { state: 'needs_you', ask: REASON } })];
  const old = land, reading = h.store.refresh(); await h.settle();
  h.store.backgroundSettled(RID); assert.equal(h.row().attention.state, 'done', 'the tap clears the panel and its Needs you');
  go(); await reading; old(found); await h.settle();
  assert.ok(!h.row().backgroundResult); assert.notEqual(h.row().attention?.ask, REASON);
});
