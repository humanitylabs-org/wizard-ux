import { modelContext, runWithChatsModel } from './fixtures/chats-list-model.mjs';
import test from 'node:test';
import { block, runRecording } from './fixtures/source-slice.mjs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withLiveParts } from './fixtures/live-parts.mjs'; // live.js parts moved out verbatim (issue 1665)
import { withParts } from './fixtures/chats-parts.mjs'; // chats.js parts moved out verbatim (issue 1665)

const source = withLiveParts(readFileSync(new URL('../web/live.js', import.meta.url), 'utf8'));
const chatsSource = withParts(readFileSync(new URL('../web/core/chats.js', import.meta.url), 'utf8'));
const desktopSource = readFileSync(new URL('../web/desktop/desktop.js', import.meta.url), 'utf8');
const kinds = ['main', 'host-profile', 'container', 'restricted'];

function workGroups(sessions) {
  const firstStart = source.indexOf('  const DAY = 864e5;');
  const firstEnd = source.indexOf('  // Agent Service owns box-wide preferences.', firstStart);
  const secondStart = source.indexOf('  const sectionTime =', firstEnd);
  const secondEnd = source.indexOf('  async function fetchDispositions()', secondStart);
  assert.ok(firstStart > 0 && firstEnd > firstStart && secondStart > firstEnd && secondEnd > secondStart, 'work grouping blocks found');

  const localStorage = { getItem(key) { return key === 'wos.chats.archiveAfter.v1' ? '7' : null; } };
  const context = {
    Date,
    document: { documentElement: { dataset: { skin: 'obsidian' } } },
    localStorage,
    window: { WizConfig: { dayStart: now => now - (now % 864e5) } },
  };
  context.input = sessions;
  context.now = Date.UTC(2026, 9, 24, 12);
  modelContext(context);
  vm.runInContext(`${source.slice(firstStart, firstEnd)}\n${source.slice(secondStart, secondEnd)}\nthis.result = groupWork(input, now);`, context);
  return JSON.parse(JSON.stringify(context.result));
}

test('Done keeps archived stale-running threads out of Working for main and every routed runtime kind', () => {
  const archived = kinds.map((kind, index) => ({
    id: `archived-${kind}`,
    title: `Finished ${kind} task`,
    agent: kind === 'main' ? '' : `qa-${kind}`,
    runtimeKind: kind,
    status: 'running',
    archived: true,
    assignedAt: `2026-10-24T10:0${index}:00Z`,
  }));
  const active = { id: 'active', title: 'Active task', status: 'running', archived: false, assignedAt: '2026-10-24T11:00:00Z' };
  const groups = workGroups([...archived, active]);

  assert.deepEqual(groups.working.map(row => row.id), ['active']);
  assert.deepEqual(groups.archive.map(row => row.runtimeKind).sort(), [...kinds].sort());
  // the desktop palette (real palBuild) marks only the active running thread as working, never an archived one
  const pal = runRecording(`${block(desktopSource, '  function palBuild(q) {')}\nthis.palBuild = palBuild;`, {
    norm: x => String(x || '').toLowerCase(), searchApps: () => [], APPS: [], C: { isMaintenanceApp: () => false }, ago: () => 'now', emoOf: () => '',
    WORKING_ST: new Set(['running', 'queued']), commands: () => [], searchUrl: () => '',
    LIVE: { ok: true, sessions: [...archived, active], cardAt: r => r.assignedAt, isNew: () => false, groups: () => ({ needs: [], ready: [], working: [] }) } });
  const flat = v => (Array.isArray(v) ? v.flatMap(flat) : v && typeof v === 'object' ? (v.kind === 'thread' ? [v] : Object.values(v).flatMap(flat)) : []);
  const rows = flat(JSON.parse(JSON.stringify(pal.palBuild('task'), (k, v) => typeof v === 'function' ? undefined : v)));
  const sub = name => rows.find(r => r.name === name)?.sub;
  assert.equal(sub('Active task'), 'now · working');
  for (const r of archived) assert.equal(sub(r.title), 'now', `${r.title}: archived, not working`);
});

test('archived stale-running threads remain recoverable without steering stale runs', () => {
  const workingStart = chatsSource.indexOf("  const WORKING_ST = new Set(['submitting', 'queued', 'running', 'stopping']);");
  const workingEnd = chatsSource.indexOf('\n  // Same sections', workingStart);
  // threadActions reads the watcher predicate declared just above it.
  const actionsStart = chatsSource.indexOf('  const followUpActive = s =>');
  const actionsEnd = chatsSource.indexOf('\n  const ACT =', actionsStart);
  const stateStart = chatsSource.indexOf('  function threadState(s, agent) {');
  const stateEnd = chatsSource.indexOf('\n  function renderThread(', stateStart);

  const context = {
    LIVE: { busy: id => id === 'busy', workGroups: rows => ({ archive: rows.filter(row => row.aged) }) },
    window: { WosWork: { helperLabel: () => '' } },
    agentName: () => 'Wizard',
    ago: () => 'just now',
  };
  modelContext(context);
  vm.runInContext(`${chatsSource.slice(workingStart, workingEnd)}\n${chatsSource.slice(actionsStart, actionsEnd)}\n${chatsSource.slice(stateStart, stateEnd)}\nthis.actions = threadActions; this.state = threadState; this.working = isWorking;`, context);

  for (const runtimeKind of kinds) {
    const archived = { id: `archived-${runtimeKind}`, archived: true, status: 'running', runId: `stale-${runtimeKind}`, runtimeKind };
    assert.deepEqual(Array.from(context.actions(archived, null)), ['restore', 'snooze']);
    assert.deepEqual(JSON.parse(JSON.stringify(context.state(archived, runtimeKind))), { working: false, sub: 'Archived' });
    assert.equal(context.working(archived), false, `${runtimeKind} must not steer its stale run`);
  }
  // wizard-ux issue 1997: a thread still working offers Snooze and Archive (Archive never stops its run).
  assert.deepEqual(Array.from(context.actions({ id: 'active', status: 'running' }, null)), ['snooze', 'done']);
  assert.equal(context.working({ id: 'active', status: 'running' }), true);
  assert.deepEqual(Array.from(context.actions({ id: 'busy', archived: true, status: 'running' }, null)), [], 'optimistic archive writes stay disabled');
  // wizard-ux issue 2291: age alone archives nothing (Inbox until archived, issue 1810), so an old thread he never
  // archived offers Archive, not Restore (it is still in Inbox or Sent).
  assert.deepEqual(Array.from(context.actions({ id: 'aged', aged: true, status: 'running' }, null)), ['snooze', 'done']);
  // A quiet watcher check runs while its thread stays archived: Stop watching is then the only action.
  const watched = { active: true, count: 1 };
  assert.deepEqual(Array.from(context.actions({ id: 'watch-run', archived: true, status: 'running', followUp: watched }, null)), ['stop_watch']);
  assert.deepEqual(Array.from(context.actions({ id: 'watch-idle', archived: true, status: 'completed', followUp: watched }, null)), ['restore', 'snooze', 'stop_watch']);
});
