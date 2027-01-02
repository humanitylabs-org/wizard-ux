// Mark unread on a read chat of any age (humanitylabs-org/wizard-ux#3376). Inbox keeps a chat until the owner archives
// it, but the row menu offered Mark unread only on a chat from today, and a chat past "archive after" (7 days) always
// counted as read, so a mark on it showed nothing. Runs the real live.js (isNew, markUnread, markSeen, the groups) and
// the real rowActions of core/chats.js, for the main agent and every routed kind.
// Browser proof: tests/qa-inbox-unread-count.cjs, part 6 (a finger hold on the phone, right-click on the desktop).
// Run: node --test tests/mark-unread-any-age.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withLiveParts } from './fixtures/live-parts.mjs';
import { chatsSource } from './fixtures/row-sheet-harness.mjs';
import { between } from './fixtures/source-slice.mjs';

const live = withLiveParts(readFileSync(new URL('../web/live.js', import.meta.url), 'utf8'));
const DAY = 864e5;
function harness() {
  const storage = new Map();
  const c = { console, AbortSignal, document: { documentElement: { dataset: {} }, readyState: 'loading', hidden: false, addEventListener() {} }, navigator: {},
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    setInterval() {}, setTimeout() {}, addEventListener() {}, dispatchEvent() {}, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    WizConfig: { dayStart: n => n - n % DAY }, WosAgents: { isOther: id => !!id && id !== 'hermes', get: id => ({ id, privacy: 'standard' }) },
    // The box keeps what it is sent (thread-seen).
    fetch: async (_, o) => ({ ok: true, json: async () => ({ state: o?.body ? JSON.parse(o.body) : null }) }) };
  c.window = c; modelContext(c); vm.runInContext(live, c);
  const L = c.WizLive; L.ok = true; L.seen = { initializedAt: 1, threads: {} };
  const box = vm.createContext({ LIVE: L, threadActions: () => ['snooze', 'done'] });
  vm.runInContext(`${between(chatsSource, '  function rowActions(s) {', "  function openRowSheet(wid, sid, nid = '') {")}\nthis.rowActions = rowActions;`, box);
  return { L, menu: s => [...box.rowActions(s)] };
}
const row = (id, days, extra = {}) => { const at = new Date(Date.now() - days * DAY - 60e3).toISOString();
  return { id, title: id, updatedAt: at, runtime: 'direct', status: 'completed', previewRole: 'assistant', preview: 'Synthetic reply', previewAt: at, lastAssistantAt: at, messageCount: 2, ...extra }; };
const AGES = [0, 1, 2, 5, 9, 40];

for (const agent of ['', 'qa-host', 'qa-container', 'qa-restricted']) {
  test(`${agent || 'main'}: a read chat offers Mark unread at any age, an unread one does not`, async () => {
    const { L, menu } = harness(), rows = AGES.map(d => row('d' + d, d, agent ? { agent } : {}));
    if (agent) L.agentSessions[agent] = rows; else L.sessions = rows;
    L.markSeen(rows);
    for (const s of rows) {
      assert.equal(L.isNew(s), false, `${s.id}: read`);
      assert.deepEqual(menu(s), ['unread', 'snooze', 'done'], `${s.id}: read, offered`);
      assert.equal(L.visibleUnread(rows).includes(s), false);
      assert.equal(await L.markUnread(s.id), true, `${s.id}: marked`);
      assert.equal(L.isNew(s), true, `${s.id}: unread now`);
      assert.deepEqual(menu(s), ['snooze', 'done'], `${s.id}: unread, not offered again`);
      assert.ok(L.visibleUnread(rows).includes(s), `${s.id}: in the agent's unread count`);
      assert.ok(L.groups(agent).ready.includes(s), `${s.id}: under the Unread filter`);
      L.markSeen(s);
      assert.equal(L.isNew(s), false, `${s.id}: opening it reads it`);
    }
  });
}
test('a failed read chat offers it; an archived, a working and a hidden one do not', () => {
  const { L, menu } = harness();
  const failed = row('f', 3, { status: 'failed' }), arch = row('a', 3, { archived: true }), work = row('w', 0, { status: 'running', runId: 'r', lastRunStatus: 'running' }), hidden = row('h', 3, { hidden: true });
  L.sessions = [failed, arch, work, hidden]; L.markSeen(L.sessions);
  assert.ok(menu(failed).includes('unread'));
  for (const s of [arch, work, hidden]) assert.ok(!menu(s).includes('unread'), s.id);
});
test('an old chat he did not mark stays read, and archiving a marked one makes it read', async () => {
  const { L } = harness(), old = row('old', 20), marked = row('marked', 20);
  L.sessions = [old, marked];
  assert.equal(L.isNew(old), false, 'never opened, past archive after: read, as before');
  await L.markUnread('marked');
  assert.equal(L.isNew(marked), true);
  marked.archived = true;
  assert.equal(L.isNew(marked), false); assert.deepEqual([...L.visibleUnread(L.sessions)], []);
});
