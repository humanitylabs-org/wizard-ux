// wizard-ux issue 2954: when the desktop Chats window steps from a thread back to its bare list in place (core chatsBack:
// Back, Wizard for Mac's "Inbox", a card's chip put back), the shell tells the layout its route changed. Without that the
// AI apps view never turned the list into Home's New chat and kept a blank right pane with no message box.
// The real-browser check is tests/qa-empty-inbox-new-chat.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/desktop/desktop-lists.js', import.meta.url), 'utf8');

function mount() {
  const calls = [];
  const window = { WizCore: { desktopParts: { divider: () => ({}) } } };
  const ctx = { window, globalThis: null, queueMicrotask, console, WosSkinHost: { changed: () => calls.push('changed') } };
  ctx.globalThis = ctx; window.WosSkinHost = ctx.WosSkinHost;
  vm.runInNewContext(src, ctx);
  const W = { c1: { id: 'c1', app: 'chats', thread: null }, a1: { id: 'a1', app: 'frame' } };
  const desktopVars = { W, ownsChatList: true };
  const parts = window.WizCore.desktopParts.lists({ $$: () => [], CHATS: {}, desktopVars, feedSaved: null, focused: () => null,
    listWins: {}, save() {}, store: { get() {}, set() {} }, winEl: () => null, winTitle: () => '' });
  return { parts, calls, W };
}

test('closing a thread in the Chats window announces the route to the layout', async () => {
  const { parts, calls } = mount();
  parts.syncChatsPane('c1');
  await Promise.resolve();
  assert.deepEqual(calls, ['changed']);
});

test('the list pane id (c1::list) announces it too; a non-chats window does not', async () => {
  const { parts, calls } = mount();
  parts.syncChatsPane('c1::list');
  parts.syncChatsPane('a1');
  parts.syncChatsPane('gone');
  await Promise.resolve();
  assert.deepEqual(calls, ['changed']);
});
