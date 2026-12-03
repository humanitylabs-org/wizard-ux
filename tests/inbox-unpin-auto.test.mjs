// Every 📌 row can be unpinned (wizard-ux issue 2326). An urgent chat showed 📌 (core/chats-inboxrows.js pin facts)
// while its row menu said Pin to top (the manual pin list only), so the 📌 never went. One source now: WosChatPins.shown
// is a manual pin or a pin the Inbox makes (Daily, urgent while it waits on him, critical, #priority) that the owner has
// not unpinned (the box's ui-preferences unpinnedChats); toggle is the one Pin / Unpin. A chat said urgent is pinned only
// while it waits on him. The browser run is tests/qa-inbox-unpin-auto.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { runWithChatsModel } from './fixtures/chats-list-model.mjs';
import { stale, simultaneous } from './two-devices.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M = (() => { const ctx = { console }; ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(read('web/core/chats-list-model.js'), ctx); return ctx.WizChatsListModel; })();

function pins({ local = {}, live = true } = {}) {
  const m = new Map(Object.entries(local)), ops = [];
  const sandbox = {
    localStorage: { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) },
    Event: class { constructor(t) { this.type = t; } }, addEventListener() {}, dispatchEvent() {}, setTimeout: () => 0, clearTimeout() {},
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ pinnedChats: [] }) }),
  };
  sandbox.window = sandbox;
  // live.js's prefOps: queued, shown at once in this device's cache (as live-work.js does for unpinnedChats).
  if (live) sandbox.WizLive = { prefOps: list => { ops.push(...list); const cur = JSON.parse(m.get('wos.chats.unpinned.v1') || '[]'); for (const o of list) { const i = cur.indexOf(o.item); if (o.op === 'add' && i < 0) cur.push(o.item); if (o.op === 'remove' && i >= 0) cur.splice(i, 1); } m.set('wos.chats.unpinned.v1', JSON.stringify(cur)); return Promise.resolve(true); } };
  runWithChatsModel(read('web/core/chat-pins.js'), sandbox);
  return { P: sandbox.WosChatPins, m, ops };
}

test('an auto-pinned chat shows 📌 and Unpin takes it off on the box (unpinnedChats), adding no manual pin', () => {
  const { P, ops: raw } = pins();
  const ops = { get length() { return raw.length; }, at: i => JSON.parse(JSON.stringify(raw.at(i))) };
  const auto = new Set(['urgent1', 'prio1']);
  P.auto(id => auto.has(id));
  assert.equal(P.shown('urgent1'), true, 'the Inbox pin shows 📌');
  assert.equal(P.has('urgent1'), false, 'it is not a manual pin');
  assert.equal(P.toggle('urgent1'), false, 'the one toggle unpins it');
  assert.equal(ops.length, 1);
  assert.deepEqual(ops.at(0), { op: 'add', key: 'unpinnedChats', item: 'urgent1' });
  assert.equal(P.shown('urgent1'), false, 'no 📌 after Unpin');
  assert.deepEqual([...P.ids()], [], 'no manual pin was added');
  assert.ok(P.unpinned().has('urgent1'));
  // Pin to top again: a manual pin, and the Unpin is cleared.
  assert.equal(P.toggle('urgent1'), true);
  assert.deepEqual(ops.at(-1), { op: 'remove', key: 'unpinnedChats', item: 'urgent1' });
  assert.equal(P.shown('urgent1'), true);
  assert.deepEqual([...P.ids()], ['urgent1']);
  // A manual pin on an auto-pinned chat: Unpin removes both.
  P.toggle('prio1'); // auto prio1: unpin first
  assert.equal(P.shown('prio1'), false);
  assert.equal(P.toggle('urgent1'), false, 'manual + auto: Unpin');
  assert.equal(P.shown('urgent1'), false);
  assert.deepEqual([...P.ids()], []);
});

test('a manual pin toggles as before; without live.js the Unpin stays on this device', () => {
  const { P, m } = pins({ live: false });
  assert.equal(P.toggle('chat1'), true);
  assert.equal(P.shown('chat1'), true);
  assert.equal(P.toggle('chat1'), false);
  assert.equal(P.shown('chat1'), false);
  P.auto(id => id === 'daily1');
  assert.equal(P.toggle('daily1'), false);
  assert.deepEqual(JSON.parse(m.get('wos.chats.unpinned.v1')), ['daily1']);
  assert.equal(P.shown('daily1'), false);
});

/* The real Inbox rows part: which chats the Inbox pins by itself. */
const NOW = Date.parse('2026-12-03T10:00:00Z'), H = 3600e3, iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
function inbox({ unpinned = [] } = {}) {
  const rows = [row('urgentNew', 1, { fresh: true }), row('urgentRead', 50), row('urgentAsks', 60, { needs: true }), row('prio1', 30), row('crit1', 40, { critical: true }), row('d1', 4), row('plain', 2)];
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks: '' } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  let autoFn = null;
  ctx.WosChatPins = { ids: () => [], unpinned: () => new Set(unpinned), auto: fn => { autoFn = fn; } };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const byId = new Map(rows.map(s => [s.id, s]));
  const groups = list => ({ working: [], errors: [], ready: list || rows, yesterday: [], pastWeek: [], archive: [], deferred: [] });
  const LIVE = { cardAt: s => iso(s.at), workGroups: groups, session: id => byId.get(id) || null, chanDaily: { state: () => ({ today: 'd1' }) },
    sentLog: { state: () => ({ ok: true, rows: ['urgentNew', 'urgentRead', 'urgentAsks'].map(thread => ({ thread, urgent: true })) }) }, agentInbox: { needs: () => [] } };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: s => s.fresh ? 'new' : s.needs ? 'needs' : '', actNeeds: s => !!s.needs, actUnread: s => !!s.fresh,
    AGS: () => ({ sigil: a => `<i>${a.id}</i>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: () => 'ago', attOf: () => null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: [{ id: 'daily', kind: 'daily' }] }), chatVars: { readyOrder: 'newest', secOpen: {} }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc: s => String(s),
    isWorking: () => false, LIVE, noteAt: n => n.at, renderChatList: () => {}, rowAgent: () => 'hermes',
    spacesOf: id => id === 'prio1' ? [{ name: 'priority' }] : [], threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => '',
  });
  const html = api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] });
  const marked = [...html.matchAll(/<div class="ch-row-wrap ch-ib-wrap([^"]*)"[^>]*>([\s\S]*?)<\/button><\/div>/g)].filter(m => /ch-ib-pin/.test(m[2])).map(m => (/data-chopen="([^"]+)"/.exec(m[2]) || [])[1]);
  return { marked, autoFn, facts: ctx.WizCore.inboxRowsFacts(), byId };
}

test('the Inbox pins a chat said urgent only while it waits on him; Daily, critical and #priority as before', () => {
  const { marked, autoFn } = inbox();
  assert.deepEqual([...marked].sort(), ['crit1', 'd1', 'prio1', 'urgentAsks', 'urgentNew'].sort(), 'urgent + unread or asking: 📌; urgent, read and asking nothing: none');
  for (const id of ['urgentNew', 'urgentAsks', 'crit1', 'prio1', 'd1']) assert.equal(autoFn(id), true, id + ' is an Inbox pin (WosChatPins.auto)');
  for (const id of ['urgentRead', 'plain', 'missing']) assert.equal(autoFn(id), false, id + ' is not');
});

test('an Unpin on the box takes any Inbox pin off the row (the 📌 and the pin rank agree)', () => {
  const { marked, facts, byId, autoFn } = inbox({ unpinned: ['urgentNew', 'prio1', 'd1', 'crit1'] });
  assert.deepEqual(marked, ['urgentAsks']);
  assert.equal(facts.pin(byId.get('urgentNew')), 0);
  assert.equal(facts.pin(byId.get('urgentAsks')), 2);
  // WosChatPins.auto still says it is an Inbox pin: shown() is that minus the Unpin.
  assert.equal(autoFn('urgentNew'), true);
});

test('a routed thread sharing an id with a main one: the pin facts read the row passed in, not the main twin', () => {
  const { P } = pins();
  const main = { id: 'wizard_1', agent: '' }, routed = { id: 'wizard_1', agent: 'philosopher', critical: true };
  P.auto((id, row) => !!(row || main).critical);
  assert.equal(P.shown('wizard_1'), false, 'by id alone: the main twin, not pinned');
  assert.equal(P.shown('wizard_1', routed), true, 'the routed row: pinned');
  assert.equal(P.toggle('wizard_1', routed), false, 'its menu unpins it');
  assert.equal(P.shown('wizard_1', routed), false);
});

/* Two devices, one box (AGENTS.md: every synced list ships with the stale-device and simultaneous-edit test): each
 * device runs the real chat-pins.js on its own live.js (tests/two-devices.mjs). */
function pinsOn(dev, auto) {
  const sandbox = { localStorage: dev.ctx.localStorage, Event: dev.ctx.Event, addEventListener() {}, dispatchEvent() {}, setTimeout: () => 0, clearTimeout() {},
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ pinnedChats: [] }) }) };
  sandbox.window = sandbox; sandbox.WizLive = { prefOps: dev.prefOps };
  runWithChatsModel(read('web/core/chat-pins.js'), sandbox);
  sandbox.WosChatPins.auto(id => auto.has(id));
  return sandbox.WosChatPins;
}
const auto = new Set(['wizard_a', 'wizard_b', 'wizard_old', 'wizard_agent']);
for (const patch of [true, false]) for (const [name, run] of [['stale device', stale], ['simultaneous edits', simultaneous]]) {
  test(`Unpin, ${name}, ${patch ? 'service with item operations' : 'older service (PUT only)'}: both devices' Unpins and Pins survive`, async () => {
    // The box already holds wizard_agent (unpinned on a third device) that neither device has pulled.
    const box = await run({ patch, initial: { unpinnedChats: ['wizard_old', 'wizard_agent'], compact: true }, local: { 'wos.chats.unpinned.v1': '["wizard_old"]' },
      first: async a => { pinsOn(a, auto).toggle('wizard_a'); await a.prefOps([]); },
      second: async b => { const P = pinsOn(b, auto); P.toggle('wizard_b'); P.toggle('wizard_old'); await b.prefOps([]); } });
    assert.deepEqual([...box.state.unpinnedChats].sort(), ['wizard_a', 'wizard_agent', 'wizard_b'], JSON.stringify(box.state));
    assert.equal(box.state.compact, true);
    if (patch) assert.ok(!box.log.includes('PUT'), 'a service with item operations never gets a whole list');
  });
}
