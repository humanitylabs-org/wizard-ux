// wizard-ux issue 2185: on the desktop with the AI chats pinned on the left (dials pinned = ai / both, or the Chats +
// Messenger view), tapping a notification in that panel said "Couldn’t open that notification here", most visibly with
// Home showing: the shell's contextDraft only looked for a Chats window on the desk and the pinned panel's window is
// not one. The real web/desktop/desktop-boot.js adapter runs here in a vm (tests/fixtures/q1-desktop-boot.mjs) with the
// shell's names faked: with the left panel pinned, a notification (and "Resolve this", and a text draft) opens in the
// panel's Chats window, Home or not; without it, a desk Chats window is used as before.
// Browser proof (real shell, every dial, Resolve this): tests/qa-pinned-notification-open.cjs.
// Run: node --test tests/pinned-notification-open.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopBoot } from './fixtures/q1-desktop-boot.mjs';

function shell({ pinned = true, homeOpen = true, deskChats = false } = {}) {
  const log = [], panel = { id: 'twin-left', app: 'chats', thread: null }, desk = { id: 'desk-chats', app: 'chats', thread: null };
  const desktopVars = { homeOpen, cur: 0, ws: [{ wins: deskChats ? [desk.id] : [] }], W: { [desk.id]: desk, [panel.id]: panel } };
  const CHATS = {
    notifOpen: () => '', openContextDraft: (wid, key) => log.push(['openContextDraft', wid, key]), renderChats: w => log.push(['renderChats', w.id]),
    sendChat: (wid, words) => log.push(['sendChat', wid, words]), openTextDraft: (wid, text) => log.push(['openTextDraft', wid, text]),
  };
  const given = {
    desktopVars, CHATS, focusedDesk: () => (deskChats && !homeOpen ? desk : null), panelWins: () => [],
    twinOpen: (side, opts) => { log.push(['twinOpen', side, opts?.focus]); return pinned && side === 'left' ? panel : null; },
    openChatsList: () => log.push(['openChatsList']), focusWin: id => log.push(['focusWin', id]), syncChatsPane: id => log.push(['syncChatsPane', id]),
    focusInside: () => {}, closeSettings: () => {},
  };
  const { adapter } = desktopBoot(given);
  return { adapter, log };
}

for (const homeOpen of [true, false]) {
  test(`pinned AI chats, ${homeOpen ? 'Home showing' : 'on a desk'}: a notification opens in the panel's Chats`, () => {
    const { adapter, log } = shell({ pinned: true, homeOpen, deskChats: !homeOpen });
    assert.equal(adapter.contextDraft('notifications:qa-1', { id: 'qa-1' }, '', ''), true, 'opened, no "Couldn’t open that notification here"');
    assert.deepEqual(log.find(e => e[0] === 'openContextDraft'), ['openContextDraft', 'twin-left', 'notifications:qa-1']);
    assert.ok(log.some(e => e[0] === 'focusWin' && e[1] === 'twin-left'));
    assert.ok(!log.some(e => e[0] === 'openChatsList'), 'no desk Chats window is made for it');
  });
}

test('pinned AI chats: Resolve this goes to the agent in the panel', () => {
  const { adapter, log } = shell({ pinned: true });
  assert.equal(adapter.contextDraft('notifications:qa-1', { id: 'qa-1' }, 'Resolve this', ''), true);
  assert.deepEqual(log.find(e => e[0] === 'sendChat'), ['sendChat', 'twin-left', 'Resolve this']);
});

test('pinned AI chats: a text draft (privacy Ask) opens in the panel', () => {
  const { adapter, log } = shell({ pinned: true });
  assert.equal(adapter.textDraft('hello'), true);
  assert.deepEqual(log.find(e => e[0] === 'openTextDraft'), ['openTextDraft', 'twin-left', 'hello']);
});

test('pinned none: a notification still opens in the desk Chats window', () => {
  const { adapter, log } = shell({ pinned: false, homeOpen: false, deskChats: true });
  assert.equal(adapter.contextDraft('notifications:qa-1', { id: 'qa-1' }, '', ''), true);
  assert.deepEqual(log.find(e => e[0] === 'openContextDraft'), ['openContextDraft', 'desk-chats', 'notifications:qa-1']);
});
