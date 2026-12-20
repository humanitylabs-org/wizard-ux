// wizard-ux#3165: the onboarding "Meet" chat stays findable in Inbox. Mac setup makes it with no Hermes message (the
// welcome and steps are scripted lines on the device), so its list row looks unanswered. While setup is unfinished the
// shell pins it (listsChat); once setup is done it must still wait in Inbox like any chat the Wizard answered, until the
// owner archives it. Runs the real core/chat-onboarding.js (boot with the box's chatOnboarding, a fetch stub) and the real
// list model (core/chats-list-model.js activityGroups) with the fact core/chats-inboxrows.js passes (replied).
// The Agent Service half (the chat listed at all on a box without state.db): wizard-agent-service
// tests/onboarding-chat-no-state-db.test.ts. Browser proof on a test Wizard: the PR body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const MEET = 'wizard_1797734997943_aaaa3165bbbb', OTHER = 'wizard_1797734000000_cccccccccccc';
const doc = { addEventListener() {}, documentElement: { dataset: { tweaks: '' } }, visibilityState: 'hidden' };

async function onboarding(state) {
  const w = {}, ctx = vm.createContext({ window: w, document: doc, addEventListener() {}, setTimeout: () => 0, clearTimeout() {}, console, Event: class {}, dispatchEvent() {},
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ chatOnboarding: state }) }) });
  vm.runInContext(read('core/chat-onboarding.js'), ctx);
  await w.WosChatOnboarding.boot({});
  return w.WosChatOnboarding;
}
function model() {
  const ctx = vm.createContext({ Date, console, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(read('core/chats-list-model.js'), ctx);
  return ctx.WizChatsListModel;
}
const t36 = n => n.toString(36), T = 1797735000000;
const base = { chat: MEET, startedAt: '2026-12-20T02:49:58Z', host: 'mac' };
const midway = { ...base, at: 'phone', paused: false, steps: {}, log: [`bot:welcome:${t36(T)}`, `me:welcome.start:${t36(T + 1)}`, `bot:importer:${t36(T + 2)}`, `me:importer.later:${t36(T + 3)}`, `bot:later-importer:${t36(T + 3)}`, `bot:phone:${t36(T + 4)}`] };
const done = { ...base, at: 'done', paused: false, tips: 'no', doneAt: '2026-12-20T03:10:00Z', steps: { importer: 'skipped', phone: 'skipped', messenger: 'skipped' },
  log: [`bot:welcome:${t36(T)}`, `me:welcome.start:${t36(T + 1)}`, `bot:finish:${t36(T + 9)}`, `me:finish.notips:${t36(T + 10)}`] };
// Rows as the Service lists them: the Meet chat with no message (wizard_pending_first_send), a chat he never got an answer in.
const at = new Date(T).toISOString();
const meet = (extra = {}) => ({ id: MEET, title: 'Meet Wizard', status: 'completed', updatedAt: at, activityAt: at, messageCount: 0, archived: false, ...extra });
const unanswered = { id: OTHER, title: 'Draft', status: 'completed', updatedAt: at, activityAt: at, messageCount: 1, previewRole: 'user', archived: false };

function inboxIds(M, O, rows) {
  // core/chats-inboxrows.js ibFacts: { quiet, replied, pin, ... } (pin: core/chats-inboxrows.js ibAutoRank, listsChat -> 2)
  const inbox = { quiet: () => false, replied: s => !!O.spokeIn(s?.id), pin: s => (O.listsChat(s?.id) ? 2 : 0) };
  const live = rows.filter(s => !s.archived), archive = rows.filter(s => s.archived);
  const g = M.activityGroups({ working: [], ready: live, archive }, { needs: () => false, unread: () => false, at: s => Date.parse(s.activityAt) }, { inbox, place: null });
  return { ready: Array.from(g.ready, s => s.id), archive: Array.from(g.archive, s => s.id) };   // (arrays of this realm)
}

test('the Meet chat stays in Inbox through setup, after Do this later, and after setup is done', async () => {
  const M = model();
  const mid = await onboarding(midway);
  assert.equal(mid.listsChat(MEET), true, 'unfinished: pinned');
  assert.deepEqual(inboxIds(M, mid, [meet(), unanswered]).ready, [MEET], 'Do this later on a step: still in Inbox, pinned');
  const fin = await onboarding(done);
  assert.equal(fin.listsChat(MEET), false, 'done: no longer pinned');
  assert.equal(fin.spokeIn(MEET), true, 'the Wizard spoke in it');
  assert.deepEqual(inboxIds(M, fin, [meet(), unanswered]).ready, [MEET], 'done: still in Inbox like an answered chat');
  // like any chat: Archive takes it out of Inbox
  assert.deepEqual(inboxIds(M, fin, [meet({ archived: true })]), { ready: [], archive: [MEET] }, 'archived: in Archive, not Inbox');
});

test('only the onboarding chat, and only once the Wizard said a line in it, counts as answered', async () => {
  const fin = await onboarding(done);
  assert.equal(fin.spokeIn(OTHER), false);
  assert.equal(fin.spokeIn(undefined), false);
  const silent = await onboarding({ ...base, at: 'welcome', log: [] });
  assert.equal(silent.spokeIn(MEET), false, 'no line yet');
  const none = await onboarding(null);
  assert.equal(none.spokeIn(MEET), false, 'a box with no onboarding');
  // without the fact the list model keeps its old rule: an unanswered chat is not in Inbox
  const M = model();
  const g = M.activityGroups({ working: [], ready: [meet()], archive: [] }, { needs: () => false, unread: () => false, at: s => Date.parse(s.activityAt) }, { inbox: { quiet: () => false, pin: () => 0 }, place: null });
  assert.equal(g.ready.length, 0);
});
