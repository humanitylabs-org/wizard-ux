// Sent as threads (wizard-ux issue 1880, on for everyone; switch wizard/sent-threads removed). Runs the real list model
// (sentThreads, placeOf, activityGroups), the real Chats ready part (core/chats-ready.js: inboxIds), the real Inbox rows
// part (core/chats-inboxrows.js: ibThreadRow) and the real Sent part (core/chats-sent.js) over one fake box. Sent
// lists threads, one row per thread, drawn by Inbox's own thread row; with Smart inbox on (wizard/smart-inbox) a
// thread is in Inbox or in Sent, never both; off (everyone's default, wizard-ux issue 1962) nothing leaves Inbox. Browser proof: tests/qa-chats-sent-threads.cjs (phone, Classic, AI apps sidebar).
// Run: node --test tests/sent-threads.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const J = v => JSON.parse(JSON.stringify(v));
const H = 3600e3, NOW = Date.now();
const sid = c => 'sent_' + c.repeat(24), rid = c => 'inbox_' + c.repeat(24);
const iso = t => new Date(t).toISOString();
const THREADS = () => [
  { id: 'trip', title: 'Lyon trip', status: 'completed', at: NOW - 0.1 * H, quietReply: true, messageCount: 6, preview: 'Booked: the 9:04 train, seat 42.', previewRole: 'assistant', lastAssistantAt: iso(NOW - 0.1 * H) },
  { id: 'mac', title: 'Mac app', status: 'completed', at: NOW - 0.2 * H, attention: { state: 'fyi', ask: 'The build is ready.' }, messageCount: 2, preview: 'The build is ready.', previewRole: 'assistant', lastAssistantAt: iso(NOW - 0.2 * H) },
  { id: 'flight', title: 'Flight', status: 'completed', at: NOW - 0.3 * H, attention: { state: 'needs_you', ask: 'Window or aisle?' }, messageCount: 2, preview: 'Window or aisle?', previewRole: 'assistant' },
  { id: 'run', title: 'Clean the photo folder', status: 'running', at: NOW - 0.05 * H, messageCount: 1, preview: 'Clean the photo folder', previewRole: 'user' },
  { id: 'old', title: 'Old errand', status: 'completed', at: NOW - 5 * H, quietReply: true, archived: true, messageCount: 2, preview: 'Done.', previewRole: 'assistant' },
  { id: 'nap', title: 'Snoozed errand', status: 'completed', at: NOW - 6 * H, quietReply: true, deferred: true, deferredAt: iso(NOW - H), messageCount: 2, preview: 'Done.', previewRole: 'assistant' },
];
const sentRow = r => ({ text: 'Words', rules: [], tags: [], source: 'orb', urgent: false, corrected: null, wouldRoute: null, decidedBy: 'model', answer: '', record: null, wantsReply: true, quiet: false, route: 'agent', ...r });
// Three sends into the Lyon trip thread (the newest a quiet reply), one into each other thread, a background task whose
// hidden worker isn't loaded, and one still being routed.
const SENT = () => [
  { id: sid('1'), at: NOW - 0.05 * H, state: 'running', thread: 'run', text: 'Clean the photo folder' },
  { id: sid('2'), at: NOW - 0.1 * H, route: 'thread', state: 'done', thread: 'trip', text: 'Thanks, that works', rules: ['no_reply:thanks'], wantsReply: false, quiet: true },
  { id: sid('3'), at: NOW - 0.15 * H, route: 'thread', state: 'done', thread: 'trip', text: 'Take the earlier one', wantsReply: false, quiet: true },
  { id: sid('4'), at: NOW - 0.2 * H, state: 'done', thread: 'mac', text: 'Is the mac app ready?' },
  { id: sid('5'), at: NOW - 0.3 * H, state: 'needs_you', thread: 'flight', text: 'Book my flight to Lisbon' },
  { id: sid('6'), at: NOW - 0.4 * H, route: 'dump', state: 'done', thread: null, record: rid('a'), text: 'Note to self: call mom about Sunday lunch' },
  { id: sid('7'), at: NOW - 0.02 * H, route: null, state: 'routing', thread: null, text: 'Remind me about the dentist' },
  { id: sid('8'), at: NOW - 1 * H, state: 'done', thread: 'trip', text: 'Find the cheapest train to Lyon on Saturday', wantsReply: false },
  { id: sid('9'), at: NOW - 5 * H, state: 'done', thread: 'old', text: 'Archived one', quiet: true, wantsReply: false },
  { id: sid('0'), at: NOW - 6 * H, state: 'done', thread: 'nap', text: 'Snoozed one', quiet: true, wantsReply: false },
].map(sentRow);
const needs = s => ['needs_you', 'check'].includes(s.attention?.state) && s.status !== 'running';
const unread = () => false;
const quiet = s => s.quietReply === true && !needs(s) && s.status !== 'running';
const groups = rows => ({ working: rows.filter(s => s.status === 'running'), errors: rows.filter(s => s.status === 'failed'), ready: rows.filter(s => !['running', 'failed'].includes(s.status) && !s.archived && !s.deferred), deferred: rows.filter(s => s.deferred && !s.archived), archive: rows.filter(s => s.archived) });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const SMART = 'wizard/smart-inbox';
function shell({ tweaks = SMART, threads = THREADS(), sent = SENT(), agent = '' } = {}) {
  // (the Classic desktop: on the phone and in AI apps the AI chats pill bar, wizard-ux issue 2235, names Sent's second section Done)
  const ctx = { console, Date, Map, Set, structuredClone, document: { documentElement: { dataset: { tweaks, shell: 'desktop' } }, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {}; ctx.WizCore = { chatsParts: {} };
  modelContext(ctx);
  const st = { ok: true, gone: false, rows: sent, next: null };
  const corrections = [];
  const LIVE = { ok: true, sessionsFor: () => threads.filter(s => !s.hidden), session: id => threads.find(s => s.id === id) || null, cardAt: s => iso(s.at), workGroups: rows => groups(rows || threads), quietReply: quiet, onChange() {},
    agentInbox: { records: () => [{ id: rid('a'), title: 'Call mom', thread: 'worker-a' }], needs: () => [] },
    sentLog: { state: () => st, fresh() {}, read: async () => st, correct: async (id, should) => { corrections.push([id, should]); return { changed: true, row: null }; } } };
  for (const f of ['chats-ready.js', 'chats-inboxrows.js', 'chats-sent.js']) vm.runInContext(read('web/core/' + f), ctx);
  ctx.WizCore.chatsParts.ready({ actNeeds: needs, actUnread: unread, CH: {}, chanAt: s => s.at, elOf: () => null, H: { root: () => ({ querySelectorAll: () => [] }) }, LIST_PLACE_KEY: 'k', LIST_PLACE_TTL: 1, listPlace: () => null, listSig: () => '', LIVE, W: {} });
  const ib = ctx.WizCore.chatsParts.inboxrows({ actMark: s => s.status === 'running' ? 'working' : needs(s) ? 'needs' : '', actNeeds: needs, actUnread: unread, AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => typeof t === 'number' ? 'n' : '3m', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }), chanStore: () => null, chatVars: { secOpen: {} }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc, isWorking: s => s.status === 'running', LIVE,
    noteAt: () => 0, noteRow: () => '', renderChatList() {}, rowAgent: () => 'hermes', spacesOf: () => [], threadAct() {}, toast() {}, W: {}, winAgent: () => '' });
  const W = { main: { id: 'main', thread: null, agent } }, CH = { main: { sent: true } }, chatVars = { chanView: 'activity', secOpen: {}, rowSheet: null };
  const sheet = { html: '<div class="ch-sheet-t">T</div>', insertAdjacentHTML(where, h) { this.html = where === 'afterend' ? this.html + h : h + this.html; } };
  const listEl = { html: '', insertAdjacentHTML(_, h) { this.html += h; }, querySelectorAll: () => [], querySelector: q => q === '.ch-sheet .ch-sheet-b' ? { querySelector: () => sheet, insertAdjacentHTML: (w, h) => { sheet.html = h + sheet.html; } } : null };
  const p = ctx.WizCore.chatsParts.sent({ ago: t => typeof t === 'number' ? 'n' : '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), closeRowSheet: () => { chatVars.rowSheet = null; }, elOf: () => listEl, esc, H: { win: id => W[id] },
    ibMark: ib.ibMark, ibRow: ib.ibRow, ibTagFace: ib.ibTagFace, ibThreadRow: ib.ibThreadRow, LIVE, openChat() {}, renderChatList() {}, rerenderList() {}, toast() {}, W, winAgent: w => w.agent || '' });
  const inbox = () => J((ctx.WizCore.inboxIds(LIVE) ? [...ctx.WizCore.inboxIds(LIVE)] : []).sort());
  const body = () => p.sentBody(W.main);
  // The threads the Sent rows open (a thread row's data-chopen, a not-yet-loaded one's data-chsentthread).
  const sentList = () => [...body().matchAll(/<button type="button" data-part="thread-row"[^>]*?(?:data-chopen="([^"]+)"|data-chsent="[^"]+" data-chsentthread="([^"]+)")/g)].map(m => m[1] || m[2]);
  return { ctx, LIVE, st, threads, inbox, body, sentList, p, W, ib, sheet, corrections, chatVars };
}
const rowsOf = html => [...html.matchAll(/<div class="ch-row-wrap ch-ib-wrap[^"]*"[\s\S]*?<\/button><\/div>/g)].map(m => m[0]);

// owner-correction: humanitylabs-org/wizard-ux#1880 · 2026-11-26 · "The same thread moves to the sent box or the inbox, depending on whether it needs my attention."
test('James: Sent lists threads; Inbox ∩ Sent = ∅ by thread id, and every thread he sent into is in one of them', () => {
  const s = shell();
  const inbox = s.inbox(), sent = s.sentList();
  assert.deepEqual(inbox.filter(id => sent.includes(id)), [], 'Inbox ∩ Sent = ∅');
  assert.deepEqual(inbox, ['flight', 'mac'], 'Inbox: the needs-you thread and the answer he asked for');
  assert.deepEqual(sent, ['send:' + sid('7'), 'run', 'trip', 'rec:' + rid('a')], 'Sent: newest first, one row per thread (a send still being routed and a background task by their own key)');
  assert.equal(new Set(sent).size, sent.length, 'no thread twice');
  assert.ok(!sent.includes('old') && !sent.includes('nap'), 'archived and snoozed threads stay in Archived / Snoozed');
});

// owner-correction: humanitylabs-org/wizard-ux#1880 · 2026-11-26 · "Right now the sent box is just putting a random title, and it's not clear what thread this is part of."
test('James: a thread with three sends is one Sent row, the same row Inbox draws for it (title, avatar, last message, time), never his words as the title', () => {
  const s = shell();
  const rows = rowsOf(s.body());
  const trip = rows.filter(r => r.includes('data-chopen="trip"'));
  assert.equal(trip.length, 1, 'three sends, one row');
  assert.match(trip[0], /<b class="ch-ib-t">Lyon trip<\/b>/, 'the thread\'s own title');
  assert.match(trip[0], / aria-description="Booked: the 9:04 train, seat 42\."/, 'its last message (the row\'s description since slim rows, issue 2225)');
  for (const words of ['Thanks, that works', 'Take the earlier one', 'Find the cheapest train']) assert.ok(!s.body().includes(words), 'no send as a row: ' + words);
  // Identical to the Inbox row for the same thread: the Inbox renderer's output, only Sent's key for the sheet added.
  // Sent never carries the unread-look class (wizard-ux#3278: that's Inbox's look, not Sent's).
  const inboxRow = s.ib.ibThreadRow(s.threads.find(t => t.id === 'trip'), 0).replace(/ ch-ib-c[ur]/, '');
  assert.equal(trip[0].replace(' ch-st-wrap', '').replace(' ch-st-row', '').replace(' data-chsentthread="trip"', ''), inboxRow, 'the same row as Inbox');
  assert.match(trip[0], /data-chopen="trip"[^>]* aria-haspopup="dialog"/, 'Archive from its hold / swipe sheet, as in Inbox (issue 2225: no row button)');
});

test('Working while it runs, Processed when done, each under Inbox\'s section header; no "in Inbox" status anywhere', () => {
  const s = shell();
  const html = s.body();
  const secs = [...html.matchAll(/<section class="ch-sec ch-act ch-ib ch-sr ch-st open" data-sec="(\w+)"><button class="ch-sec-h" data-sectoggle="\1" aria-expanded="true"><span>(\w+)<\/span><small>(\d+)<\/small>/g)].map(m => [m[2], +m[3]]);
  assert.deepEqual(secs, [['Working', 2], ['Processed', 2]]);
  assert.doesNotMatch(html, /in Inbox/);
  const run = rowsOf(html).find(r => r.includes('data-chopen="run"'));
  assert.match(run, /<i class="ch-sm-w"[^>]*><svg class="ch-sm-arc"/, 'the open arc while it runs (status marks, issue 2354)');
});

test('a thread moves: needs you takes it out of Sent into Inbox, done quietly brings it back, with no reload', () => {
  const s = shell();
  const t = s.threads.find(x => x.id === 'trip');
  t.attention = { state: 'needs_you', ask: 'The 9:04 is sold out. Take the 9:34?' }; delete t.quietReply;
  s.st.rows = s.st.rows.map(r => r.id === sid('2') ? { ...r, state: 'needs_you', quiet: false } : r);
  assert.ok(s.inbox().includes('trip') && !s.sentList().includes('trip'), 'needs him: Inbox only');
  t.attention = { state: 'fyi', ask: 'Booked.' }; t.quietReply = true;
  s.st.rows = s.st.rows.map(r => r.id === sid('2') ? { ...r, state: 'done', quiet: true } : r);
  assert.ok(!s.inbox().includes('trip') && s.sentList().includes('trip'), 'nothing for him: Sent only');
});

test('a thread not loaded yet (background task, hidden worker) is still a row: its task\'s title, its own key; a send being routed shows its words', () => {
  const s = shell();
  const rows = rowsOf(s.body());
  const task = rows.find(r => r.includes(`data-chsentthread="rec:${rid('a')}"`));
  assert.match(task, /<b class="ch-ib-t">Call mom<\/b>/, 'the task record\'s title');
  assert.match(task, /Ran quietly · Done/, 'where it went and what happened as the small line');
  const routing = rows.find(r => r.includes(`data-chsentthread="send:${sid('7')}"`));
  assert.match(routing, /Remind me about the dentist/);
  // A hidden worker the shell has read by id, still running: its own title and last message.
  s.threads.push({ id: 'worker-b', hidden: true, title: 'Plants', status: 'completed', at: NOW, preview: 'Watered reminder set for 6pm.' });
  s.st.rows.push(sentRow({ id: sid('b'), at: NOW - 0.01 * H, route: 'dump', state: 'running', thread: 'worker-b', text: 'Remind me to water the plants' }));
  const w = rowsOf(s.body()).find(r => r.includes('data-chsentthread="worker-b"'));
  assert.match(w, /<b class="ch-ib-t">Plants<\/b>/); assert.match(w, / aria-description="Watered reminder set for 6pm\."/);
  // Issue 2187: once its task is done, a hidden thread is not in Sent.
  s.st.rows.at(-1).state = 'done';
  assert.equal(rowsOf(s.body()).find(r => r.includes('data-chsentthread="worker-b"')), undefined);
});

test('his sends stay reachable in the row\'s actions sheet: "Sent from you" lists the thread\'s sends with the corrections', async () => {
  const s = shell();
  assert.equal(s.p.sentSends('main', 'trip'), true);
  const h = s.sheet.html;
  assert.match(h, /Sent from you · 3/);
  const items = [...h.matchAll(/<li data-sentid="([^"]+)"><b>([^<]+)<\/b>/g)].map(m => m[2]);
  assert.deepEqual(items, ['Thanks, that works', 'Take the earlier one', 'Find the cheapest train to Lyon on Saturday'], 'newest first');
  assert.match(h, new RegExp(`data-rssentfix="quiet" data-id="${sid('8')}"`), 'the corrections for the newest send that went somewhere');
  const btn = { dataset: { rssentfix: 'reply', id: sid('8') }, disabled: false };
  s.p.sentClick({ target: { closest: q => q === '[data-rssentfix]' ? btn : null } }, 'main', s.W.main);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(s.corrections, [[sid('8'), true]], 'the correction posts for that send');
});

test('the Sent tab is the main agent\'s list only (routed agents: host-profile, container, restricted have none)', () => {
  for (const agent of ['host-profile', 'container', 'restricted']) assert.equal(shell({ agent }).p.sentTabsOn({ id: 'main', thread: null, agent }), false, agent);
  assert.equal(shell().p.sentTabsOn({ id: 'main', thread: null, agent: '' }), true);
});

test('no switch: Sent is threads for everyone, a saved wizard/sent-threads choice changes nothing, Inbox placement as before', () => {
  const none = shell({ tweaks: '' }), base = none.body();
  assert.equal(none.p.sentThreadsOn, undefined, 'no switch to read');
  assert.match(base, /ch-st-row|data-chsentthread/, 'thread rows with no tweak on');
  assert.doesNotMatch(base, /class="ch-sent-row|data-chsentopen=|data-chsentfilter|data-chsentback/, 'no card per send, no filter, no back row');
  assert.equal(none.p.sentSends('main', 'trip'), true, 'the sends block in the sheet');
  for (const tweaks of ['wizard/sent-threads', 'wizard/inbox-until-archived', 'wizard/sent-rows']) {
    const other = shell({ tweaks });
    assert.equal(other.body(), base, 'the same Sent with ' + tweaks);
    assert.deepEqual(other.inbox(), none.inbox(), 'the same Inbox with ' + tweaks);
  }
  assert.equal(none.ctx.WizCore.inboxKeep, undefined, 'no switch read left (Inbox until archived, issue 1810, on for everyone)');
});

test('model: sentThreads groups by thread, then record, then the send; newest first', () => {
  const M = modelContext({}).WizChatsListModel;
  assert.equal(M.sentThreadsOn, undefined, 'no switch in the model');
  const g = M.sentThreads([sentRow({ id: 'a', at: 1, thread: 't' }), sentRow({ id: 'b', at: 3, thread: 't', state: 'running' }), sentRow({ id: 'c', at: 2, record: 'r' }), sentRow({ id: 'd', at: 4 })], new Set(), { now: 5 });
  assert.deepEqual(J(g.map(x => [x.key, x.sends.map(r => r.id), x.working])), [['send:d', ['d'], false], ['t', ['b', 'a'], true], ['rec:r', ['c'], false]]);
  assert.deepEqual(J(M.sentThreads([sentRow({ id: 'a', at: 1, thread: 't' }), sentRow({ id: 'c', at: 2, record: 'r' })], new Set(['t', 'r'])).map(x => x.key)), [], 'Inbox ids leave out');
});

test('Smart inbox off (wizard-ux issue 1962): nothing leaves Inbox, Sent still lists every thread he sent into (a thread can be in both), and no routing corrections', () => {
  const s = shell({ tweaks: '' });
  s.LIVE.quietReply = () => false; // live.js: the quiet mark counts only with Smart inbox on
  const inbox = s.inbox(), sent = s.sentList();
  assert.deepEqual(inbox, ['flight', 'mac', 'run', 'trip'], 'every live thread with agent activity (and the run, in Working) is in Inbox');
  assert.deepEqual(sent, ['send:' + sid('7'), 'run', 'trip', 'mac', 'flight', 'rec:' + rid('a')], 'Sent lists every thread he sent into, Inbox or not');
  assert.equal(s.p.sentSends('main', 'trip'), true);
  assert.match(s.sheet.html, /Sent from you · 3/);
  assert.doesNotMatch(s.sheet.html, /Should have replied|Didn’t need a reply/, 'no routing corrections with Smart inbox off');
});

// owner-correction: humanitylabs-org/wizard-ux#2187 · 2026-11-30 · "when I go to the sent box, there's still 39 threads in processed. So part of this cleanup is supposed to clean up the sent box, right? So why is that not getting done?"
test('issue 2187: a thread the box marks archived or hidden is not in Sent, also when the list never loaded it; a running background task stays under Working', () => {
  const M = modelContext({}).WizChatsListModel;
  const rows = [
    sentRow({ id: 'open', at: 50, state: 'done', thread: 'open' }),
    sentRow({ id: 'arch1', at: 40, state: 'done', thread: 'old-archived', threadArchived: true }),
    sentRow({ id: 'arch2', at: 30, state: 'done', thread: 'old-archived', threadArchived: true }),
    sentRow({ id: 'helper', at: 20, route: 'dump', state: 'done', thread: 'helper', record: rid('h'), threadHidden: true }),
    sentRow({ id: 'bg', at: 60, route: 'dump', state: 'running', thread: 'bg', record: rid('b'), threadHidden: true }),
    sentRow({ id: 'restored', at: 10, state: 'done', thread: 'restored', threadArchived: true }),
  ];
  const listed = { open: { id: 'open' }, restored: { id: 'restored', archived: false } };
  const g = M.sentThreads(rows, new Set(), { session: id => listed[id] || null });
  assert.deepEqual(J(g.map(x => [x.key, x.working])), [['bg', true], ['open', false], ['restored', false]], 'Processed holds only the open threads; the running background task is in Working');
  // The shell's own row wins: a hidden thread it loaded leaves once done, an archived one it loaded leaves too.
  const own = M.sentThreads([sentRow({ id: 'x', at: 1, state: 'done', thread: 'x' }), sentRow({ id: 'y', at: 2, state: 'done', thread: 'y' })], new Set(), { session: id => ({ x: { id: 'x', hidden: true }, y: { id: 'y', archived: true } })[id] });
  assert.deepEqual(J(own.map(x => x.key)), []);
  // A routed agent's row with the same id never overrides the box's mark (the box marks only main-agent threads).
  const twin = M.sentThreads([sentRow({ id: 'z', at: 1, state: 'done', thread: 'z', threadArchived: true }), sentRow({ id: 'w', at: 2, state: 'done', thread: 'w', threadHidden: true })], new Set(),
    { session: id => ({ id, agent: 'private-synthetic', archived: false, hidden: false }), main: s => !s.agent });
  assert.deepEqual(J(twin.map(x => x.key)), []);
  // An older box sends no marks: every group as before.
  assert.deepEqual(J(M.sentThreads(rows.map(r => ({ ...r, threadArchived: false, threadHidden: false })), new Set(), {}).map(x => x.key)), ['bg', 'open', 'old-archived', 'helper', 'restored']);
});

test('issue 2187: the Sent log reader keeps the box\'s thread_archived / thread_hidden marks (absent: false)', async () => {
  const { withLiveParts } = await import('./fixtures/live-parts.mjs');
  const { between } = await import('./fixtures/source-slice.mjs');
  const live = withLiveParts(read('web/live.js'));
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(between(live, '  /* ---- sent log (wizard-ux issue 1778)', '/* ---- end sent log ---- */') + '\nthis.sentLog = sentLog;', ctx);
  const base = { at: 5, source: 'orb', text: 'Synthetic', route: 'agent', decided_by: 'model', rules_matched: [], state: 'done' };
  const json = { rows: [{ ...base, id: sid('a'), thread_id: 'wizard_a', thread_archived: true }, { ...base, id: sid('b'), thread_id: 'wizard_b', thread_hidden: true }, { ...base, id: sid('c'), thread_id: 'wizard_c', thread_archived: 'yes' }] };
  const s = await ctx.sentLog({ req: async () => ({ json: async () => json }), emit() {} }).read();
  assert.deepEqual(J(s.rows.map(r => [r.thread, r.threadArchived === true, r.threadHidden === true, 'threadArchived' in r || 'threadHidden' in r])), [['wizard_a', true, false, true], ['wizard_b', false, true, true], ['wizard_c', false, false, false]], 'only a true mark is kept; an unmarked row is exactly as before');
});

test('issue 2254: a routed agent\'s thread (Philosopher, Private) the box marks archived or hidden leaves Sent; that agent\'s own row wins, another agent\'s never does', () => {
  const M = modelContext({}).WizChatsListModel;
  const P = 'philosopher-synthetic', V = 'private-synthetic';
  const rows = [
    sentRow({ id: 'phil', at: 50, state: 'done', thread: 'phil', agent: P, threadArchived: true }),
    sentRow({ id: 'rec', at: 40, state: 'done', thread: 'rec', agent: V, threadHidden: true }),
    sentRow({ id: 'open', at: 30, state: 'done', thread: 'open', agent: P }),
    sentRow({ id: 'back', at: 20, state: 'done', thread: 'back', agent: P, threadArchived: true }),
    sentRow({ id: 'main', at: 10, state: 'done', thread: 'dot' }),
  ];
  // Not loaded (past the agent's newest 50 archived, hidden, or a sealed home): the box's mark decides.
  const listed = { open: { id: 'open', agent: P }, back: { id: 'back', agent: P, archived: false }, dot: { id: 'dot' } };
  const owner = s => s?.agent || '';
  const g = M.sentThreads(rows, new Set(), { session: id => listed[id] || null, owner, main: s => !s.agent });
  assert.deepEqual(J(g.map(x => x.thread)), ['open', 'back', 'dot'], 'archived and hidden routed threads are out; one that agent\'s own list shows restored stays');
  // Archived from the Sent row: the shell's own row says so at once, before any box read.
  listed.open.archived = true;
  assert.deepEqual(J(M.sentThreads(rows, new Set(), { session: id => listed[id] || null, owner, main: s => !s.agent }).map(x => x.thread)), ['back', 'dot']);
  // A main-agent row with the same id as a routed thread never overrides the routed thread's mark.
  const twin = M.sentThreads([rows[0]], new Set(), { session: id => ({ id, archived: false }), owner, main: s => !s.agent });
  assert.deepEqual(J(twin.map(x => x.key)), []);
  // Main and a routed agent with the same thread id are two groups: the routed one's mark never takes the main one out.
  const both = M.sentThreads([rows[0], sentRow({ id: 'phil-main', at: 70, state: 'done', thread: 'phil' })], new Set(), { session: (id, a) => a ? { id, agent: a, archived: true } : { id }, owner, main: s => !s.agent });
  assert.deepEqual(J(both.map(x => [x.key, x.agent])), [['phil', '']]);
  assert.equal(M.sentKey(rows[0]), 'phil@' + P);
  // The main "." thread: archived or hidden (and done), it leaves like any main thread.
  assert.deepEqual(J(M.sentThreads([rows[4]], new Set(), { session: () => ({ id: 'dot', title: '.', archived: true }), owner }).map(x => x.key)), []);
  assert.deepEqual(J(M.sentThreads([{ ...rows[4], threadHidden: true }], new Set(), { owner }).map(x => x.key)), []);
});

test('issue 2254: the Sent log reader keeps the routed agent of a row (main: none)', async () => {
  const { withLiveParts } = await import('./fixtures/live-parts.mjs');
  const { between } = await import('./fixtures/source-slice.mjs');
  const live = withLiveParts(read('web/live.js'));
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(between(live, '  /* ---- sent log (wizard-ux issue 1778)', '/* ---- end sent log ---- */') + '\nthis.sentLog = sentLog;', ctx);
  const base = { at: 5, source: 'orb', text: 'Synthetic', route: 'agent', decided_by: 'model', rules_matched: [], state: 'done' };
  const json = { rows: [{ ...base, id: sid('a'), thread_id: 'wizard_a', agent_id: 'philosopher-synthetic', thread_archived: true }, { ...base, id: sid('b'), thread_id: 'wizard_b', agent_id: 'hermes' }, { ...base, id: sid('c'), thread_id: 'wizard_c' }, { ...base, id: sid('d'), thread_id: 'wizard_d', agent_id: '<bad id>' }] };
  const log = ctx.sentLog({ req: async () => ({ json: async () => json }), emit() {} }), s = await log.read();
  assert.deepEqual(J(s.rows.map(r => [r.thread, r.agent || '', r.threadArchived === true])), [['wizard_a', 'philosopher-synthetic', true], ['wizard_b', '', false], ['wizard_c', '', false], ['wizard_d', '', false]]);
  // Archived here: only that agent's rows of that thread are marked at once.
  json.rows.push({ ...base, id: sid('e'), thread_id: 'wizard_c', agent_id: 'philosopher-synthetic' });
  await log.read(); log.archived('wizard_c', '');
  assert.deepEqual(J(log.state().rows.filter(r => r.thread === 'wizard_c').map(r => [r.agent || '', r.threadArchived === true])), [['', true], ['philosopher-synthetic', false]]);
});

// owner-correction: humanitylabs-org/wizard-ux#2298 · 2026-12-02 · "So please clean and clear up that remaining one. Make sure 'Show Older' doesn't appear if there's no older threads to display."
test('James (issue 2298): a stray capture with no thread and no record leaves Sent; Show older shows only while a tap adds a row', async () => {
  const M = modelContext({}).WizChatsListModel, T = 1_000_000_000, MIN = 60e3;
  // The model: his "." from 3 days ago, a fresh "…", a minute-old capture still being routed, and old sends that did land.
  const keys = M.sentThreads([
    sentRow({ id: 'dot', at: T - 3 * 24 * 60 * MIN, text: '.', route: 'agent', state: 'unknown' }),
    sentRow({ id: 'ell', at: T - 0.5 * MIN, text: '…', route: null, state: 'routing' }),
    sentRow({ id: 'new', at: T - MIN, text: 'Remind me about the dentist', route: null, state: 'routing' }),
    sentRow({ id: 'old', at: T - 20 * MIN, text: 'Words that never got a thread', state: 'done' }),
    sentRow({ id: 'thr', at: T - 3 * 24 * 60 * MIN, thread: 't', text: '.' }),
    sentRow({ id: 'rec', at: T - 3 * 24 * 60 * MIN, record: 'r', text: 'Note' }),
  ], new Set(), { now: T }).map(g => g.key);
  assert.deepEqual(J(keys), ['send:new', 'rec:r', 't'], 'only what opens stays, and a capture still being routed');
  // The shell: Sent as he sees it. The box has an older page; it adds no new thread, so no Show older and it is taken in.
  const s = shell({ tweaks: '' }); s.ctx.setTimeout = setTimeout;
  const tick = () => new Promise(r => setTimeout(r, 0));
  const older = [sentRow({ id: sid('d'), at: NOW - 30 * H, thread: 'trip', state: 'done', text: 'Older trip words' }), sentRow({ id: sid('e'), at: NOW - 72 * H, text: '.', state: 'unknown' })];
  let reads = 0;
  Object.assign(s.st, { next: sid('0'), ahead: null });
  s.LIVE.sentLog.peek = async () => { reads++; s.st.ahead = { after: s.st.next, rows: older, next: null }; return s.st.ahead; };
  s.LIVE.sentLog.more = async () => { s.st.rows = s.st.rows.concat(s.st.ahead.rows); s.st.next = s.st.ahead.next; s.st.ahead = null; return s.st; };
  const before = s.sentList();
  assert.doesNotMatch(s.body(), /data-chsentmore/, 'no button while the older page is read');
  await tick(); await tick();
  assert.equal(reads, 1, 'the older page is read ahead');
  assert.doesNotMatch(s.body(), /data-chsentmore/, 'it adds no thread: no Show older');
  await tick(); await tick();
  assert.equal(s.st.next, null, 'taken in quietly: nothing older left');
  assert.deepEqual(s.sentList(), before, 'the list is the same, with no "." row');
  assert.doesNotMatch(s.body(), new RegExp('data-chsentmore|' + sid('e')));
  // An older page with a thread not listed yet: Show older shows.
  const t = shell({ tweaks: '' }); t.ctx.setTimeout = setTimeout;
  Object.assign(t.st, { next: sid('0'), ahead: { after: sid('0'), rows: [sentRow({ id: sid('f'), at: NOW - 80 * H, thread: 'garden', state: 'done', text: 'Plan the garden' })], next: null } });
  t.LIVE.sentLog.peek = async () => t.st.ahead;
  assert.match(t.body(), /data-chsentmore/, 'Show older while a tap adds a row');
  // A page that couldn't be read keeps the button (as before).
  t.st.ahead = { after: sid('0'), rows: [], next: sid('0'), failed: true };
  assert.match(t.body(), /data-chsentmore/);
});

// owner-correction: humanitylabs-org/wizard-ux#2904 · 2026-12-14 · "The mark should appear as soon as the conversation shows Working."
test('issue 2904: a send whose own row is not loaded is Working in Sent while its chat is (the row the chat reads, or a send still on its way)', () => {
  const threads = [...THREADS(), { id: 'garden', title: 'Garden beds', status: 'running', at: NOW - 0.01 * H, messageCount: 1, preview: 'Plan the garden beds', previewRole: 'user' }];
  // The box filed the new send under a routed agent whose list isn't loaded, before its turn was admitted (state unknown).
  const sent = [sentRow({ id: sid('g'), at: NOW - 0.01 * H, state: 'unknown', thread: 'garden', agent: 'scout', text: 'Plan the garden beds' }),
    // Another send still being delivered from this device: no row anywhere yet, the box doesn't know its turn.
    sentRow({ id: sid('h'), at: NOW - 0.011 * H, state: 'unknown', thread: 'hedge', text: 'Trim the hedge' }), ...SENT()];
  const s = shell({ threads, sent });
  const OUTBOX = [{ id: 'o1', sessionId: 'hedge', kind: 'new', state: 'sending' }];
  s.ctx.WosOutbox = { forThread: id => OUTBOX.filter(it => it.sessionId === id) };
  const rowOf = key => rowsOf(s.body()).find(r => r.includes(`data-chsentthread="${key}"`)) || '';
  const arc = /<i class="ch-sm-w"[^>]*><svg class="ch-sm-arc"/;
  assert.match(rowOf('garden@scout'), arc, 'the chat the owner sees for it runs: the arc beside its time');
  assert.match(rowOf('hedge'), arc, 'its send is still being delivered: the arc');
  assert.match(s.body(), /data-sec="sentWorking"[\s\S]*garden@scout[\s\S]*data-sec="sentProcessed"/, 'under Working, not Processed');
  // Delivered, the box hasn't listed its run yet: the chat still says Working (PEND_ON), so does Sent.
  OUTBOX[0].state = 'sent';
  assert.match(rowOf('hedge'), arc, 'delivered, run not listed yet: still the arc');
  // The run ends: no arc. The box lists the hedge chat, done: its row answers, not the send left in the outbox.
  threads.find(x => x.id === 'garden').status = 'completed';
  threads.push({ id: 'hedge', title: 'Trim the hedge', status: 'completed', at: NOW - 0.011 * H, messageCount: 2, preview: 'Trimmed.', previewRole: 'assistant' });
  assert.doesNotMatch(rowOf('garden@scout'), arc);
  assert.doesNotMatch(rowOf('hedge'), arc);
  // A send that failed or is held is not Working.
  threads.pop(); OUTBOX[0].state = 'failed';
  assert.doesNotMatch(rowOf('hedge'), arc);
  // An archived row never makes it Working.
  Object.assign(threads.find(x => x.id === 'garden'), { status: 'running', archived: true });
  assert.doesNotMatch(rowOf('garden@scout'), arc);
});
test('issue 2904 model: sentThreads asks `live` only for a thread with no row of its own', () => {
  const M = modelContext({}).WizChatsListModel;
  const asked = [];
  const live = id => { asked.push(id); return id === 'a'; };
  const g = M.sentThreads([sentRow({ id: 'x', at: 1, thread: 'a', state: 'unknown' }), sentRow({ id: 'y', at: 2, thread: 'b', state: 'unknown' }), sentRow({ id: 'z', at: 3, thread: 'c', state: 'unknown' })], new Set(),
    { session: id => id === 'c' ? { id: 'c', status: 'completed' } : null, working: () => false, live, now: 4 });
  assert.deepEqual(J(g.map(x => [x.thread, x.working])), [['c', false], ['b', false], ['a', true]]);
  assert.deepEqual(asked.sort(), ['a', 'b'], 'a thread with its own row keeps that row\'s answer');
  assert.equal(M.sentThreads([sentRow({ id: 'x', at: 1, thread: 'a', state: 'unknown' })], new Set(), { now: 2 })[0].working, false, 'no `live`: as before');
});
