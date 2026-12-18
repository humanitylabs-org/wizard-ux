import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { between } from './fixtures/source-slice.mjs';
import { helperWorkingHarness, liveSource } from './helpers/helper-working-harness.mjs';

// wizard-ux issue 3139: offline (airplane mode with a VPN still up, reads hang), a thread this phone had read showed
// grey bars because its saved copy painted only after the read failed. Now the saved copy paints first when Wizard is
// known to be out of reach (also across a relaunch), or after a short wait when nothing is known yet and the list
// can't vouch; a thread never opened here says so; a thread too big to keep whole keeps its newest rows offline.
const outbox = readFileSync(new URL('../web/core/chats-outbox.js', import.meta.url), 'utf8');
const savedFirstCode = between(outbox, '  const SAVED_WAIT_MS', '  async function loadThread(');

function opener({ down = false, trusted = true, saved = null, onLine = true, net = 'online' } = {}) {
  const c = { readNav: 1 }, w = { id: 'w', thread: 'A' }, paints = [], timers = [];
  const LIVE = { savedLoaded: Promise.resolve(), downKnown: () => down, listTrusted: () => trusted, savedMessages: id => (id === 'A' ? saved : null) };
  const ctx = { CH: { w: c }, W: { w }, ch: () => c, LIVE, toTurns: rows => rows.map(r => ({ t: r.content })), elOf: () => ({}),
    renderLive: () => paints.push(structuredClone({ turns: c.turns, savedFor: c.savedFor, noSavedFor: c.noSavedFor })),
    setTimeout: (fn, ms) => timers.push({ fn, ms }), navigator: { onLine }, WizCore: { status: { state: { net } } } };
  const savedFirst = vm.runInNewContext(`${savedFirstCode}; savedFirst`, ctx);
  return { c, w, paints, timers, run: () => savedFirst(w, 'A', 1) };
}
const flush = () => new Promise(r => setTimeout(r, 0));
const SAVED = { rows: [{ content: 'q' }, { content: 'SAVED_ANSWER' }], at: 123 };

test('known offline: the saved copy paints at once, labelled, before any read answers', async () => {
  for (const known of [{ down: true }, { onLine: false }, { net: 'offline' }]) {
    const o = opener({ ...known, saved: SAVED });
    assert.equal(o.run(), false); await flush();
    assert.deepEqual(o.c.turns.map(t => t.t), ['q', 'SAVED_ANSWER'], JSON.stringify(known));
    assert.equal(o.c.savedFor, 'A'); assert.equal(o.c.savedAt, 123); assert.equal(o.c.cachedFor, 'A');
    assert.equal(o.timers.length, 0, 'no wait when Wizard is known to be out of reach');
    o.run(); await flush(); assert.equal(o.paints.length, 1, 'once per open');
  }
});

test('known offline with no saved copy: says it was never opened here instead of grey bars', async () => {
  const o = opener({ down: true });
  o.run(); await flush();
  assert.equal(o.c.turns, undefined); assert.equal(o.c.noSavedFor, 'A'); assert.equal(o.c.noSavedNav, 1);
});

test('online with a current list: nothing changes (no paint, no timer)', async () => {
  const o = opener({ saved: SAVED });
  assert.equal(o.run(), false); await flush();
  assert.equal(o.c.turns, undefined); assert.equal(o.timers.length, 0); assert.equal(o.paints.length, 0);
});

test('nothing known and the list cannot vouch: the saved copy waits 0.7 s for the read, and a read that landed wins', async () => {
  const slow = opener({ trusted: false, saved: SAVED });
  slow.run(); assert.equal(slow.timers[0].ms, 700); assert.equal(slow.c.turns, undefined, 'not painted before the wait');
  slow.timers[0].fn(); await flush();
  assert.equal(slow.c.savedFor, 'A'); assert.equal(slow.c.turns.at(-1).t, 'SAVED_ANSWER');
  const fast = opener({ trusted: false, saved: SAVED });
  fast.run(); Object.assign(fast.c, { turns: [{ t: 'LIVE' }], loadedFor: 'A' }); fast.timers[0].fn(); await flush();
  assert.equal(fast.c.turns[0].t, 'LIVE'); assert.equal(fast.c.savedFor, undefined); assert.equal(fast.paints.length, 0);
  const moved = opener({ trusted: false, saved: SAVED });
  moved.run(); moved.c.readNav = 2; moved.timers[0].fn(); await flush();
  assert.equal(moved.c.turns, undefined, 'a later open never gets this open\'s copy');
});

test('a copy already on screen gets the saved label when Wizard is out of reach, and must be read again', async () => {
  const o = opener({ down: true, saved: SAVED });
  Object.assign(o.c, { turns: [{ t: 'ON_SCREEN' }], loadedFor: 'A', at: 99 });
  assert.equal(o.run(), true);
  assert.equal(o.c.savedFor, 'A'); assert.equal(o.c.savedAt, 99); assert.equal(o.c.loadedFor, '', 'no longer counts as a fresh read');
  assert.equal(o.c.turns[0].t, 'ON_SCREEN');
  assert.equal(o.run(), false, 'once per open');
  const up = opener({ saved: SAVED }); Object.assign(up.c, { turns: [{ t: 'ON_SCREEN' }], loadedFor: 'A' });
  assert.equal(up.run(), false); assert.equal(up.c.savedFor, undefined, 'online: untouched');
});

const row = { id: 'wizard_offline_copy', title: 'Synthetic', source: 'wizard-mobile', status: 'completed', message_count: 30,
  wizard_last_user_at: 100, wizard_last_assistant_at: 200, wizard_activity_at: 200 };

test('a thread too big to keep whole keeps its newest rows as the offline copy only', async () => {
  const h = helperWorkingHarness({ source: liveSource(), row, detail: { session: row } });
  const big = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, role: i % 2 ? 'assistant' : 'user', content: `ROW_${i + 1} ` + 'x'.repeat(100000), timestamp: 100 + i }));
  const original = h.context.fetch;
  h.context.fetch = async (url, init) => String(url).includes('/messages?') ? { ok: true, json: async () => ({ data: structuredClone(big), has_more: false }) } : original(url, init);
  await h.poll(); await h.L.messages(row.id);
  const saved = h.L.savedMessages(row.id);
  assert.ok(saved && saved.rows.length > 0 && saved.rows.length < 30, `kept ${saved?.rows.length} rows`);
  assert.ok(saved.rows.at(-1).content.startsWith('ROW_30 '), 'the newest row is kept');
  assert.ok(JSON.stringify(saved.rows).length <= 2.5e6);
  assert.equal(h.L.cachedMessages(row.id), null, 'a partial copy never paints as the current one');
});

test('Wizard out of reach is remembered across a relaunch until a list read answers', async () => {
  const storage = new Map([['wos.wizard-unreachable.v1', String(Date.now() - 60e3)]]);
  const h = helperWorkingHarness({ source: liveSource(), row, detail: { session: row }, storage });
  h.context.WosAgents.ready = true; // the fixture has no agents to load
  assert.equal(h.L.downKnown(), true, 'the relaunched app knows the last try failed');
  await h.poll();
  assert.equal(h.L.downKnown(), false); assert.equal(storage.has('wos.wizard-unreachable.v1'), false, 'cleared by a good read');
  h.context.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await h.L.refresh();
  assert.equal(h.L.downKnown(), true); assert.ok(Number(storage.get('wos.wizard-unreachable.v1')) > 0, 'a failed read is remembered');
  storage.set('wos.wizard-unreachable.v1', String(Date.now() - 7 * 3600e3));
  const old = helperWorkingHarness({ source: liveSource(), row, detail: { session: row }, storage });
  assert.equal(old.L.downKnown(), false, 'forgotten after 6 hours');
});
