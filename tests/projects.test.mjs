// Projects (wizard-ux issues 3201 and 3317, switch wizard/projects, off by default). Runs the real core/chats-projects.js
// (the Projects home, the project page, opening a project), the real chats-inboxrows.js page with the switch off, the real
// WizCore.channelFace, and the real live.js channel store on two devices. Browser run: tests/qa-projects.cjs.
// Run: node --test tests/projects.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { runPart, scoped } from './fixtures/r5B-parts.mjs';
import { channelBox, channelDevice, tick } from './two-devices.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/projects', H = 3600e3, NOW = Date.now();
const M = modelContext({}).WizChatsListModel;
const iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
// Tag membership: thread id -> [space id]; each space belongs to one agent.
const SPACES = { trip: { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ops: { id: 'ops', name: '🛠️ Ops', agent: 'host-ops' }, boxed: { id: 'boxed', name: '📦 Boxed', agent: 'box' }, locked: { id: 'locked', name: '🔒 Locked', agent: 'locked' } };
const MEMBERS = { run: ['trip'], hostRun: ['ops'], hostAsk: ['ops'], inb: ['trip'], sent: ['trip'], arch: ['trip'], snz: ['trip'], other: [], host1: ['ops'], box1: ['boxed'], lock1: ['locked'], hostTrip: ['trip'] };
const ROWS = () => [row('run', 0.3, { status: 'running' }), row('inb', 1), row('sent', 2), row('arch', 9, { archived: true }), row('snz', 3, { deferred: true, deferredAt: iso(NOW) }), row('other', 0.5),
  row('host1', 4, { agent: 'host-ops' }), row('box1', 5, { agent: 'box' }), row('lock1', 6, { agent: 'locked' }), row('hostTrip', 0.2, { agent: 'host-ops' }), row('hid', 0.1, { hidden: true }), row('hostRun', 0.4, { agent: 'host-ops', status: 'running' }), row('hostAsk', 0.6, { agent: 'host-ops', needs: true })];

function part({ tweaks = '', inbox = ['inb'], isNew = () => false, chans = [], order = null } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, inboxIds: () => new Set(inbox), projectsOn: () => ` ${tweaks} `.includes(` ${ID} `), projectOrder: order };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const AG = { ready: true, list: [{ id: 'hermes', is_default: true }], sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes', onChange: () => () => {} };
  AG.others = () => [];
  const rowAgent = s => s.agent || 'hermes';
  const spacesOf = id => (MEMBERS[id] || []).map(k => SPACES[k]);
  // core/chats-channels.js inChannel for a Space feed: in that Space and that Space's agent.
  const inChannel = (c, s) => c.general ? !spacesOf(s.id).length : spacesOf(s.id).some(sp => sp.id === c.id) && rowAgent(s) === c.agent;
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: () => '', actNeeds: s => !!s.needs && !s.archived, actUnread: () => false,
    AGS: () => AG, agentName: () => 'Oscar', agentRec: id => ({ id }),
    ago: t => t ? '9:41' : '', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(n); return m ? { emoji: m[1], label: m[2], own: true } : { emoji: '💬', label: n, own: false }; },
    chanStore: () => ({ channels: chans }), chatVars: { readyOrder: 'newest', secOpen: {} }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), closeRowSheet: () => {}, elOf: () => null, esc, inChannel,
    isWorking: s => !s.archived && s.status === 'running', LIVE: { cardAt: s => iso(s.at), isNew, workGroups: () => ({}), agentInbox: { needs: () => [] } }, noteAt: n => n.at, renderChatList: () => {}, rowAgent,
    spacesOf, threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => '',
  });
  return api;
}
const rowsOf = html => [...html.matchAll(/data-chopen="([^"]+)"[\s\S]*?<span class="ch-ib-from">([^<]*)(?:<span class="ch-ib-st" data-tag-place="([^"]*)">([^<]*)<\/span>)?<\/span>/g)].map(m => ({ id: m[1], from: m[2], word: m[4] || '' }));

// The real core/chats-projects.js over the same rows: `boxOf` a routed agent's own lists, `chans` the box's store.
const FACE = n => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(n); return m ? { emoji: m[1], label: m[2], title: n, own: true } : { emoji: '💬', label: n, title: '💬 ' + n, own: false }; };
const CHAN = (id, extra = {}) => ({ id, agent: SPACES[id].agent, name: SPACES[id].name, createdAt: iso(NOW - 99 * H), ...extra });
function projects({ kept = { drafts: {} }, sent = {}, on = true, chans = [CHAN('trip', { coordinator: 'coord' })], rows = ROWS(), agent = '', width = 390, shell = 'phone', ibNeeds = s => !!s.needs, ibLine = () => '', attOf = () => null, core = {}, tweaks = '' } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, WeakSet });
  ctx.window = ctx; ctx.globalThis = ctx; ctx.document = { documentElement: { dataset: { shell, tweaks } } }; ctx.WizChatsListModel = M;
  ctx.WizCore = { chatsParts: {}, inboxIds: () => new Set(['inb']), projectsOn: () => t0.on, ...core };
  vm.runInContext(read('web/core/chats-projects.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const rowAgent = s => s.agent || 'hermes', CH = {}, calls = [], t0 = { rec: '', on, chat: null, n: 0 }, chatVars = { chanView: 'activity' }, W = { w: { id: 'w', agent } };
  const spacesOf = id => (id === 'coord' ? ['trip'] : MEMBERS[id] || []).map(k => SPACES[k]);
  const inChannel = (c, s) => c.general ? !spacesOf(s.id).length : spacesOf(s.id).some(sp => sp.id === c.id) && rowAgent(s) === c.agent;
  // the draft store and the outbox over plain objects; `kept` outlives a reload, as the device's storage does
  const all = () => kept.drafts, KIT = { drafts: { all, get: k => ({ text: '', files: [], ...all()[k] }), set: (k, text, files = []) => { if (text || files.length) all()[k] = { text, files }; else delete all()[k]; }, clear: k => { delete all()[k]; } } };
  const keyOf = w => (w.thread === '__new__' ? (agent ? 'agentnew:' + agent : 'new') : 'direct:' + w.thread), hooks = [], heard = {};
  ctx.localStorage = { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } }; ctx.addEventListener = (k, f) => { (heard[k] ||= []).push(f); };
  const saveDraft = id => { const v = CH[id]; if (v?.draftFor && v.draftFor === keyOf(W[id])) KIT.drafts.set(v.draftFor, v.draft || '', v.files || []); };
  const openIt = (id, sid) => { W[id].thread = sid; const d = KIT.drafts.get(keyOf(W[id])); Object.assign(CH[id] ||= {}, { draftFor: keyOf(W[id]), draft: d.text, files: d.files, readNav: (CH[id]?.readNav || 0) + 1 }); };
  ctx.WosModels = { selections: new Map() };
  const P = ctx.WizCore.chatsParts.projects({
    ibNeeds, ibLine, ago: () => '1h', AGS: () => ({ defaultId: () => 'hermes', isOther: a => !!a && a !== 'hermes' }), attOf, ibFinished: s => part().ibFinished(s, null), ch: id => (CH[id] ||= {}), chanAt: s => s.at, chanElsewhere: () => false, chanFace: c => FACE(c.name ?? c),
    chanFeedRows: (c, all) => { calls.push(['feed', c.id]); return all.filter(s => inChannel(c, s)); }, chanModelEmoji: async () => {}, chanOpen: () => null, channelsFor: (w, { archived = false } = {}) => chans.filter(c => !!c.archived === archived).map(c => ({ id: c.id, name: c.name })), chatsBack: w => { calls.push(['back', w.id]); w.thread = null; }, renderChatList: () => {}, chanStore: () => ({ channels: chans }), CHAN_STORE_MAX: 40, chatVars,
    clip: (s, n) => String(s).slice(0, n), closeSpacePicker: () => {}, elOf: () => ({ clientWidth: width, querySelector: () => null }), esc, ibTagFace: () => ({ ti: ' ch-ti-1', av: '<i></i>' }), H: { recordingFor: () => t0.rec }, pinMark: () => '<i class="ch-ib-pin"></i>', ibThreadRow: s => `<a data-chopen="${s.id}"></a>`, inChannel,
    isWorking: s => !s.archived && s.status === 'running', LIVE: { pinAgent: (sid, a) => calls.push(['pin', sid, a]), session: sid => rows.find(s => s.id === sid) || null, sessionsFor: a => rows.filter(s => a ? s.agent === a : true), chanStore: { chat: async (id, sid, route) => { calls.push(['chat', id, sid, route]); if (t0.chat) return t0.chat(id, sid); const to = sid || `n${++t0.n}`; MEMBERS[to] = [id]; return to; }, editNote: async (id, change) => { const c = chans.find(x => x.id === id), note = change(c.note || ''); if (note === null) return { ok: false, changed: true }; c.note = note; return { ok: true }; }, patch: async b => { calls.push(['patch', b]); return { ok: true }; }, coordinator: async id => { calls.push(['coordinator', id]); return 'made-' + id; } } }, norm: s => String(s).toLowerCase(),
    KIT, openChannelSheet: () => {}, openChat: (id, sid) => { calls.push(['open', id, sid]); openIt(id, sid); }, openNewDraft: id => openIt(id, '__new__'), saveDraft, setDraft: (id, text, files) => { Object.assign(CH[id], { draft: text, files }); saveDraft(id); }, OUTBOX: { forThread: sid => sent[sid] || [], onSent: f => hooks.push(f) }, owner: x => String(x).split('::')[0], renderThreadLive: w => { calls.push(['live', w.id]); }, renderThreadNow: () => {}, rowAgent, spaceAgent: s => s.agent, spaces: () => Object.values(SPACES), storeAgent: a => a, toast: (...a) => calls.push(['toast', ...a]), W: new Proxy({}, { get: (_, k) => W[k] }), CH, winAgent: w => agent || (w?.focus?.kind === 'agent' ? w.focus.key : ''),
  });
  return { P, KIT, ctx, W, CH, calls, t0, kept, sent, openIt, went: sid => hooks.forEach(f => f({ sessionId: sid })), hear: k => (heard[k] || []).forEach(f => f({})), type: (text, files = []) => Object.assign(CH.w, { draft: text, files }), chatVars, page: (sid = 'coord') => P.page({ id: 'w', thread: sid }, { clientWidth: width }) };
}
const groups = html => [...html.matchAll(/data-pjgroup="([a-z]+)"><h4>([^<]+)<small>(\d+)<\/small><\/h4>([\s\S]*?)<\/div>/g)].map(m => ({ state: m[1], head: m[2], n: +m[3], ids: [...m[4].matchAll(/data-pjthread="([^"]+)"/g)].map(x => x[1]) }));
const COORD = row('coord', 0.1, { status: 'running', title: '' });

test('#3317 the project page is the coordinator conversation: its name, Message <project>, no Coordinator row; threads under Needs you, Running, Done, each once', () => {
  const p = projects({ rows: [...ROWS().map(s => s.id === 'inb' ? { ...s, needs: true } : s), COORD] }).page();
  assert.equal(p.name, 'Trip');
  assert.deepEqual(groups(p.side), [
    { state: 'needs', head: 'Needs you', n: 1, ids: ['inb'] },
    { state: 'running', head: 'Running', n: 1, ids: ['run'] },
    { state: 'done', head: 'Done', n: 3, ids: ['sent', 'snz', 'arch'] },
  ]);
  assert.doesNotMatch(p.side + p.head + p.empty, /Coordinator|data-pjthread="coord"/);
  assert.match(p.side, /data-pjthread="run"[\s\S]*?<small>Working · Reply of run<\/small>/, 'a one-line status');
  assert.equal(projects().page('run'), null, 'a plain thread is no project page');
});

test('#3379 Needs you in a project is the Inbox row\'s yellow dot, by the same rule: never just being in Inbox (main, host-profile, container and restricted agents)', () => {
  const inbox = part(), ask = { state: 'needs_you', ask: 'Which hotel?' }, yellow = s => /data-mark="needs"/.test(inbox.ibThreadRow(s, 0));
  for (const [id, own] of [['trip', 'inb'], ['ops', 'host1'], ['boxed', 'box1'], ['locked', 'lock1']]) {
    const agent = SPACES[id].agent === 'hermes' ? {} : { agent: SPACES[id].agent };
    const look = extra => {
      const s = row(own, 1, { ...agent, ...extra }), t = projects({ chans: [CHAN(id, { coordinator: 'c-' + id, pinned: true })], rows: [s], ibNeeds: inbox.ibNeeds, ibLine: inbox.ibLine }), p = t.page('c-' + id);
      const g = groups(p.side); assert.equal(g.length, 1); assert.deepEqual(g[0].ids, [own]);
      assert.equal(g[0].state === 'needs', yellow(s), `${id}: the same dot in both`);
      for (const words of [said(t.P.homeBody(t.W.w)), said(t.P.inboxPins(t.W.w))]) assert.equal(/need/.test(words[id]), g[0].state === 'needs', `${id}: ${words[id]}`);
      assert.equal(/aria-label="1 needs you"/.test(p.head), g[0].state === 'needs', 'the Threads number');
      return [g[0].state, /<small>([^<]*)<\/small><\/span><time>/.exec(p.side)[1]];
    };
    assert.deepEqual(look({}), ['done', 'Reply of ' + own], 'a result only, in Inbox'); assert.deepEqual(look({ attention: { state: 'fyi' } })[0], 'done');
    assert.equal(look({ attention: ask, needs: true })[0], 'needs'); assert.equal(look({ status: 'running', attention: ask })[0], 'needs', 'asked while it still works');
    assert.equal(look({ status: 'running', attention: ask, lastUserAt: iso(NOW) })[0], 'running', 'answered: at work on it');
    assert.equal(look({ needs: true, archived: true })[0], 'done'); assert.deepEqual(look({ status: 'failed' }), ['done', 'Didn’t finish · open it to retry'], 'a failed run says so, as its Inbox row does');
  }
});

const SMART = { tweaks: 'wizard/projects wizard/smart-inbox', attOf: s => s.attention || null };
// One of each, newest first: what stands on top is the oldest here, so time alone never gives this order.
const mix = (agent, tag) => { const r = (id, h, extra) => { MEMBERS[tag + id] = tag ? [tag] : []; return row(tag + id, h, { ...agent, ...extra }); };
  return [r('done1', 0.1), r('done2', 0.2, { attention: { state: 'done' } }), r('snz2', 0.3, { deferred: true, deferredAt: iso(NOW) }), r('pin', 0.4), r('fail', 1, { status: 'failed' }), r('fyi', 2, { attention: { state: 'fyi' } }), r('run2', 3, { status: 'running' }), r('ask', 4, { needs: true }), r('old', 5), r('put', 6, { archived: true })]; };
const ruled = { autoArchived: s => /old$/.test(s.id), inboxRowsFacts: () => ({ pin: s => (/pin$/.test(s.id) ? 1 : 0) }) };
test('#3443 Smart inbox on: a project sorts as Inbox does, Done is one closed line, archived and auto-archived chats are in Archived (every agent kind)', () => {
  for (const [id, agent] of [['trip', {}], ['ops', { agent: 'host-ops' }], ['boxed', { agent: 'box' }], ['locked', { agent: 'locked' }]]) {
    const rows = mix(agent, id), t = projects({ ...SMART, core: ruled, rows, chans: [CHAN(id, { coordinator: 'c-' + id })] }), side = () => t.page('c-' + id).side, n = l => l.map(x => id + x);
    assert.deepEqual(groups(side()).map(g => [g.head, g.ids]), [['Needs you', n(['ask'])], ['Running', n(['run2'])], ['Updates', n(['pin', 'fail', 'fyi'])]], id);
    assert.match(side(), /data-pjfold="done" aria-expanded="false" aria-label="Done, 2 chats"><span>Done · 2<[\s\S]*data-pjfold="snoozed"[\s\S]*Snoozed · 1</);
    assert.doesNotMatch(side(), new RegExp(`data-pjthread="${id}(done1|done2|snz2|old|put)"`), 'folded away or in Archived');
    const tap = k => t.P.click({ target: { closest: s => (s === '[data-pjfold]' ? { dataset: { pjfold: k } } : null) } }, 'w', { id: 'w', thread: 'c-' + id });
    assert.equal(tap('done'), true); assert.match(side(), new RegExp(`aria-expanded="true"[\\s\\S]*data-pjthread="${id}done1"[\\s\\S]*data-pjthread="${id}done2"`)); assert.doesNotMatch(side(), /snz2|old"|put"/);
    tap('done'); assert.doesNotMatch(side(), /done1/);
    // Smart inbox off: as it was, every finished chat in the list
    const was = groups(projects({ rows, chans: [CHAN(id, { coordinator: 'c-' + id })], core: ruled }).page('c-' + id).side); assert.deepEqual(was.map(g => [g.state, g.n]), [['needs', 1], ['running', 1], ['done', 8]]);
  }
  const gone = projects({ ...SMART, core: ruled, rows: [row('inb', 9, { archived: true })] }).page().side; assert.match(gone, /finished chats are in Archived/); assert.doesNotMatch(gone, /data-pjgroup/);
  const read = projects({ ...SMART, core: ruled, rows: [row('inb', 1, { attention: { state: 'fyi' } })] }); assert.match(read.page().side, /Updates/);
});

test('#3443 Other follows the same order; Smart inbox or Projects off it is the plain list', () => {
  const rows = mix({}, ''), feed = { id: '__general__', general: true, agent: 'hermes' }, ids = html => [...html.matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]);
  const html = on => part({ tweaks: ID, order: projects({ ...SMART, core: ruled, rows, ...on }).ctx.WizCore.projectOrder }).tagRowsBody({ id: 'w' }, feed, rows);
  const on = html({}); assert.deepEqual(ids(on), ['ask', 'run2', 'pin', 'fail', 'fyi']); assert.match(on, /data-sectoggle="otherDone" aria-expanded="false"[^>]*><span>Done · 2<[\s\S]*Snoozed · 1</);
  for (const off of [{ tweaks: ID }, { on: false }]) assert.deepEqual(ids(html(off)), rows.map(s => s.id), 'newest first, everything');
});

test('#3379 the project\'s own chat keeps Archive and Snooze while it has a result in Inbox or a question', () => {
  const calm = extra => / ch-pj-calm/.test(projects({ chans: [CHAN('trip', { coordinator: 'inb' })], rows: [row('inb', 1, extra)] }).page('inb').cls);
  assert.equal(calm({}), false); assert.equal(calm({ needs: true }), false); assert.equal(calm({ status: 'running' }), true); assert.equal(calm({ archived: true }), true);
  assert.equal(/ ch-pj-calm/.test(projects({ chans: [CHAN('trip', { coordinator: 'sent' })] }).page('sent').cls), true, 'read and put away');
});

test('#3317 a chat whose turn ended but whose follow-up still runs is Running, as the chat list counts it', () => {
  const rows = ROWS().map(s => s.id === 'sent' ? { ...s, followUp: { active: true, count: 1 } } : s);
  assert.deepEqual(groups(projects({ rows }).page().side).find(g => g.state === 'running').ids.sort(), ['run', 'sent']);
});

test('#3317 agent parity: a routed agent\'s project (host-profile, container, restricted) holds its own chats only', () => {
  for (const [id, want] of [['ops', { needs: ['hostAsk'], running: ['hostRun'], done: ['host1'] }], ['boxed', { done: ['box1'] }], ['locked', { done: ['lock1'] }]]) {
    const got = groups(projects({ chans: [CHAN(id, { coordinator: 'c-' + id })] }).page('c-' + id).side);
    assert.deepEqual(Object.fromEntries(got.map(g => [g.state, g.ids])), want, id);
  }
});

test('#3317 beside the conversation where there is room, else tabs: in the phone\'s header, in a row of their own on the desktop', () => {
  const wide = projects({ width: 1200, shell: 'desktop' }).page(), narrow = projects({ width: 600, shell: 'desktop' }).page(), phone = projects().page();
  assert.ok(wide.wide && !wide.head && !wide.bar);
  assert.ok(!narrow.head && /role="tablist"/.test(narrow.bar)); assert.ok(!phone.bar && /role="tablist"/.test(phone.head));
});

const said = html => Object.fromEntries([...html.matchAll(/data-chchan="([^"]+)"[\s\S]*?<span class="ch-pjc-s">([\s\S]*?)<\/button>/g)].map(m => [m[1], m[2].split('<').map(x => x.slice(x.indexOf('>') + 1)).join('')]));
test('#3317 the Projects home: New project, then a card per project with its counts, never its description (#3368), and no list of other chats (#3380)', () => {
  const t = projects({ chans: [CHAN('trip', { coordinator: 'coord', note: 'Lisbon in April.\n\n## Memory\nPrefer trains.' }), { id: 'alerts', kind: 'alerts', agent: 'hermes', name: 'Alerts' }], rows: ROWS().filter(s => !s.agent).map(s => s.id === 'inb' ? { ...s, needs: true } : s) });
  const html = t.P.homeBody(t.W.w), at = s => html.indexOf(s);
  assert.ok(at('data-pjnew') >= 0 && at('data-pjnew') < at('ch-pjc"'));
  assert.equal((html.match(/data-chchan="trip"/g) || []).length, 1); assert.doesNotMatch(html, /alerts/, 'Alerts is no project');
  assert.equal(said(html).trip, '5 chats · 1 needs you · 1 running'); assert.doesNotMatch(html, /Lisbon in April/);
  assert.doesNotMatch(html, /data-chopen|Other chats|__general__/, 'no heading, count or rows of the chats in no project');
  const none = projects({ chans: [] });
  assert.match(none.P.homeBody(none.W.w), /data-pjnew[\s\S]*Projects keep an ongoing effort in one place/);
});

test('#3368 the pinned projects stand on top of Inbox: the home\'s own words, once each, in pin order, in the chat rows\' own frame with no pin mark (#3377)', () => {
  const pins = [CHAN('ops', { pinned: true, pinOrder: 1, coordinator: 'c-ops' }), CHAN('trip', { pinned: true, pinOrder: 0, coordinator: 'coord', note: 'Lisbon in April.' }), CHAN('boxed'), CHAN('locked', { pinned: true, pinOrder: 2, archived: true })];
  const t = projects({ chans: pins }), html = t.P.inboxPins(t.W.w), ids = [...html.matchAll(/data-chchan="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(ids, ['trip', 'ops'], 'not the unpinned one, not the archived one');
  assert.doesNotMatch(html, /ch-ib-pin|Lisbon/);
  assert.equal(html.match(/<div class="ch-ib-wrap ch-ib-slim ch-pjw[^"]*"[^>]*><button type="button" class="ch-row ch-ib-row ch-pjc"/g).length, 2, 'the row\'s frame'); assert.doesNotMatch(t.P.homeBody(t.W.w), /ch-pjw/, 'Projects keeps its own card');
  const home = t.P.homeBody(t.W.w); assert.deepEqual(said(html), Object.fromEntries(Object.entries(said(home)).filter(([k]) => ids.includes(k))), 'a routed agent\'s project too: the same words in both places');
  assert.equal(home.match(/data-chchan="(trip|ops|boxed)"/g).length, 3, 'Projects keeps them all'); assert.equal(home.match(/ch-ib-pin/g).length, 2);
  assert.equal(said(html).ops, '3 chats · 1 needs you · 1 running');
  assert.deepEqual(t.calls.filter(c => c[0] === 'feed'), [], 'no read per card');
  pins[1].pinned = false; assert.doesNotMatch(t.P.inboxPins(t.W.w), /"trip"/); assert.match(t.P.homeBody(t.W.w), /"trip"/, 'unpinned: only the shortcut goes');
  assert.equal(projects().P.inboxPins({ id: 'w' }), '', 'no pins: nothing'); assert.equal(projects({ on: false, chans: pins }).P.inboxPins({ id: 'w' }), '', 'off: nothing');
  assert.equal(said(projects({ chans: [CHAN('trip', { pinned: true, pinOrder: 0 })], rows: [] }).P.inboxPins({ id: 'w' })).trip, 'No chats yet');
});

test('#3317 Chats opens on Projects once; the view the owner picks after that stays. Off: nothing settles, opens or draws', () => {
  const t = projects(); t.P.settle(t.W.w); assert.equal(t.chatVars.chanView, 'channels');
  t.chatVars.chanView = 'activity'; t.P.settle(t.W.w); assert.equal(t.chatVars.chanView, 'activity');
  const off = projects({ on: false }); off.P.settle(off.W.w);
  assert.equal(off.chatVars.chanView, 'activity'); assert.equal(off.P.open(off.W.w, 'trip'), false); assert.equal(off.page(), null);
  assert.equal(off.P.newPick({ id: 'w', thread: '__new__' }), ''); assert.equal(off.ctx.WizCore.projectTitle('coord'), '');
});

test('#3317 a project opens as its coordinator, made on the first open; Other and Alerts are no project', async () => {
  const t = projects({ chans: [CHAN('trip', { coordinator: 'coord' }), CHAN('ops'), { id: 'alerts', kind: 'alerts', agent: 'hermes', name: 'Alerts' }], rows: [...ROWS(), COORD] });
  assert.equal(t.P.open(t.W.w, 'trip'), true); assert.deepEqual(t.calls, [['open', 'w', 'coord']]);
  assert.equal(t.P.open(t.W.w, 'ops'), true); await tick(); await tick(); assert.deepEqual(t.calls.slice(1), [['coordinator', 'ops'], ['pin', 'made-ops', 'host-ops'], ['open', 'w', 'made-ops']]);
  assert.equal(t.P.open(t.W.w, '__general__'), false); assert.equal(t.P.open(t.W.w, 'alerts'), false);
  assert.equal(t.ctx.WizCore.projectTitle('coord'), '✈️ Trip', 'its window and rows say the project\'s name');
});

test('#3351 a project\'s main chat opened from a row shows Chat, whatever tab was last used; Back keeps the tab; a thread changes nothing (main and routed agents)', () => {
  for (const id of ['trip', 'ops', 'boxed', 'locked']) for (const last of ['threads', 'notes']) {
    const lead = 'c-' + id, t = projects({ chans: [CHAN(id, { coordinator: lead })] }); t.openIt('w', lead); t.CH.w.pjTab = last;
    t.P.opened('w', 'inb', false); t.P.opened('w', lead, true); assert.match(t.page(lead).attr, new RegExp(`pjshow="${last}"`), id + ': Back is the tab he left');
    t.P.opened('w', lead, false); assert.match(t.page(lead).attr, /pjshow="chat"/, id + ': opened on Chat after ' + last);
  }
  const off = projects({ on: false }); off.openIt('w', 'coord'); off.CH.w.pjTab = 'threads'; off.P.opened('w', 'coord', false); assert.equal(off.CH.w.pjTab, 'threads', 'off: nothing');
});

test('#3317 the note is instructions and memory: an older note is all instructions, both survive a round trip', () => {
  const N = projects().ctx.WizCore.projectNote, plain = o => JSON.parse(JSON.stringify(o));
  assert.deepEqual(plain(N.split('Budget 2000.\nTrains.')), { instructions: 'Budget 2000.\nTrains.', memory: '' });
  for (const x of [{ instructions: 'A\nb', memory: 'C' }, { instructions: '', memory: 'C' }, { instructions: 'A', memory: '' }]) assert.deepEqual(plain(N.split(N.join(x))), x);
});

test('off: the plain list and General, as before', () => {
  const api = part();
  const html = api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ROWS());
  assert.match(html, /data-sec="tag-view"/);
  assert.doesNotMatch(html, /data-pjstate|ch-pj/);
  assert.match(api.tagRowsBody({ id: 'w' }, { id: '__general__', name: 'General', general: true }, ROWS()), /ch-ib-from">General</);
});

test('channelFace: General reads Other only with the switch on', () => {
  for (const [tweaks, want] of [['', 'General'], [ID, 'Other'], ['wizard/two-sidebars ' + ID, 'Other']]) {
    const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, RegExp, setTimeout });
    ctx.window = ctx; ctx.globalThis = ctx; ctx.document = { documentElement: { dataset: { tweaks } } };
    vm.runInContext(read('web/core/chats.js'), ctx);
    assert.equal(ctx.WizCore.channelFace('General', true).label, want, JSON.stringify(tweaks));
    assert.equal(ctx.WizCore.channelFace('✈️ Trip').label, 'Trip', 'a real folder keeps its name');
    assert.equal(ctx.WizCore.projectsOn(), !!tweaks.includes(ID));
  }
});

// The real live.js channel store (tests/two-devices.mjs): the coordinator made on a project's first open, shared by two
// devices that open it at once; the note shown at once and on the other device; a routed agent's project makes its
// coordinator for that agent.
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const CHS = () => [{ id: 'trip', agent: 'hermes', name: '✈️ Trip', order: 0, createdAt: '2026-11-01T00:00:00.000Z', archived: false, pinned: false },
  { id: 'ops', agent: 'host-ops', name: '🛠️ Ops', order: 1, createdAt: '2026-11-01T00:00:00.000Z', archived: false, pinned: false },
  { id: 'alerts', agent: 'hermes', name: 'Alerts', order: -1, kind: 'alerts', createdAt: '2026-11-01T00:00:00.000Z', archived: false, pinned: true, pinOrder: 0 }];

test('two devices opening a project at once end up in the same coordinator; it is filed in the project', async () => {
  const box = channelBox({ channels: CHS(), tags: true }), a = channelDevice(box), b = channelDevice(box);
  await a.pull(); await b.pull();
  const [x, y] = await Promise.all([a.coordinator('trip'), b.coordinator('trip')]);
  await settle(); await a.pull(); await b.pull();
  assert.ok(x && x === y, `one coordinator: ${x} / ${y}`);
  assert.equal(box.channels.find(c => c.id === 'trip').coordinator, x);
  assert.equal(box.members['hermes|' + x], 'trip', 'filed in the project');
  assert.equal(await a.coordinator('trip'), x, 'opening again makes nothing new');
  assert.equal(box.made.length, 1, 'only the device that won the claim made a chat (no orphan empty chat)');
  assert.equal(a.state().tags, true, 'the list keeps its Tags flag through the edit');
  assert.equal(await a.coordinator('alerts'), '', 'Alerts is no project');
});

test('a routed agent\'s project (host-profile) makes its coordinator for that agent', async () => {
  const box = channelBox({ channels: CHS() }), a = channelDevice(box);
  await a.pull();
  const sid = await a.coordinator('ops');
  assert.ok(sid);
  assert.deepEqual(box.made.map(m => m.agent), ['host-ops']);
  assert.equal(box.members['host-ops|' + sid], 'ops');
});

test('the note: shown at once, saved on the box, read by the other device; offline makes no coordinator', async () => {
  const box = channelBox({ channels: CHS() }), a = channelDevice(box), b = channelDevice(box);
  await a.pull(); await b.pull();
  a.patch({ id: 'trip', note: '  Prefer trains.  ' });
  assert.equal(a.state().channels.find(c => c.id === 'trip').note, 'Prefer trains.', 'shown at once');
  await settle(); await b.pull();
  assert.equal(b.state().channels.find(c => c.id === 'trip').note, 'Prefer trains.');
  a.patch({ id: 'trip', note: '' }); await settle(); await b.pull();
  assert.equal(b.state().channels.find(c => c.id === 'trip').note, undefined, 'cleared');
  b.offline = true;
  assert.equal(await b.coordinator('trip'), '', 'offline: no coordinator, nothing claimed');
  assert.equal(box.channels.find(c => c.id === 'trip').coordinator, undefined);
});

test('#3317 making a project\'s chat was cut off after the claim: the next open, on any device, finishes it with the same id (main and routed)', async () => {
  for (const [id, agent] of [['trip', 'hermes'], ['ops', 'host-ops']]) for (const step of [1, 2]) { // 1: the chat, 2: its filing
    const box = channelBox({ channels: CHS(), tags: true }), a = channelDevice(box), b = channelDevice(box); await a.pull(); await b.pull();
    const real = box.req; let seen = 0;
    box.req = (url, init = {}) => { if (/api\/sessions/.test(url) && init.method === 'POST' && step === 1 || /membership/.test(url) && step === 2) { if (!seen++) box.fail(1); } return real(url, init); };
    assert.equal(await a.coordinator(id), '', 'cut off'); await settle(); await b.pull();
    const sid = box.channels.find(c => c.id === id).coordinator; assert.ok(sid); assert.equal(box.members[agent + '|' + sid], undefined);
    assert.equal(await b.coordinator(id), sid); assert.equal(box.members[agent + '|' + sid], id, 'filed'); assert.equal(box.made.at(-1).id, sid); assert.equal(box.made.at(-1).agent, agent);
    const n = box.log.length; assert.equal(await b.coordinator(id), sid); assert.equal(box.log.length, n, 'asked once');
  }
});

test('#3317 a note saved offline changes nothing here, says so, and saves on the next try', async () => {
  const box = channelBox({ channels: CHS() }), a = channelDevice(box); box.channels[0].note = 'Old'; await a.pull();
  const save = () => a.editNote('trip', n => (n === 'Old' ? 'Mine' : null)), here = () => a.state().channels.find(c => c.id === 'trip').note;
  a.offline = true; for (let i = 0; i < 2; i++) { const r = await save(); assert.equal(r.ok, false); assert.equal(r.changed, undefined, 'never "changed elsewhere"'); assert.equal(here(), 'Old'); }
  a.offline = false; assert.ok((await save()).ok); assert.equal(box.channels[0].note, 'Mine'); assert.equal(here(), 'Mine');
});

test('#3317 two devices: one saves the instructions while the other, with a stale list, saves the memory: both are kept', async () => {
  const box = channelBox({ channels: CHS() }), a = channelDevice(box), b = channelDevice(box), N = projects().ctx.WizCore.projectNote;
  await a.pull(); await b.pull();
  await a.editNote('trip', n => N.join({ ...N.split(n), instructions: 'Prefer trains.' }));
  await b.editNote('trip', n => N.join({ ...N.split(n), memory: 'Hotel is booked.' })); // b never pulled a's save itself
  await settle(); await a.pull();
  assert.equal(box.channels.find(c => c.id === 'trip').note, 'Prefer trains.\n\n## Memory\nHotel is booked.');
  assert.equal(a.state().channels.find(c => c.id === 'trip').note, 'Prefer trains.\n\n## Memory\nHotel is booked.');
});

test('#3317 two devices saving the two parts at the same moment: both are kept; a box from before noteWas still saves', async () => {
  const N = projects().ctx.WizCore.projectNote, note = b => b.channels.find(c => c.id === 'trip').note;
  const box = channelBox({ channels: CHS() }), a = channelDevice(box), b = channelDevice(box);
  await a.pull(); await b.pull(); box.race(2); // both read the note before either saves
  const r = await Promise.all([a.editNote('trip', n => N.join({ ...N.split(n), instructions: 'Prefer trains.' })), b.editNote('trip', n => N.join({ ...N.split(n), memory: 'Hotel is booked.' }))]);
  assert.ok(r.every(x => x.ok)); assert.equal(note(box), 'Prefer trains.\n\n## Memory\nHotel is booked.');
  const old = channelBox({ channels: CHS() }), c = channelDevice(old); old.oldNotes = true; await c.pull();
  assert.ok((await c.editNote('trip', () => 'Prefer trains.')).ok); assert.equal(note(old), 'Prefer trains.');
});

test('#3317 an archived project is one tap from coming back: folded under the home, Restore; archiving leaves its page', async () => {
  const t = projects({ chans: [CHAN('trip', { coordinator: 'coord' }), CHAN('ops', { archived: true, coordinator: 'c-ops' })] });
  const shut = t.P.homeBody(t.W.w);
  assert.match(shut, /Archived projects<\/span><small>1</); assert.doesNotMatch(shut, /data-pjrestore|data-chchan="ops"/);
  t.chatVars.chanArchOpen = true; assert.match(t.P.homeBody(t.W.w), /data-pjrestore="ops"/);
  assert.equal(t.P.click({ target: { closest: s => (s === '[data-pjrestore]' ? { dataset: { pjrestore: 'ops' } } : null) } }, 'w', t.W.w), true);
  assert.deepEqual(JSON.parse(JSON.stringify(t.calls)), [['patch', { id: 'ops', archived: false }]]);
  t.CH.w ||= {}; t.W.w.thread = 'other'; t.ctx.WizCore.projectArchived('ops'); assert.equal(t.W.w.thread, 'other', 'another chat stays');
  t.W.w.thread = 'c-ops'; t.ctx.WizCore.projectArchived('ops'); assert.equal(t.W.w.thread, null, 'its own page goes back');
  assert.doesNotMatch(projects().P.homeBody({ id: 'w' }), /Archived projects/, 'none archived: no line');
});

test('#3317 a part changed on another device while he edits it is never written over silently; the other part\'s editor keeps its words', async () => {
  const chans = [CHAN('trip', { coordinator: 'coord', note: 'Old plan.' })], t = projects({ chans }); t.W.w.thread = 'coord';
  const tap = (attr, val) => t.P.click({ target: { closest: s => (s === `[data-${attr}]` ? { dataset: { [attr]: val } } : null) } }, 'w', t.W.w), side = () => t.P.page(t.W.w, { clientWidth: 1200 }).side;
  const type = (part, value) => t.P.typed('w', { dataset: { pjtext: part }, value }), settle = () => new Promise(r => setTimeout(r, 5));
  tap('pjedit', 'instructions'); type('instructions', 'My plan.'); tap('pjedit', 'memory'); type('memory', 'Booked.');
  assert.match(side(), />My plan\.<\/textarea>/); assert.match(side(), />Booked\.<\/textarea>/);
  chans[0].note = 'Their plan.'; // the other device saved meanwhile
  tap('pjsave', 'instructions'); await settle();
  assert.equal(chans[0].note, 'Their plan.'); assert.match(side(), /Changed elsewhere meanwhile:<\/b> Their plan\./); assert.match(side(), />My plan\.<\/textarea>/);
  tap('pjsave', 'memory'); await settle(); assert.equal(chans[0].note, 'Their plan.\n\n## Memory\nBooked.', 'the untouched part saves');
  tap('pjsave', 'instructions'); await settle(); assert.equal(chans[0].note, 'My plan.\n\n## Memory\nBooked.', 'his second Save is his answer'); assert.doesNotMatch(side(), /textarea/);
});

test('#3317 the Projects home reads no project list of its own, however many projects; a project page reads its one', () => {
  const chans = Array.from({ length: 12 }, (_, i) => ({ ...CHAN('trip', { coordinator: 'co' + i, count: 5 }), id: 'p' + i, name: 'Project ' + i })), t = projects({ chans });
  const html = t.P.homeBody(t.W.w); assert.equal(html.match(/data-chchan="p\d+"/g).length, 12); assert.match(html, /4 chats/, 'the box\'s own count, less its own chat');
  assert.deepEqual(t.calls.filter(c => c[0] === 'feed'), []);
  t.page('co3'); assert.deepEqual(t.calls.filter(c => c[0] === 'feed').map(c => c[1]), ['p3']);
});

test('#3317 with Projects on taking a chat out of nothing says project; off, folder', () => {
  const src = read('web/core/chats-setup.js'), a = src.indexOf('  function fileInGeneral('), b = src.indexOf('\n  }\n', a) + 4; let on = true; const toasts = [];
  const ctx = vm.createContext({ spacesOf: () => [], chanTags: () => true, spaceMember: () => true, toast: (i, t) => toasts.push(t) }); ctx.WizCore = { projectsOn: () => on };
  vm.runInContext(src.slice(a, b) + ';this.f = fileInGeneral;', ctx); ctx.f('x', ''); on = false; ctx.f('x', ''); assert.deepEqual(toasts, ['Not in a project', 'Not in a folder']);
});

/* ---- a chat started in a project is a thread from the start ---- */
const tapOf = (sel, data = {}) => ({ target: { closest: s => (s === sel ? { dataset: data } : null) } });
const plain = x => JSON.parse(JSON.stringify(x));
const later = async () => { for (let i = 0; i < 4; i++) await tick(); };
const AGENT_OF = id => (id === 'trip' ? '' : SPACES[id].agent);
// Picks `pick` ('' = None) in the Project sheet over the box.
async function choose(t, pick) {
  let tap; const el = () => ({ dataset: {}, addEventListener: (k, f) => { if (k === 'click') tap = f; }, querySelector: () => null, querySelectorAll: () => [] });
  t.ctx.document.createElement = el; t.ctx.document.body = { appendChild() {} }; t.ctx.requestAnimationFrame = () => {};
  t.P.click(tapOf('[data-pjpick]'), 'w', t.W.w); if (!tap) return false;
  // (the sheet's own close handler came first; the choice's is the last one)
  tap({ target: { closest: s => (s === '[data-pjset]' ? { dataset: { pjset: pick } } : null) } }); await later(); return true;
}

test('#3317 agent parity: New chat in a project opens a chat of that project\'s agent, filed there; Back is the project; the window keeps its own agent', async () => {
  for (const id of ['trip', 'ops', 'boxed', 'locked']) {
    const t = projects({ chans: [CHAN(id, { coordinator: 'c-' + id })] }), a = AGENT_OF(id); t.openIt('w', 'c-' + id);
    assert.equal(t.P.click(tapOf('[data-pjchat]'), 'w', t.W.w), true); assert.equal(t.P.click(tapOf('[data-pjchat]'), 'w', t.W.w), true); await later();
    assert.deepEqual(plain(t.calls), [['chat', id, '', null], ...(a ? [['pin', 'n1', a]] : []), ['open', 'w', 'n1']], id + ': one chat, however often it is tapped');
    assert.deepEqual([...t.CH.w.trail], ['c-' + id]); assert.equal(t.W.w.focus, undefined); assert.equal(t.ctx.WizCore.projectTitle('n1'), 'New chat'); assert.match(t.P.hello('n1'), /New chat in /);
    delete MEMBERS.n1;
  }
});

test('#3317 the words left in a project\'s new chat are its thread\'s draft: under Draft in that project, never in another chat, also after a reload; an unused chat is opened again', async () => {
  const chans = [CHAN('trip', { coordinator: 'coord' }), CHAN('ops', { coordinator: 'c-ops' })], t = projects({ chans, rows: [] }), go = async (x, id) => { x.openIt('w', id); x.P.click(tapOf('[data-pjchat]'), 'w', x.W.w); await later(); return x.W.w.thread; };
  assert.equal(await go(t, 'coord'), 'n1'); assert.deepEqual(groups(t.page().side), [], 'nothing written: no row');
  assert.equal(await go(t, 'coord'), 'n1', 'the same one again, made sure of on the box'); assert.deepEqual(plain(t.calls.at(-2)), ['chat', 'trip', 'n1', null]);
  t.type('Book the train'); t.CH.w.draftFor = 'direct:n1'; t.KIT.drafts.set('direct:n1', 'Book the train');
  assert.equal(await go(t, 'c-ops'), 'n2'); assert.equal(t.CH.w.draft, '', 'another project\'s new chat is empty');
  assert.equal(await go(t, 'coord'), 'n3', 'the next one is a new chat');
  const again = projects({ chans, rows: [], kept: t.kept }); // (a reload)
  assert.deepEqual(groups(again.page().side), [{ state: 'draft', head: 'Draft', n: 1, ids: ['n1'] }]); assert.match(again.page().side, /Book the train[\s\S]*Not sent yet/);
  chans[0].count = 3; // (the box counts its empty chats too: its own, the draft and the unused one)
  assert.match(again.P.homeBody(again.W.w), /No chats yet/, 'a draft is no chat yet');
  for (const k of ['n1', 'n2', 'n3']) delete MEMBERS[k];
});

test('#3317 sent from there: listed as Running until the box lists it, one row all along; a failed send says so', async () => {
  const rows = [], t = projects({ rows }); t.openIt('w', 'coord'); t.P.click(tapOf('[data-pjchat]'), 'w', t.W.w); await later();
  t.sent.n1 = [{ sessionId: 'n1', text: 'Book the train', state: 'failed' }]; assert.equal(groups(t.page().side)[0].state, 'needs'); assert.equal(t.P.newPick(t.W.w), '', 'on its way: its project is set');
  // (its row while this device holds the send, live.js addSynthetic: taken back by Stop, its words are a draft again)
  rows.push({ id: 'n1', synthetic: true, title: 'Book the train', status: 'submitting', at: NOW, preview: 'Book the train' }); assert.deepEqual(groups(t.page().side).flatMap(g => g.ids), ['n1'], 'one row'); assert.equal(t.ctx.WizCore.projectNew('n1'), true);
  rows.pop(); const back = t.sent.n1; t.sent.n1 = []; t.kept.drafts['direct:n1'] = { text: 'Book the train', files: [] }; assert.equal(groups(t.page().side)[0].state, 'draft'); delete t.kept.drafts['direct:n1']; t.sent.n1 = back;
  t.sent.n1[0].state = 'queued'; assert.deepEqual(groups(t.page().side)[0], { state: 'running', head: 'Running', n: 1, ids: ['n1'] }); assert.equal(t.ctx.WizCore.projectTitle('n1'), 'Book the train');
  t.went('n1'); t.sent.n1 = []; assert.equal(groups(t.page().side)[0].state, 'running');
  rows.push(row('n1', 0)); assert.deepEqual(groups(t.page().side).map(g => [g.state, ...g.ids]), [['done', 'n1']]); assert.equal(t.ctx.WizCore.projectTitle('n1'), '', 'the box\'s own title now');
  assert.deepEqual(JSON.parse(t.kept['wos.projects.new.v1']), {}, 'nothing to remember'); delete MEMBERS.n1;
});

test('#3382 the desktop\'s Project line is text that says whether its menu is open; the phone keeps its pill; every agent\'s window, main, host-profile, container and restricted', () => {
  for (const agent of ['', ...['ops', 'boxed', 'locked'].map(id => SPACES[id].agent)]) {
    const line = shell => { const t = projects({ shell, agent }); t.W.w.thread = '__new__'; return [t, t.P.newPick(t.W.w)]; }, [t, shut] = line('desktop');
    assert.match(shut, /aria-expanded="false" aria-label="Project: None\. Change"><span>Project:<\/span><b>None<\/b>/, agent);
    t.chatVars.spacePicker = { pick: 'w' }; assert.match(t.P.newPick(t.W.w), /aria-expanded="true"/, 'painted again while open'); t.chatVars.spacePicker = { pick: 'w2' }; assert.match(t.P.newPick(t.W.w), /aria-expanded="false"/, 'another window\'s menu');
    const phone = line('phone')[1]; assert.match(phone, /<span>Project<\/span>/); assert.doesNotMatch(phone, /aria-expanded/);
  }
});

test('#3382 the menu stands over its line inside the pane, follows it, turns into its choices alone when there is little room, and goes with it', () => {
  const src = read('web/core/chats-projects.js'), a = src.indexOf('  function standOver('), b = src.indexOf('\n  }\n', a) + 4; let shut = 0, heard = null;
  const rect = r => ({ getBoundingClientRect: () => ({ ...r, width: r.right - r.left }) }), low = new Set();
  const g = { line: { left: 556, top: 738, right: 677 }, pane: { left: 440, top: 92, right: 1440 } }, row = { left: 556, top: 738, right: 1324 };
  const pane = { getBoundingClientRect: () => rect(g.pane).getBoundingClientRect(), querySelector: s => (s === '[data-pjpick]' && g.line ? { ...rect(g.line), parentElement: rect(row) } : null) };
  const chatVars = {}, p = {}, card = { style: {} }, wrap = { firstElementChild: card, classList: { toggle: (c, on) => { if (on) low.add(c); else low.delete(c); } } }; chatVars.spacePicker = p;
  const ctx = vm.createContext({ chatVars, elOf: () => pane, closeSpacePicker: () => { shut++; }, innerHeight: 900, addEventListener: (k, f) => { heard = f; }, removeEventListener: (k, f) => { if (heard === f) heard = null; } }); ctx.window = ctx;
  vm.runInContext(src.slice(a, b) + ';this.f = standOver;', ctx); ctx.f({ id: 'w' }, p, wrap);
  assert.deepEqual({ ...card.style }, { left: '556px', bottom: '168px', maxWidth: '768px', maxHeight: '632px' }); assert.equal(low.size, 0);
  ctx.innerHeight = 340; g.line = { left: 556, top: 178, right: 677 }; heard();
  assert.deepEqual([card.style.bottom, card.style.maxHeight, low.has('ch-pjs-low')], ['168px', '72px', true], 'a short window');
  g.line.top = 110; heard(); assert.deepEqual([card.style.bottom, card.style.maxHeight], ['188px', '52px'], 'never over the pane\'s top');
  g.line = null; heard(); assert.equal(shut, 1, 'the line is gone'); p.off(); assert.equal(heard, null, 'nothing left listening');
});

test('#3317 picking a project over a new chat moves its words, files and model there; None moves them back; another project moves them on', async () => {
  const t = projects({ chans: [CHAN('trip', { coordinator: 'coord' }), { ...CHAN('trip'), id: 'home', name: 'Home' }] }), f = [{ id: 'f1', name: 'a.png' }]; t.openIt('w', '__new__'); t.type('Plan it', f); t.CH.w.newModel = { model: 'm', provider: 'p' };
  assert.match(t.P.newPick(t.W.w), /<b>None<\/b>/); await choose(t, 'trip');
  assert.equal(t.W.w.thread, 'n1'); assert.deepEqual(plain(t.kept.drafts), { 'direct:n1': { text: 'Plan it', files: f } }); assert.equal(t.CH.w.draft, 'Plan it'); assert.deepEqual({ ...t.ctx.WosModels.selections.get('n1') }, { model: 'm', provider: 'p', version: 0 }); assert.equal(t.CH.w.newModel, null);
  assert.match(t.P.newPick(t.W.w), /<b>✈️ Trip<\/b>/); await choose(t, 'home'); assert.deepEqual(Object.keys(t.kept.drafts), ['direct:n2']); assert.equal(t.ctx.WosModels.selections.get('n2').model, 'm', 'the model goes along');
  await choose(t, ''); assert.equal(t.W.w.thread, '__new__'); assert.deepEqual(plain(t.kept.drafts), { new: { text: 'Plan it', files: f } }); assert.deepEqual(plain(t.CH.w.newModel), { model: 'm', provider: 'p' });
  t.openIt('w', 'coord'); t.P.click(tapOf('[data-pjchat]'), 'w', t.W.w); await later(); assert.equal(t.W.w.thread, 'n3', 'the emptied one, made with that model, is not the next New chat'); assert.equal(t.ctx.WosModels.selections.get('n3'), undefined);
  t.W.w2 = { id: 'w2', thread: 'coord' }; t.CH.w2 = {}; t.P.click(tapOf('[data-pjchat]'), 'w2', t.W.w2); await later(); assert.equal(t.W.w2.thread, 'n4', 'nor one open in another window');
  for (const k of ['n1', 'n2', 'n3', 'n4']) delete MEMBERS[k];
});

test('#3317 the words stay where they are when the box can\'t be reached, when he goes elsewhere meanwhile, under a voice note, an upload or a private model', async () => {
  const t = projects({ chans: [CHAN('trip')] }), stay = why => { assert.equal(t.CH.w.draft, 'Plan it', why); assert.equal(t.W.w.thread, '__new__', why); }; t.openIt('w', '__new__'); t.type('Plan it');
  t.t0.rec = '__new__'; assert.equal(await choose(t, 'trip'), false); assert.match(t.calls.at(-1)[2], /voice note first/); t.t0.rec = '';
  t.CH.w.files = [{ uploading: true }]; assert.equal(await choose(t, 'trip'), false); assert.match(t.calls.at(-1)[2], /upload/); t.CH.w.files = [];
  t.CH.w.newModel = { model: 'm', provider: 'p', agent: 'locked' }; await choose(t, 'trip'); assert.match(t.calls.at(-1)[2], /private agent/i); stay('private'); t.CH.w.newModel = null;
  t.t0.chat = async () => ''; await choose(t, 'trip'); assert.match(t.calls.at(-1)[2], /check the connection/); stay('offline');
  t.t0.chat = async () => { t.CH.w.draft = ''; return 'n8'; }; await choose(t, 'trip'); assert.equal(t.W.w.thread, '__new__', 'sent meanwhile'); t.CH.w.draft = 'Plan it';
  t.t0.chat = async () => { t.CH.w.readNav++; return 'n9'; }; await choose(t, 'trip'); stay('elsewhere'); assert.ok(!t.calls.some(c => c[0] === 'open'));
});

test('#3317 a project of another agent keeps its chat: no Project line over it; Projects off, nothing is drawn and the words are drafts again', async () => {
  const t = projects({ chans: [CHAN('ops', { coordinator: 'c-ops' }), CHAN('trip', { coordinator: 'coord' })] });
  for (const [c, text] of [['c-ops', 'for ops'], ['coord', 'for trip']]) { t.openIt('w', c); t.P.click(tapOf('[data-pjchat]'), 'w', t.W.w); await later(); t.KIT.drafts.set('direct:' + t.W.w.thread, text); if (c === 'c-ops') { assert.equal(t.P.newPick(t.W.w), ''); assert.match(t.P.hello('n1'), /Ops/); } }
  t.t0.on = false; assert.equal(t.P.newPick(t.W.w), ''); assert.equal(t.P.hello('n1'), ''); assert.equal(t.ctx.WizCore.projectTitle('n1'), '');
  t.hear('wos:tweak-choice'); assert.equal(t.kept.drafts['direct:n2'].text, 'for trip', 'the one open in a window waits'); t.openIt('w', 'elsewhere'); t.ctx.WosExperience = { state: { tweaks: [{}] } }; t.P.settle(t.W.w); // (or the switch went off on another device)
  const d = t.kept.drafts, k = Object.keys(d); assert.equal(d['agentnew:host-ops'].text, 'for ops', 'its own agent\'s only'); assert.equal(d[k.find(x => /^new:/.test(x))].text, 'for trip'); assert.equal(k.length, 2);
  for (const n of ['n1', 'n2']) delete MEMBERS[n];
});

test('#3317 a folder left open or in front from before the switch went on never files a new chat unseen, in any window', () => {
  const t = projects(); t.W.a = { id: 'a', focus: { kind: 'space', key: 'trip' } }; t.W.b = { id: 'b', thread: '__new__', focus: { kind: 'space', key: 'trip' } };
  t.P.settle(t.W.w); t.P.settle(t.W.a); t.P.settle(t.W.b); assert.equal(t.W.a.focus, null); assert.equal(t.W.b.focus, null);
});

test('#3317 the box: a project\'s new chat is an empty chat of its agent, filed there (main, host-profile); cut off or offline it is none, and the same id is finished next time', async () => {
  for (const [id, agent] of [['trip', 'hermes'], ['ops', 'host-ops']]) {
    const box = channelBox({ channels: CHS(), tags: true }), a = channelDevice(box), b = channelDevice(box); await a.pull(); await b.pull();
    const [x, y] = await Promise.all([a.chat(id), b.chat(id)]); assert.ok(x && y && x !== y, 'two devices: a chat each'); assert.equal(box.members[agent + '|' + x], id); assert.equal(box.members[agent + '|' + y], id); assert.equal(box.made.at(-1).agent, agent);
    assert.equal(await a.chat(id, x), x, 'made sure of again'); assert.equal(await a.chat('alerts'), '', 'Alerts is no project');
    box.fail(1); assert.equal(await a.chat(id), ''); await settle();
  }
});

test('#3317 None in an agent\'s window never writes over what waits in that agent\'s new chat', async () => {
  const t = projects({ chans: [CHAN('ops', { coordinator: 'c-ops' })], agent: 'host-ops' }); t.kept.drafts['agentnew:host-ops'] = { text: 'waiting', files: [] };
  t.openIt('w', 'c-ops'); t.P.click(tapOf('[data-pjchat]'), 'w', t.W.w); await later(); t.type('B'); assert.match(t.P.newPick(t.W.w), /Ops/);
  await choose(t, ''); assert.deepEqual(plain(t.kept.drafts), { 'agentnew:host-ops': { text: 'waiting\nB', files: [] } }); delete MEMBERS.n1;
});

test('#3317 a chat made in a project keeps its agent through a reload, before the box is read; its first message shows in that agent\'s list only', async () => {
  const chans = [CHAN('ops', { coordinator: 'c-ops' })], t = projects({ chans }); t.openIt('w', 'c-ops'); t.P.click(tapOf('[data-pjchat]'), 'w', t.W.w); await later();
  const again = projects({ chans, kept: t.kept }), src = read('web/live.js'); again.page('c-ops'); assert.deepEqual(plain(again.calls).filter(c => c[0] === 'pin'), [['pin', 'c-ops', 'host-ops']], 'its project too');
  const cut = (a, b) => { const i = src.indexOf(a); assert.ok(i > 0, a); return src.slice(i, src.indexOf(b, i) + b.length); }, PEND = new Map();
  const ctx = vm.createContext({ WizCore: again.ctx.WizCore, AGENT_OF: new Map(), otherAgent: a => !!a && a !== 'hermes', PEND, ARCHIVED_NEW: new Set(), unShown() {}, showReplied() {}, applyPend() {}, Date });
  vm.runInContext(cut('  function addSynthetic(', '\n  }\n') + 'this.add = addSynthetic; this.L = {' + cut('    agentOf(id) {', '},') + '};', ctx);
  assert.equal(ctx.L.agentOf('n1'), 'host-ops'); assert.equal(ctx.L.agentOf('x'), '');
  const lists = p => { PEND.set('n1', { at: Date.now(), kind: 'reply', text: 'mine', ...p }); const main = [], own = []; ctx.add(main, ''); ctx.add(own, 'host-ops'); return [main.length, own.map(s => s.title)]; };
  assert.deepEqual(plain(lists({ key: 'tap:1' })), [0, []], 'the tap names no agent'); assert.deepEqual(plain(lists({ key: 'o1', agent: 'host-ops' })), [0, ['mine']]);
  again.t0.on = false; assert.deepEqual(plain(lists({ key: 'o1', agent: 'host-ops' })), [0, []], 'off: a reply makes no row, as before'); delete MEMBERS.n1;
});

// Smart inbox places the project's own threads (wizard-ux issue 3349): the real list model with the real started / recap facts.
test('#3349 a chat the project opened is Inbox from its first reply, for every agent kind; never while it works, silent, or in no project', () => {
  const said = (id, o = {}) => ({ id, at: NOW, status: 'completed', previewRole: 'assistant', preview: 'Three hotels.', messageCount: 2, lastAssistantAt: new Date(NOW).toISOString(), attention: { state: 'done', ask: 'Three hotels.' }, ...o });
  const place = (s, { sent = null, on = true, ...o } = {}) => { MEMBERS[s.id] = s.id.endsWith('stray') ? [] : [{ 'host-ops': 'ops', box: 'boxed', locked: 'locked' }[s.agent] || 'trip']; const W = projects({ on, chans: ['trip', 'ops', 'boxed', 'locked'].map(id => CHAN(id)), ...o }).ctx.WizCore; return M.placeOf(s, sent, { smart: true, needs: x => x.attention?.state === 'needs_you', working: x => x.status === 'running', started: W.projectStarted, recap: W.projectRecap }); };
  assert.equal(place(said('wizard_agent_a')), 'inbox');
  for (const agent of ['host-ops', 'box', 'locked']) assert.equal(place(said('wizard_agent_' + agent, { agent })), 'inbox', agent);
  assert.equal(place(said('wizard_agent_a', { attention: null })), 'inbox', 'no status line');
  assert.equal(place(said('wizard_agent_a', { status: 'running' })), 'sent', 'still working');
  assert.equal(place(said('wizard_agent_a', { preview: '[SILENT]' })), 'sent');
  assert.equal(place(said('wizard_agent_stray')), 'sent', 'opened by the agent in no project');
  assert.equal(place(said('wizard_schedule_a')), 'sent', 'filed in it, not opened by it');
  assert.equal(place(said('wizard_agent_a'), { on: false }), 'sent', 'Projects off: as before');
  assert.equal(place(said('wizard_agent_a'), { chans: [CHAN('trip', { archived: true })] }), 'sent', 'an archived project');
  assert.equal(place(said('wizard_agent_a'), { sent: [{ state: 'done', at: NOW - 1, text: 'thanks', rules: [] }] }), 'sent', 'his own words in it: the usual rules');
});

test('#3349 the project\'s recap of its threads stays out of Inbox; a separate result, a decision or a failure does not', () => {
  const lead = (o = {}) => ({ id: 'coord', at: NOW, status: 'completed', previewRole: 'assistant', preview: 'Started three threads.', messageCount: 2, lastAssistantAt: new Date(NOW).toISOString(), attention: { state: 'done', ask: 'Started three threads.' }, ...o });
  const asked = [{ state: 'done', at: NOW - 1, text: 'Can you start three test threads?', rules: ['question'] }];
  const place = (s, on = true) => { const W = projects({ on }).ctx.WizCore; return M.placeOf(s, asked, { smart: true, needs: x => x.attention?.state === 'needs_you', started: W.projectStarted, recap: W.projectRecap }); };
  assert.equal(place(lead({ recap: true })), 'sent');
  assert.equal(place(lead()), 'inbox', 'a separate result');
  for (const agent of ['host-ops', 'box', 'locked']) assert.equal(place(lead({ recap: true, agent })), 'sent', agent);
  assert.equal(place(lead({ recap: true, attention: { state: 'needs_you', ask: 'Which hotel?' } })), 'inbox', 'a decision');
  assert.equal(place(lead({ recap: true, status: 'failed' })), 'inbox', 'a failure');
  assert.equal(place(lead({ recap: true, id: 'elsewhere' })), 'inbox', 'only a project\'s own chat recaps');
  assert.equal(place(lead({ recap: true }), false), 'inbox', 'Projects off: as before');
});

/* ---- a held chat in a project's Threads (wizard-ux issue 3350) ---- */
test('a project\'s chats carry their actions menu on the phone and the desktop (wizard-ux issue 3384), one the box does not list yet does not', () => {
  const kept = { drafts: { 'direct:new1': { text: 'half a thought', files: [] } }, 'wos.projects.new.v1': JSON.stringify({ new1: { p: 'trip', a: '', at: NOW } }) };
  const held = html => [...html.matchAll(/<button type="button" class="ch-pjr" data-pjthread="([^"]+)"([^>]*)>/g)].map(m => [m[1], /data-pjhold aria-haspopup="dialog"/.test(m[2])]);
  const phone = held(projects({ kept }).page().side), desk = held(projects({ kept, shell: 'desktop', width: 1200 }).page().side);
  assert.ok(phone.length > 3); assert.deepEqual(phone.filter(([, h]) => !h).map(([id]) => id), ['new1'], 'every listed chat, not the draft');
  assert.deepEqual(desk, phone);
});

// The real gesture and menu code (chats-swipe.js, chats-rowacts.js) over a project page's rows, for a chat of each agent kind.
function heldPage(shell = 'phone') {
  const doc = scoped(createDocument()); doc.documentElement.dataset.shell = shell; doc.documentElement.dataset.skin = 'nebula';
  doc.body.innerHTML = '<div data-chats="w"><div class="ch-pjside"><button class="ch-pjr" data-pjthread="main1" data-pjhold></button><button class="ch-pjr" data-pjthread="host1" data-pjhold></button><button class="ch-pjr" data-pjthread="box1" data-pjhold></button><button class="ch-pjr" data-pjthread="lock1" data-pjhold></button><button class="ch-pjr" data-pjthread="draft1"></button></div></div>';
  const chatVars = { swipeOpen: null, lp: null, lpHeld: null, lpUntil: 0, rowSheet: null }, opened = [], timers = new Map(), around = []; let now = 1000, seq = 0;
  const sheet = { classList: { add() {} }, contains: n => n === 'in the menu' }, closeRowSheet = () => { chatVars.rowSheet = null; };
  const ctx = { document: doc, AbortController, window: { WizCore: { chatsParts: {} }, WizComposerInput: { bind() {} }, addEventListener: (type, fn, o) => around.push({ type, fn, o }) }, Date: { now: () => now }, Math, String, requestAnimationFrame: f => f(),
    setTimeout: (f, ms) => { const n = ++seq; timers.set(n, { f, at: now + (ms || 0) }); return n; }, clearTimeout: n => { timers.delete(n); } };
  const openRowSheet = (wid, sid, nid = '') => { opened.push([wid, sid]); chatVars.rowSheet = { wid, sid, nid, trigger: null }; };
  const { out: acts } = runPart('web/core/chats-rowacts.js', 'chatsParts', 'rowacts', { chatVars, openRowSheet, closeRowSheet, track: { querySelector: () => (shell === 'desktop' ? sheet : null) }, LIVE: { warm() {} } }, ctx);
  const { out: swipe } = runPart('web/core/chats-swipe.js', 'chatsParts', 'swipe', { chatVars, CH: { w: {} }, ROW_MENU: acts.ROW_MENU, rowMenu: acts.rowMenu, LIVE: { warm() {}, session: () => null }, threadActions: () => ['done'], threadAct: (...a) => opened.push(['act', ...a]), openRowSheet, rowOf: () => ({}), readGuard: () => ({ touches: new Set() }), repaintList() {}, vib() {}, ACT: {}, esc: String }, ctx);
  swipe.bindLate({ idOf: () => 'w', elOf: () => doc.body.firstElementChild }); swipe.bindGestures(doc.querySelector('[data-chats]'));
  const ev = (sid, type, x = 200, y = 20, more = {}) => doc.querySelector(`[data-pjthread="${sid}"]`).dispatchEvent({ type, bubbles: true, cancelable: true, button: 0, pointerType: 'touch', pointerId: 7, clientX: x, clientY: y, preventDefault() {}, ...more });
  // An event anywhere in the shell, before the page gets it: was it taken?
  const press = (type, target) => { let took = false; for (const l of [...around]) if (l.type === type && !l.o.signal.aborted) l.fn({ type, target, preventDefault() { took = true; }, stopImmediatePropagation() {} }); return took; };
  const wait = ms => { now += ms; for (const [n, t] of [...timers]) if (t.at <= now) { timers.delete(n); t.f(); } };
  return { ev, wait, press, opened, chatVars, row: sid => doc.querySelector(`[data-pjthread="${sid}"]`) };
}
test('a hold opens that chat\'s own menu, for the main agent and a host-profile, container and restricted one; its lift is marked', () => {
  for (const sid of ['main1', 'host1', 'box1', 'lock1']) {
    const h = heldPage(); h.ev(sid, 'pointerdown'); h.wait(480);
    assert.deepEqual(h.opened, [['w', sid]]); assert.equal(h.chatVars.rowSheet.byHold, true); assert.equal(h.chatVars.rowSheet.trigger, h.row(sid), 'closing it returns to the held row');
    h.ev(sid, 'pointerup'); assert.equal(h.chatVars.lpHeld, null); assert.ok(h.chatVars.lpUntil > 1480, 'the lift is no tap');
  }
});
test('#3384 desktop: a right-click opens the clicked chat\'s menu, for every kind of agent; a left press of any length is no hold', () => {
  const mouse = { pointerType: 'mouse' };
  for (const sid of ['main1', 'host1', 'box1', 'lock1']) {
    const h = heldPage('desktop'); h.ev(sid, 'pointerdown', 200, 20, mouse); h.wait(900); h.ev(sid, 'pointerup', 200, 20, mouse); assert.deepEqual(h.opened, []); assert.equal(h.chatVars.lpUntil, 0, 'its click opens the chat');
    h.ev(sid, 'pointerdown', 200, 20, { ...mouse, button: 2 }); h.ev(sid, 'contextmenu', 200, 20, { ...mouse, button: 2 }); assert.deepEqual(h.opened, [['w', sid]]); assert.equal(h.chatVars.rowSheet.trigger, h.row(sid));
  }
  const draft = heldPage('desktop'); draft.ev('draft1', 'contextmenu', 200, 20, mouse); assert.deepEqual(draft.opened, []);
  const held = heldPage('desktop'); held.ev('main1', 'pointerdown'); held.wait(480); assert.deepEqual(held.opened, [['w', 'main1']], 'a finger still holds');
});
test('#3384 desktop: a press outside the menu closes it and does nothing else; the next one is his again', () => {
  const open = () => { const h = heldPage('desktop'); h.ev('main1', 'contextmenu', 200, 20, { pointerType: 'mouse' }); assert.ok(h.chatVars.rowSheet); return h; };
  const h = open(); for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) assert.equal(h.press(t, 'in the menu'), false, 'the menu\'s own ' + t);
  assert.ok(h.chatVars.rowSheet); for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) assert.equal(h.press(t, 'elsewhere'), true, t + ' is taken');
  assert.equal(h.chatVars.rowSheet, null); h.wait(50); assert.equal(h.press('click', 'elsewhere'), false); assert.equal(h.press('pointerdown', 'elsewhere'), false);
  const shut = open(); shut.chatVars.rowSheet = null; assert.equal(shut.press('pointerdown', 'elsewhere'), false, 'closed by Escape or an action: nothing is taken');
});
test('a tap, a scroll, a scroll the browser takes over, a sideways finger and a draft open no menu', () => {
  const none = (what, f) => { const h = heldPage(); f(h); h.wait(900); assert.deepEqual(h.opened, [], what); assert.equal(h.chatVars.rowSheet, null, what); };
  none('tap', h => { h.ev('main1', 'pointerdown'); h.wait(120); h.ev('main1', 'pointerup'); });
  none('scroll', h => { h.ev('main1', 'pointerdown'); h.wait(100); h.ev('main1', 'pointermove', 200, 40); });
  none('native scroll', h => { h.ev('main1', 'pointerdown'); h.wait(100); h.ev('main1', 'pointercancel'); });
  none('sideways', h => { h.ev('main1', 'pointerdown'); h.ev('main1', 'pointermove', 90, 20); h.wait(600); h.ev('main1', 'pointerup', 90, 20); });
  none('draft', h => { h.ev('draft1', 'pointerdown'); });
});
test('the open project page is painted again when its threads change, and not under a finger or an open menu', () => {
  const h = projects(); h.openIt('w', 'coord'); const paints = () => h.calls.filter(c => c[0] === 'live').length, w = h.W.w, was = MEMBERS.inb;
  h.P.page(w, { clientWidth: 390 }); h.P.live(w); assert.equal(paints(), 0, 'nothing changed');
  try {
    MEMBERS.inb = []; h.chatVars.rowSheet = { wid: 'w' }; h.P.live(w); assert.equal(paints(), 0, 'its menu is open'); h.chatVars.rowSheet = null;
    h.P.live(w); assert.equal(paints(), 1); h.t0.on = false; h.P.live(w); assert.equal(paints(), 1, 'switched off: nothing');
  } finally { MEMBERS.inb = was; }
});
