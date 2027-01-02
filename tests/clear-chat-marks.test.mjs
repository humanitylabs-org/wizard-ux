// Clearer unread rows and a waiting mark (humanitylabs-org/wizard-ux#3278, on for everyone since Robert's own yes, 27
// Dec 2026; the switch wizard/clear-chat-marks is gone). Runs the real list model, Inbox rows part
// (core/chats-inboxrows.js) and Sent part (core/chats-sent.js) over one fake box. A row looks unread exactly when
// the Inbox count counts it (an alert group once), amber is Inbox's only mark, and Sent shows the plain arc (a run, a
// helper, a run with a watcher), the clock (only a watcher) or nothing (finished); the main agent's chats and those of
// host-profile, container and restricted agents follow the same rules. Browser proof: tests/qa-clear-chat-marks.cjs.
// Run: node --test tests/clear-chat-marks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M = modelContext({}).WizChatsListModel;
const H = 3600e3, NOW = Date.now(), iso = t => new Date(t).toISOString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sid = c => 'sent_' + c.repeat(24);
const ask = a => ({ state: 'needs_you', ask: a }), watch = { active: true, count: 1, names: ['Folder'] };
const sessions = () => [
  { id: 'run', status: 'running', at: NOW - 0.05 * H },
  { id: 'runNeeds', status: 'running', at: NOW - 0.1 * H, attention: ask('Which date?'), lastAssistantAt: iso(NOW - 0.1 * H), fresh: true },
  { id: 'runWatch', status: 'running', at: NOW - 0.2 * H, followUp: watch },
  { id: 'helper', status: 'completed', at: NOW - 0.3 * H, helperStatus: { phase: 'running', pending: 1 }, followUp: watch },
  { id: 'watch', status: 'completed', at: NOW - 0.4 * H, followUp: watch, fresh: true },
  { id: 'sentNew', status: 'completed', at: NOW - 0.5 * H, fresh: true, inSent: true },
  { id: 'ibNew', status: 'completed', at: NOW - 1 * H, fresh: true },
  { id: 'ibRead', status: 'completed', at: NOW - 2 * H },
  { id: 'ibAskNew', status: 'completed', at: NOW - 3 * H, attention: ask('Window or aisle?'), fresh: true },
  { id: 'ibAsk', status: 'completed', at: NOW - 4 * H, attention: ask('9 or 14?') },
  // an idle watcher whose chat still asks him: his decision, never a wait
  { id: 'ibAskWatch', status: 'completed', at: NOW - 5 * H, attention: ask('Keep it?'), followUp: watch },
].map(s => ({ title: 'T ' + s.id, updatedAt: iso(s.at), messageCount: 2, ...s }));
const NOTES = [
  { id: 'n1', title: 'Synced', message: 'ok', time: NOW - 6 * H, source: 'agent', priority: 3, read: false, group: 'g', items: [{ id: 'n1', title: 'Synced' }, { id: 'n2', title: 'Synced again' }] },
  { id: 'n3', title: 'Backup failed', message: 'no', time: NOW - 7 * H, source: 'agent', priority: 4, read: false },
];
const SENT_IDS = ['run', 'runNeeds', 'runWatch', 'helper', 'watch', 'sentNew'];
const sentRows = rows => SENT_IDS.filter(t => rows.some(s => s.id === t)).map((t, i) => ({ id: sid('0123456789'[i]), at: rows.find(s => s.id === t).at, source: 'typed', text: 'Do ' + t, route: 'agent', decidedBy: 'owner_words', rules: ['typed'], state: rows.find(s => s.id === t).status === 'running' ? 'running' : 'done', thread: t, record: null, tags: [], urgent: false, wouldRoute: null, corrected: null, error: '' }));
const working = s => s.status === 'running', lists = s => M.isListWorking(s);
const groups = rows => ({ working: rows.filter(lists), ready: rows.filter(s => !lists(s) && !s.archived && !s.deferred && !s.inSent), deferred: [], archive: rows.filter(s => s.archived) });

function box({ shell = 'phone', layout = '', secOpen = {}, rows = sessions(), routed = '' } = {}) {
  const st = { ok: true, gone: false, rows: sentRows(rows).map(r => routed ? { ...r, agent: routed } : r), next: null };
  const LIVE = { workGroups: groups, cardAt: s => iso(s.at), quietReply: () => false, sentLog: { state: () => st, fresh() {}, read: async () => st },
    agentInbox: { needs: () => [], records: () => [] }, onChange() {}, // (routed: the rows belong to that agent, looked up by it; the main agent holds a running chat under every same id)
    session: id => routed ? { id, title: 'main twin', status: 'running', at: NOW } : rows.find(s => s.id === id) || null,
    sessionFor: (id, agent) => agent === routed ? rows.find(s => s.id === id) || null : null, ownerOf: s => s.agent || '', sessionsFor: () => rows, isNew: s => !!s.fresh };
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { shell, ...(layout ? { layout } : {}) } } };
  ctx.localStorage = { setItem() {} };
  ctx.WizChatsListModel = M; ctx.addEventListener = () => {}; ctx.WizCore = { chatsParts: {}, activityReady: () => 0, inboxIds: () => new Set(rows.filter(s => !lists(s) && !s.inSent).map(s => s.id)) };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  const CH = { main: { tbar: 'inbox' }, 'host-ops': {}, box: {}, locked: {} }, chatVars = { readyOrder: 'newest', secOpen: { snoozed: false, ...secOpen }, chanView: 'activity' };
  const W = { main: { id: 'main', thread: null }, 'host-ops': { id: 'host-ops', thread: null }, box: { id: 'box', thread: null }, locked: { id: 'locked', thread: null } };
  const agentOf = { 'host-ops': 'host-profile', box: 'container', locked: 'restricted' }, winAgent = w => agentOf[w?.id] || '';
  const needs = s => !working(s) && s.attention?.state === 'needs_you', unread = s => !working(s) && !!s.fresh;
  let sent;
  const ib = ctx.WizCore.chatsParts.inboxrows({
    actNeeds: needs, actUnread: unread,
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: [] }), inChannel: () => true, chatVars, ch: id => CH[id] || {}, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc, noteAt: n => n.time,
    isWorking: working, LIVE, noteRow: () => '', renderChatList: () => {}, rowAgent: s => s.agent || 'hermes', notePlain: x => String(x || ''), noteSrcName: () => 'Reminders',
    sentTabsOn: w => sent.sentTabsOn(w), sentWorkRows: (...a) => sent.sentWorkRows?.(...a), spacesOf: () => [], threadAct: () => {}, toast: () => {}, W, winAgent,
  });
  sent = ctx.WizCore.chatsParts.sent({ ago: () => '3m', ch: id => CH[id], CH, CHAN_VIEW_KEY: 'k', chanElsewhere: () => false, chanSide: () => false, chatVars, clip: (s, n) => String(s).slice(0, n), esc, H: { win: id => W[id] },
    channelsFor: () => [], chanFace: c => ({ emoji: '#', label: c.name }), inChannel: () => true, chanNewCount: () => 0, chanGenAgent: () => '', chanAt: s => s.at,
    chanAgentsList: () => [], ibMark: ib.ibMark, ibRow: ib.ibRow, ibTagFace: ib.ibTagFace, ibThreadRow: ib.ibThreadRow, owner: id => id, LIVE, renderChatList() {}, rerenderList() {}, W, winAgent });
  const inboxHtml = (w = W.main, list = rows) => ib.inboxRowsBody(w, list, { awake: NOTES, later: [] });
  const sentHtml = () => { CH.main.sent = true; const h = sent.sentBody(W.main); CH.main.sent = false; return h; };
  return { rows, W, ctx, sends: st.rows, topTabs: sent.topTabs, inboxHtml, sentHtml, count: () => { ib.inboxRowsBody(W.main, rows, { awake: NOTES, later: [] }); return CH.main.inboxN; }, tagHtml: () => ib.tagRowsBody(W.main, { name: 'Trips' }, rows) };
}
// Each drawn row by its chat or alert id: its mark, the mark's name, its unread / read look.
function parse(html) {
  const out = {};
  for (const r of html.split('<div class="ch-row-wrap').slice(1)) {
    const id = /data-(?:chopen|chnotif)="([^"]+)"/.exec(r)?.[1], mk = /data-mark="([\w-]+)"/.exec(r)?.[1] || '';
    if (id) out[id] = { mark: mk, label: mk ? /role="img" aria-label="([^"]+)"/.exec(r)[1] : '', look: r.includes('ch-ib-cu') ? 'unread' : r.includes('ch-ib-cr') ? 'read' : '', dots: r.split('ch-sm-in').length - 1 + r.split('ch-chan-dot').length - 1 };
  }
  return out;
}
const pick = (rows, k) => Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, r[k]]));

test('Inbox: a row looks unread exactly when it is counted; amber is the only mark (no switch left)', () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!catalog.tweaks.includes('wizard/clear-chat-marks'), 'the switch is gone');
  assert.throws(() => read('web/tweaks/wizard/clear-chat-marks/manifest.json'), 'the tweak folder is gone');
  const b = box(), rows = parse(b.inboxHtml());
  assert.deepEqual(pick(rows, 'mark'), { ibNew: '', ibRead: '', ibAskNew: 'needs', ibAsk: 'needs', ibAskWatch: 'needs', n1: '', n3: 'needs' });
  assert.deepEqual(pick(rows, 'look'), { ibNew: 'unread', ibRead: 'read', ibAskNew: 'unread', ibAsk: 'read', ibAskWatch: 'read', n1: 'unread', n3: 'unread' });
  assert.equal(b.count(), Object.values(rows).filter(r => r.look === 'unread').length);
  assert.ok(Object.values(rows).every(r => !r.mark || r.label === 'Needs you'));
  // opened: read, one less, the decision stays; answered: the dot goes, the count holds
  const s = b.rows.find(x => x.id === 'ibAskNew'), n = b.count();
  s.fresh = false; assert.deepEqual([b.count(), parse(b.inboxHtml()).ibAskNew.look, parse(b.inboxHtml()).ibAskNew.mark], [n - 1, 'read', 'needs']);
  s.attention = null; assert.deepEqual([b.count(), parse(b.inboxHtml()).ibAskNew.mark], [n - 1, '']);
});

test('Sent: the plain arc, the clock or nothing; the watcher through its life', () => {
  const b = box(), at = () => parse(b.sentHtml()), rows = at();
  assert.deepEqual(pick(rows, 'mark'), { run: 'working', runNeeds: 'working', runWatch: 'working', helper: 'working', watch: 'waiting', sentNew: '' });
  assert.ok(Object.values(rows).every(r => !r.dots && !r.look), 'no dot, and Inbox\'s row look stays in Inbox');
  assert.deepEqual([rows.run.label, rows.watch.label], ['Working', 'Waiting']);
  const w = b.rows.find(s => s.id === 'watch');
  w.status = 'running'; assert.equal(at().watch.mark, 'working', 'its trigger started real work');
  w.status = 'completed'; assert.equal(at().watch.mark, 'waiting', 'idle again');
  w.followUp = null; w.inSent = true; assert.equal(at().watch.mark, '', 'ended with nothing left to do');
});

// Sent's badge counts the arcs, never the clock (humanitylabs-org/wizard-ux#3388).
test('Sent\'s badge: running chats only, none while only a follow-up waits, again once it works (main and routed agents)', () => {
  for (const routed of ['', 'host-profile', 'container', 'restricted']) {
    const rows = sessions().filter(s => ['run', 'watch'].includes(s.id)).map(s => routed ? { ...s, agent: routed } : s);
    const b = box({ rows, routed }), run = rows.find(s => s.id === 'run'), watchRow = rows.find(s => s.id === 'watch');
    const badge = () => /data-pbadge="sent"[^>]*>(\d+)</.exec(b.topTabs.pills('sent', b.W.main))?.[1] || '';
    const tab = () => { b.ctx.document.documentElement.dataset.tweaks = 'wizard/top-tabs'; const h = b.topTabs(b.W.main); b.ctx.document.documentElement.dataset.tweaks = ''; return /data-chtab="sent"[^>]*><span>Sent<\/span>(?:<i[^>]*>(\d+)<)?/.exec(h)[1] || ''; };
    const now = () => [badge(), tab(), parse(b.sentHtml()).watch.mark];
    assert.deepEqual(now(), ['1', '1', 'waiting'], `${routed}: one running, one waiting`);
    run.status = 'completed'; b.sends.find(r => r.thread === 'run').state = 'done'; assert.deepEqual(now(), ['', '', 'waiting'], `${routed}: only the waiting one, still listed`);
    watchRow.status = 'running'; assert.deepEqual(now(), ['1', '1', 'working'], `${routed}: its follow-up works`);
    watchRow.status = 'completed'; assert.deepEqual(now(), ['', '', 'waiting'], `${routed}: idle again`);
  }
});

test('a routed agent\'s own list, its sends in Sent and its folder rows (host-profile, container, restricted)', () => {
  const plain = box(), wins = { 'host-profile': 'host-ops', container: 'box', restricted: 'locked' };
  for (const [agent, win] of Object.entries(wins)) {
    const b = box({ routed: agent, rows: sessions().map(s => ({ ...s, agent })) });
    // its own window: no Sent there, so its running chats stay in its Working section, without a mark of their own
    const mine = parse(b.inboxHtml(b.W[win])), want = parse(plain.inboxHtml());
    for (const id of ['ibNew', 'ibRead', 'ibAskNew', 'ibAsk', 'ibAskWatch']) assert.deepEqual(mine[id], want[id], `${agent} ${id}`);
    assert.ok(mine.run && mine.watch && !mine.run.mark && !mine.watch.mark, `${agent}: only amber in an Inbox`);
    // what the owner sent it, in the main list's Sent: the row looked up by that agent, never the main agent's twin
    const sent = () => parse(b.sentHtml()), w = b.rows.find(s => s.id === 'watch');
    assert.deepEqual(pick(sent(), 'mark'), pick(parse(plain.sentHtml()), 'mark'), `${agent} in Sent`);
    w.status = 'running'; assert.equal(sent().watch.mark, 'working', `${agent}: triggered`);
    w.status = 'completed'; assert.equal(sent().watch.mark, 'waiting', `${agent}: idle again`);
    w.followUp = null; assert.equal(sent().watch.mark, '', `${agent}: ended`); w.followUp = watch;
    assert.deepEqual(pick(parse(b.tagHtml()), 'mark'), pick(parse(plain.tagHtml()), 'mark'), `${agent} in a folder`);
  }
  assert.deepEqual(pick(parse(plain.tagHtml()), 'mark'), { run: 'working', runNeeds: 'needs', runWatch: 'working', helper: 'working', watch: 'waiting', sentNew: '', ibNew: '', ibRead: '', ibAskNew: 'needs', ibAsk: 'needs', ibAskWatch: 'needs' });
});
