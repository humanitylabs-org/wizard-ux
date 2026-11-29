// Inbox once (wizard-ux issue 2121, switch wizard/inbox-once, off by default, in no bundle). With the top tabs on
// (wizard/top-tabs) the tab is where Inbox and its count show: the title bar says "Chats" with no count, and the real
// chats-inboxrows.js part draws no Inbox section row, also under Working. Off (or the top tabs off): today's title and
// section row, the same HTML. Harness from tests/inbox-rows.test.mjs and tests/chats-title-bar.test.mjs.
// Browser proof (phone and Classic desktop, two skins, the Matched Chats set too): tests/qa-chats-inbox-once.cjs.
// (Harness notes from inbox-rows:) Inbox rows (wizard-ux issue 1779, on for everyone since James's yes on 27 Nov 2026; the switch wizard/inbox-rows is
// gone): Chats › Inbox holds only what needs the owner, as Signal / Telegram rows that stay until archived, with today's
// Daily and #priority / urgent pinned on top. Runs the real list model rule, the real agent inbox reader (cut out of
// live-channels.js) against a fake box, and the real chats-inboxrows.js part drawing and tapping rows.
// Run: node --test tests/inbox-rows.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { withLiveParts } from './fixtures/live-parts.mjs'; // live.js parts moved out verbatim (issue 1665)

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const J = v => JSON.parse(JSON.stringify(v)); // vm arrays are from another realm
const H = 3600e3, NOW = Date.now(), ID = 'wizard/inbox-once', TOP = 'wizard/top-tabs';
const M = modelContext({}).WizChatsListModel;
const iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, ...extra });
const needs = s => ['needs_you', 'check'].includes(s.attention?.state) && s.status !== 'running';
const unread = s => !!s.fresh && s.status !== 'running';
const quiet = s => s.quietReply === true;
const groups = rows => ({ working: rows.filter(s => s.status === 'running'), ready: rows.filter(s => s.status !== 'running' && !s.archived && !s.deferred), deferred: rows.filter(s => s.deferred && !s.archived), archive: rows.filter(s => s.archived) });
// new1 unread reply, read1 read reply (rows stay), y1 needs you, f1 failed, q1 quiet reply, w0 his send still working
// (no answer yet), w1 working on a thread that had answers, pr1 #priority, d1 today's Daily, s1 snoozed, a1 archived.
const ROWS = () => [row('new1', 1, { fresh: true }), row('read1', 30), row('y1', 3, { attention: { state: 'needs_you', ask: 'A or B?' } }),
  row('f1', 4, { status: 'failed', lastAssistantAt: undefined, messageCount: 1 }), row('q1', 0.5, { quietReply: true, attention: { state: 'done', ask: 'ok' } }),
  row('w0', 0.1, { status: 'running', lastAssistantAt: undefined, messageCount: 1 }), row('w1', 0.2, { status: 'running' }),
  row('pr1', 60), row('d1', 5), row('s1', 2, { deferred: true }), row('a1', 6, { archived: true })];
const pin = s => s.id === 'd1' ? 1 : s.id === 'pr1' ? 2 : 0;
const facts = { needs, unread, at: s => s.at };

/* The real chats-inboxrows.js part, drawn and tapped. */
function part({ tweaks = 'wizard/desktop-chats', records = [], cur = '', c = {} } = {}) {
  const taps = [], archived = [];
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const rows = ROWS().map(s => ({ ...s, preview: s.lastAssistantAt ? 'Reply of ' + s.id : 'Asked ' + s.id, previewRole: s.lastAssistantAt ? 'assistant' : 'user' }));
  const spaces = { new1: [{ name: '✈️ Trip' }], pr1: [{ name: '🔥 Priority' }], d1: [{ name: 'Daily' }] };
  const LIVE = {
    quietReply: quiet, cardAt: s => iso(s.at), workGroups: groups,
    chanDaily: { state: () => ({ today: 'd1' }) },
    sentLog: { state: () => ({ ok: true, rows: [{ thread: 'read1', urgent: true }] }) },
    agentInbox: { needs: () => records, archive: async id => { archived.push(id); } },
  };
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: s => s.status === 'running' ? 'working' : needs(s) ? 'needs' : unread(s) ? 'new' : '', actNeeds: needs, actUnread: unread,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(n); return m ? { emoji: m[1], label: m[2], own: true } : { emoji: '💬', label: n, own: false }; },
    chanStore: () => ({ channels: [{ id: 'daily', kind: 'daily' }] }), chatVars: { readyOrder: 'newest', secOpen: {}, rowCur: cur }, ch: () => c, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: s => s.status === 'running', LIVE, noteAt: n => n.at, noteRow: n => `<div class="note" data-chnotif="${n.id}"></div>`, renderChatList: () => {}, rowAgent: s => s.agent || 'hermes',
    spacesOf: id => spaces[id] || [], threadAct: (wid, sid, a) => taps.push([wid, sid, a]), toast: () => {}, W: {}, winAgent: () => '',
  });
  ctx.__live = LIVE;
  return { api, rows, taps, archived, ctx };
}
const rowsOf = html => [...html.matchAll(/<div class="ch-row-wrap ch-ib-wrap([^"]*)"[^>]*>([\s\S]*?)<\/button><\/div>/g)].map(m => ({ pinned: / pinned/.test(m[1]), id: (/data-ch(?:open|runopen)="([^"]+)"/.exec(m[2]) || [])[1], body: m[2] }));


function sentPart(tweaks = '') {
  const CH = { main: {} }, W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } }, chatVars = { chanView: 'activity' };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' };
  const state = { ok: true, rows: [], next: null };
  const LIVE = { sentLog: { state: () => state, fresh() {}, read: async () => state }, onChange() {} };
  const c2 = { document: { documentElement: { dataset: { tweaks } } }, window: { WizCore: {}, addEventListener() {} }, localStorage: { setItem() {} }, CustomEvent: class {}, console };
  vm.createContext(c2);
  vm.runInContext(read('web/core/chats-sent.js'), c2);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return { W, p: c2.window.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id] || {}, CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), elOf: () => ({}), esc, H: { win: id => W[id] },
    LIVE, openChat() {}, renderChatList() {}, rerenderList() {}, toast() {}, W, winAgent: w => agentOf[w.id] || '' }) };
}
const draw = (c, tweaks = '') => { const f = part({ c, tweaks }); return f.api.inboxRowsBody({ id: 'w' }, f.rows, { awake: [], later: [] }); };

test('the switch: on only with the top tabs on too, only the exact id; listed in the catalog, in no bundle, linked to its issue', () => {
  assert.equal(sentPart('').p.topTabs.once(), false);
  assert.equal(sentPart(ID).p.topTabs.once(), false, 'without the top tabs it does nothing');
  assert.equal(sentPart(TOP).p.topTabs.once(), false);
  assert.equal(sentPart(`${TOP} ${ID}x`).p.topTabs.once(), false, 'only the exact id');
  assert.equal(sentPart(`${TOP} ${ID}`).p.topTabs.once(), true);
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(cat.tweaks.includes(ID) && !cat.defaults.includes(ID), 'offered, off by default');
  assert.ok(Object.values(cat.bundles || {}).every(m => !m.includes(ID)), 'not a member of any bundle (issue 2117)');
  const man = JSON.parse(read('web/tweaks/wizard/inbox-once/manifest.json'));
  assert.equal(man.id, ID); assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2121']);
});

test('title bar: once says "Chats" with no count on every tab (the switcher button stays); without it today\'s title', () => {
  const { p } = sentPart(`${TOP} ${ID}`);
  const today = p.titleBar('inbox', { n: 9, pick: true });
  assert.match(today, /<span>Inbox<\/span><small class="ch-tbar-n"[^>]*>9<\/small>/, 'today: Inbox and its count');
  assert.doesNotMatch(today, /ch-tbar-once/);
  for (const tab of ['inbox', 'sent', 'tags']) {
    const once = p.titleBar(tab, { n: 9, pick: true, once: true });
    assert.match(once, /class="ch-top ch-tbar ch-tbar-once"/, tab);
    assert.match(once, /data-chswitch aria-haspopup="dialog" aria-label="Chats. Switch view"><span>Chats<\/span><svg/, tab + ': Chats, still the switcher');
    assert.doesNotMatch(once, /ch-tbar-n|Inbox/, tab + ': no count, no Inbox');
  }
  assert.match(p.titleBar('inbox', { n: 9, once: true, tg: true, catchup: true }), /ch-tgh ch-tbar-once"[^]*<span>Chats<\/span><\/h2>[^]*Catch me up/, 'the TG style header keeps Catch me up');
});

test('Inbox body: c.tbOnce drops the Inbox section row under Working; the rows and the count stay; without it today\'s row', () => {
  const today = draw({ tbar: 'inbox' }), once = draw({ tbar: 'inbox', tbOnce: true });
  assert.match(today, /data-sec="working"/);
  assert.match(today, /<section class="ch-sec ch-act ch-ib open" data-sec="ready"><div class="ch-sec-hl"><button class="ch-sec-h" data-sectoggle="ready"[^>]*><span>Inbox<\/span><small>6<\/small>/, 'today: the section row under Working');
  assert.match(once, /^<section class="ch-sec ch-act open" data-sec="working"><button class="ch-sec-h" data-sectoggle="working"/, 'Working keeps its row');
  assert.match(once, /<section class="ch-sec ch-act ch-ib ch-tb-main open" data-sec="ready"><div class="ch-sec-b">/, 'Inbox: rows only');
  assert.doesNotMatch(once, /data-sectoggle="ready"|data-chactorder|<span>Inbox<\/span>/, 'no row, no sort select (it is in the filter sheet)');
  const ids = h => rowsOf(h).map(x => x.id);
  assert.deepEqual(ids(once), ids(today), 'the same rows in the same order');
  const ca = { tbar: 'inbox' }, cb = { tbar: 'inbox', tbOnce: true }; draw(ca); draw(cb);
  assert.equal(cb.inboxN, ca.inboxN, 'the count the tab shows is unchanged'); assert.equal(ca.inboxN, 6);
  assert.equal(draw({ tbOnce: true }), draw({}), 'no title bar (a routed agent\'s list): tbOnce alone changes nothing');
});

test('main versus routed agents (host-profile, container, restricted): only the main list has the title bar the switch changes', () => {
  const { p, W } = sentPart(`${TOP} ${ID}`);
  assert.equal(p.titleBarTab(W.main), 'inbox');
  for (const id of ['host-ops', 'box', 'locked']) { assert.equal(p.titleBarTab(W[id]), '', id + ': no title bar, so nothing to change'); assert.equal(p.topTabs(W[id], 3), '', id + ': no top row'); }
});
