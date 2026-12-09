// AI chats (wizard-ux issue 2146, switch wizard/ai-chats, off by default): the real Chats part (core/chats-sent.js) with
// the real list model on a stand-in Chats. On: the main agent's list header is ONE row (Inbox · Sent · Tags with their
// counts, Catch me up on Inbox, the search icon and the filter button; Sent has no search or filter, as today), and it is
// only ever drawn for the main agent's own list (never a host-profile, container or restricted agent's). Off: nothing.
// Harness from tests/chats-top-tabs.test.mjs. Browser proof (phone, Classic desktop, AI apps; the window title, one row,
// search, the filter menu with Archived, the list right under the row, the + button): tests/qa-ai-chats.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ID = 'wizard/ai-chats';
function part({ tweaks = '', ready = 4, side = false } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {}, 'main::side': {} }, chatVars = { chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null }, 'main::side': { id: 'main::side', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, gone: false, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: () => null, sessionsFor: () => [], cardAt: () => '' };
  // (the Classic desktop: on the phone and in AI apps the AI chats pill bar holds the tabs, wizard-ux issue 2235)
  const ctx = { document: { documentElement: { dataset: { tweaks, shell: 'desktop' } } }, window: { WizCore: { activityReady: () => ready }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  vm.runInContext(readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8'), ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => side, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: () => 0,
    chanAgentsList: () => [], owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: w => agentOf[w.id] || '' });
  const click = (w, k) => p.sentClick({ target: { closest: sel => sel === '[data-chtab]' ? { dataset: { chtab: k } } : null } }, w.id, w);
  return { p, W, CH, chatVars, click };
}
// The row's controls in order: [what, label].
// (a control that does not apply waits `hidden`, so the row keeps one shape for the morph)
const controls = html => [...html.matchAll(/<button type="button"[^>]*?(data-chtab="(\w+)"|data-chtgcatchup|data-chtbsearch|data-chfbtn)[^>]*>/g)].filter(m => !/ hidden>$/.test(m[0])).map(m => m[2] ? 'tab:' + m[2] : m[1]);
const shape = html => [...html.matchAll(/<button type="button"[^>]*?(data-chtab="(\w+)"|data-chtgcatchup|data-chtbsearch|data-chfbtn)/g)].map(m => m[2] ? 'tab:' + m[2] : m[1]);

test('the switch: only the exact id; listed in the catalog, off by default, in no bundle, linked to its issue', () => {
  assert.equal(part().p.topTabs.ai(), false);
  assert.equal(part({ tweaks: ID + 'x wizard/top-tabs' }).p.topTabs.ai(), false, 'only the exact id');
  assert.equal(part({ tweaks: 'wizard/matched-chats ' + ID }).p.topTabs.ai(), true);
  assert.equal(part({ tweaks: ID }).p.topTabs.aiTitle, 'AI Chats');
  const cat = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(cat.tweaks.includes(ID) && !cat.defaults.includes(ID), 'offered, off by default');
  assert.ok(Object.values(cat.bundles || {}).every(m => !m.includes(ID)), 'not a member of any bundle');
  const man = JSON.parse(readFileSync(new URL('../web/tweaks/wizard/ai-chats/manifest.json', import.meta.url), 'utf8'));
  assert.equal(man.id, ID); assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2146']);
});

test('one row on Inbox: the three tabs with counts, Catch me up, search, filter; no title, no switcher, no search field', () => {
  const f = part({ tweaks: ID, ready: 4 });
  const html = f.p.topTabs.aiRow(f.W.main, { n: 9, catchup: true });
  assert.deepEqual(controls(html), ['tab:inbox', 'tab:sent', 'data-chtgcatchup', 'data-chtbsearch', 'data-chfbtn'], 'no Tags tab: this fixture has no tag besides General (wizard-os issue 1145, on for everyone)');
  assert.match(html, /^<div class="ch-top ch-aic" data-morph-key="tbar">/, 'one row element in the title bar\'s place');
  assert.match(html, /data-chtab="inbox" aria-selected="true" aria-label="Inbox, 9"><span>Inbox<\/span><i aria-hidden="true">9<\/i>/, 'Inbox open, with its count');
  assert.doesNotMatch(html, /data-chswitch|ch-tbar-t|<h2|data-chsearch/, 'no title, no Inbox ▾, no search field');
  assert.match(html, /data-chtbsearch aria-label="Search chats" aria-pressed="false"/);
  const on = f.p.topTabs.aiRow(f.W.main, { n: 9, searching: true, filtered: true, sheet: true, catchup: false });
  assert.deepEqual(controls(on), ['tab:inbox', 'tab:sent', 'data-chtbsearch', 'data-chfbtn'], 'Catch me up waits while searching');
  assert.match(on, /ch-aic-b on" data-morph-key="aic-find" data-chtbsearch aria-label="Search chats" aria-pressed="true"/);
  assert.match(on, /ch-fbtn on" data-morph-key="aic-filt" data-chfbtn aria-label="Filter and sort" aria-expanded="true"/);
});

test('Sent and Tags keep the same row (Sent without search or filter, as today); the tabs switch views', () => {
  const f = part({ tweaks: ID });
  f.click(f.W.main, 'sent');
  const sent = f.p.topTabs.aiRow(f.W.main, { n: 2 });
  assert.deepEqual(controls(sent), ['tab:inbox', 'tab:sent']);
  assert.match(sent, /data-chtab="sent" aria-selected="true"/);
  // No tag besides General exists in this fixture, so the Tags tab is hidden everywhere but the Tags view itself
  // (wizard-os issue 1145, on for everyone); clicking tags still opens it and keeps its tab visible while open.
  f.click(f.W.main, 'tags');
  const tags = f.p.topTabs.aiRow(f.W.main, { n: 2 });
  assert.match(tags, /data-chtab="tags" aria-selected="true"/);
  assert.deepEqual(controls(tags), ['tab:inbox', 'tab:sent', 'tab:tags', 'data-chtbsearch', 'data-chfbtn']);
  const all = ['tab:inbox', 'tab:sent', 'tab:tags', 'data-chtgcatchup', 'data-chtbsearch', 'data-chfbtn'];
  assert.deepEqual(shape(tags), all, 'one shape on every tab (the morph keeps the order)');
});

test('main versus routed agents (host-profile, container, restricted): only the main agent\'s list gets the row', () => {
  const f = part({ tweaks: ID });
  assert.notEqual(f.p.topTabs.aiRow(f.W.main, { n: 1 }), '');
  assert.equal(f.p.topTabs.aiMain(f.W.main), true, 'the main list wears it (the list paint reads aiMain for every AI chats change)');
  assert.equal(part().p.topTabs.aiMain(part().W.main), false, 'switch off: not even the main list');
  for (const id of ['host-ops', 'box', 'locked']) {
    assert.equal(f.p.topTabs.aiRow(f.W[id], { n: 1 }), '', id + ': keeps today\'s list');
    assert.equal(f.p.titleBarTab(f.W[id]), '', id + ': no title bar, so the list paint never asks for the row');
    assert.equal(f.p.topTabs.aiMain(f.W[id]), false, id + ': aiMain is false, so its list keeps its Archive fold, title and filter sheet');
  }
});
