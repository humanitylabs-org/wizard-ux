// wizard-ux issue 2291: a thread that shows Restore never shows in Chats › Sent. Since Inbox until archived (issue 1810)
// age alone ("archive after") archives nothing, so Sent lists an old thread the owner never archived. The open thread
// and its row menu offered Restore (and no Archive) on that same old thread, so he could never get it out of Sent.
// Runs the real thread actions (core/chats-threadacts.js) and the real Sent rest list (core/chats-list-model.js
// sentRest) on the real grouping (web/live-work.js groupWork), for main and every routed agent kind.
// Browser proof: the builder-checks probe for 2291 (phone 412 px and desktop).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const DAY = 864e5, now = Date.now();
const kinds = ['main', 'host-profile', 'container', 'restricted'];

function load() {
  const store = new Map();
  const ctx = vm.createContext({ localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }, Date, console, setInterval: () => 0, clearInterval: () => {}, setTimeout: () => 0, clearTimeout: () => {}, addEventListener: () => {}, document: { addEventListener: () => {}, hidden: false } });
  ctx.globalThis = ctx; ctx.window = ctx; ctx.WizCore = {};
  ctx.WizConfig = { dayStart: t => { const d = new Date(t); d.setHours(4, 0, 0, 0); return +d > t ? +d - DAY : +d; } };
  vm.runInContext(read('core/chats-list-model.js'), ctx);
  const setup = read('core/chats-setup.js');
  const i = setup.indexOf('  const WORKING_ST = '), j = setup.indexOf('\n', setup.indexOf('  const isWorking = ', i));
  assert.ok(i > 0 && j > i, 'working predicates found');
  vm.runInContext(`${setup.slice(i, j)}\nthis.WORKING_ST = WORKING_ST; this.isWorking = isWorking;`, ctx);
  vm.runInContext(read('live-work.js'), ctx);
  const W = ctx.WizCore.liveParts.work({ J: {}, req: async () => ({ json: async () => ({}) }) });
  vm.runInContext(read('core/chats-threadacts.js'), ctx);
  const LIVE = { busy: () => false, workGroups: (rows, at) => W.groupWork(rows, at) };
  return { M: ctx.WizChatsListModel, T: ctx.WizCore.chatsParts.threadacts({ isWorking: ctx.isWorking, LIVE, WORKING_ST: ctx.WORKING_ST }), W };
}
const row = (kind, days, extra = {}) => { const at = new Date(now - days * DAY).toISOString();
  return { id: `t-${kind}-${days}`, title: `Recording · ${kind}`, agent: kind === 'main' ? '' : `qa-${kind}`, runtimeKind: kind, status: 'completed', updatedAt: at, activityAt: at, archived: false, ...extra }; };
const answered = [{ a: 'Done.', media: [] }];

test('an old thread the owner never archived offers Archive, not Restore, for every agent kind', () => {
  const { T, W } = load();
  assert.equal(W.archiveAfterDays(), 7, 'default archive after');
  for (const kind of kinds) {
    const old = row(kind, 38);
    assert.deepEqual([...T.threadActions(old, answered)], ['snooze', 'done'], `${kind}: open thread, 38 days old`);
    assert.deepEqual([...T.threadActions(old, null)], ['snooze', 'done'], `${kind}: its row menu`);
    assert.deepEqual([...T.threadActions(row(kind, 0.01), answered)], ['snooze', 'done'], `${kind}: a new thread, unchanged`);
  }
});

test('a thread that shows Restore is never in Sent; one that is in Sent can be archived', () => {
  const { M, T } = load();
  for (const kind of kinds) {
    const rows = [row(kind, 38), row(kind, 39, { archived: true }), row(kind, 0.01)];
    const sent = new Set(M.sentRest(rows, new Set(), new Set()).map(g => g.thread));
    for (const s of rows) {
      const acts = [...T.threadActions(s, answered)];
      if (acts.includes('restore')) assert.ok(!sent.has(s.id), `${kind} ${s.id}: shows Restore and is in Sent`);
      if (sent.has(s.id)) assert.ok(acts.includes('done'), `${kind} ${s.id}: in Sent with no Archive`);
    }
    assert.deepEqual([...T.threadActions(rows[1], answered)], ['restore', 'snooze'], `${kind}: an archived thread still offers Restore`);
    assert.ok(sent.has(rows[0].id) && !sent.has(rows[1].id), `${kind}: Sent keeps the old thread, not the archived one`);
  }
});

test('a layout that still draws an old thread under Archive (sessionList) keeps Restore on it', () => {
  const { M, T, W } = load();
  const facts = { live: { isNew: () => false, cardAt: s => s.activityAt }, chats: { threadActions: T.threadActions } };
  for (const kind of kinds) {
    const old = row(kind, 38), arch = row(kind, 39, { archived: true }), fresh = row(kind, 0.01);
    const list = M.sessionList(W.groupWork([old, arch, fresh]), facts);
    const where = id => Object.entries(list).find(([, rows]) => Array.isArray(rows) && rows.some(r => r.id === id));
    const acts = id => [...where(id)[1].find(r => r.id === id).actions];
    assert.equal(where(old.id)[0], 'archive', `${kind}: drawn under Archive by age`);
    assert.deepEqual(acts(old.id).filter(a => ['restore', 'snooze', 'done'].includes(a)), ['restore', 'snooze'], `${kind}: aged row keeps Restore`);
    assert.deepEqual(acts(arch.id).filter(a => ['restore', 'snooze', 'done'].includes(a)), ['restore', 'snooze'], `${kind}: archived row`);
    assert.ok(acts(fresh.id).includes('done') && !acts(fresh.id).includes('restore'), `${kind}: a new row offers Archive`);
  }
});
