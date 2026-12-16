import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// humanitylabs-org/wizard-ux#3046: the AI Chats badge counts the unread alert rows Inbox draws, one per row. Five
// routine alerts from one app are one folded row in Inbox, so they count once, never 5. Runs the real files in a vm.
const read = f => readFileSync(new URL('../web/core/' + f, import.meta.url), 'utf8');
const sec = 1_800_000_000;
const ITEMS = [
  { id: 'need', title: 'Backup failed', priority: 4, time: sec - 60, read: false },
  ...[1, 2, 3, 4, 5].map(i => ({ id: 'fyi-' + i, title: 'Sync ' + i, priority: 3, time: sec - 600 - i, read: false })),
  { id: 'mail-1', app: 'mail', title: 'Mail one', time: sec - 900, read: false },
  { id: 'old', title: 'Read one', priority: 3, time: sec - 1200, read: true },
  { id: 'gone', title: 'Archived one', priority: 3, time: sec - 1300, read: false, archived: true },
];

function model() {
  const ctx = { globalThis: {} }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(read('chats-list-model.js'), ctx);
  return ctx.WizChatsListModel;
}

test('foldNotes folds routine alerts per place, keeps Needs you and single items as their own rows', () => {
  const M = model();
  const rows = M.foldNotes(ITEMS.filter(i => !i.archived && !i.read));
  assert.deepEqual([...rows].map(r => r.group ? `${r.group}:${r.items.length}` : r.id).sort(), ['mail-1', 'need', 'notifications:5']);
  const grp = rows.find(r => r.group);
  assert.equal(grp.id, 'fyi-1', 'the newest item is the group\'s face');
  assert.equal(grp.read, false);
});

test('unreadNoteRows is one per unread row: archived and read items never count', () => {
  const M = model();
  assert.equal(M.unreadNoteRows(ITEMS), 3);
  assert.equal(M.unreadNoteRows([]), 0);
  assert.equal(M.unreadNoteRows(ITEMS.filter(i => !/^fyi-[2-5]$/.test(i.id))), 3, 'one routine alert alone is still one row');
  assert.equal(M.unreadNoteRows(ITEMS.filter(i => !/^fyi-/.test(i.id))), 2);
});

async function bell() {
  const listeners = {};
  const items = ITEMS.map(i => ({ ...i }));
  const window = { WosSkinHost: { inboxList: true }, WizCore: { backendApps: () => [{ id: 'notifications' }] }, dispatchEvent() {} };
  const ctx = { window, document: { querySelectorAll: () => [], addEventListener() {} }, location: { origin: 'https://wizard.example.test' },
    addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); }, setInterval() {}, setTimeout() {}, CustomEvent: class { constructor(type) { this.type = type; } },
    fetch: async url => ({ ok: true, json: async () => url.includes('/items') ? { items: items.filter(i => !i.app) } : { unread: 7, needs: 1 } }) };
  ctx.window.addEventListener = ctx.addEventListener; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('chats-list-model.js'), ctx);
  window.WizChatsListModel = ctx.WizChatsListModel;
  vm.runInContext(read('workspace-navigation.js'), ctx);
  vm.runInContext(read('notif-bell.js'), ctx);
  window.WosBell.watch(() => {});
  await window.WosBell.refresh(true); await new Promise(r => setImmediate(r));
  return window;
}

test('the AI Chats badge counts the folded alert rows Inbox draws, not every item', async () => {
  const window = await bell();
  assert.equal(window.WosBell.items().filter(i => !i.read && !i.archived).length, 6, 'six unread Notifications items arrive');
  assert.equal(window.WosBell.unreadCount(), 2, 'the Needs you alert and the folded group: two rows');
  window.WizCore.workspaceNav.refreshChats(null);
  assert.equal(window.WizCore.workspaceNav.counts.wizard, 2, 'the badge (and the Chats menu\'s Inbox) says 2');
});
