// Inbox counts unread chats (humanitylabs-org/wizard-ux#2895, switch wizard/unread-inbox-count, off by default).
// Runs the real core/chats-ready.js (activityReady: the AI Chats badge, desk marks, Home) and the real
// core/chats-inboxrows.js (the Inbox count and its rows) over a synthetic list: on, both say the distinct unread chats
// the Inbox shows (never a read, pinned, Needs you-only, snoozed or archived one), and a title is bold only while the
// chat is unread (ch-ib-u, read by the switch's CSS); off, both are exactly today's. Browser proof:
// tests/qa-inbox-unread-count.cjs (phone + desktop: open, Mark unread, a new reply, snooze, restore, archive, pin).
// Run: node --test tests/unread-inbox-count.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SW = 'wizard/unread-inbox-count';
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
const needs = s => !!s.needs && !s.archived;
const unread = s => !!s.fresh && !s.archived && !s.deferred;
// u1 u2 unread, u3 unread + Needs you, r1 read, r2 read + Needs you, p1 read pinned, s1 snoozed (had a reply), a1 archived unread.
const ROWS = () => [row('u1', 1, { fresh: true }), row('u2', 2, { fresh: true }), row('u3', 3, { fresh: true, needs: true }), row('r1', 4), row('r2', 5, { needs: true }),
  row('p1', 6), row('s1', 7, { fresh: true, deferred: true }), row('a1', 8, { fresh: true, archived: true })];
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived && !s.deferred), deferred: rows.filter(s => s.deferred && !s.archived), archive: rows.filter(s => s.archived) });
const PINS = ['p1'];

function shell(tweaks, rows = ROWS(), { agent = '', mainRows = null, triage = null } = {}) {
  const ctx = { console, Date, Map, Set, Promise, String, Number, Array, Object, JSON, setTimeout, structuredClone, document: { documentElement: { dataset: { tweaks, shell: 'phone' } }, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {}; ctx.WizCore = { chatsParts: {} };
  modelContext(ctx);
  ctx.WosChatPins = { ids: () => PINS.slice(), has: id => PINS.includes(id) };
  if (triage) ctx.WizCore.attentionTriage = triage;
  vm.runInContext(read('web/core/chats-ready.js'), ctx);
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const main = mainRows || rows;
  const LIVE = { ok: true, sessionsFor: a => a ? rows.filter(t => t.agent === a) : main, unified: () => main, session: id => main.find(t => t.id === id) || null, sessionFor: (id, a) => (a ? rows : main).find(t => t.id === id && (t.agent || '') === (a || '')) || null, ownerOf: t => (t && t.agent) || '', quietReply: () => false,
    cardAt: t => iso(t.at), workGroups: r => groups(r || rows), onChange() {}, chanDaily: { state: () => ({ today: '' }) }, sentLog: { state: () => ({ ok: true, rows: [] }) }, agentInbox: { needs: () => [] } };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const c = {};
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actNeeds: needs, actUnread: unread, AGS: () => ({ sigil: a => `<span>${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', ago: t => t ? 'ago' : '', attOf: () => null,
    chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }), chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: {} }, ch: () => c, clip: (s, n) => String(s).slice(0, n),
    elOf: () => null, esc, isWorking: () => false, LIVE, noteAt: n => n.at, PIN: { on: () => true }, renderChatList: () => {}, rowAgent: r => r?.agent || 'hermes', spacesOf: () => [], toast: () => {}, W: {}, winAgent: w => (w && w.agent) || '',
  });
  ctx.WizCore.inboxRowsFacts = ib.inboxRowsFacts;
  ctx.WizCore.chatsParts.ready({ actNeeds: needs, actUnread: unread, CH: {}, chanAt: x => x.at, elOf: () => null, H: { root: () => ({ querySelectorAll: () => [] }) }, LIST_PLACE_KEY: 'k', LIST_PLACE_TTL: 1, listPlace: () => null, listSig: () => '', LIVE, W: {} });
  const body = () => ib.inboxRowsBody({ id: 'w', agent }, agent ? rows.filter(t => t.agent === agent) : rows, null);
  return { C: ctx.WizCore, body, rows, LIVE };
}
const inboxN = html => (/<span>Inbox<\/span><small>(\d+)<\/small>/.exec(html) || [])[1] || '';
const rowCls = (html, id) => (new RegExp(`<button type="button" data-part="thread-row" class="([^"]*)" data-chopen="${id}"`).exec(html) || [])[1] || null;

test('switch on: the Inbox count and the badge are the distinct unread chats the Inbox shows', () => {
  const { C, body } = shell(SW);
  const html = body();
  assert.equal(C.activityReady(), 3, 'u1, u2, u3: not r1, r2 (Needs you, read), p1 (pinned, read), s1 (snoozed), a1 (archived)');
  assert.equal(inboxN(html), '3', 'the Inbox header says the same number');
  for (const id of ['u1', 'u2', 'u3', 'r1', 'r2', 'p1']) assert.ok(rowCls(html, id) !== null, `${id} is still listed (membership unchanged)`);
  assert.equal(rowCls(html, 'a1'), null, 'archived stays out');
});

test('switch on: bold rides on unread alone; Needs you keeps its mark', () => {
  const { body } = shell(SW);
  const html = body();
  for (const id of ['u1', 'u2', 'u3']) assert.match(rowCls(html, id), /\bch-ib-u\b/, `${id} unread: bold class`);
  for (const id of ['r1', 'r2', 'p1']) assert.doesNotMatch(rowCls(html, id), /\bch-ib-u\b/, `${id} read: no bold class`);
  assert.match(rowCls(html, 'r2'), /\bneeds\b/, 'the read Needs you chat keeps its needs mark');
  assert.match(rowCls(html, 'u3'), /\bneeds\b/, 'the unread Needs you chat has its needs mark too');
  assert.match(html, /data-morph-key="row:r2"[\s\S]*?data-mark="needs"/, 'r2 still draws the orange dot');
});

test('switch on: reading a chat lowers both numbers; a reply or Mark unread raises them; pinned and snoozed follow unread', () => {
  const rows = ROWS(), { C, body } = shell(SW, rows);
  rows.find(s => s.id === 'u3').fresh = false;   // opened: read, still Needs you
  let html = body();
  assert.equal(C.activityReady(), 2); assert.equal(inboxN(html), '2');
  assert.doesNotMatch(rowCls(html, 'u3'), /\bch-ib-u\b/, 'opened: not bold'); assert.match(rowCls(html, 'u3'), /\bneeds\b/, 'opened: still Needs you');
  rows.find(s => s.id === 'u3').fresh = true; rows.find(s => s.id === 'p1').fresh = true;   // Mark unread; a reply in the pinned chat
  html = body();
  assert.equal(C.activityReady(), 4); assert.equal(inboxN(html), '4');
  rows.find(s => s.id === 'u1').deferred = true;   // snoozed: not unread (Chats' rule), not counted
  html = body();
  assert.equal(C.activityReady(), 3); assert.equal(inboxN(html), '3');
});

test('switch on: a routed agent\'s list (host-profile, container, restricted): its own Inbox counts its unread chats; opening and Mark unread move it; the main badge never counts it', () => {
  for (const [agent, kind] of [['scout', 'host-profile'], ['boxed', 'container'], ['locked', 'restricted']]) {
    const main = ROWS(), routed = ROWS().map(r => ({ ...r, agent, agentKind: kind }));
    const all = main.concat(routed), sh = shell(SW, all, { agent, mainRows: main });
    let html = sh.body();
    assert.equal(inboxN(html), '3', `${kind}: its Inbox says its 3 unread chats`);
    assert.equal(sh.C.activityReady(), 3, `${kind}: the main badge counts main's chats only`);
    routed.find(s => s.id === 'u3').fresh = false;   // the routed chat opened: read, still Needs you
    html = sh.body();
    assert.equal(inboxN(html), '2', `${kind}: opened, its count drops`);
    assert.doesNotMatch(rowCls(html, 'u3'), /\bch-ib-u\b/, `${kind}: opened, not bold`); assert.match(rowCls(html, 'u3'), /\bneeds\b/, `${kind}: still Needs you`);
    assert.equal(sh.C.activityReady(), 3, `${kind}: main's badge did not move for the routed chat`);
    routed.find(s => s.id === 'u3').fresh = true;   // Mark unread on the routed chat
    html = sh.body();
    assert.equal(inboxN(html), '3'); assert.match(rowCls(html, 'u3'), /\bch-ib-u\b/, `${kind}: Mark unread, bold again`);
    main.find(s => s.id === 'u1').fresh = false;   // main's chat read: only main's badge moves
    assert.equal(sh.C.activityReady(), 2); assert.equal(inboxN(sh.body()), '3', `${kind}: the routed Inbox is unchanged`);
  }
});

test('switch on with Attention triage: header and badge both count the triaged Inbox (a chat in the quiet feed is not counted)', () => {
  const feed = new Set(['u2']);
  const triage = { TOP: 3, on: () => true, active: () => true, listedIds: () => ['u1', 'u3', 'r1', 'r2', 'p1'], feedIds: () => [...feed],
    plan: inbox => ({ list: inbox.filter(x => !feed.has(x.id)), feed: [{ thread: 'u2', line: 'Thursday 10:00 is free.', at: NOW }] }) };
  const sh = shell(SW, ROWS(), { triage });
  const html = sh.body();
  assert.equal(inboxN(html), '2', 'u1 and u3: u2 waits in the quiet feed');
  assert.equal(sh.C.activityReady(), 2, 'the badge agrees');
});

test('switch off: the numbers and rows are exactly today\'s', () => {
  const off = shell(''), stale = shell('wizard/other-switch');
  const html = off.body();
  assert.equal(html, stale.body());
  assert.doesNotMatch(html, /ch-ib-u/, 'no bold class with the switch off');
  assert.equal(off.C.unreadInboxOn(), false);
  // Today: every Inbox row is counted (u1, u2, u3, r1, r2 and the snoozed s1), less the read pinned p1.
  assert.equal(inboxN(html), '6');
  assert.equal(off.C.activityReady(), 6, 'today the badge is the Inbox row count, not the unread chats');
});
