// Search behind a small icon (wizard-os issue 1113, switch wizard/search-icon, off by default, in no bundle). The Chats
// title bar keeps only a small magnifier; tapping it opens the search field in the header itself (core/chats-sent.js
// titleBar `field`), never as the full-width row under it (core/chats-listpaint.js siTb); an empty field left is put
// back (core/chats-bind.js focusout); the list is never marked for pull to search (also with wizard/search-pull on).
// Runs the real chats-sent.js titleBar on stand-ins. The list paint, the focusout and the pull run in the browser proof
// (phone touch and the Classic desktop window, two skins, TG header and plain title bar, with and without
// wizard/search-pull, switch-off list HTML byte-identical to main): tests/qa-chats-search-icon.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function sentPart() {
  const ctx = { document: { documentElement: { dataset: { tweaks: '' } } }, window: { WizCore: {}, addEventListener() {} }, localStorage: { setItem() {} }, CustomEvent: class {}, console };
  vm.createContext(ctx);
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }, state = { ok: true, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state, more: async () => state, correct: async () => ({ changed: false }) }, onChange() {} };
  return ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: () => ({}), CH: { main: {}, 'host-ops': {}, box: {}, locked: {} }, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars: { chanView: 'activity' }, clip: (s, n) => String(s).slice(0, n), elOf: () => ({}), esc, H: { win: id => W[id] },
    LIVE, openChat() {}, renderChatList() {}, rerenderList() {}, toast() {}, W, winAgent: w => agentOf[w.id] || '' });
}

const FIELD = '<label class="ch-search ch-tbar-field"><input data-chsearch></label>';

// Agent parity: the switch acts only on a list that draws the title bar (siTb needs tbTab), which is the main agent's
// tabbed list. A routed agent's Chats list (host-profile, container, restricted) draws no title bar, so it keeps
// today's search field and today's pull to refresh.
test('agent parity: only the main agent\'s list has the title bar the switch acts on; routed kinds keep today\'s list', () => {
  const p = sentPart();
  assert.equal(p.titleBarTab({ id: 'main', thread: null }), 'inbox');
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(p.titleBarTab({ id, thread: null }), '', id + ': no title bar');
});

test('switch off (no field): the title bar HTML is today\'s, byte for byte', () => {
  const p = sentPart();
  for (const o of [{ n: 9, tg: true, catchup: true, archive: true }, { n: 9, tg: true, find: true }, { n: 9 }, { n: 9, searching: true, filtered: true }])
    assert.equal(p.titleBar('inbox', { ...o, field: '' }), p.titleBar('inbox', o), JSON.stringify(o));
});

test('TG style header: the magnifier alone, then the field in the header in its place, filter beside it', () => {
  const p = sentPart();
  const shut = p.titleBar('inbox', { n: 9, tg: true, catchup: true, find: true });
  assert.match(shut, /Catch me up[^]*class="ch-tbar-b ch-tgh-find-b" data-chtbsearch/, 'collapsed: a small magnifier in the header');
  assert.doesNotMatch(shut, /data-chsearch|data-chfbtn/, 'collapsed: no field, no filter');
  const open = p.titleBar('inbox', { n: 9, tg: true, catchup: true, archive: true, find: true, searching: true, field: FIELD });
  assert.ok(open.startsWith('<div class="ch-top ch-tbar ch-tgh" data-morph-key="tbar"><h2 class="ch-tbar-t">'), 'one header row');
  assert.ok(open.includes(FIELD + '<button type="button" class="ch-tbar-b ch-fbtn" data-chfbtn'), 'the field, then the filter button');
  assert.ok(open.endsWith('</div>') && (open.match(/<div/g) || []).length === 1, 'all inside the header');
  assert.doesNotMatch(open, /data-chtbsearch|data-chtgcatchup|data-chtgarch/, 'the field takes the place of the header buttons');
  assert.match(p.titleBar('inbox', { tg: true, field: FIELD, filtered: true, sheet: true }), /ch-fbtn on" data-chfbtn aria-label="Filter and sort" aria-expanded="true"/);
});

test('plain title bar: the field opens in the bar in place of the magnifier', () => {
  const p = sentPart();
  const open = p.titleBar('inbox', { n: 3, searching: true, field: FIELD });
  assert.ok(open.includes('</h2>' + FIELD + '<button type="button" class="ch-tbar-b ch-fbtn"'));
  assert.doesNotMatch(open, /data-chtbsearch/);
});
