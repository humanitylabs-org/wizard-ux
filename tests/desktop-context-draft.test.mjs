// The desktop shell's contextDraft / textDraft (web/desktop/desktop-boot.js, run in a vm by
// tests/fixtures/q1-desktop-boot.mjs with the shell's names faked): a notification, "Resolve this" and a text draft open
// in the desk's Chats window; with none on the desk (or Home showing) the Chats list is opened first.
// Run: node --test tests/desktop-context-draft.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopBoot } from './fixtures/q1-desktop-boot.mjs';

function shell({ homeOpen = false, deskChats = true } = {}) {
  const log = [], desk = { id: 'desk-chats', app: 'chats', thread: null };
  const desktopVars = { homeOpen, cur: 0, ws: [{ wins: deskChats ? [desk.id] : [] }], W: { [desk.id]: desk } };
  const CHATS = {
    notifOpen: () => '', openContextDraft: (wid, key) => log.push(['openContextDraft', wid, key]), renderChats: w => log.push(['renderChats', w.id]),
    sendChat: (wid, words) => log.push(['sendChat', wid, words]), openTextDraft: (wid, text) => log.push(['openTextDraft', wid, text]),
  };
  const given = {
    desktopVars, CHATS, focused: () => (deskChats && !desktopVars.homeOpen ? desk : null), panelWins: () => [],
    openChatsList: () => { log.push(['openChatsList']); desktopVars.homeOpen = false; desktopVars.ws[0].wins = [desk.id]; deskChats = true; },
    focusWin: id => log.push(['focusWin', id]), syncChatsPane: id => log.push(['syncChatsPane', id]),
    focusInside: () => {}, closeSettings: () => {},
  };
  const { adapter } = desktopBoot(given);
  return { adapter, log };
}

test('a notification opens in the desk Chats window', () => {
  const { adapter, log } = shell();
  assert.equal(adapter.contextDraft('notifications:qa-1', { id: 'qa-1' }, '', ''), true);
  assert.deepEqual(log.find(e => e[0] === 'openContextDraft'), ['openContextDraft', 'desk-chats', 'notifications:qa-1']);
  assert.ok(log.some(e => e[0] === 'focusWin' && e[1] === 'desk-chats'));
  assert.ok(!log.some(e => e[0] === 'openChatsList'), 'no second Chats window is made for it');
});

test('Home showing: the Chats list opens first, then the notification opens there', () => {
  const { adapter, log } = shell({ homeOpen: true, deskChats: false });
  assert.equal(adapter.contextDraft('notifications:qa-1', { id: 'qa-1' }, '', ''), true);
  assert.equal(log[0][0], 'openChatsList');
  assert.deepEqual(log.find(e => e[0] === 'openContextDraft'), ['openContextDraft', 'desk-chats', 'notifications:qa-1']);
});

test('Resolve this goes to the agent in the desk Chats window', () => {
  const { adapter, log } = shell();
  assert.equal(adapter.contextDraft('notifications:qa-1', { id: 'qa-1' }, 'Resolve this', ''), true);
  assert.deepEqual(log.find(e => e[0] === 'sendChat'), ['sendChat', 'desk-chats', 'Resolve this']);
});

test('a text draft (privacy Ask) opens in the desk Chats window', () => {
  const { adapter, log } = shell();
  assert.equal(adapter.textDraft('hello'), true);
  assert.deepEqual(log.find(e => e[0] === 'openTextDraft'), ['openTextDraft', 'desk-chats', 'hello']);
});
