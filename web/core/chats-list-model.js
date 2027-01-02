/* Pure Chats list model. No DOM, storage, clocks or I/O: adapters supply facts.
 * Classic scripts and ES layouts share this one instance; renderers own their markup. */
(function (root) {
  'use strict';
  if (root.WizChatsListModel) return; // also imported by ES layouts after classic boot
const STATES = [['needs', 'Needs you'], ['approval', 'Needs approval'], ['failed', 'Error'], ['check', 'Your call'], ['fyi', 'FYI'], ['done', 'Done'], ['deferred', 'Snoozed'], ['none', 'Ready']];
const KNOWN = new Set(STATES.map(s => s[0]));
/** One row's status: the shell's own (row.state), else what the row says (needs / a note). */
function stateOf(r) {
  const s = r && typeof r.state === 'string' ? r.state : '';
  if (KNOWN.has(s)) return s;
  if (r?.note && r.snoozed) return 'deferred';   // round 18: a read (kept) notification sits with the snoozed, as in stock
  return r?.needs ? 'needs' : r?.note ? 'fyi' : 'none';
}
/** Ready grouped by status in STATES order: [{ state, word, rows }], empty groups left out. */
function stateGroups(rows) {
  const by = new Map(STATES.map(([k]) => [k, []]));
  for (const r of rows || []) by.get(stateOf(r)).push(r);
  return STATES.map(([state, word]) => ({ state, word, rows: by.get(state) })).filter(g => g.rows.length);
}
const READY_SORTS = Object.freeze([['priority', 'Priority'], ['newest', 'Newest'], ['oldest', 'Oldest']]);
const sortOf = o => o === 'newest' || o === 'oldest' ? o : 'priority';
const PRIORITY_TIP = 'Priority: needs approval first, then Needs you, Your call, FYI, Done, then the rest; newest first within each. ' +
  'Notifications rank by their own priority (4–5 with Needs you, 3 with Your call, the rest with FYI).';
const atOf = r => Date.parse(r?.at) || 0;
/** A row's Priority rank (stock live.js readyRank: 0 approval, 1 needs you, 2 your call, 3 FYI, 4 done, 5 no status,
 * 9 snoozed at the bottom); the shell sends it as row.rank, else it is read from the row's status. */
function rankOf(r) {
  if (Number.isFinite(r?.rank)) return r.rank;
  if (r?.note) return r.needs ? 1 : 3;
  return { approval: 0, needs: 1, failed: 1, check: 2, fyi: 3, done: 4, deferred: 9 }[r?.state] ?? 5;
}
/** Ready in the chosen order (pure). Newest / Oldest: approvals first and snoozed last (stock's pins), time in
 * between; Priority: by rank, newest first inside each. Read notifications last, newest first (Oldest: oldest). */
const compareTime = (a, b, order) => (order === 'oldest' ? atOf(a) - atOf(b) : atOf(b) - atOf(a)) || String(a.sortTitle ?? a.title ?? '').localeCompare(String(b.sortTitle ?? b.title ?? ''));
const WORKING_SORTS = Object.freeze([['alphabetical', 'A to Z'], ['newest', 'Newest first'], ['oldest', 'Oldest first']]);
const workingOrderOf = o => o === 'newest' || o === 'oldest' ? o : 'alphabetical';
const workingTitle = r => String(r?.title || 'New chat');
// Older/imported running sessions may lack request timestamps. Keep Ready's
// card clock unchanged, but still make Working's time choices meaningful.
const workingAt = (s, live) => live.cardAt?.(s) || [s.updatedAt, s.createdAt].find(v => Number.isFinite(Date.parse(v ?? ''))) || '';
const workingCollator = new Intl.Collator(undefined, { sensitivity: 'base' });
/** Working is independent of Ready: visible titles A to Z by default, newest ties.
 * Pins remain first where a surface includes them; no attention/snooze priority. */
function workingSort(rows, order) {
  const o = workingOrderOf(order);
  return (rows || []).slice().sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)
    || (o === 'alphabetical' ? workingCollator.compare(workingTitle(a), workingTitle(b)) || atOf(b) - atOf(a) : compareTime(a, b, o)));
}
function readySort(rows, order) {
  const o = sortOf(order), list = (rows || []).slice(), later = list.filter(r => r.note && r.snoozed), main = list.filter(r => !(r.note && r.snoozed));
  const t = (a, b) => compareTime(a, b, o);
  const pin = r => { const k = rankOf(r); return k === 0 ? 0 : k === 9 ? 2 : 1; };
  main.sort(o === 'priority' ? (a, b) => rankOf(a) - rankOf(b) || t(a, b) : (a, b) => pin(a) - pin(b) || t(a, b));
  later.sort(t);
  return [...main, ...later];
}
/** Round 18 item 4 (Miguel, 3 Nov 2026: the open sidebar built on the folded rail): Ready grouped by status exactly
 * as the rail counts it (stateGroups: STATES order), each group's rows in the chosen order (group first, then the sort
 * inside it); plain chats last under 'No status'. [{ state, word, rows }]. Pure. */
function readyGroups(rows, order) {
  return stateGroups(rows).map(g => ({ ...g, word: g.state === 'none' ? 'No status' : g.word, rows: readySort(g.rows, order) }));
}
/** Round 24c (Miguel, 4 Nov 2026: "they should be one and the same, just use project"): Ready grouped by each chat's
 * project, the part of its title before ' · ' ("WizardOS · Hotkeys" → WizardOS), a sub-header per project, its rows
 * in the chosen order. Projects with something waiting on him first, then the bigger ones, then A–Z; notifications
 * under 'Notifications' and titles with no project under 'Other', both last. [{ state: 'proj:<name>', word, rows }]. Pure. */
const NOTES_PROJECT = 'Notifications', NO_PROJECT = 'Other';
const projectOf = r => {
  if (r?.note) return NOTES_PROJECT;
  const t = String(r?.title || '').replace(/\s+/g, ' ').trim(), i = t.indexOf('·');
  return (i > 0 ? t.slice(0, i).trim() : '') || NO_PROJECT;
};
/** round 26 (Miguel, 4 Nov 2026: the project shows once, on its group's header): a row's title under a By project
 * header, without its 'Project ·' part ("WizardOS · Hotkeys" → Hotkeys); titles with no project stay whole. Pure. */
const titleInProject = r => {
  const t = String(r?.title || ''), i = t.indexOf('·');
  if (r?.note || i <= 0 || !t.slice(0, i).trim()) return t;
  return t.slice(i + 1).trim() || t;
};
function projectGroups(rows, order) {
  const by = new Map();
  for (const r of rows || []) { const k = projectOf(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  const tail = k => k === NO_PROJECT ? 2 : k === NOTES_PROJECT ? 1 : 0, waits = k => by.get(k).filter(r => rankOf(r) <= 1).length;
  return [...by.keys()].sort((a, b) => tail(a) - tail(b) || waits(b) - waits(a) || by.get(b).length - by.get(a).length || a.localeCompare(b))
    .map(k => ({ state: 'proj:' + k, word: k, rows: readySort(by.get(k), order) }));
}
/** Ready's grouping: 'status' (sub-headers per status), 'project' (per project) or 'none' (one list in the chosen
 * Sort). Any other value reads as 'none'. */
const GROUP_MODES = Object.freeze([['status', 'By status'], ['project', 'By project'], ['none', 'One list']]);
const groupMode = m => m === 'status' || m === 'project' ? m : 'none';
/** Ready as one list, in the order it is drawn (⌥↓ / ⌥↑ walk exactly this). By status / By project: the groups in
 * turn. One list (James, 4 Nov 2026: "One list, Newest" must read newest first, not Needs you on top): the chosen
 * Sort alone (readySort: stock's pins, approvals first and snoozed last). */
const readyFlat = (rows, order, mode) => {
  const m = groupMode(mode);
  if (m === 'none') return readySort(rows, order);
  return (m === 'project' ? projectGroups(rows, order) : readyGroups(rows, order)).flatMap(g => g.rows);
};
/** The ⌥↓ / ⌥↑ step through a list of ids (stock stepReady): from the one in front, the next / previous, wrapping;
 * from elsewhere, the top. Returns { id, wrapped } (null when the list is empty). */
function readyStep(ids, cur, dir) {
  const n = (ids || []).length; if (!n) return null;
  const i = cur == null ? -1 : ids.indexOf(cur);
  if (i < 0) return { id: ids[0], wrapped: false };
  const j = (i + (dir < 0 ? -1 : 1) + n) % n;
  return { id: ids[j], wrapped: dir > 0 ? j < i : j > i };
}


const sessionTitle = s => s.title || 'New chat';
/** A live controller receipt outranks attention/preview-derived completion. No
 * receipt means no inference: an old run id alone must never pin Working. */
function executionStatus(status, runId, runStatus) {
  if (['waiting_for_approval', 'unknown', 'stopping'].includes(status)) return status;
  return runId && ['submitting', 'queued', 'running', 'stopping'].includes(runStatus) ? runStatus : status;
}
/** An active same-thread follow-up (Agent Service thread-bound watcher, `followUp` on the row) still owes the owner
 * a result, so the chat stays Working after the turn that set it up ended, whatever that turn's status line said
 * (wizard-ux issue 2482). Not while the thread waits on him (needs you, your call, an approval, a recovery): that
 * shows as itself. A completed, failed or stopped watcher leaves the row, and Working with it. */
function followUpWorking(s) {
  if (!s || s.archived || s.followUp?.active !== true || !(Number(s.followUp.count) > 0)) return false;
  // A chat he snoozed stays snoozed; the follow-up's result brings it back on its own (a new turn).
  return !['waiting_for_approval', 'unknown'].includes(s.status) && !['needs_you', 'check'].includes(s.attention?.state) && !deferred(s);
}
/** List lifecycle only: real run/queue, background helper or an owed follow-up, never tracker items.
 * Runtime controls must still use their own run predicate (isRunWorking), not helper or follow-up liveness. */
function isListWorking(s) {
  return isRunWorking(s) || followUpWorking(s);
}
/** Only waiting (wizard-ux issue 3278): an active follow-up keeps the chat Working, but no run, queue or helper goes on
 * right now. Live work wins: the moment the watcher's trigger starts a run this is false. */
function followUpWaiting(s) {
  return updateHeld(s) || (followUpWorking(s) && !isRunWorking(s));
}
/** This device's send into the chat is held while WizardOS updates (live.js pendUpdate, wizard-ux issue 3393) and nothing
 * else runs in it: live.js lays 'submitting' over the box's own status, s.orig. It waits, as a follow-up does. */
function updateHeld(s) {
  if (!s?.pendUpdate || s.archived) return false;
  if (s.synthetic) return true; // a new chat only this device has
  const { orig, ...row } = s;
  return !isRunWorking({ ...row, ...(orig || {}), status: orig ? orig.status : '' });
}
/** isListWorking without the follow-up: a run, queue or background helper actually going on this box now. */
function isRunWorking(s) {
  if (!s || s.archived) return false;
  if (s.background) return true;
  const working = ['submitting', 'queued', 'running', 'stopping'];
  const liveRun = !!s.runId && working.includes(s.lastRunStatus);
  const helper = s.helperStatus;
  // A helper actually running keeps the thread in Working whatever its last run did, including an
  // interrupted/failed one (James, 7 Nov 2026: Ready only when every worker has stopped). The error
  // card stays in the thread; approval and recovery gates keep their own place.
  if (helper?.phase === 'running' && helper.pending > 0 && !['waiting_for_approval', 'unknown'].includes(s.status)) return true;
  // A helper-wait status is not execution evidence once every helper has stopped.
  if (s.waitingOn === 'helper' && !liveRun && helper?.pending === 0 && helper.phase !== 'running'
      && (helper.phase === 'stalled' || helper.failed === true)) return false;
  return working.includes(s.status) && !(s.status === 'queued' && s.queueReason === 'provider_access');
}
/** Project raw sessions once, with the shell's read/actions/attention facts. */
function sessionRow(s, kind, { live, chats, pins } = {}) {
  const fresh = !!live.isNew?.(s), state = chats.stiKind?.(s) || '';
  return { id: s.id, title: sessionTitle(s), kind, at: kind === 'working' ? workingAt(s, live) : live.cardAt?.(s) || '',
    rank: state === 'failed' ? 1 : Number.isFinite(live.readyRank?.(s)) ? live.readyRank(s) : undefined,
    snoozed: !!s.deferred, unread: fresh, pinned: !!(pins?.shown ? pins.shown(s.id, s) : pins?.has(s.id)), // a pin the Inbox made too (issue 2326)
    // (issue 2320: an Inbox row whose helper still runs keeps its needs-you ask and background mark too; a check stays
    // green there, never the amber ask line, issue 2316)
    ...((kind === 'working' ? ['needs_you', 'check'].includes(s.attention?.state) : kind === 'ready' && isListWorking(s) && s.attention?.state === 'needs_you') && s.attention.ask ? { workingAsk: s.attention, background: s.background || '' } : {}),
    needs: s.status === 'waiting_for_approval' || s.attention?.state === 'needs_you', state,
    // its "# channel" while Channels is on (wizard-ux issue 1256: the AI apps sidebar's Activity rows)
    ...(chats.channelOf?.(s) ? { channel: chats.channelOf(s) } : {}),
    // and, for an agent other than the main one, that agent's name after it (wizard-ux issue 1336: "# Chats · Philosopher")
    ...(chats.channelOf?.(s) && chats.agentLabelOf?.(s) ? { agentName: chats.agentLabelOf(s) } : {}),
    // Move to channel… (wizard-ux issue 1292): the same picker as a channel feed's row menu, only while Channels is on
    // Mark done (wizard-ux issue 1317): only while its switch and Channels are on (chats.canMarkDone)
    // A row drawn under Archive only for its age (not archived by him) keeps Restore (wizard-ux issue 2291): the shell's own
    // thread actions offer Archive on an old thread now, since Inbox and Sent keep it until he archives it.
    actions: [...(pins ? ['pin'] : []), 'rename', ...(chats.canMarkDone?.(s) ? ['markdone'] : []), ...(kind === 'ready' && !fresh ? ['unread'] : []), ...(chats.channelOf?.(s) ? ['move'] : []),
      ...((acts => kind === 'archive' && !s.archived && acts.length ? ['restore', 'snooze'] : acts)(chats.threadActions(s, null).filter(a => ['snooze', 'done', 'restore'].includes(a))))] };
}
const deferred = s => !!s.deferred && !s.archived && !(Date.parse(s.lastUserAt) > Date.parse(s.deferredAt));
function sessionList(groups, facts) {
  if (!groups) return null;
  const snoozed = s => deferred(s) && !['waiting_for_approval', 'unknown'].includes(s.status);
  const ready = [...(groups.errors || []), ...(groups.ready || []), ...(groups.yesterday || []), ...(groups.pastWeek || [])];
  const rows = (list, kind) => list.map(s => sessionRow(s, kind, facts));
  return splitSaved({ working: rows(groups.working || [], 'working'), ready: rows(ready.filter(s => !snoozed(s)), 'ready'),
    snoozed: rows([...(groups.deferred || []), ...ready.filter(snoozed)], 'snoozed'), archive: rows((groups.archive || []).slice(0, 200), 'archive') });
}
/** Sends a graceful restart holds (row state 'held', chats.stiKind; wizard-ux issue 1362) leave Working for their own
 * `saved` list, as rows of kind 'saved' with no working marker. The key exists only while there are any. Pure. */
function splitSaved(o) {
  const held = (o.working || []).filter(r => r.state === 'held');
  if (!held.length) return o;
  o.working = o.working.filter(r => r.state !== 'held');
  o.saved = held.map(r => ({ ...r, kind: 'saved', ...(r.mark === 'working' ? { mark: '' } : {}) }));
  return o;
}
/** Raw session rank also used by WizLive's public compatibility helpers. */
function sessionRank(s, { approval = ['waiting_for_approval', 'unknown'].includes(s.status), snoozeLast = false, failed = false } = {}) {
  return snoozeLast && deferred(s) ? 9 : approval ? 0 : deferred(s) ? 9 : failed ? 1 : ({ needs_you: 1, check: 2, fyi: 3, done: 4 }[s.attention?.state] || 5);
}
/** Keep raw payloads outside the row schema so renderers receive their original objects. */
function orderSessions(list, order, { at, rank, state } = {}) {
  return readySort((list || []).map(s => ({ id: s.id, title: sessionTitle(s), at: at(s), rank: rank(s), state: state?.(s), value: s })), order).map(r => r.value);
}
/* Alerts fold in Inbox: everything below Needs you (priority under 4) from one place is one row with its count, the
 * newest on top; a Needs you alert or an already folded group stays its own row. The Inbox list draws these rows and
 * the AI Chats badge counts them, one per row (humanitylabs-org/wizard-ux#3046: five routine alerts from one app were
 * one row in Inbox but 5 on the badge). `at(it)` orders a group (default: its time). */
const noteFolds = it => !!it && !it.group && (Number(it.priority) || 3) < 4;
const noteSource = it => it.app || it.from || 'notifications';
function foldNotes(list, at = it => Number(it.time) || 0) {
  const by = new Map(), out = [];
  for (const it of list || []) { if (!noteFolds(it)) { out.push(it); continue; } const k = noteSource(it); if (!by.has(k)) by.set(k, []); by.get(k).push(it); }
  for (const [k, l] of by) {
    if (l.length < 2) { out.push(l[0]); continue; }
    const items = l.slice().sort((a, b) => at(b) - at(a)), top = items[0];
    out.push(Object.freeze({ ...top, group: k, items, time: top.time, priority: Math.max(...items.map(i => Number(i.priority) || 3)), read: items.every(i => i.read) }));
  }
  return out;
}
// The unread alert rows Inbox draws for these items (unread ones fold among themselves, read ones wait in Snoozed).
const unreadNoteRows = items => foldNotes((items || []).filter(i => i && i.id && !i.archived && !i.read)).length;
const sortNotes = (items, order) => readySort(items.map(n => notificationRow(n)), order).map(r => r.value);
function notificationRow(it, items = it.items || []) {
  const priority = items.length > 1 ? Math.max(...items.map(i => Number(i.priority) || 3)) : Number(it.priority);
  return { id: it.id, title: it.title || '', sortTitle: it.title || '', at: new Date((Number(it.time) || 0) * 1000).toISOString(),
    note: true, snoozed: !!it.read, rank: priority >= 4 ? 1 : priority === 3 ? 2 : 3, value: it };
}
/** Combine sessions and notes before drawing; the same comparator owns both. */
function mixedRows(list, notes, order, facts, { timeOnly = false } = {}) {
  const rows = list.map(s => ({ id: s.id, title: sessionTitle(s), at: facts.at(s), rank: timeOnly ? 9 : facts.rank(s), value: s }));
  const ns = notes.map(n => notificationRow(n));
  if (timeOnly) for (const n of ns) { n.rank = 9; n.snoozed = false; }
  return readySort([...rows, ...ns], order);
}
/** Subject is attention metadata, not a title-derived project. Saved order wins. */
function subjectGroups(list, notes, { subject, waits, saved = [] } = {}) {
  const by = new Map(), add = (k, value, note) => { if (!by.has(k)) by.set(k, { key: k, rows: [], notes: [] }); by.get(k)[note ? 'notes' : 'rows'].push(value); };
  for (const s of list) add(subject(s) || 'Other', s, false);
  for (const n of notes) add(NOTES_PROJECT, n, true);
  const rank = new Map(saved.map((k, i) => [k, i]));
  const count = g => g.rows.length + g.notes.length;
  const waiting = g => g.rows.filter(waits).length + g.notes.filter(n => notificationRow(n).rank === 1).length;
  return [...by.values()].sort((a, b) => (rank.get(a.key) ?? 1e9) - (rank.get(b.key) ?? 1e9)
    || Number(a.key === 'Other') - Number(b.key === 'Other') || waiting(b) - waiting(a) || count(b) - count(a) || a.key.localeCompare(b.key))
    .map(g => ({ ...g, waiting: waiting(g), size: count(g) }));
}
function priorityGroups(list, notes, rank) {
  const by = new Map(), add = (r, value, note) => { if (!by.has(r)) by.set(r, { rank: r, rows: [], notes: [] }); by.get(r)[note ? 'notes' : 'rows'].push(value); };
  for (const s of list) add(rank(s), s, false);
  for (const n of notes) add(notificationRow(n).rank, n, true);
  return [...by.values()].sort((a, b) => a.rank - b.rank);
}
/* Activity as a short "what needs me" list (wizard-ux issue 1336, with Channels on; James, 12 Nov 2026). Working, then
 * Inbox (Ready), which keeps a thread until it is archived (Inbox until archived, wizard-ux issue 1810, on for everyone:
 * read or not, no Recent and no week cut), then Snoozed and Archived. One sort for the view, stored as Chats' own Ready order (newest / oldest / priority, shared
 * across devices): Newest first, Oldest first, Needs you first. Sections come from the shell's own classification
 * (LIVE.workGroups), never a second status policy. Pure. */
const ACTIVITY_SORTS = Object.freeze([['newest', 'Newest first'], ['oldest', 'Oldest first'], ['priority', 'Needs you first']]);
const activitySortOf = o => o === 'oldest' || o === 'priority' ? o : 'newest';
// One marker per row, the same three meanings everywhere: working (spinner), needs (amber) and new (green); amber wins.
const activityMark = ({ working, needs, unread }) => working ? 'working' : needs ? 'needs' : unread ? 'new' : '';
const msOf = v => typeof v === 'number' ? v : Date.parse(v ?? '') || 0;
/** Rows in the view's order. at(r) and needs(r) read a row (raw session or projected row); ties by id. A projected row's
 * stayAt (the open chat staying put, activityList) is its place in the list; its at stays the time it shows. */
function activitySort(rows, order, { at: at0 = r => msOf(r?.stayAt ?? r?.at), needs = r => r?.mark === 'needs' } = {}) {
  const o = activitySortOf(order), id = r => String(r?.id ?? ''), list = (rows || []).slice();
  // Each row's time is read once, not at every comparison (a long list: some ten thousand of them, wizard-ux issue 3459).
  const times = new Map(); for (const r of list) times.set(r, at0(r)); const at = r => times.get(r);
  const t = (a, b) => (o === 'oldest' ? at(a) - at(b) : at(b) - at(a)) || (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0);
  return list.sort(o === 'priority' ? (a, b) => Number(!!needs(b)) - Number(!!needs(a)) || t(a, b) : t);
}
/** The sections from the shell's groups (LIVE.workGroups) and its facts: needs(s), unread(s), at(s) in ms.
 * { working, ready (the Inbox), recent and older (always empty and 0 since issue 1810), snoozed, archive }. Pure. */
/* Inbox until archived (wizard-ux issue 1810, on for everyone; James, 25 Nov 2026: "treat it like an inbox again"): one
 * list, Working on top, then Inbox. Inbox holds a thread until it is archived, read or not; there is no Recent and no
 * week cut. Opening a thread never moves it; only Archive (or Snooze) does. */
/* Inbox rows (wizard-ux issue 1779, on for everyone since 27 Nov 2026; James and Miguel, 24 Nov 2026: "only what needs
 * you", Signal / Telegram rows): Inbox holds only what needs the owner, and a row stays until he archives it. A thread waits
 * there when it needs him (amber: needs you, check, approval) or failed; otherwise when the agent answered in it (a new
 * reply, read or not), unless that answer was a quiet one (the box's quiet-reply mark: it needed nothing, it is in Sent).
 * A thread that never got an answer (his own send still working, a hidden worker's background run) is not here: Sent
 * shows it. Pinned rows (today's Daily, #priority, said urgent) lead, in pin order. */
const inboxFailed = s => ['failed', 'interrupted'].includes(s?.status);
// The agent answered in it: the list's last-reply time, its newest message is the agent's, or it holds more than one message.
const inboxReplied = s => !!(s && (Date.parse(s.lastAssistantAt ?? '') || s.previewRole === 'assistant' || Number(s.messageCount) >= 2));
/** Whether one thread waits in Inbox. needs(s) / unread(s) are the shell's markers, quiet(s) the quiet-reply mark,
 * replied(s) a reply the list row can't show (the onboarding Meet chat's scripted lines, wizard-ux#3165). Pure. */
function inboxWants(s, { needs = () => false, unread = () => false, quiet = () => false, replied = () => false } = {}) {
  if (!s || s.archived || s.hidden) return false;
  if (needs(s) || inboxFailed(s)) return true;
  if (quiet(s)) return false;
  return !!(inboxReplied(s) || replied(s) || unread(s)); // (the cheapest first: asked of every chat at every repaint)
}
/* Inbox or Sent (wizard-ux issue 1829; James, 25 Nov 2026: "why is it displaying in my sent box, but also in my inbox?
 * That shouldn't happen. Things should be in one or the other."). Keeping things out of Inbox is the triage, and that
 * is only Smart inbox (wizard-ux issue 1962; James, 27 Nov 2026: "Only keep behind a switch the functionality, which I
 * have you preventing things from coming into the inbox if they don't need me. Everything else turn on by default").
 * With wizard/smart-inbox off (everyone's default) nothing is routed out of Inbox: every thread is Inbox (a running one
 * in Inbox › Working), whatever the Sent log or the box's quiet mark says, and Sent lists the threads he sent into as
 * well, so a thread can be in both. With it on, smartPlace below is the one rule. `rows` are the Sent rows naming this
 * thread (sentIndex), facts are the shell's needs(s), quiet(s), working(s) and smart. Pure. */
/* Smart inbox (wizard-ux issue 1883, switch wizard/smart-inbox, off by default; James, 26 Nov 2026: "The only things
 * that come into my inbox are things that require my attention in a timely manner and everything else will wait until
 * I say catch me up"). With it on, `facts.smart` makes placeOf the smart rule: a failed run or an approval is Inbox; a
 * running thread is Sent (Working), whoever started it; a blocking needs you is Inbox, a check ask too (issue 1977);
 * the newest Sent row failed is Inbox; an answer to his words is Inbox (issue 1977: no keyword test); everything else,
 * with or without a Sent row (agent-started, a new chat's first message, older than the log), is Sent. Unread never
 * decides. */
const SMART_INBOX = 'wizard/smart-inbox';
const smartInboxOn = tweaks => String(tweaks || '').split(' ').includes(SMART_INBOX);
/* Answers in Inbox (humanitylabs-org/wizard-agent-service#962, switch wizard/answers-in-inbox, off by default; with Smart
 * inbox on): the agent marks the answer to a question he asked himself ("answer": true on a done / fyi status line,
 * attention.answer on the row), so it is Inbox however his words were routed or worded. */
const ANSWERS_INBOX = 'wizard/answers-in-inbox';
const answersInboxOn = tweaks => String(tweaks || '').split(' ').includes(ANSWERS_INBOX);
const askedAnswer = s => s?.attention?.answer === true && readableReply(s);
// His words asked for an answer: his correction says so, else the box's reply rules (a wants-reply phrase, a short
// question; never a no-reply phrase), a voice reply with no words yet, a question mark or an ask-to-be-told phrase.
const ASK_WORDS = /\b(?:answer me|tell me|let me know|get back to me|ping me|update me|keep me posted|what do you think)\b/i;
function sentAsked(r) {
  if (!r || r.quiet === true) return false;
  if (r.corrected && typeof r.corrected.shouldReply === 'boolean') return r.corrected.shouldReply;
  const first = String((Array.isArray(r.rules) && r.rules[0]) || '');
  if (/^no_reply:/.test(first)) return false;
  if (/^wants_reply:/.test(first) || first === 'short_question' || first === 'question' || (r.route === 'thread' && first === 'voice')) return true;
  const t = String(r.text || '');
  return t.includes('?') || ASK_WORDS.test(t);
}
const newestRow = rows => rows.reduce((a, r) => (Number(r?.at) || 0) > (Number(a?.at) || 0) ? r : a, rows[0]);
/* Requested information (wizard-ux issue 1927, same switch; James, 27 Nov 2026: "Threads with information I request
 * shouldn't skip the inbox"). With Smart inbox on, a finished reply (done or fyi, not [SILENT]) also lands in
 * Inbox when it delivers what he asked for: his newest send asked for information in words without a question mark
 * (review, evaluate, summarize, compress, extract, find, look up, research, compare, explain, show me, give me, list,
 * what / how / why …), or it is the delivery of something he set up: a scheduled run (Hermes `source: 'cron'`, a
 * reminder route that fired after he set it) or a thread he pinned (Topics, the Daily brief: the shared pin list or
 * Hermes' own pinned flag, `hermesPinned` on the list row). The explicit signals come
 * first; the words are the fallback. Build and fix confirmations, check asks, progress notes, watch wakes and helper
 * results that only confirm stay in Sent. */
const REQ_VERB = /(?:^|[.!?;:\n]\s*|\b(?:please|pls|can you|could you|would you|will you|and|then|also)\s+)(?:review|evaluate|assess|analy[sz]e|summari[sz]e|sum up|compress|condense|extract|transcribe|translate|find|search|look up|look into|research|compare|explain|list|brief me|report on|catch me up)\b/i;
const REQ_WH = /(?:^|[.!;\n]\s*)(?:what|what's|whats|how|why|who|when|where|which)\b/i;
const REQ_ANY = /\b(?:summar(?:y|ies|i[sz]e)|tl;?dr|catch me up|show me|give me|find me|send me|look (?:it |this |that )?up|research|explain|report back|a report|full report)\b/i;
const REMIND = /\bremind me\b/i, SILENT = /^\s*\[SILENT\]/i, FIRED_AFTER = 5 * 60e3;
// His newest send asked for information. The box's quiet mark is not a veto here: with Smart inbox on it marks every
// run nobody typed and every send whose words had no question, which is what this rule corrects; only his own
// no-reply words and his correction are.
function sentRequested(r) {
  if (!r) return false;
  if (r.corrected && r.corrected.shouldReply === false) return false;
  if (/^no_reply:/.test(String((Array.isArray(r.rules) && r.rules[0]) || ''))) return false;
  const t = String(r.text || '').trim();
  return REQ_VERB.test(t) || REQ_WH.test(t) || REQ_ANY.test(t);
}
const silentReply = s => SILENT.test(String((s?.previewRole !== 'user' && s?.preview) || '')) || SILENT.test(String(s?.attention?.ask || ''));
// A finished reply he can read: done or fyi (or no status line at all) and not a [SILENT] run.
const readableReply = s => !silentReply(s) && inboxReplied(s) && (!s?.attention || ['done', 'fyi'].includes(s.attention.state));
// A delivery he set up: a scheduled (Hermes cron) run or a thread he pinned.
const ownerDelivery = (s, pinned) => s?.source === 'cron' || /^cron_/.test(String(s?.id || '')) || !!pinned(s);
/* When the newest reply he can read arrived (wizard-ux issue 2203; James, 30 Nov 2026: "it should only come back into my
 * inbox once there is something that needs me to handle"). The Agent Service leaves [SILENT] replies and machine wakes
 * out of the preview (latest_message), but lastAssistantAt still moves with them, so a hidden [SILENT] helper receipt
 * read as a new delivery. The preview's own time when the preview is the agent's; nothing new when the newest visible
 * message is his; lastAssistantAt only for a row with no preview time (an older box, a row past the preview limit). */
function readableAt(s) {
  if (s?.previewRole === 'user') return 0;
  const p = s?.previewRole === 'assistant' ? Date.parse(s?.previewAt ?? '') : NaN;
  return Number.isFinite(p) ? p : Date.parse(s?.lastAssistantAt ?? '') || 0;
}
// His reminder fired: the send set a reminder and the agent wrote again well after it (a reply he can read).
const reminderFired = (s, r) => (r?.route === 'reminder' || r?.wouldRoute === 'reminder' || REMIND.test(String(r?.text || '')))
  && readableAt(s) - (Number(r?.at) || 0) > FIRED_AFTER;
/* Answers to his words reach him (wizard-ux issue 1977, same switch; James, 27 Nov 2026: "I'm having things I directly
 * ask that get a response that are just sitting in \"sent\" and never coming to my attention, as well as things waiting
 * on me."). No keyword guess: when his newest send in a thread (typed, voice, a reply; route agent or thread) got a
 * finished readable answer, the thread is Inbox, whatever the box's quiet mark says. It stays in Sent only when that
 * send was a reply-button tap, a pure acknowledgement ("thanks", "ok", a no_reply rule), his correction said no reply,
 * or it set a reminder that has not fired yet. A check status line ("say if it feels right") is Inbox too, green:
 * needs() stays false for it, so it is not amber. */
const TAPS = /\[WIZARD_TAPS_V1\]/;
const ACK_WORDS = ['thank you so much', 'thank you', 'thanks a lot', 'sounds good', 'no worries', 'all good', 'got it', 'very much', 'so much', 'a lot', 'ok', 'okay', 'k', 'kk', 'thanks', 'thank', 'thx', 'ty', 'cheers',
  'great', 'perfect', 'nice', 'cool', 'awesome', 'good', 'np', 'lovely', 'brilliant', 'excellent', 'noted', 'ta', 'alright', 'many'];
const ACK_MARKS = /[\p{Extended_Pictographic}\u200d\ufe0f\u{1F3FB}-\u{1F3FF}!.,;:~-]/gu;
// Only acknowledgement words and emoji ("ok thanks 👍"): the words are eaten longest first, no backtracking regex.
function ackOnly(text) {
  let t = String(text || '').replace(ACK_MARKS, ' ').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  while (t) {
    const w = ACK_WORDS.find(a => t === a || t.startsWith(a + ' '));
    if (!w) return false;
    t = t.slice(w.length).trim();
  }
  return true;
}
// His newest send wants no answer brought to him: a tap, an acknowledgement, his no-reply words or correction.
function sentNoAnswer(r) {
  if (!r) return true;
  if (r.corrected && r.corrected.shouldReply === false) return true;
  if (/^no_reply:/.test(String((Array.isArray(r.rules) && r.rules[0]) || ''))) return true;
  const t = String(r.text || '').trim();
  return !t || (TAPS.test(t) && !wordsBesideTaps(t)) || ackOnly(t);
}
// A tap message that also carries typed words (wizard-ux issue 2334: waiting picks ride with a typed send) wants an answer.
const wordsBesideTaps = t => !!t.replace(/\[WIZARD_TAPS_V1\][\s\S]*?\[\/WIZARD_TAPS_V1\]/g, '').split('\n').filter(l => l.trim() && !/^Tapped .+ · .+$/.test(l.trim())).length;
const reminderSet = r => r?.route === 'reminder' || r?.wouldRoute === 'reminder' || REMIND.test(String(r?.text || ''));
/* Attention votes move the thread (wizard-ux issue 2182, on for everyone): vote(s) is where the owner's
 * vote on the thread's last agent reply puts it ('inbox' / 'sent', '' for none). It wins over the rest of the rule
 * (needs you, check, answers to his words); a failed run, an approval or a run going are news after the vote. */
/* An open ask while only a helper runs (wizard-ux issue 2320; James, 2 Dec 2026: "This should have appeared in my inbox
 * because it had a response that was ready for me to act on."). A thread is Working when its own turn runs or when a
 * background helper it started still runs (isListWorking). With Smart inbox on, a needs you or a check ask is Inbox even
 * while such a helper runs: helperAsk(s) is that case, its own turn not running. Its own turn running (submitting,
 * queued, running, stopping: the ask may still change) and a done / fyi reply with a helper stay in Sent › Working. */
const OWN_RUN = ['submitting', 'queued', 'running', 'stopping'];
const ownRun = s => OWN_RUN.includes(s?.status) || (!!s?.runId && OWN_RUN.includes(s?.lastRunStatus));
const openAsk = (s, needs) => !!needs(s) || (s?.attention?.state === 'check' && !silentReply(s));
const helperAsk = (s, needs) => !!s && !ownRun(s) && openAsk(s, needs);
/* Learned from his votes (wizard-ux issue 2340; James, 2 Dec 2026: "mine doesn't seem to be learning from 'didn't need
 * me', still get a bunch of the same mistakes"). vote(s) above only moves the voted thread itself. learned(s, last) is
 * where his votes on OTHER threads of the same kind put this one: 'sent' (Didn't need me), 'inbox' (Should've notified
 * me) or ''. smartPlace asks it only for a finished readable reply (done / fyi, not [SILENT]) after the needs you, check,
 * failed, approval and working branches, so those always stay where they are; it wins over the answer-to-his-words and
 * delivery-he-set-up branches. The kind: the agent, the scheduled job (a Hermes cron thread's job id), else his words
 * (his newest send in the thread) or the thread's title sharing most of their content words. */
const LEARN_STOP = new Set(('the and for are but not you your yours with what whats this that these those from have has had was were will would '
  + 'could should can cant don dont does did doing done about into onto over under than then them they their there here when where which while '
  + 'who whom why how its it\'s our ours out all any some just also very really please pls thanks thank now new get got '
  + 'make made let tell give send show find look need needs want wants like know been being more most much many one two me my mine him his her').split(' '));
/** The content words of one text: lower case, 3+ letters or digits, no common words, at most 24. Pure. */
function learnWords(text) {
  const out = new Set();
  const t = String(text || '').replace(/\[WIZARD_TAPS_V1\][\s\S]*?\[\/WIZARD_TAPS_V1\]/g, ' ').toLowerCase();
  for (const w of t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []) {
    const k = w.replace(/['’](s|d|ll|re|ve|t)$/u, '').replace(/['’-]+$/u, '');
    if (k.length >= 3 && !LEARN_STOP.has(k)) out.add(k);
    if (out.size >= 24) break;
  }
  return out;
}
/** A Hermes cron thread's job: `cron_<job>_<YYYYMMDD>_<HHMMSS>` → '<job>'; '' for any other thread. Pure. */
const cronJob = id => { const m = /^cron_(.+?)(?:_\d{8}_\d{6})?$/.exec(String(id || '')); return m ? m[1] : ''; };
/* What kind of reply it is (wizard-ux issue 2524; James, 7 Dec 2026: "I have clicked \"didn't need me\" for dozens of
 * these \"I filed this for the builder\" responses, and you never learn from my feedback"): 'handoff' when the reply only
 * says the work went to the builder (filed / sent / handed / with the builder), is queued or still going, or that he'll
 * hear once it is on his phone or box; '' otherwise; null with no reply text. A delivery ("is live on your phone") is never one. `reply` is the
 * status line's ask, else the reply's preview. Pure. */
const HANDOFF = /\b(?:(?:filed|sent|handed|passed|gone|went|queued|logged|raised|reported|given|added)\b[^.;!?]{0,30}\b(?:to|for|with)\s+(?:the\s+)?builder|(?:is|are|it['’]?s|now|sits|still)\s+with\s+the\s+builder|(?:i['’]ll|i will|we['’]ll|you['’]ll|you will)\b[^.;!?]{0,60}\b(?:when|once|as soon as)\s+(?:the\s+)?(?:fix|it|it['’]s|this|that|change|update|feature)\b[^.;!?]{0,25}\b(?:on|reaches|lands on|in)\s+your\s+(?:phone|box|wizard|mac|ipad))/i;
const DELIVERED = /\b(?:is|are|it['’]?s|now|went|gone|has gone|has been|have been|was|were|got)\s+(?:now\s+)?(?:live|out|shipped|deployed|installed|released)\b|\bis\s+(?:now\s+)?on\s+your\s+(?:phone|box|wizard)\b|\b(?:live|shipped|deployed|landed|arrived|installed)\s+(?:on|to)\s+your\s+(?:phone|box|wizard|mac|ipad)\b/i;
// "when / once the fix is on your phone" is a promise, not a delivery.
const LATER = /\b(?:when|once|as soon as|after|until)\b[^.;!?]*/gi;
function replyForm(reply) {
  const t = String(reply || '').trim().slice(0, 400);
  if (!t) return null; // no reply text: its form is unknown
  if (DELIVERED.test(t.replace(LATER, ' '))) return '';
  return HANDOFF.test(t) || PROGRESS.test(t) ? 'handoff' : '';
}
/** What kind of thread this is for the learning: { agent, job, said, title, form } (said / title as word sets, form
 * the reply's kind from replyForm). Pure. */
function learnKind({ id = '', agent = '', source = '', said = '', title = '', reply = '' } = {}) {
  const job = cronJob(id);
  return { agent: String(agent || ''), job: job ? 'cron:' + job : source === 'cron' ? 'cron:' : '', said: learnWords(said), title: learnWords(title), form: replyForm(reply) };
}
// Two word sets ask the same thing: at least 2 content words shared, and at least half of the smaller set.
const wordsMatch = (a, b) => { if (!a?.size || !b?.size) return false; let n = 0; for (const w of a) if (b.has(w)) n++; return n >= 2 && n * 2 >= Math.min(a.size, b.size); };
/** Whether two kinds are the same kind of thread. Pure. */
function sameKind(a, b) {
  if (!a || !b || a.agent !== b.agent) return false;
  if (a.job || b.job) return !!a.job && a.job === b.job && a.job !== 'cron:';
  // Issue 2524: two replies of the same form (a builder filing on any topic) are the same kind; a filing and a reply
  // known not to be one (the delivery "is live on your phone", an answer) never are, whatever their words.
  if (a.form && a.form === b.form) return true;
  if (a.form != null && b.form != null && a.form !== b.form) return false;
  return wordsMatch(a.said, b.said) || wordsMatch(a.title, b.title);
}
/* Where his votes on other threads of the same kind put this one. `kind` this thread's learnKind, `votes` the examples
 * [{ thread, vote: 'not_needed' | 'needed', kind }], `self` this thread's id (its own vote is vote(s), issue 2182).
 * A Should've notified me counts double (a missed thread is the costly mistake); a tie decides nothing. Pure. */
function learnedPlace(kind, votes, self = '') {
  let score = 0;
  for (const v of votes || []) {
    if (!v || v.thread === self || !sameKind(kind, v.kind)) continue;
    if (v.vote === 'not_needed') score += 1; else if (v.vote === 'needed') score -= 2;
  }
  return score > 0 ? 'sent' : score < 0 ? 'inbox' : '';
}
/* Results he wants to see (wizard-ux issue 2377; James, 4 Dec 2026: "If I ask Philosopher a question, 100% of the time I
 * want to see his response."; 3 Dec: "Anything from the philosopher put it in my inbox. Any automatic transcription
 * processing put it in my inbox."). A routed agent's thread (the Philosopher, the Private agent: `agent` set, not the
 * main agent) and an automatic transcription result (the producer's `origin: 'transcription'` stamp on the row or its
 * status line; the status line's `subject: 'Meetings'` until every box stamps it; never title words). Its agent writes
 * only because he asked, directly or through main, so no Sent row names its thread. Pure. */
const TRANSCRIPTION = 'transcription';
/* A progress note, not a delivery (wizard-ux issue 2377; James, 3 Dec 2026: "You're hiding the most important messages
 * from me and inundating me with noise."): an fyi status line that only says the work is queued, not started, still
 * going, or folded into other work. Pure. */
const PROGRESS = /\b(?:not (?:been |yet )?started|(?:hasn['’]?t|has not|haven['’]?t|have not|isn['’]?t|is not) (?:been |yet )?(?:started|picked up|begun)|not started yet|(?:waiting|queued|sits|sitting|parked) (?:in|on) (?:the|its|a|their)\b[^.]{0,40}\bqueue|in (?:the|its|a) (?:builder['’]?s? )?(?:normal )?queue|queued|folded into|(?:now |is )?part of the (?:bigger|larger|wider)|merged into the|rolled into|still (?:running|working|in progress|building|being built)|in progress|will (?:start|pick (?:it|this) up)|picked up next|next in line)\b/i;
// Issue 2524: also a handoff (filed / sent / handed to the builder, "I'll say when it's on your phone": replyForm).
const progressNote = s => s?.attention?.state === 'fyi' && replyForm(s.attention.ask) === 'handoff';
const otherAgentRow = s => typeof s?.agent === 'string' && !!s.agent && s.agent !== 'hermes';
const transcriptionRow = s => s?.origin === TRANSCRIPTION || s?.attention?.origin === TRANSCRIPTION || String(s?.attention?.subject || '').trim() === 'Meetings';
const wantedResult = s => otherAgentRow(s) || transcriptionRow(s);
function smartPlace(s, rows, { needs, working, pinned = () => false, vote = () => '', learned = () => '', kept = () => '', answers = false, started = () => false, recap = () => false, placed = () => false, waits = () => false }) {
  if (inboxFailed(s) || ['waiting_for_approval', 'unknown'].includes(s?.status)) return 'inbox';
  if (working(s) && !helperAsk(s, needs)) return 'sent';
  // Issue 3383: he put this finished chat in Inbox himself (Send to inbox from Sent), or its background task asks him or
  // failed. Both facts lapse at a later Didn't need me, so they win over an older vote and the guesses below.
  if (placed(s) || waits(s)) return 'inbox';
  const voted = vote(s); if (voted === 'inbox' || voted === 'sent') return voted;
  const last = Array.isArray(rows) && rows.length ? newestRow(rows) : null;
  // Issue 2377: his vote sticks to the thread (kept: his newest vote on it, which does not lapse when the agent writes
  // again). Should've notified me keeps it in Inbox; Didn't need me keeps it in Sent, check asks and progress notes too,
  // until he votes the other way. A later needs you, his send failing, a failed run or an approval is still Inbox.
  const held = kept(s);
  if (held === 'inbox') return 'inbox';
  if (held === 'sent' && s?.attention?.state !== 'needs_you' && last?.state !== 'failed') return 'sent';
  if (needs(s)) return 'inbox';
  // Issue 1977: a check ask waits on his judgment: Inbox (green, not amber; still in catch me up).
  if (s?.attention?.state === 'check' && !silentReply(s)) return 'inbox';
  if (last?.state === 'failed') return 'inbox';
  // Issue 3349: a project's recap of the threads it opened stays in the project chat; those threads are Inbox themselves
  // from their first reply, until he writes in one (then the rules below decide, as for any chat).
  if (recap(s)) return 'sent';
  if (!last && readableReply(s) && started(s)) return 'inbox';
  // wizard-agent-service issue 962: the answer to his own question (the agent marked it) is Inbox, before the learning
  // and the guesses from his words; his own vote on this thread (kept, above) still wins.
  if (answers === true && askedAnswer(s)) return 'inbox';
  // Issue 2377: a result he wants (a routed agent's reply, a transcription result) is Inbox, whether or not a Sent row
  // names its thread. Before the learning, so votes on other threads never move it out.
  if (readableReply(s) && wantedResult(s)) return 'inbox';
  // Issue 2340: what his votes on threads of the same kind taught (a finished readable reply only).
  if (readableReply(s)) { const taught = learned(s, last); if (taught === 'inbox' || taught === 'sent') return taught; }
  if (last && ['done', 'needs_you'].includes(last.state) && !sentNoAnswer(last) && sentAsked(last)) return 'inbox';
  // Issue 1927: what he set up is delivered (only a readable done / fyi reply).
  if (!readableReply(s)) return 'sent';
  if (!last) return ownerDelivery(s, pinned) ? 'inbox' : 'sent';
  if (last.state !== 'done' && last.state !== 'needs_you') return 'sent';
  if (reminderFired(s, last) || (ownerDelivery(s, pinned) && readableAt(s) - (Number(last.at) || 0) > FIRED_AFTER)) return 'inbox';
  // Issue 1977: his words reached the agent and it answered: Inbox, unless they wanted no answer or only set a reminder.
  if (sentNoAnswer(last) || reminderSet(last) || ['dump', 'command'].includes(last.route)) return 'sent';
  // Issue 2377: only when the answer delivers; an fyi progress note ("hasn't been started yet", "waiting in the builder's
  // queue", "now part of the bigger photo-attach job") is Sent. An fyi that delivers ("Right-click now opens the clip in
  // a new tab", issue 1977) stays Inbox, and so does what he asked or requested (sentAsked, above).
  return progressNote(s) ? 'sent' : 'inbox';
}
function placeOf(s, rows, { needs = () => false, working = () => false, smart = false, pinned = () => false, vote = () => '', learned = () => '', kept = () => '', answers = false, started, recap, placed, waits } = {}) {
  if (smart) return smartPlace(s, rows, { needs, working, pinned, vote, learned, kept, answers, started, recap, placed, waits });
  return 'inbox'; // issue 1962: no triage with Smart inbox off
}
/** Sent rows by the thread they ran in: Map thread id → rows. Pure. */
function sentIndex(rows) {
  const by = new Map();
  for (const r of rows || []) if (r && typeof r.thread === 'string') { if (!by.has(r.thread)) by.set(r.thread, []); by.get(r.thread).push(r); }
  return by;
}
/** The Sent rows to draw: none whose thread (or background record) the Inbox shows, so a thread is never in both. Pure. */
const sentShown = (rows, inboxIds) => (rows || []).filter(r => !(r?.thread && inboxIds?.has(r.thread)) && !(r?.record && inboxIds?.has(r.record)));
/* Sent as threads (wizard-ux issue 1880, on for everyone since 27 Nov 2026; James, 26 Nov 2026: "The sent box should have the
 * same threads as the inbox ... The same thread moves to the sent box or the inbox, depending on whether it needs my
 * attention."). The Sent log's sends, one group per thread they ran in (a background send with no thread yet: its task
 * record, else the send alone), newest first. A group whose thread (or record) Inbox shows is left out, and so is an
 * archived or snoozed thread, so a thread is never in both lists (also one the list never loaded, by the Sent row's
 * threadArchived / threadHidden, issue 2187; a routed agent's thread too, issue 2254). `session(id, agent)` the shell's row for a thread (or null; agent '' main),
 * `working(s)` whether that thread runs, `at(s)` its list time in ms, `main(s)` whether a row is the main agent's, `owner(s)` the
 * agent that owns a row ('' main; a send's `agent` the same way). Each group: { key, thread, agent, record, sends (newest
 * first), session, at, working }. `live(thread)` (wizard-ux#2904): whether the chat the owner sees for a thread that has
 * no row of its own here (a routed send's agent row not loaded yet, or a chat still on its way to the box) is Working
 * right now, so its Sent row carries the working mark as soon as that chat says Working. Pure. */
const SENT_RUNNING = new Set(['running', 'routing']);
/** A Sent row's group key: its thread (a routed agent's as thread@agent, issue 2254), else its task record, else the send. */
const sentKey = r => typeof r?.thread === 'string' && r.thread ? (typeof r.agent === 'string' && r.agent ? r.thread + '@' + r.agent : r.thread) : typeof r?.record === 'string' && r.record ? 'rec:' + r.record : 'send:' + r?.id;
/* A stray capture (wizard-ux issue 2298; James, 2 Dec 2026: "this dot thread appears, and when I try to open it, I get
 * this error. So please clean and clear up that remaining one."): a send that never became a thread or a task record
 * has nothing to open and the box's log can't drop it, so Sent leaves it out once it is SENT_STRAY_MS old (one still
 * being routed shows under Working until it gets its thread), and at once when its words hold no letter or digit
 * (".", "…"). `now` the clock in ms. Pure. */
const SENT_STRAY_MS = 10 * 60e3;
const sentStray = (g, now) => !g.thread && !g.record && (!/[\p{L}\p{N}]/u.test(String(g.sends[0]?.text || '')) || now - (Number(g.sends[0]?.at) || 0) > SENT_STRAY_MS);
function sentThreads(rows, inboxIds, { session = () => null, working = () => false, live = () => false, at = () => 0, main = () => true, owner = null, aged = () => false, now = Date.now() } = {}) {
  const by = new Map();
  for (const r of rows || []) {
    if (!r || typeof r.id !== 'string') continue;
    // A routed agent's thread is its own group (issue 2254): main and that agent may hold the same thread id.
    const agent = typeof r.agent === 'string' ? r.agent : '';
    const key = sentKey(r);
    if (!by.has(key)) by.set(key, { key, thread: r.thread || null, agent, record: null, sends: [] });
    const g = by.get(key); g.sends.push(r); if (!g.record && r.record) g.record = r.record;
  }
  const out = [];
  for (const g of by.values()) {
    if ((g.thread && inboxIds?.has(g.thread)) || (g.record && inboxIds?.has(g.record))) continue;
    const s = g.thread ? session(g.thread, g.agent) || null : null;
    if (s && (s.archived || deferred(s) || aged(s))) continue; // (aged: auto-archived, issue 3395)
    g.sends.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    if (sentStray(g, now)) continue;
    // Issue 2187: a thread the shell has no row for (archived past the newest 50 the list loads, or a helper's hidden
    // worker) is left out when the box marks it archived, or hidden once its send no longer runs (a running
    // background task stays under Working). The shell's own row wins when it is the same agent's (main's for a main
    // send, that agent's for a routed one, issue 2254: the box marks a Philosopher or Private thread from its own
    // runtime): it knows a restore or archive first. Another agent's row with the same id never overrides a mark.
    const own = !!s && (owner ? (owner(s) || '') === g.agent : !g.agent && main(s));
    if (!own && g.sends.some(r => r.threadArchived)) continue;
    if ((own ? s.hidden : g.sends.some(r => r.threadHidden)) && !SENT_RUNNING.has(g.sends[0].state)) continue;
    g.session = s;
    g.at = Math.max(Number(g.sends[0].at) || 0, s ? Number(at(s)) || 0 : 0);
    g.working = SENT_RUNNING.has(g.sends[0].state) || (s ? !!working(s) : !!g.thread && !!live(g.thread));
    out.push(g);
  }
  return out.sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1));
}
/** Smart inbox (wizard-ux issue 1883): the threads with no Sent row that are in Sent all the same (agent-started, older
 * than the log), as sentThreads groups with no sends: every listed thread not hidden, archived, snoozed, held, in Inbox
 * or already a group (`taken`), so the two lists hold every thread once. Pure. */
function sentRest(sessions, inboxIds, taken, { working = () => false, at = () => 0, held = () => false, aged = () => false } = {}) {
  const out = [];
  for (const s of sessions || []) {
    if (!s || typeof s.id !== 'string' || s.hidden || s.archived || deferred(s) || held(s) || aged(s) || inboxIds?.has(s.id) || taken?.has(s.id)) continue;
    out.push({ key: s.id, thread: s.id, record: null, sends: [], session: s, at: Number(at(s)) || 0, working: !!working(s) });
  }
  return out;
}
/* Auto-archive after, with Smart inbox on (humanitylabs-org/wizard-ux#3395; Miguel, 31 Dec 2026). Since Inbox until
 * archived (issue 1810) age alone moves nothing; with Smart inbox on the owner's "Auto-archive after" counts again: a
 * finished chat older than it is in Archived, never in Inbox or Sent. Nothing is written on the box, so Never brings every
 * one back. `old(s)` is the shell's age rule (LIVE.inArchive), `state` its open status line (attOf). Not finished: it
 * needs him, asks his call, runs, failed, or his last send into it failed. Kept: pinned, marked unread, put in Inbox by
 * him (Send to inbox, Should've notified me), or `keeps(s)` (the shell's other reasons). Pure. */
function autoArchived(s, rows, { smart = false, old = () => false, needs = () => false, state = () => '', keeps = () => false, pinned = () => false, vote = () => '', kept = () => '', placed = () => false, waits = () => false } = {}) {
  if (!smart || !s || s.archived || s.hidden || !old(s)) return false;
  if (inboxFailed(s) || s.status === 'queued' || isListWorking(s) || needs(s) || !['', 'done', 'fyi'].includes(state(s) || '')) return false;
  if (Array.isArray(rows) && rows.length && newestRow(rows)?.state === 'failed') return false;
  return !(keeps(s) || pinned(s) || placed(s) || waits(s) || vote(s) === 'inbox' || kept(s) === 'inbox');
}
/* The open chat stays put (Jan and Miguel, 11 Dec 2026: "the disappearing first chat each time I prompt it feels like
 * something is broken"). `stay(s)` is the shell's fact for a chat the owner has open from Inbox (core/chats-ready.js
 * chatStay; the onboarding Meet chat too): false, true, or the list time in ms it had when he opened it. Such a chat is
 * in Inbox while it holds, working or not and whatever placeOf says, at that frozen time, so it keeps its row and place
 * (no jump to the top, no move to Sent). It takes its normal place once the shell lets it go. Pure. */
const stayAt = (at, stay) => s => { const k = stay ? stay(s) : false; return typeof k === 'number' && k > 0 ? k : at(s); };
function activityGroups(groups, { needs, unread, at: at0 }, { order = 'newest', inbox = null, place = null, stay = null, snoozeLast = globalThis.WosSkinHost?.snoozeOrder === 'last' } = {}) {
  if (!groups) return null;
  const kept = s => !!s && !!stay?.(s), at = stayAt(at0, stay);
  // One-tap Snooze (on for everyone, humanitylabs-org/wizard-ux#2665; docs/snooze-last.md): with the host's snoozeOrder
  // 'last' a snoozed chat stays in the list it lives in, at its bottom (after every awake row, newest first), and is
  // never counted; no separate Snoozed group. A page without the skin host keeps the Snoozed group.
  const tail = (r, snz) => { if (!snoozeLast || !snz.length) return {}; const asleep = activitySort(snz, 'newest', { at }); return { ready: [...r.ready, ...asleep], counted: r.counted || r.ready.slice(), asleep, snoozed: [] }; };
  const snoozed = s => deferred(s) && !['waiting_for_approval', 'unknown'].includes(s.status);
  // Inbox or Sent (issue 1829): a thread placeOf puts in Sent is not in Inbox (a run he started is in Sent › Working).
  // place = { sent: sentIndex(Sent rows), quiet(s), held(s) }, from the shell; without it no thread has a Sent row.
  const workIds = new Set((groups.working || []).map(s => s?.id));
  const placeFacts = { needs, quiet: s => !!(place?.quiet || inbox?.quiet)?.(s), working: s => workIds.has(s?.id), smart: !!place?.smart, answers: place?.answers === true, pinned: s => !!place?.pinned?.(s), vote: s => place?.vote?.(s) || '', learned: (s, last) => place?.learned?.(s, last) || '', kept: s => place?.kept?.(s) || '', started: s => !!place?.started?.(s), recap: s => !!place?.recap?.(s), placed: s => !!place?.placed?.(s), waits: s => !!place?.waits?.(s) }; // smart: issue 1883; pinned: 1927; vote: 2182; learned: 2340; kept: 2377; started, recap: 3349
  const inInbox = s => placeOf(s, place?.sent?.get?.(s.id), placeFacts) === 'inbox';
  const held = s => !!place?.held?.(s);
  // Working on top, then Inbox (issue 1810): a running thread placeOf keeps out of Sent (no Sent row names it: one the
  // agent started) is in Working above Inbox, never mixed into Inbox by time; sends a graceful restart holds are there
  // too (the layouts draw them as Saved).
  // Smart inbox (issue 2320): an open ask whose helper still runs is in Inbox itself (counted, drawn on every shell), not
  // in a Working fold: `asks` joins Inbox's own rows below.
  const work = [], snz = [...(groups.deferred || [])], rest = [], asks = [];
  for (const s of groups.working || []) { if (!s) continue; if (held(s)) work.push(s); else if (snoozed(s)) snz.push(s); else if (kept(s)) asks.push(s); else if (place?.smart && helperAsk(s, needs) && inInbox(s)) asks.push(s); else if (inInbox(s)) work.push(s); else rest.push(s); }
  const working = activitySort(work, order === 'priority' ? 'newest' : order, { at });
  // A thread only aged past "archive after" (not archived by the owner) stays in Inbox too, unless Smart inbox's own
  // auto-archive takes it (autoArchived above, issue 3395): then it is in Archived.
  const gone = s => s.archived || !!place?.aged?.(s);
  const aged = (groups.archive || []).filter(s => !gone(s)), live = [...(groups.errors || []), ...(groups.ready || []), ...(groups.yesterday || []), ...(groups.pastWeek || []), ...aged];
  const archive = activitySort((groups.archive || []).filter(gone), 'newest', { at });
  // Inbox rows (issue 1779): inbox = { quiet(s), pin(s) → 0 or its pin rank }. Ready is the Inbox: what inboxWants keeps
  // and placeOf puts in Inbox, pinned rows first. No Recent.
  if (inbox) {
    // Pin to top (issue 1887, on for everyone): inbox.top(s) is true for a thread in the owner's pin list.
    // It is always in Inbox (never in Sent) and ranks above Daily; `counted` leaves out a read one that is only here
    // because of the pin, so pinning never adds to the count or the badge.
    const top = s => !!inbox.top?.(s), pin = s => Number(inbox.pin?.(s)) || 0;
    const base = s => Number(inbox.base ? inbox.base(s) : top(s) ? 0 : pin(s)) || 0;
    // Smart inbox (issues 1883, 1927): its rule already read the quiet mark (a quiet send is not asked for; information
    // he asked for or set up is in Inbox even when the box marked the run quiet), so here it is not read twice. With it
    // off the shell's quiet(s) is always false (live.js quietReply, issue 1962), so nothing is kept out for being quiet.
    const ibQuiet = place?.smart ? () => false : inbox.quiet;
    // `own` asks whether it would be in Inbox without his pin: Smart inbox's delivered-pin rule (issue 1927) is left out
    // for a pinned-to-top thread, so a read one stays uncounted with Smart inbox on too.
    const ownFacts = { ...placeFacts, pinned: s => !top(s) && placeFacts.pinned(s) };
    const own = s => placeOf(s, place?.sent?.get?.(s.id), ownFacts) === 'inbox' && (base(s) > 0 || inboxWants(s, { needs, unread, quiet: ibQuiet, replied: inbox.replied }));
    const want = s => kept(s) || top(s) || inInbox(s) && (pin(s) > 0 || placeFacts.placed(s) || placeFacts.waits(s) || inboxWants(s, { needs, unread, quiet: ibQuiet, replied: inbox.replied }));
    const ready = [], seen = new Set(work.map(s => s.id));
    for (const s of [...asks, ...rest, ...live]) {
      if (!s || seen.has(s.id)) continue; seen.add(s.id);
      if (snoozed(s)) snz.push(s); else if (want(s)) ready.push(s);
    }
    const sorted = activitySort(ready, order, { at, needs });
    const pinned = sorted.filter(s => pin(s) > 0).sort((a, b) => pin(a) - pin(b));
    const readyAll = [...pinned, ...sorted.filter(s => !(pin(s) > 0))];
    const r = { working, ready: readyAll,
      ...(inbox.top ? { counted: readyAll.filter(s => !top(s) || own(s) || needs(s) || unread(s)) } : {}), pinned: pinned.length, recent: [], older: 0, snoozed: activitySort(snz, 'newest', { at }), archive };
    return { ...r, ...tail(r, snz) };
  }
  const ready = [];
  for (const s of [...asks, ...live]) { if (snoozed(s)) snz.push(s); else if (kept(s) || inInbox(s)) ready.push(s); }
  // recent / older stay in the shape (always empty) for layouts and skins that read them.
  const r = { working, ready: activitySort(ready, order, { at, needs }), recent: [], older: 0, snoozed: activitySort(snz, 'newest', { at }), archive };
  return { ...r, ...tail(r, snz) };
}
/** The same sections as rows for a layout that draws its own list (sessionRow, plus each row's marker). */
function activityList(groups, facts, opts = {}) {
  const c = facts.chats, at = s => msOf(facts.live.cardAt?.(s)) || msOf(s.updatedAt) || msOf(s.createdAt);
  const needs = s => !!c.activityNeeds?.(s), unread = s => !!c.activityUnread?.(s);
  // inbox: Inbox rows (wizard-ux issue 1779), the shell's { quiet, pin } facts.
  // place: Inbox or Sent (wizard-ux issue 1829), the shell's { sent, quiet, held } facts.
  const place = opts.place ?? (c.inboxPlace?.() || null);
  // stay: the open chat stays put (core/chats-ready.js chatStay); a working one keeps its spinner in Inbox.
  const stay = opts.stay ?? (c.inboxStay?.() || null), runs = new Set((groups?.working || []).map(s => s?.id));
  const g = activityGroups(groups, { needs, unread, at }, { ...opts, inbox: opts.inbox ?? (c.inboxRows?.() || null), place, stay }); if (!g) return null;
  // Smart inbox (wizard-ux issue 1883): a failed thread in Inbox says why in one line (the shell's failWhy, else retry).
  // The open chat's frozen place rides on its row (stayAt), so a later sort of these rows (the AI apps sidebar) keeps it.
  const held = s => { const k = stay?.(s); return typeof k === 'number' && k > 0 ? { stayAt: k } : {}; };
  const why = s => place?.smart && inboxFailed(s) ? { failWhy: c.failWhy?.(s) || 'Didn’t finish · open it to retry' } : {};
  const rows = (list, kind) => list.slice(0, 200).map(s => ({ ...sessionRow(s, kind, facts), mark: activityMark({ working: kind === 'working' || (kind === 'ready' && runs.has(s.id) && !!stay?.(s)), needs: needs(s), unread: unread(s) }),
    ...(c.activityDraft?.(s) ? { draft: true } : {}), ...(kind === 'ready' ? { ...why(s), ...held(s) } : {}) })); // a saved, unsent draft (wizard-ux issue 1445, on for everyone since 1604)
  return splitSaved({ working: rows(g.working, 'working'), ready: rows(g.ready, 'ready'), recent: rows(g.recent, 'ready'), older: g.older,
    snoozed: rows(g.snoozed, 'snoozed'), archive: rows(g.archive, 'archive') });
}
const visibleIds = (rows, order, mode) => readyFlat(rows, order, mode).map(r => r.id);
/** Subgroup pills count canonical projected unread rows, never the Ready inventory. */
/** The one unread tally for raw threads (+ notification rows): every Ready-side number is this, never the list length. */
const unreadThreads = (rows, isNew, notes) => new Set((rows || []).filter(s => isNew(s)).map(s => s.id)).size + (notes || []).filter(n => !n.read).length;
const unreadCount = rows => new Set((rows || []).filter(r => r.unread).map(r => r.id)).size;
root.WizChatsListModel = Object.freeze({ STATES, stateOf, stateGroups, WORKING_SORTS, workingOrderOf, workingAt, workingSort, READY_SORTS, sortOf, PRIORITY_TIP, rankOf, readySort, executionStatus, isListWorking, isRunWorking, followUpWorking, followUpWaiting, updateHeld,
  readyGroups, NOTES_PROJECT, NO_PROJECT, projectOf, titleInProject, projectGroups, GROUP_MODES, groupMode, readyFlat,
  readyStep, visibleIds, inboxWants, inboxReplied, readableAt, placeOf, wantedResult, progressNote, replyForm, learnWords, learnKind, sameKind, learnedPlace, SMART_INBOX, smartInboxOn, ANSWERS_INBOX, answersInboxOn, sentAsked, sentRequested, autoArchived, sentIndex, sentShown, sentKey, sentThreads, sentRest, stayAt, ACTIVITY_SORTS, activitySortOf, activityMark, activitySort, activityGroups, activityList, unreadCount, unreadThreads, noteFolds, noteSource, foldNotes, unreadNoteRows, compareTime, deferred, sessionRow, sessionList, sessionRank, orderSessions, notificationRow, sortNotes, mixedRows, subjectGroups, priorityGroups });
})(globalThis);
