// Sort and Archived in the filter menu (wizard-ux issue 2124, switch wizard/filter-menu, off by default, in no bundle):
// Catch me up is the Chats header's only button; the sort and Archived chats are in the filter button's menu. Runs the
// real chats-inboxrows.js part (Inbox's own row under Working, with and without the switch), the real chats-sent.js
// title bar and Archived tap (main and routed agents), and checks the list painter's gate and the switch's package.
// Browser proof (phone 412 px, Classic desktop, AI apps sidebar; switch on and off): tests/qa-chats-filter-menu.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/filter-menu', H = 3600e3, NOW = Date.now();
const M = modelContext({}).WizChatsListModel;
const iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, ...extra });
const groups = rows => ({ working: rows.filter(s => s.status === 'running'), ready: rows.filter(s => s.status !== 'running' && !s.archived && !s.deferred), deferred: rows.filter(s => s.deferred && !s.archived), archive: rows.filter(s => s.archived) });
const needs = s => s.attention?.state === 'needs_you';
const ROWS = () => [row('w1', 0.1, { status: 'running' }), row('r1', 1), row('r2', 2), row('r3', 3)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// The real Inbox part; `tbar` is what the list painter sets while the title bar names Inbox.
function inbox({ tweaks = '', tbar = 'inbox', rows = ROWS() } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const c = { tbar };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: s => s.status === 'running' ? 'working' : '', actNeeds: needs, actUnread: () => false,
    AGS: () => ({ sigil: a => `<span>${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: () => 'ago', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: {}, rowCur: '' }, ch: () => c, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: s => s.status === 'running', LIVE: { cardAt: s => iso(s.at), workGroups: groups, agentInbox: { needs: () => [] } }, noteAt: n => n.at, noteRow: () => '', renderChatList: () => {}, rowAgent: () => 'hermes',
    spacesOf: () => [], threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => '',
  });
  return api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] });
}

test('switch off: under Working, Inbox\'s own row still carries the Newest first sort (today)', () => {
  const html = inbox({ tweaks: 'wizard/tg-list-header wizard/top-tabs' });
  assert.match(html, /data-sec="working"/);
  assert.match(html, /<select data-chactorder aria-label="Sort Inbox"><option value="newest" selected>Newest first<\/option>/);
});

test('switch on: Inbox\'s own row draws no sort (it lives in the filter menu); the row and its rows stay', () => {
  const html = inbox({ tweaks: `wizard/tg-list-header wizard/top-tabs ${ID}` });
  assert.ok(!/data-chactorder/.test(html), 'no sort select on the list');
  assert.match(html, /data-sec="working"/);
  assert.match(html, /data-sectoggle="ready"[^>]*><span>Inbox<\/span>/, 'Inbox\'s row is still there under Working');
  for (const id of ['w1', 'r1', 'r2', 'r3']) assert.match(html, new RegExp(`data-ch(?:open|runopen)="${id}"`), id);
});

test('switch on but no title bar (a list without the Inbox title, e.g. the old section layout): the sort stays where it is', () => {
  const html = inbox({ tweaks: ID, tbar: '' });
  assert.match(html, /data-chactorder/, 'without the title bar the filter menu has no Sort, so the row keeps it');
});

// The real title bar and Archived tap (core/chats-sent.js), main and routed agents.
function sent({ tweaks = '' } = {}) {
  const CH = { main: {}, 'host-ops': {}, box: {}, locked: {} }, chatVars = { chanView: 'activity' }, opened = [];
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state, more: async () => state, correct: async () => ({ changed: false }) }, onChange() {} };
  const ctx = { document: { documentElement: { dataset: { tweaks } } }, window: { WizCore: {}, addEventListener() {} }, localStorage: { setItem() {} }, CustomEvent: class {}, console };
  vm.createContext(ctx);
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  const p = ctx.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), elOf: () => ({}), esc, H: { win: id => W[id] },
    LIVE, openChannel: (w, id) => { opened.push([w.id, id]); return true; }, openChat() {}, owner: id => id, renderChatList() {}, rerenderList() {}, setFocus() {}, toast() {}, W, winAgent: w => agentOf[w.id] || '' });
  return { p, W, CH, opened };
}
const target = sel => ({ target: { closest: s => (s === sel ? {} : null) } });

test('the menu\'s Archived chats entry is the old button\'s tap: the Archived view, closing the menu, for the main list only', () => {
  const f = sent({ tweaks: `wizard/tg-list-header ${ID}` });
  f.CH.main.sheet = 'status'; f.CH.main.q = 'x';
  assert.equal(f.p.sentClick(target('[data-chtgarch]'), 'main', f.W.main), true);
  assert.deepEqual(f.opened, [['main', '__archived__']]);
  assert.equal(f.CH.main.sheet, false, 'the menu closes');
  // Routed agents (host-profile, container, restricted) have no title bar, so neither the header nor the menu entry.
  for (const id of ['host-ops', 'box', 'locked']) assert.equal(f.p.titleBarTab(f.W[id]), '', id);
});

// static-rule: the list painter's gate (no Archived button in the bar, the menu's entry) reads the switch.
test('the list painter: no Archived button while the switch is on, an Archived chats entry in the filter menu', () => {
  const src = read('web/core/chats-listpaint.js');
  assert.match(src, /fmOn = \(document\.documentElement\.dataset\.tweaks \|\| ''\)\.split\(' '\)\.includes\('wizard\/filter-menu'\)/);
  assert.match(src, /archive: tgh && tgArch && !fmOn[,}]/);
  assert.match(src, /filterSheet\(w, c, \(tbTab === 'inbox' \? tbSort\(\) : ''\) \+ fmArchive\(\)\)/);
  assert.match(src, /fmArchive = \(\) => fmArch \? '<h5>Archived<\/h5>[^']*data-chtgarch[^']*Archived chats/);
});

// static-rule: the switch is listed in the catalog (off by default, in no bundle), linked to its issue, and its CSS acts only while it is on.
test('the switch is an off-by-default tweak, in no bundle, linked to its issue', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.equal(cat.tweaks.filter(id => id === ID).length, 1);
  assert.equal(cat.defaults.filter(id => id === ID).length, 0);
  assert.ok(!Object.values(cat.bundles || {}).some(list => list.includes(ID)), 'own switch, not part of any bundle (#2117)');
  const man = JSON.parse(read('web/tweaks/wizard/filter-menu/manifest.json'));
  assert.deepEqual([man.id, man.area, man.issues], [ID, 'chats', ['humanitylabs-org/wizard-ux#2124']]);
  const unscoped = read('web/tweaks/wizard/filter-menu/tweak.css').split('\n').filter(l => l.includes('{') && !l.trim().startsWith('/*') && !l.startsWith(`html[data-tweaks~="${ID}"]`));
  assert.deepEqual(unscoped, []);
});
