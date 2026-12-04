// Inbox as catch-up cards (wizard-ux issue 2380, switch wizard/inbox-cards, off by default; the design James approved
// to try). Runs the real Inbox rows part (core/chats-inboxrows.js) with the real list model over one fake box: with the
// switch on, the Inbox tab draws the same items in the same order as cards under the greeting, each with its summary
// open and an Open button; Show less folds them into one deck and a tap on it opens them again, writing nothing; a card
// swiped right runs that item's own Archive (a chat's, an alert's Done, a waiting task's), left its Mark unread, for
// that card only. Main and routed agents (host-profile, container, restricted) draw and swipe the same. Off: no card
// markup, today's rows. Browser proof (phone 412 px, the switch's own toggle, real swipes): tests/qa-inbox-cards.cjs.
// Run: node --test tests/inbox-cards.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/inbox-cards';
const M = modelContext({}).WizChatsListModel;
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const J = v => JSON.parse(JSON.stringify(v)); // vm objects are from another realm
const LONG = 'Five fixes and one new setting, written up and ready to post in Releases. The setting is quiet hours; the fixes cover the orb, the photo picker and three list glitches.';
const sessions = () => [
  { id: 'rel', at: NOW - 0.2 * H, fresh: true, preview: LONG },
  { id: 'ask', at: NOW - 1 * H, attention: { state: 'needs_you', ask: 'Approve the tee sample as is, or fix it for $12?' }, preview: 'Sample 3 arrived.' },
  { id: 'ferry', at: NOW - 2 * H, preview: 'The 9:00 sailing has four car spots left, $86 return.' },
  { id: 'gone', at: NOW - 5 * H, archived: true, preview: 'Old' },
].map(s => ({ title: 'T ' + s.id, status: 'completed', updatedAt: iso(s.at), messageCount: 2, previewRole: 'assistant', ...s }));
const NOTE = { id: 'n1', title: 'App updates need a look', message: 'Two apps have updates waiting for your OK.', at: NOW - 0.5 * H, read: false };
const groups = rows => ({ working: [], ready: rows.filter(s => !s.archived), deferred: [], archive: rows.filter(s => s.archived) });

function box({ tweaks = '', triage = false } = {}) {
  const rows = sessions(), calls = [];
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, agentInbox: { needs: () => [], records: () => [] }, onChange() {}, session: id => rows.find(s => s.id === id) || null, isNew: s => !!s.fresh };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, clearTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks, shell: 'phone' } } };
  ctx.WizConfig = { owner: () => 'Robert Example', dayParts: () => ({ h: 9 }) };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, activityReady: () => 0 };
  // Attention triage (its own switch): the box's ranked list, here the Inbox items in reverse.
  if (triage) ctx.WizCore.attentionTriage = { on: () => true, TOP: 3, plan: inbox => ({ list: [...inbox].reverse().map(x => ({ ...x, att: { why: 'why ' + x.id } })), feed: [] }) };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const CH = { main: { tbar: 'inbox' }, 'host-ops': { tbar: 'inbox' }, box: { tbar: 'inbox' }, locked: { tbar: 'inbox' } }, chatVars = { readyOrder: 'newest', secOpen: {}, lp: null };
  const W = Object.fromEntries(Object.keys(CH).map(id => [id, { id, thread: null }]));
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }, winAgent = w => agentOf[w?.id] || '';
  // Each window's stable container: the swipe binds its listeners here.
  const els = Object.fromEntries(Object.keys(CH).map(id => [id, { id, on: {}, addEventListener(t, f) { (this.on[t] ||= []).push(f); }, querySelector: () => null }]));
  const needs = s => s.attention?.state === 'needs_you', unread = s => !!s.fresh;
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actMark: s => M.activityMark({ working: false, needs: needs(s), unread: unread(s) }), actNeeds: needs, actUnread: unread,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? '5m' : '', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: [] }), chatVars, ch: id => CH[id], clip: (s, n) => String(s).slice(0, n), elOf: id => els[id], esc,
    isWorking: () => false, LIVE, noteAt: n => n.at, noteIcon: () => '', notePlain: s => String(s || ''), noteSrcName: () => 'Wizard',
    noteRowAct: (...a) => calls.push(['note', ...a]), renderChatList: (w) => calls.push(['paint', w.id]), rowAgent: () => 'hermes',
    spacesOf: () => [], threadAct: (...a) => calls.push(['thread', ...a]), toast: (...a) => calls.push(['toast', ...a]), W, winAgent,
  });
  const inbox = (w = W.main) => ib.inboxRowsBody(w, rows, { awake: [NOTE], later: [] });
  return { rows, inbox, W, CH, ib, calls, els, chatVars, ctx };
}
// The drawn Inbox items in order: a card's (or a row's) open target.
const order = html => [...html.matchAll(/<button type="button" data-part="thread-row" class="ch-row ch-ib-row[^"]*" (?:data-chopen|data-chnotif)="([^"]+)"/g)].map(m => m[1]);
const cardsOf = html => html.split('<div class="ch-ibc-slot"').slice(1);

test('switch off: today\'s Inbox rows, no card, no greeting, no fold', () => {
  const f = box(), h = f.inbox();
  assert.deepEqual(order(h), ['rel', 'n1', 'ask', 'ferry']);
  assert.doesNotMatch(h, /ch-ibc|data-ibc|Good morning|Show less/);
  assert.match(h, /ch-ib-slim/, 'the slim rows of today');
});

test('switch on: the same items in the same order as cards under the greeting, summary open, Open on each', () => {
  const off = box(), on = box({ tweaks: ID }), h = on.inbox();
  assert.deepEqual(order(h), order(off.inbox()), 'same items, same order');
  assert.equal(on.CH.main.inboxN, off.CH.main.inboxN, 'the header count is unchanged');
  assert.match(h, /<b class="ch-ibc-hi">Good morning, Robert<\/b><button type="button" class="ch-ibc-fold" data-ibcfold="less" aria-expanded="true">Show less/);
  assert.doesNotMatch(h, /ch-ib-slim/, 'no slim rows in the cards');
  const cards = cardsOf(h);
  assert.equal(cards.length, 4);
  const by = Object.fromEntries(cards.map(c => [/data-ibc-id="([^"]+)"/.exec(c)[1], c]));
  assert.match(by.rel, /data-ibc="thread"/); assert.match(by.rel, /<span class="ch-ibc-sum">Five fixes and one new setting[^<]*three list glitches\.<\/span>/, 'the whole summary, not one clipped line');
  assert.match(by.ask, /<span class="ch-ibc-sum">Approve the tee sample as is, or fix it for \$12\?<\/span>/, 'a waiting chat\'s summary is its ask');
  assert.match(by.n1, /data-ibc="note"/); assert.match(by.n1, /data-ibc-ids="n1"/); assert.match(by.n1, /<span class="ch-ibc-sum">Two apps have updates waiting for your OK\.<\/span>/);
  for (const [id, c] of Object.entries(by)) {
    assert.match(c, /<div class="ch-ibc-acts"><button type="button" class="ch-ibc-act" data-(chrunopen|ibcnote)="[^"]+" aria-label="Open [^"]+">/, id + ': Open');
    assert.match(c, /class="ch-ib-av/, id + ': its circle'); assert.match(c, /<time>5m<\/time>/, id + ': its time');
    assert.match(c, /class="ch-ibc-under" aria-hidden="true"><span class="ch-ibc-u ch-ibc-u-arch">.*Archive.*Keep unread/, id + ': the swipe words under it');
    // No button inside a button: the Open button is the card's sibling of the row button.
    const row = /<button type="button" data-part="thread-row"[\s\S]*?<\/button>/.exec(c)[0];
    assert.equal((row.match(/<button/g) || []).length, 1, id + ': nothing interactive inside the row');
  }
  assert.match(by.rel, /data-chrunopen="rel"/, 'a chat card opens its chat');
  assert.doesNotMatch(h, /data-ibc-id="gone"/, 'an archived chat is not a card');
});

test('Show less folds into one deck, a tap on it opens them again; only a repaint, nothing written', () => {
  const f = box({ tweaks: ID });
  const tap = v => f.ib.inboxRowsClick({ target: { closest: s => s === '[data-ibcfold]' ? { dataset: { ibcfold: v } } : null } }, f.W.main);
  assert.equal(tap('less'), true); assert.equal(f.CH.main.ibcFold, true);
  const h = f.inbox();
  assert.equal(cardsOf(h).length, 0, 'folded: no cards');
  const open = '<button type="button" class="ch-ibc-deck is-deep" data-ibcfold="open" aria-expanded="false" aria-label="Show all 4 cards">', at = h.indexOf(open);
  assert.ok(at > 0 && h.indexOf('Good morning, Robert') < at, 'the greeting, then the deck as one button: ' + h.slice(0, 400));
  const deck = [null, h.slice(at + open.length, h.indexOf('</button>', at))];
  assert.doesNotMatch(deck[1], /<button|data-chopen|data-chrunopen/, 'the top card inside it is words only: ' + deck[1]);
  assert.match(deck[1], /<b class="ch-ib-t">T rel<\/b>/, 'the top card is the first item'); assert.match(deck[1], /Show all 4/);
  assert.equal((deck[1].match(/class="ch-ibc-edge/g) || []).length, 2, 'the others peek under it');
  assert.equal(tap('open'), true); assert.equal(f.CH.main.ibcFold, false);
  assert.equal(cardsOf(f.inbox()).length, 4, 'opened again');
  assert.deepEqual(J(f.calls), [['paint', 'main'], ['paint', 'main']], 'two repaints, no action, no toast');
});

// A touch swipe on a card, through the listeners the Inbox bound on its window's container.
function swipe(f, wid, id, dx) {
  const el = f.els[wid], parent = { classList: { toggle() {}, remove() {} } };
  const card = { dataset: { ibc: id.startsWith('n') ? 'note' : 'thread', ibcId: id, ...(id.startsWith('n') ? { ibcIds: id } : {}) }, offsetWidth: 360, parentElement: parent,
    classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {}, removeProperty() {} } };
  const target = { closest: s => s === '.ch-ibc[data-ibc]' ? card : null };
  const fire = (t, o) => { for (const fn of el.on[t] || []) fn({ pointerType: 'touch', pointerId: 7, target, stopPropagation() {}, preventDefault() {}, type: t, ...o }); };
  fire('pointerdown', { clientX: 200, clientY: 300 });
  for (let i = 1; i <= 8; i++) fire('pointermove', { clientX: 200 + dx * i / 8, clientY: 302 });
  fire('pointerup', { clientX: 200 + dx, clientY: 302 });
}

test('swipe a card: right is that item\'s Archive, left its Mark unread; a short drag does nothing; main and routed alike', () => {
  for (const wid of ['main', 'host-ops', 'box', 'locked']) {
    const f = box({ tweaks: ID });
    const h = f.inbox(f.W[wid]);
    assert.equal(cardsOf(h).length, 4, wid + ': cards drawn in this agent\'s Inbox');
    assert.ok(f.els[wid].on.pointerdown?.length, wid + ': the swipe is bound on its window');
    f.chatVars.lp = { t: 0, row: { style: {} } };
    swipe(f, wid, 'ferry', 200);
    assert.deepEqual(J(f.calls), [['thread', wid, 'ferry', 'done', { source: 'swipe' }]], wid + ': right = Archive of that chat only');
    assert.equal(f.chatVars.lp, null, wid + ': the row\'s long-press stops when the card takes the finger');
    f.calls.length = 0; swipe(f, wid, 'rel', -200);
    assert.deepEqual(J(f.calls), [['thread', wid, 'rel', 'unread', { source: 'swipe' }]], wid + ': left = Mark unread');
    f.calls.length = 0; swipe(f, wid, 'n1', 200);
    assert.deepEqual(J(f.calls), [['note', 'n1', 'done', ['n1']]], wid + ': an alert card right = its Done');
    f.calls.length = 0; swipe(f, wid, 'ask', 60);
    assert.deepEqual(J(f.calls), [], wid + ': under a third of the card: it springs back, nothing runs');
  }
});

test('switch turned off after the cards were drawn: a swipe runs nothing, the Inbox is rows again', () => {
  const f = box({ tweaks: ID }); f.inbox();
  f.ctx.document.documentElement.dataset.tweaks = '';
  swipe(f, 'main', 'ferry', 200);
  assert.deepEqual(J(f.calls), [], 'no action from a swipe with the switch off');
  const h = f.inbox();
  assert.doesNotMatch(h, /ch-ibc|data-ibc/); assert.deepEqual(order(h), ['rel', 'n1', 'ask', 'ferry']);
});

test('with Attention triage on too: its ranked list is drawn as the cards (place and why), not silently left as rows', () => {
  const f = box({ tweaks: ID + ' wizard/attention-triage', triage: true }), h = f.inbox();
  assert.match(h, /Good morning, Robert/);
  assert.deepEqual(order(h), ['ferry', 'ask', 'n1'], 'the top 3 in the box\'s rank order');
  assert.equal(cardsOf(h).length, 3, 'each is a card');
  assert.match(h, /<div class="ch-at-top" data-att-top><div class="ch-ibc-slot"/, 'the top 3 are cards');
  assert.match(cardsOf(h)[0], /<span class="ch-at-rk" aria-label="Number 1:">1<\/span>T ferry/, 'with their place');
  assert.match(cardsOf(h)[0], /<span class="ch-ibc-sum">why ferry<\/span>/, 'and the box\'s why as the summary');
  assert.match(h, /data-chattmore aria-expanded="false"><span>1 more waiting<\/span>/, 'N more waiting stays');
  f.CH.main.attMore = true;
  assert.deepEqual(order(f.inbox()), ['ferry', 'ask', 'n1', 'rel'], 'opened, the rest are cards too');
  f.CH.main.ibcFold = true;
  assert.match(f.inbox(), /class="ch-ibc-deck is-deep" data-ibcfold="open"[^>]*aria-label="Show all 4 cards"/, 'Show less folds the ranked cards too');
  const off = box({ tweaks: 'wizard/attention-triage', triage: true }).inbox();
  assert.doesNotMatch(off, /ch-ibc/, 'Attention triage alone: unchanged');
});
