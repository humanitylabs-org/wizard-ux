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
const savedFirstCode = between(outbox, '  const SLOW_READ_MS', '  async function loadThread(');

// down: Wizard known offline (the list read failed); stalled: only a probe got no answer since Wizard last answered.
function opener({ down = false, stalled = false, trusted = true, saved = null, onLine = true, net = 'online', answers = true } = {}) {
  const c = { readNav: 1 }, w = { id: 'w', thread: 'A' }, paints = [], timers = [], probes = [];
  const LIVE = { savedLoaded: Promise.resolve(), downKnown: () => down || stalled, offlineKnown: () => down, listTrusted: () => trusted, savedMessages: id => (id === 'A' ? saved : null),
    answers: ms => { probes.push(ms); return Promise.resolve(answers); } };
  const ctx = { CH: { w: c }, W: { w }, ch: () => c, LIVE, toTurns: rows => rows.map(r => ({ t: r.content })), elOf: () => ({}),
    renderLive: () => paints.push(structuredClone({ turns: c.turns, savedFor: c.savedFor, noSavedFor: c.noSavedFor })),
    setTimeout: (fn, ms) => timers.push({ fn, ms }), navigator: { onLine }, WizCore: { status: { state: { net } } } };
  const savedFirst = vm.runInNewContext(`${savedFirstCode}; savedFirst`, ctx);
  return { c, w, paints, timers, probes, LIVE, run: () => savedFirst(w, 'A', 1) };
}
const flush = () => new Promise(r => setTimeout(r, 0));
const SAVED = { rows: [{ content: 'q' }, { content: 'SAVED_ANSWER' }], at: 123 };

test('known offline: the saved copy paints at once, labelled, before any read answers', async () => {
  for (const known of [{ down: true }, { stalled: true }, { onLine: false }, { net: 'offline' }]) {
    const o = opener({ ...known, saved: SAVED });
    assert.equal(o.run(), false); await flush();
    assert.deepEqual(o.c.turns.map(t => t.t), ['q', 'SAVED_ANSWER'], JSON.stringify(known));
    assert.equal(o.c.savedFor, 'A'); assert.equal(o.c.savedAt, 123); assert.equal(o.c.cachedFor, 'A');
    assert.equal(o.timers.length, 0, 'no wait when Wizard is known to be out of reach');
    o.run(); await flush(); assert.equal(o.paints.length, 1, 'once per open');
  }
});

test('known offline with no saved copy: says it was never opened here instead of grey bars', async () => {
  for (const known of [{ down: true }, { onLine: false }, { net: 'offline' }]) {
    const o = opener(known);
    o.run(); await flush();
    assert.equal(o.c.turns, undefined); assert.equal(o.c.noSavedFor, 'A', JSON.stringify(known)); assert.equal(o.c.noSavedNav, 1);
  }
});

// wizard-ux issue 3185: on 5G with a VPN, or during an Agent Service stall, one missed probe hid every agent thread
// behind "aren't saved on this device" while Wizard was answering. A missed probe alone is not an outage.
test('online with only a missed probe and no saved copy: the loading state stays, never the line', async () => {
  const o = opener({ stalled: true });
  o.run(); await flush();
  assert.equal(o.c.noSavedFor, undefined); assert.equal(o.paints.length, 0, 'nothing painted over the loading state');
});

test('online, a read that answers or a box that answers the probe changes nothing', async () => {
  const fast = opener({ saved: SAVED });
  assert.equal(fast.run(), false); assert.equal(fast.timers[0].ms, 300);
  Object.assign(fast.c, { loading: { sid: 'A', nav: 1 }, turns: [{ t: 'LIVE' }], loadedFor: 'A', loadedNav: 1 });
  fast.timers[0].fn(); await flush();
  assert.equal(fast.probes.length, 0, 'the read answered: no probe'); assert.equal(fast.paints.length, 0);
  const fresh = opener({ saved: SAVED }); fresh.run(); fresh.timers[0].fn(); await flush();
  assert.equal(fresh.probes.length, 0, 'no read out (a fresh copy): no probe');
  const slow = opener({ saved: SAVED }); slow.run(); slow.c.loading = { sid: 'A', nav: 1 }; slow.timers[0].fn(); await flush();
  assert.deepEqual(slow.probes, [600], 'a slow read asks once whether Wizard answers');
  assert.equal(slow.c.turns, undefined, 'it does: the skeleton stays until the read lands, as before'); assert.equal(slow.paints.length, 0);
});

test('reads that hang with nothing known yet: no answer to the probe paints the saved copy within 0.9 s', async () => {
  const o = opener({ saved: SAVED, answers: false });
  o.run(); o.c.loading = { sid: 'A', nav: 1 }; o.timers[0].fn(); await flush();
  assert.equal(o.c.savedFor, 'A'); assert.equal(o.c.turns.at(-1).t, 'SAVED_ANSWER');
  const shown = opener({ saved: SAVED, answers: false }); // a current copy already painted from the cache gets the label
  shown.run(); Object.assign(shown.c, { loading: { sid: 'A', nav: 1 }, turns: [{ t: 'CACHED' }], cachedFor: 'A', cachedNav: 1 });
  shown.timers[0].fn(); await flush();
  assert.equal(shown.c.savedFor, 'A'); assert.equal(shown.c.turns[0].t, 'CACHED');
  const none = opener({ answers: false }); none.run(); none.c.loading = { sid: 'A', nav: 1 }; none.timers[0].fn(); await flush();
  assert.equal(none.c.noSavedFor, undefined, 'no copy: the loading state stays while the read runs (issue 3185)'); assert.equal(none.paints.length, 0);
  const moved = opener({ saved: SAVED, answers: false });
  moved.run(); moved.c.loading = { sid: 'A', nav: 1 }; moved.c.readNav = 2; moved.timers[0].fn(); await flush();
  assert.equal(moved.c.turns, undefined, 'a later open never gets this open\'s copy');
});

test('a copy already on screen gets the saved label when Wizard is out of reach, and must be read again', async () => {
  const o = opener({ down: true, saved: SAVED });
  Object.assign(o.c, { turns: [{ t: 'ON_SCREEN' }], loadedFor: 'A', at: 99 });
  assert.equal(o.run(), true);
  assert.equal(o.c.savedFor, 'A'); assert.equal(o.c.savedAt, 99); assert.equal(o.c.loadedFor, '', 'no longer counts as a fresh read');
  assert.equal(o.c.turns[0].t, 'ON_SCREEN');
  assert.equal(o.run(), false, 'once per open');
  const read = opener({ down: true, saved: SAVED }); Object.assign(read.c, { turns: [{ t: 'LIVE' }], loadedFor: 'A', loadedNav: 1 });
  assert.equal(read.run(), false); assert.equal(read.c.savedFor, undefined, 'read from Wizard in this open: live, never relabelled');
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
  assert.ok(saved.rows.at(-1).content.startsWith('ROW_30 '), 'the newest row is kept'); assert.equal(saved.partial, true, 'marked partial');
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
  storage.set('wos.wizard-unreachable.v1', String(Date.now() - 2 * 3600e3));
  const old = helperWorkingHarness({ source: liveSource(), row, detail: { session: row }, storage });
  assert.equal(old.L.downKnown(), false, 'forgotten after an hour');
});

// Main versus routed (AGENTS.md "Agent chat parity"): live.js keeps a standard agent's thread like a main one (issue
// 3185) and never a private agent's, so offline that one has no saved copy; its line names that instead of claiming the
// thread was never opened.
const threadpaint = readFileSync(new URL('../web/core/chats-threadpaint.js', import.meta.url), 'utf8');
const noSavedCode = between(threadpaint, '    // Offline, a thread with no saved copy says why', '    else if (!turns && !isNew && !pend.length) msgs = c.err');
const noSavedLine = (agent, c) => vm.runInNewContext(`let msgs = ''; if (false) {}\n${noSavedCode}; msgs`,
  { turns: null, isNew: false, pend: [], c, w: { thread: 'A' }, LIVE: { agentOf: id => (id === 'A' ? agent : ''), isPrivate: id => id === 'A' && /private/.test(agent) } });

test('main and routed threads with no saved copy each say why in one line, offline', async () => {
  const c = { readNav: 1, noSavedFor: 'A', noSavedNav: 1 };
  assert.match(noSavedLine('', c), /ch-nosaved.*No saved copy on this device yet\. It opens once Wizard can be reached/);
  assert.match(noSavedLine('helper', c), /ch-nosaved.*No saved copy on this device yet\./, 'a standard agent\'s thread is kept: never opened here');
  assert.match(noSavedLine('private-helper', c), /ch-nosaved.*This private agent’s chats aren’t saved on this device\./);
  assert.equal(noSavedLine('', { ...c, noSavedNav: 2 }), '', 'only within the open that found no copy');
  assert.equal(noSavedLine('', { ...c, err: 'Wizard sign-in needed' }), '', 'sign-in keeps its own message');
  const routed = opener({ down: true, saved: null }); routed.run(); await flush();
  assert.equal(routed.c.noSavedFor, 'A', 'a private agent\'s thread (no saved copy kept) gets the line, not grey bars');
});

test('a standard agent\'s thread is kept on the device; a private agent\'s never is', async () => {
  const read = async agent => {
    const h = helperWorkingHarness({ source: liveSource(), row, detail: { session: row }, agent });
    const original = h.context.fetch;
    h.context.fetch = async (url, init) => String(url).includes('/messages?') ? { ok: true, json: async () => ({ data: [{ id: 1, role: 'user', content: 'hi', timestamp: 1 }], has_more: false }) } : original(url, init);
    await h.poll(); await h.L.messages(row.id);
    return h.L.savedMessages(row.id);
  };
  assert.equal((await read('philosopher'))?.rows?.[0]?.content, 'hi', 'Philosopher (standard): saved like a main thread');
  assert.equal(await read('synthetic-private'), null, 'a private agent: never stored');
});

test('a missed probe is forgotten once Wizard answers any read, and is never remembered across a relaunch', async () => {
  const storage = new Map();
  const h = helperWorkingHarness({ source: liveSource(), row, detail: { session: row }, storage });
  h.context.WosAgents.ready = true;
  Object.assign(h.context, { setTimeout, clearTimeout });
  await h.poll();
  const original = h.context.fetch;
  h.context.fetch = async (url, init) => String(url).includes('/wizard/health') ? Promise.reject(new TypeError('aborted')) : original(url, init);
  h.advance(5);
  assert.equal(await h.L.answers(600), false);
  assert.equal(h.L.downKnown(), true, 'reads count as stalled: a saved copy may paint first');
  assert.equal(h.L.offlineKnown(), false, 'but Wizard is not known offline');
  assert.equal(storage.has('wos.wizard-unreachable.v1'), false, 'a missed probe is not remembered across a relaunch');
  h.advance(5);
  h.context.fetch = original;
  await h.L.sessionInfo(row.id).catch(() => {});
  assert.equal(h.L.downKnown(), false, 'any answer from Wizard clears it');
});
