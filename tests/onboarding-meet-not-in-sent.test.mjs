// The chat onboarding's Meet chat stays in Inbox all through setup (humanitylabs-org/wizard-ux#2823, added by
// humanitylabs-org/wizard-ux#2803): a real question asked there while setup is paused or waits at a step never lists it
// in Sent or Sent › Working, nor counts it in Sent's running count, in any Smart inbox mode or layout. Once the
// onboarding is done it is an ordinary chat again. Browser proof: tests/qa-onboarding-meet-stays.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');
const model = readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8');
const sid = c => 'sent_' + c.repeat(24);
// Two sends still running: the real question in the Meet chat and one in an ordinary chat.
const ROWS = [{ id: sid('a'), at: 3, text: 'what can you do with my email?', route: 'thread', state: 'running', thread: 't-meet', tags: [], rules: [] },
  { id: sid('b'), at: 2, text: 'book the train', route: 'thread', state: 'running', thread: 't-run', tags: [], rules: [] },
  { id: sid('c'), at: 1, text: 'plan the garden', route: 'thread', state: 'done', thread: 't-done', tags: [], rules: [] }];

function part({ shell = 'desktop', layout = 'desks', tweaks = '', meet = 't-meet', ownerOf = () => '', rows = ROWS } = {}) {
  const CH = { main: {} }, W = { main: { id: 'main', thread: null } };
  const state = { ok: true, gone: false, rows, next: null };
  const sessions = { 't-meet': { id: 't-meet', title: 'Meet Wizard', status: 'running' }, 't-run': { id: 't-run', title: 'Booking the train', status: 'running' }, 't-done': { id: 't-done', title: 'Garden plan', status: 'completed' } };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: id => sessions[id] || null, sessionsFor: () => Object.values(sessions), cardAt: () => '', ownerOf };
  const ctx = { document: { documentElement: { dataset: { tweaks, shell, ...(layout ? { layout } : {}) } } }, window: { WizCore: { activityReady: () => 4, chatsSwitcher: { on: () => true }, inboxIds: () => new Set(meet ? [meet] : []), chatStay: s => !!meet && s?.id === meet }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  // core/chat-onboarding.js: the onboarding's chat while it is unfinished ('' when it is done or there is none)
  ctx.window.WosChatOnboarding = { listsChat: id => !!meet && id === meet };   // (and Inbox holds it: core/chats-ready.js inboxIds, chatStay)
  vm.runInContext(model, ctx);
  const M = ctx.window.WizChatsListModel || ctx.WizChatsListModel; ctx.window.WizChatsListModel = { ...M, isListWorking: s => s?.status === 'running' || !!M.isListWorking?.(s) };
  vm.runInContext(src, ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars: { chanView: 'activity', secOpen: {} }, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: () => 0, chanOpen: () => null,
    chanAgentsList: () => [], owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: () => '', openChannel: () => true, setFocus() {},
    ibThreadRow: s => `<div data-chopen="${s.id}"></div>`, ibRow: o => `<div ${o.open}></div>`, ibMark: () => '', ibTagFace: () => ({ av: '', from: '' }) });
  return { p, W };
}
const listed = html => [...html.matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]);
const sections = html => [...html.matchAll(/<section[^>]*data-sec="(\w+)"[\s\S]*?<\/section>/g)].map(m => [m[1], listed(m[0])]);

test('Smart inbox off, desktop list without the Inbox · Sent bar: Sent never lists the Meet chat during onboarding', () => {
  const f = part();
  assert.deepEqual(sections(f.p.sentBody(f.W.main)), [['sentWorking', ['t-run']], ['sentProcessed', ['t-done']]]);
  assert.equal(f.p.topTabs.running(), 1, 'nor counted as running');
});

test('Smart inbox on, or the phone\'s Inbox · Sent bar: Sent and its running count leave the Meet chat out too', () => {
  for (const o of [{ shell: 'phone', layout: '' }, { tweaks: 'wizard/smart-inbox' }, { shell: 'phone', layout: '', tweaks: 'wizard/smart-inbox' }]) {
    const f = part(o);
    assert.equal(f.p.topTabs.running(), 1, JSON.stringify(o));
    assert.ok(!listed(f.p.sentBody(f.W.main)).includes('t-meet'), JSON.stringify(o));
  }
});

test('onboarding done: the Meet chat is an ordinary chat again (Sent › Working, counted)', () => {
  const f = part({ meet: '' });
  assert.deepEqual(sections(f.p.sentBody(f.W.main)), [['sentWorking', ['t-meet', 't-run']], ['sentProcessed', ['t-done']]]);
  assert.equal(part({ shell: 'phone', layout: '', meet: '' }).p.topTabs.running(), 2);
});

test('a routed agent\'s chat with the same id is not the onboarding\'s: it stays in Sent', () => {
  const f = part({ ownerOf: s => s?.id === 't-meet' ? 'helper' : '' });
  assert.ok(listed(f.p.sentBody(f.W.main)).includes('t-meet'));
});

test('a routed agent\'s send into a thread with the Meet chat\'s id stays in Sent, also when its session is not loaded', () => {
  const routed = { id: sid('d'), at: 4, text: 'ask the helper', route: 'thread', state: 'running', thread: 't-meet', agent: 'helper', tags: [], rules: [] };
  const f = part({ rows: [routed, ...ROWS] }), html = f.p.sentBody(f.W.main);
  assert.match(html, new RegExp(`data-chsent="${routed.id}"`), 'the helper\'s send has its Sent row');
  assert.ok(!listed(html).includes('t-meet'), 'main\'s Meet chat is still held');
});
