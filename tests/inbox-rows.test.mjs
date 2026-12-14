// Inbox rows (wizard-ux issue 1779, on for everyone since James's yes on 27 Nov 2026; the switch wizard/inbox-rows is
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
import { rowSheet } from './fixtures/row-sheet-harness.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const J = v => JSON.parse(JSON.stringify(v)); // vm arrays are from another realm
const H = 3600e3, NOW = Date.now(), GONE_ID = 'wizard/inbox-rows';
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

test('no switch: wizard/inbox-rows is gone from the catalog and the list model', () => {
  assert.ok(!JSON.parse(read('web/tweaks/catalog.json')).tweaks.includes(GONE_ID), 'not offered in Settings');
  assert.equal(M.INBOX_ROWS, undefined);
  assert.equal(M.inboxRowsOn, undefined);
});

test('list model, Smart inbox off (wizard-ux issue 1962): every thread with agent activity is in Inbox, the quiet reply and his own running send too; pinned first in pin order; no Recent, no Show older', () => {
  // w0 is his send: the box's Sent log names its thread (issue 1829); with Smart inbox off that keeps nothing out of
  // Inbox, and the shell reports no quiet mark (live.js quietReply counts only with Smart inbox on).
  const place = { sent: M.sentIndex([{ id: 'sent_w0', thread: 'w0', state: 'running', at: NOW }]), quiet: () => false };
  const g = M.activityGroups(groups(ROWS()), facts, { now: NOW, inbox: { quiet: () => false, pin }, place });
  assert.deepEqual(J(g.ready.map(s => s.id)), ['d1', 'pr1', 'q1', 'new1', 'y1', 'f1', 'read1'], 'pinned Daily, #priority, then newest first');
  assert.deepEqual(J(g.working.map(s => s.id)), ['w0', 'w1'], 'every running thread is in Inbox › Working on top (issue 1810), his own too');
  assert.equal(g.pinned, 2);
  assert.ok(g.ready.some(s => s.id === 'q1'), 'a quiet "nothing needed" reply is in Inbox (triage is Smart inbox only)');
  assert.deepEqual([g.recent.length, g.older], [0, 0]);
  assert.deepEqual(J(g.snoozed.map(s => s.id)), ['s1']);
  assert.deepEqual(J(g.archive.map(s => s.id)), ['a1']);
});

test('list model: a read reply stays until archived; archiving is the only way out', () => {
  const rows = ROWS(), inbox = () => M.activityGroups(groups(rows), facts, { now: NOW, inbox: { quiet, pin } }).ready.map(s => s.id);
  const n = rows.find(s => s.id === 'new1');
  assert.ok(inbox().includes('new1'));
  n.fresh = false; // opened and read
  assert.ok(inbox().includes('new1'), 'read: still in Inbox');
  n.archived = true;
  assert.ok(!inbox().includes('new1'), 'archived: gone');
  // A thread only aged past "archive after" (not archived by him) is still in Inbox.
  const g = groups(ROWS()); g.archive.push(row('aged', 9 * 24));
  assert.ok(M.activityGroups(g, facts, { now: NOW, inbox: { quiet, pin } }).ready.some(s => s.id === 'aged'));
});

test('list model: without inbox facts (the pure model\'s plain lists) every thread waits in Inbox until archived', () => {
  const off = M.activityGroups(groups(ROWS()), facts, {});
  const off2 = M.activityGroups(groups(ROWS()), facts, { inbox: null });
  assert.deepEqual(J(off2), J(off));
  assert.ok(off.ready.some(s => s.id === 'read1'), 'a read reply stays in Inbox (issue 1810: no Recent)');
  assert.deepEqual([off.recent.length, off.older], [0, 0]);
  assert.ok(off.working.some(s => s.id === 'w1'));
});

test('list model: the same rule for the main agent and routed agents (host-profile, container, restricted)', () => {
  for (const agent of ['', 'host-profile', 'container', 'restricted']) {
    const rows = ROWS().map(s => ({ ...s, agent, id: (agent || 'main') + ':' + s.id }));
    const p = s => pin({ ...s, id: s.id.split(':')[1] });
    const g = M.activityGroups(groups(rows), facts, { now: NOW, inbox: { quiet, pin: p } });
    assert.deepEqual(J(g.ready.map(s => s.id.split(':')[1])), ['d1', 'pr1', 'new1', 'y1', 'f1', 'read1'], 'agent ' + (agent || 'main'));
    assert.deepEqual(J(g.working.map(s => s.id.split(':')[1])), ['w0', 'w1'], 'agent ' + (agent || 'main') + ': Working');
  }
  assert.equal(M.inboxWants({ id: 'h', hidden: true, attention: { state: 'needs_you' } }, { needs: () => true }), false, 'a hidden worker thread is never a thread row');
});

/* The box's waiting background tasks: the reader cut out of live-channels.js against a fake box. */
const live = withLiveParts(read('web/live.js'));
const slice = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, a); return src.slice(i, j); };
const RID = c => 'inbox_' + c.repeat(24);
function reader(records, opts = {}) {
  const calls = [], ctx = {}; vm.createContext(ctx);
  vm.runInContext(slice(live, '  /* ---- agent inbox (wizard-ux issue 1569)', '/* ---- end agent inbox ---- */') + '\nthis.agentInbox = agentInbox;', ctx);
  const req = async (path, init = {}) => {
    calls.push({ path, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (opts.gone) { const e = new Error('HTTP 404'); e.status = 404; throw e; }
    if ((init.method || 'GET') === 'PATCH') { const id = path.split('/').pop(), r = records.find(x => x.id === id); if (r) r.state = 'archived'; return { json: async () => ({ record: r }) }; }
    return { json: async () => ({ records: records.filter(r => r.state === 'new'), check: null, stay: [] }) };
  };
  return { inbox: ctx.agentInbox({ req, emit: () => {} }), calls };
}
const recs = () => [
  { id: RID('1'), kind: 'needs_you', failed: true, state: 'new', agent: 'hermes', thread_id: 'bg1', title: 'Renew the permit', last_update: 'Stalled: the site asked for a login.', updated_at: 2000 },
  { id: RID('2'), kind: 'needs_you', state: 'new', agent: 'container', thread_id: 'bg2', title: 'Pick a hotel', ask: 'A or B?', updated_at: 1000 },
  { id: RID('3'), kind: 'result', state: 'new', agent: 'hermes', thread_id: 'bg3', title: 'Done in the background', updated_at: 3000 },
];

test('agent inbox reader: waiting tasks (kind needs_you) only, failed flagged, per agent; Archive PATCHes and drops it', async () => {
  const box = recs(), { inbox, calls } = reader(box);
  await inbox.readNeeds();
  assert.equal(calls[0].path, '/wizard/v1/agent-inbox?state=new&kind=needs_you&limit=50');
  assert.deepEqual(J(inbox.needs('hermes').map(r => [r.id, r.thread, r.failed === true, r.ask])), [[RID('1'), 'bg1', true, 'Stalled: the site asked for a login.']], 'successful background work (kind result) never shows');
  assert.deepEqual(J(inbox.needs('container').map(r => r.thread)), ['bg2'], 'a routed agent\'s task is its own');
  const p = inbox.archive(RID('1'));
  assert.equal(inbox.needs('hermes').length, 0, 'gone on the tap frame');
  await p;
  const patch = calls.find(c => c.method === 'PATCH');
  assert.deepEqual(J(patch), { path: `/wizard/v1/agent-inbox/${RID('1')}`, method: 'PATCH', body: { action: 'archive' } });
  await assert.rejects(inbox.archive('../x'), e => e.status === 400);
});

test('agent inbox reader: a box without the agent inbox (404) is an empty list', async () => {
  const { inbox } = reader(recs(), { gone: true });
  await inbox.readNeeds();
  assert.deepEqual(J(inbox.needs('hermes')), []);
  assert.equal(inbox.needsState().gone, true);
});

/* The real chats-inboxrows.js part, drawn and tapped. */
function part({ tweaks = 'wizard/desktop-chats', records = [], cur = '' } = {}) {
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
    chanStore: () => ({ channels: [{ id: 'daily', kind: 'daily' }] }), chatVars: { readyOrder: 'newest', secOpen: {}, rowCur: cur }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: s => s.status === 'running', LIVE, noteAt: n => n.at, noteRow: n => `<div class="note" data-chnotif="${n.id}"></div>`, renderChatList: () => {}, rowAgent: s => s.agent || 'hermes',
    spacesOf: id => spaces[id] || [], threadAct: (wid, sid, a) => taps.push([wid, sid, a]), toast: () => {}, W: {}, winAgent: () => '',
  });
  ctx.__live = LIVE;
  return { api, rows, taps, archived, ctx };
}
const rowsOf = html => [...html.matchAll(/<div class="ch-row-wrap ch-ib-wrap([^"]*)"[^>]*>([\s\S]*?)<\/button><\/div>/g)].map(m => ({ pinned: / pinned/.test(m[1]), id: (/data-ch(?:open|runopen)="([^"]+)"/.exec(m[2]) || [])[1], body: m[2] }));

test('renderer: Signal rows: round avatar, sender line with the time and dot, title; no preview line or Archive button (issue 2225); pinned first', () => {
  const { api, rows, ctx } = part({ records: [{ id: RID('9'), agent: 'hermes', thread: 'bg9', title: 'Renew the permit', ask: 'Stalled: login', failed: true, updatedAt: NOW - 0.3 * H }] });
  const html = api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] });
  const r = rowsOf(html);
  // read1 was said urgent but its reply is read and asks nothing: no longer pinned (issue 2326), it sorts by time.
  assert.deepEqual(r.map(x => x.id), ['w0', 'w1', 'd1', 'pr1', 'bg9', 'new1', 'y1', 'f1', 'read1'], 'Working on top (issue 1810); then Daily first, then #priority / urgent (newest first); then newest first with the waiting task in line');
  assert.deepEqual(r.map(x => x.pinned), [false, false, true, true, false, false, false, false, false]);
  const by = Object.fromEntries(r.map(x => [x.id, x.body]));
  assert.match(by.new1, /<span class="ch-ib-av ch-ib-ti"[^>]*data-tag-icon="plane"><svg class="ch-ti-ic ch-wos-ic" data-icon="plane"/, 'avatar: the tag\'s line icon (tinted tag icons, issue 2324)');
  assert.match(by.new1, /<span class="ch-ib-from">Trip<\/span><span class="ch-ib-meta"><time>ago<\/time><span class="ch-ib-mk ch-sm" data-mark="new"><i class="ch-chan-dot ch-sm-dot new"/, 'sender line: the first tag, then the time and the unread dot');
  assert.match(by.new1, /<span class="ch-ib-l2"><b class="ch-ib-t">T new1<\/b><\/span>/, 'the title alone on its line');
  assert.match(by.new1, / aria-description="Reply of new1"/, 'the latest agent message is the row\'s description');
  assert.match(by.y1, / aria-description="A or B\?"/, 'needs you: the ask');
  assert.match(by.y1, /ch-chan-dot ch-sm-dot"/, 'needs you: amber');
  assert.match(by.read1, /ch-ib-av ch-ib-subj[^>]*data-tint="2"[^>]*><svg class="ch-ti-ic ch-wos-ic" data-icon="wand"/, 'no tag: its subject avatar, the wand when nothing matches (issue 2078, on for everyone; issue 2835)');
  assert.match(by.bg9, / aria-description="Failed: Stalled: login"/);
  assert.doesNotMatch(html, /class="ch-ib-pv"|class="ch-ib-arch"/, 'no preview line, no row Archive button');
  const shared = ctx.WizCore.inboxRowsFacts(); // what the count and badges (chats-ready.js) read
  assert.equal(shared.quiet({ quietReply: true }), true);
  assert.equal(shared.pin({ id: 'd1' }), 1);
  assert.equal(shared.extra(rows), 1, 'the waiting task counts once');
  assert.match(html, /<section class="ch-sec ch-act ch-ib open" data-sec="ready">.*<span>Inbox<\/span><small>1<\/small>/s, 'the Inbox count is the distinct unread chat (new1); Working is not counted');
  assert.match(html, /^<section class="ch-sec ch-act open" data-sec="working"><button class="ch-sec-h" data-sectoggle="working" aria-expanded="true"><span>Working<\/span><small>2<\/small>/, 'Working is the first section (issue 1810)');
  assert.doesNotMatch(by.w0, /ch-spin|ch-sm-arc/, 'a Working row never carries a spinner or arc (status marks, issue 2354): amber, green or none only');
  assert.doesNotMatch(html, /data-sec="recent"|T q1/, 'no Recent, no quiet reply');
});

test('renderer: no row Archive button to tap (issue 2225); a waiting task\'s record archives from its hold / swipe sheet', async () => {
  const { api, archived } = part({ records: [{ id: RID('9'), agent: 'hermes', thread: 'bg9', title: 'x', ask: 'y', updatedAt: NOW }] });
  for (const [attr, ds] of [['data-chibarch', { chibarch: 'read1' }], ['data-chibrec', { chibrec: RID('9') }]])
    assert.equal(api.inboxRowsClick({ target: { closest: sel => sel === `[${attr}]` ? { dataset: ds } : null } }, { id: 'w' }), false, attr + ' is not a row control any more');
  assert.deepEqual(archived, []);
  assert.equal(api.inboxRowsClick({ target: { closest: () => null } }, { id: 'w' }), false, 'any other tap is not ours');
});

test('renderer: no switch: the same rows with any or no data-tweaks, and a saved wizard/inbox-rows changes nothing', () => {
  const draw = tweaks => { const { api, rows, ctx } = part({ tweaks }); return { ids: rowsOf(api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] })).map(x => x.id), facts: ctx.WizCore.inboxRowsFacts(), api }; };
  const plain = draw(''), stale = draw(`wizard/desktop-chats ${GONE_ID}`);
  assert.deepEqual(plain.ids, ['w0', 'w1', 'd1', 'pr1', 'new1', 'y1', 'f1', 'read1']);
  assert.deepEqual(stale.ids, plain.ids);
  assert.equal(typeof plain.facts?.quiet, 'function', 'the count and badges always read the Inbox rule');
  assert.equal(typeof plain.api.inboxRowsFacts()?.pin, 'function');
});

// wizard-ux issue 1966: in the AI apps sidebar pane the list sits beside the open thread, so that thread's row is marked
// current (the shared row, as the sidebar's own rows were); listpaint sets chatVars.rowCur only for a list beside its
// thread: that pane and the Desks window's list pane (wizard-ux issue 2126).
test('renderer: the thread open beside the list is the current row (aria-current), only that one; none when nothing is open', () => {
  const { api, rows } = part({ cur: 'read1' });
  const r = rowsOf(api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] }));
  assert.deepEqual(r.filter(x => /aria-current="page"/.test(x.body)).map(x => x.id), ['read1']);
  const none = part();
  assert.doesNotMatch(none.api.inboxRowsBody({ id: 'w' }, none.rows, { awake: [], later: [] }), /aria-current|ch-ib-wrap cur/);
  // (which list sets it, the pane beside the thread, is proven in a real browser: tests/qa-chats-shell-parity.cjs, and
  // its look, Messenger's accent fill, in both desktops: tests/qa-chats-open-row.cjs)
});

/* wizard-ux issue 1998: the phone Chats switcher has Archived as its own view. Switcher on: the Inbox draws no Archived
 * fold, and Archived is every archived chat as Inbox rows with Restore (never a feed of message bubbles). Switcher off:
 * the fold stays exactly as it was. Browser proof: tests/qa-chats-archived-view.cjs (160 archived chats). */
test('switcher on (issue 1998): the Inbox draws no Archived fold; off: the fold stays as today', () => {
  const { api, rows } = part();
  const off = api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] });
  assert.match(off, /<section class="ch-sec ch-act" data-sec="archived"><button class="ch-sec-h" data-sectoggle="archived" aria-expanded="false"><span>Archived<\/span><small>1<\/small>/, 'switcher off: the Archived fold, folded, with its count');
  assert.equal(api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] }, 0, { noArchive: false }), off, 'noArchive false is today');
  const on = api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] }, 0, { noArchive: true });
  assert.doesNotMatch(on, /data-sec="archived"|>Archived</, 'switcher on: no Archived fold');
  assert.equal(on.replace(/<section class="ch-sec ch-act" data-sec="archived">[^]*$/, ''), off.replace(/<section class="ch-sec ch-act" data-sec="archived">[^]*$/, ''), 'everything above the fold is the same');
  // Only archived chats left: switcher on shows the Inbox empty state, not a bare fold.
  const onlyArc = [row('a1', 6, { archived: true })];
  assert.match(api.inboxRowsBody({ id: 'w' }, onlyArc, { awake: [], later: [] }, 0, { noArchive: true }), /Nothing needs you/);
  assert.match(api.inboxRowsBody({ id: 'w' }, onlyArc, { awake: [], later: [] }), /data-sec="archived"/);
});

test('switcher Archived view (issue 1998): every archived chat as thread rows, newest first, Restore from hold / swipe (no row button); no message bubbles', () => {
  const { api, taps } = part();
  const many = Array.from({ length: 160 }, (_, i) => row('arc' + i, 10 + i, { archived: true, preview: 'Reply ' + i, previewRole: 'assistant' }));
  const live = [row('new1', 1, { fresh: true }), row('s1', 2, { deferred: true })];
  const html = api.archivedRowsBody({ id: 'w' }, live.concat(many.slice().reverse()));
  const r = rowsOf(html);
  assert.equal(r.length, 160, 'all 160, not a few');
  assert.deepEqual(r.map(x => x.id), many.map(s => s.id), 'newest first, only archived chats');
  for (const x of r) {
    assert.match(x.body, /<span class="ch-ib-av/, 'the Inbox avatar'); assert.match(x.body, /<b class="ch-ib-t">T arc\d+<\/b>/, 'the title');
    assert.match(x.body, /data-chopen="arc\d+"/, 'a tap opens the chat');
  }
  assert.match(r[0].body, / aria-description="Reply 0"/, 'the last words as the row\'s description');
  assert.equal((html.match(/data-chopen="arc\d+" aria-haspopup="dialog"/g) || []).length, 160, 'every row opens its sheet (Restore) on hold or the context menu');
  assert.doesNotMatch(html, /data-chibrestore=|data-chibarch=/, 'no Restore or Archive button on the row');
  assert.doesNotMatch(html, /ch-post|ch-feed|ch-msg|ch-bubble/, 'thread rows, not message bubbles');
  assert.deepEqual(taps, []);
  assert.match(api.archivedRowsBody({ id: 'w' }, live), /Nothing archived/, 'none archived: a plain empty state');
});

test('switcher Archived (issue 1998): Restore on a chat older than the list window makes it readable by id first', () => {
  // Slim rows (issue 2225): Restore is in the row's hold / swipe / context menu sheet (the real openRowSheet).
  const old = row('arc99', 400, { archived: true }), remembered = [];
  const h = rowSheet({ rows: {}, actions: ['restore'] });
  Object.assign(h.ctx, { W: {}, owner: w => w, winAgent: () => '', LIVE: { searchRows: () => [old], rememberSearch: s => remembered.push(s) } });
  h.ctx.rowOf = (wid, sid) => remembered.find(s => s.id === sid) || null;
  assert.match(h.open('arc99'), /data-rsact="restore"/, 'the sheet offers Restore');
  assert.deepEqual(remembered.map(s => s.id), ['arc99'], 'remembered before the action');
  h.open('arc99');
  assert.equal(remembered.length, 1, 'a row already readable is not remembered again');
});
