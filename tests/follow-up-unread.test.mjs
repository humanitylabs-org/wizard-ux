// A scheduled follow-up's reply that brings a chat back to Inbox is unread (humanitylabs-org/wizard-ux#3286).
// The box puts the quiet-reply mark on every finished run nobody typed. With Smart inbox on, the place rule keeps such
// a chat in Inbox, but the unread rule still obeyed the mark, so the chat came back looking read and uncounted.
// Runs the real live.js quietReply + isNew lines, live-seen.js (the seen record), chats-ready.js and the list model.
// Browser proof: tests/qa-follow-up-unread.cjs. Run: node --test tests/follow-up-unread.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { between } from './fixtures/source-slice.mjs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const live = read('web/live.js');
const M = 60e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const SENT_AT = NOW - 60 * M, READ_AT = NOW - 59 * M, REPLY_AT = NOW - 2 * M;

function shell({ tweaks = 'wizard/smart-inbox', sent, triage } = {}) {
  const ctx = { console, Date, Map, Set, queueMicrotask, setTimeout, document: { documentElement: { dataset: { tweaks } }, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {} };
  ctx.window = ctx.globalThis = ctx; ctx.WizCore = { chatsParts: {} };
  vm.createContext(ctx); modelContext(ctx);
  if (triage) ctx.WizCore.attentionTriage = triage;
  vm.runInContext(read('web/live-seen.js') + `
    const { hasNew, seenKeyOf, recordFor, seenRecord, bindLate } = window.WizCore.liveParts.seen({});
    bindLate({ otherAgent: a => !!a && a !== 'hermes' });
    ${between(live, '  /* Quiet replies (wizard-ux issue 1808', '  let backgroundPollTimer')}
    const L = { quietReply, seen: { initializedAt: 1, threads: {} }, inArchive: s => !!s.archived, seenOf() { return this.seen; },
      ${between(live, '    isNew(s) {', '\n')}
      ${between(live, '    seenRecord(s) {', '\n')}
    };
    this.L = L; this.see = (s, at) => { const k = seenKeyOf(s); L.seen.threads[k] = seenRecord(L.seen.threads[k], s, at); }; this.unsee = s => { L.seen.threads[seenKeyOf(s)].unreadAt = Date.now() + 1; };`, ctx);
  const rows = sent || [{ id: 'sent_1', at: SENT_AT, thread: 'seeds', text: 'Order the seeds and say when they arrive', route: 'thread', rules: ['statement'], state: 'done' }];
  ctx.L.sentLog = { state: () => ({ ok: true, rows }) };
  vm.runInContext(read('web/core/chats-ready.js'), ctx);
  ctx.WizCore.chatsParts.ready({ actNeeds: () => false, actUnread: s => ctx.L.isNew(s), CH: {}, elOf: () => null, H: { root: () => ({ querySelectorAll: () => [] }) }, LIST_PLACE_KEY: 'k', LIST_PLACE_TTL: 1, LIVE: ctx.L, W: {} });
  ctx.see(chat(), READ_AT + 5e3); // he read the first answer, then archived the chat
  return ctx;
}
const chat = (extra = {}) => ({ id: 'seeds', runtime: 'direct', title: 'Garden plan', status: 'completed', messageCount: 2, preview: 'Ordered.', previewRole: 'assistant', previewAt: iso(READ_AT), lastAssistantAt: iso(READ_AT), lastUserAt: iso(SENT_AT), updatedAt: iso(SENT_AT), attention: { state: 'done', ask: 'Ordered.' }, ...extra });
const back = (extra = {}) => chat({ messageCount: 3, preview: 'The seeds arrived.', previewAt: iso(REPLY_AT), lastAssistantAt: iso(REPLY_AT), quietReply: true, attention: { state: 'done', ask: 'The seeds arrived.' }, ...extra });

test('the follow-up reply is unread in Inbox until it is seen, though the box marked its run quiet', () => {
  const c = shell(), s = back();
  assert.equal(c.L.isNew(s), true, 'back in Inbox: unread');
  c.see(s, NOW);
  assert.equal(c.L.isNew(s), false, 'opened or marked read: read');
  c.unsee(s);
  assert.equal(c.L.isNew(s), true, 'Mark unread works on it too');
});

test('a silent follow-up never makes a chat unread, nor an unread one read', () => {
  const silent = { lastAssistantAt: iso(NOW - M), quietReply: true };
  const c = shell();
  assert.equal(c.L.isNew(chat({ ...silent, archived: true })), false, 'archived stays read');
  assert.equal(c.L.isNew(chat(silent)), false, 'a read chat in Inbox stays read');
  assert.equal(c.L.isNew(back(silent)), true, 'the earlier reply is still unread');
});

test('the mark still quiets a chat Inbox does not show', () => {
  const thanks = [{ id: 'sent_1', at: SENT_AT, thread: 'seeds', text: 'thanks', route: 'thread', rules: ['statement'], state: 'done' }];
  assert.equal(shell({ sent: thanks }).L.isNew(back()), false, 'his last words were a thanks: it is in Sent');
  assert.equal(shell({ sent: [] }).L.isNew(back()), false, 'no send of his in it: it is in Sent');
  const triage = (listed, feed) => ({ active: () => true, listedIds: () => listed, feedIds: () => feed });
  assert.equal(shell({ triage: triage([], ['seeds']) }).L.isNew(back()), false, 'Attention triage put it in the quiet feed');
  assert.equal(shell({ sent: [], triage: triage(['seeds'], []) }).L.isNew(back()), true, 'Attention triage ranked it in Inbox');
});

test('main versus routed: host-profile, container and restricted chats show the reply unread as before, and so does Smart inbox off', () => {
  for (const agent of ['host-profile', 'container', 'restricted']) assert.equal(shell().L.isNew(back({ agent })), true, agent);
  assert.equal(shell({ tweaks: '' }).L.isNew(back()), true, 'Smart inbox off');
});
