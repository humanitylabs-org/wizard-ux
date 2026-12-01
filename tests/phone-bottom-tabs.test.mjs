// wizard-ux issues 2220 and 2247 (switch wizard/phone-bottom-tabs, off by default; the phone only): the main agent's
// list draws its whole top menu, unchanged, at its bottom right above the bar (core/chats-listpaint.js botMenu); the
// menu's markup is the same with the switch on or off (core/chats-sent.js topTabs.aiRow keeps its tabs); the tweak's
// CSS lays the moved menu, its + and the rows out like Human chats' (issue 2270) and the orb loses its ring.
// Main versus routed agents (host-profile, container, restricted): only the main agent's list has the menu. Off, or the
// desktop shell: nothing. The real Chats part runs in node:vm; the painted list, its place and its look (against
// Human chats' own row, measured in the same run) are checked in a real browser by tests/qa-phone-bottom-tabs.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chats-sent.js', import.meta.url), 'utf8');

function part({ tweaks = 'wizard/phone-bottom-tabs', shell = 'phone' } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, gone: false, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {}, session: () => null, sessionsFor: () => [], cardAt: () => '' };
  const ctx = { document: { documentElement: { dataset: { tweaks, shell } } }, window: { WizCore: { activityReady: () => 4 }, addEventListener() {} }, localStorage: { setItem() {} }, console };
  ctx.window.window = ctx.window; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
  ctx.window.WizChatsListModel = ctx.window.WizChatsListModel || ctx.WizChatsListModel;
  vm.runInContext(src, ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => false, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: () => 0,
    chanAgentsList: () => [], owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent: w => agentOf[w.id] || '' });
  return { p, W };
}
const tabs = html => [...html.matchAll(/data-chtab="(\w+)"/g)].map(m => m[1]);
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('on: the AI chats menu is the very same markup as with the switch off: Inbox · Sent · Tags, Catch me up, search, filter', () => {
  for (const also of ['wizard/ai-chats', 'wizard/phone-chat-bar', 'wizard/twin-chats wizard/phone-chat-bar']) {
    const on = part({ tweaks: 'wizard/phone-bottom-tabs ' + also }), off = part({ tweaks: also });
    assert.equal(on.p.topTabs.bottomOn(), true, also);
    for (const o of [{ n: 4, catchup: true }, { n: 4, searching: true, filtered: true, sheet: true }, { n: 0 }]) {
      const html = on.p.topTabs.aiRow(on.W.main, o);
      assert.equal(html, off.p.topTabs.aiRow(off.W.main, o), also + ' ' + JSON.stringify(o));
      assert.deepEqual(tabs(html), ['inbox', 'sent', 'tags'], 'the tabs stay in the menu');
      assert.doesNotMatch(html, /ch-aic-notabs|ch-btab/, 'no restyled or stripped menu');
    }
  }
});

test('no second tab row exists; the tweak restyles only the moved menu, its + and its rows (issue 2270)', () => {
  const f = part();
  assert.equal(typeof f.p.topTabs.bottom, 'undefined');
  assert.doesNotMatch(read('web/core/chats-listpaint.js'), /ch-btabs|topTabs\.bottom\(/);
  const css = read('web/tweaks/wizard/phone-bottom-tabs/tweak.css').replace(/\/\*[^]*?\*\//g, '');
  assert.doesNotMatch(css, /ch-btab/, 'no second tab row');
  // Every rule is the phone's, under the switch, and (but the orb's ring) inside the list whose menu moved to its foot,
  // so with the switch off, on the desktop shell, or in a routed agent's list (no menu at its foot) nothing changes.
  const rules = css.replace(/@container[^{]*\{/g, '').split('}').map(r => r.split('{')[0].trim()).filter(Boolean);
  assert.ok(rules.length > 10);
  for (const sel of rules.flatMap(r => r.split(/,(?![^(]*\))/).map(x => x.trim()))) {
    assert.match(sel, /^html\[data-tweaks~="wizard\/phone-bottom-tabs"\](\[data-tweaks~="wizard\/[a-z-]+"\]|:not\(\[data-tweaks~="wizard\/[a-z-]+"\]\))*:not\(\[data-shell="desktop"\]\) /, sel);
    if (!/\.orb-ring/.test(sel)) assert.match(sel, / \.ch-list\.ch-menu-bottom( |$)/, sel);
  }
});

test('main versus routed agents: host-profile, container and restricted lists have no menu to move', () => {
  const f = part({ tweaks: 'wizard/phone-bottom-tabs wizard/ai-chats' });
  for (const id of ['host-ops', 'box', 'locked']) {
    assert.equal(f.p.topTabs.aiRow(f.W[id], { n: 1 }), '', id + ': no AI chats row');
    assert.equal(f.p.titleBarTab(f.W[id]), '', id + ': no title bar either, so the list paints nothing at its foot');
  }
  // The main list has both, with the switch on and off alike: the same menu, only placed at the foot when on.
  assert.equal(f.p.titleBarTab(f.W.main), 'inbox');
  const off = part({ tweaks: 'wizard/ai-chats' });
  assert.equal(f.p.topTabs.aiRow(f.W.main, { n: 1 }), off.p.topTabs.aiRow(off.W.main, { n: 1 }));
});

test('off, or the desktop shell: nothing changes', () => {
  for (const o of [{ tweaks: '' }, { tweaks: 'wizard/ai-chats wizard/top-tabs' }, { shell: 'desktop' }, { tweaks: 'wizard/phone-bottom-tabs wizard/ai-chats', shell: 'desktop' }])
    assert.equal(part(o).p.topTabs.bottomOn(), false, JSON.stringify(o));
  const ai = part({ tweaks: 'wizard/ai-chats' });
  assert.deepEqual(tabs(ai.p.topTabs.aiRow(ai.W.main, { n: 4 })), ['inbox', 'sent', 'tags'], 'wizard/ai-chats alone keeps its tabs at the top');
});

test('issue 2270: the switch alone gives AI chats its one row of tabs (as Messenger turns its own row on); not under the pill bar or on the desktop', () => {
  const on = part({ tweaks: 'wizard/phone-bottom-tabs' });
  assert.equal(on.p.topTabs.ai(), true, 'the switch alone: AI chats row');
  assert.deepEqual(tabs(on.p.topTabs.aiRow(on.W.main, { n: 2, catchup: true })), ['inbox', 'sent', 'tags']);
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(on.p.topTabs.aiRow(on.W[id], { n: 1 }), '', id + ': routed lists keep theirs');
  assert.equal(part({ tweaks: 'wizard/phone-bottom-tabs wizard/ai-chats-pill-bar' }).p.topTabs.ai(), false, 'the pill bar keeps its own tabs');
  assert.equal(part({ tweaks: 'wizard/phone-bottom-tabs', shell: 'desktop' }).p.topTabs.ai(), false, 'desktop: unchanged');
  assert.equal(part({ tweaks: '' }).p.topTabs.ai(), false, 'off: unchanged');
});
