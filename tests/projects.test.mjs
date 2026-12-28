// Projects (wizard-ux issues 3201 and 3317, switch wizard/projects, off by default). Runs the real core/chats-projects.js
// (the Projects home, the project page, opening a project), the real chats-inboxrows.js page with the switch off, the real
// WizCore.channelFace, and the real live.js channel store on two devices. Browser run: tests/qa-projects.cjs.
// Run: node --test tests/projects.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';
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

function part({ tweaks = '', inbox = ['inb'], isNew = () => false, chans = [] } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, inboxIds: () => new Set(inbox), projectsOn: () => ` ${tweaks} `.includes(` ${ID} `) };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const AG = { ready: true, list: [{ id: 'hermes', is_default: true }], sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes', onChange: () => () => {} };
  AG.others = () => [];
  const rowAgent = s => s.agent || 'hermes';
  const spacesOf = id => (MEMBERS[id] || []).map(k => SPACES[k]);
  // core/chats-channels.js inChannel for a Space feed: in that Space and that Space's agent.
  const inChannel = (c, s) => c.general ? !spacesOf(s.id).length : spacesOf(s.id).some(sp => sp.id === c.id) && rowAgent(s) === c.agent;
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: () => '', actNeeds: s => !!s.needs, actUnread: () => false,
    AGS: () => AG, agentName: () => 'Oscar', agentRec: id => ({ id }),
    ago: t => t ? '9:41' : '', attOf: () => null, chanAt: s => s.at, chanFace: n => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(n); return m ? { emoji: m[1], label: m[2], own: true } : { emoji: '💬', label: n, own: false }; },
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
function projects({ on = true, chans = [CHAN('trip', { coordinator: 'coord' })], rows = ROWS(), agent = '', width = 390, shell = 'phone' } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout, WeakSet });
  ctx.window = ctx; ctx.globalThis = ctx; ctx.document = { documentElement: { dataset: { shell } } }; ctx.WizChatsListModel = M;
  ctx.WizCore = { chatsParts: {}, inboxIds: () => new Set(['inb']), projectsOn: () => on };
  vm.runInContext(read('web/core/chats-projects.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const rowAgent = s => s.agent || 'hermes', CH = {}, calls = [], drafts = [], t0 = { rec: '' }, chatVars = { chanView: 'activity' }, W = { w: { id: 'w', agent } };
  const spacesOf = id => (id === 'coord' ? ['trip'] : MEMBERS[id] || []).map(k => SPACES[k]);
  const inChannel = (c, s) => c.general ? !spacesOf(s.id).length : spacesOf(s.id).some(sp => sp.id === c.id) && rowAgent(s) === c.agent;
  // the real chanSpaceOf (core/chats-chanbox.js)
  vm.runInContext(read('web/core/chats-chanbox.js'), ctx);
  const box = ctx.WizCore.chatsParts.chanbox({ AGS: () => ({ isOther: a => !!a && a !== 'hermes' }), ch: id => (CH[id] ||= {}), CH, chanArchived: id => !!chans.find(c => c.id === id)?.archived, chanOpen: () => null, KIT: {}, OUTBOX: {}, W });
  // the draft store over a plain object (its real move / project rules: the test below)
  const all = () => (t0.kept ||= {}), KIT = { drafts: { all, get: k => ({ text: '', files: [], ...all()[k] }), set: (k, text, files, project) => { const p = project === undefined ? all()[k]?.project : project; if (text) all()[k] = { text, files, ...(p ? { project: p } : {}) }; else delete all()[k]; }, setReply() {}, clear: k => { delete all()[k]; }, move: (a, b) => { if (!all()[a] || all()[b]) return false; all()[b] = all()[a]; delete all()[a]; return true; } } };
  const P = ctx.WizCore.chatsParts.projects({
    actNeeds: s => !!s.needs, ago: () => '1h', AGS: () => ({ defaultId: () => 'hermes', isOther: a => !!a && a !== 'hermes' }), attOf: () => null, ch: id => (CH[id] ||= {}), chanAt: s => s.at, chanElsewhere: () => false, chanFace: c => FACE(c.name ?? c),
    chanFeedRows: (c, all) => { calls.push(['feed', c.id]); return all.filter(s => inChannel(c, s)); }, chanModelEmoji: async () => {}, chanOpen: () => null, channelsFor: (w, { archived = false } = {}) => chans.filter(c => !!c.archived === archived).map(c => ({ id: c.id, name: c.name })), chanSpaceOf: w => box.chanSpaceOf(w), chatsBack: w => { calls.push(['back', w.id]); w.thread = null; }, renderChatList: () => {}, chanStore: () => ({ channels: chans }), CHAN_STORE_MAX: 40, chatVars,
    clip: (s, n) => String(s).slice(0, n), closeSpacePicker: () => {}, elOf: () => null, esc, ibTagFace: () => ({ ti: ' ch-ti-1', av: '<i></i>' }), H: { recordingFor: () => t0.rec }, ibThreadRow: s => `<a data-chopen="${s.id}"></a>`, inChannel,
    isWorking: s => !s.archived && s.status === 'running', LIVE: { sessionsFor: a => rows.filter(s => a ? s.agent === a : true), chanStore: { editNote: async (id, change) => { const c = chans.find(x => x.id === id), note = change(c.note || ''); if (note === null) return { ok: false, changed: true }; c.note = note; return { ok: true }; }, patch: async b => { calls.push(['patch', b]); return { ok: true }; }, coordinator: async id => { calls.push(['coordinator', id]); return 'made-' + id; } } }, norm: s => String(s).toLowerCase(),
    KIT, openChannelSheet: () => {}, openChat: (id, sid) => calls.push(['open', id, sid]), openNewDraft: (id, resume, into) => { drafts.push(into); W.w.thread = '__new__'; W.w.newIn = into; }, save: () => {}, owner: x => String(x).split('::')[0], renderThreadNow: () => {}, rowAgent, spaceAgent: s => s.agent, spaces: () => Object.values(SPACES), storeAgent: a => a, toast: (...a) => calls.push(['toast', ...a]), W: new Proxy({}, { get: (_, k) => W[k] }), CH, winAgent: w => agent || (w?.focus?.kind === 'agent' ? w.focus.key : ''),
  });
  return { P, KIT, ctx, W, CH, calls, drafts, t0, chatVars, page: (sid = 'coord') => P.page({ id: 'w', thread: sid }, { clientWidth: width }) };
}
const groups = html => [...html.matchAll(/data-pjgroup="([a-z]+)"><h4>([^<]+)<small>(\d+)<\/small><\/h4>([\s\S]*?)<\/div>/g)].map(m => ({ state: m[1], head: m[2], n: +m[3], ids: [...m[4].matchAll(/data-pjthread="([^"]+)"/g)].map(x => x[1]) }));
const COORD = row('coord', 0.1, { status: 'running', title: '' });

test('#3317 the project page is the coordinator conversation: its name, Message <project>, no Coordinator row; threads under Needs you, Running, Done, each once', () => {
  const p = projects({ rows: [...ROWS(), COORD] }).page();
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

test('#3317 the Projects home: New project, then a card per project with description, needs-you count; one-off chats under them', () => {
  const t = projects({ chans: [CHAN('trip', { coordinator: 'coord', note: 'Lisbon in April.\n\n## Memory\nPrefer trains.' }), { id: 'alerts', kind: 'alerts', agent: 'hermes', name: 'Alerts' }], rows: ROWS().filter(s => !s.agent) });
  const html = t.P.homeBody(t.W.w), at = s => html.indexOf(s);
  assert.ok(at('data-pjnew') >= 0 && at('data-pjnew') < at('ch-pjc"') && at('ch-pjc"') < at('Other chats'));
  assert.equal((html.match(/data-chchan="trip"/g) || []).length, 1); assert.doesNotMatch(html, /alerts/, 'Alerts is no project');
  assert.match(html, /ch-pjc-d">Lisbon in April\.<[\s\S]*1 needs you[\s\S]*1 running/);
  assert.deepEqual([...html.matchAll(/data-chopen="([^"]+)"/g)].map(m => m[1]), ['other'], 'only the chats in no project');
  const none = projects({ chans: [] });
  assert.match(none.P.homeBody(none.W.w), /data-pjnew[\s\S]*Projects keep an ongoing effort in one place/);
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
  assert.equal(t.P.open(t.W.w, 'ops'), true); await tick(); await tick(); assert.deepEqual(t.calls.slice(1), [['coordinator', 'ops'], ['open', 'w', 'made-ops']]);
  assert.equal(t.P.open(t.W.w, '__general__'), false); assert.equal(t.P.open(t.W.w, 'alerts'), false);
  assert.equal(t.ctx.WizCore.projectTitle('coord'), '✈️ Trip', 'its window and rows say the project\'s name');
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

test('#3317 agent parity: New chat in a project goes to that project\'s agent (main, host-profile, container, restricted) and a list repaint in mid-draft never changes the window', () => {
  for (const id of ['trip', 'ops', 'boxed', 'locked']) {
    const t = projects({ chans: [CHAN(id, { coordinator: 'c-' + id })] }), want = { project: id, agent: id === 'trip' ? '' : SPACES[id].agent };
    t.W.w.thread = 'c-' + id;
    assert.equal(t.P.click({ target: { closest: s => (s === '[data-pjchat]' ? {} : null) } }, 'w', t.W.w), true);
    assert.deepEqual(JSON.parse(JSON.stringify(t.W.w.newIn)), want, id + ': the draft carries the project and its agent');
    assert.deepEqual([...t.CH.w.trail], ['c-' + id], 'Back is the project');
    for (const lw of [t.W.w, { id: 'w::list', thread: null }, { id: 'w::side', thread: null }]) { t.P.settle(lw); t.P.homeBody(lw); }
    assert.deepEqual(JSON.parse(JSON.stringify(t.W.w.newIn)), want, id + ': after repaints'); assert.equal(t.W.w.focus, undefined, id + ': the window\'s own agent is untouched');
    assert.equal(t.P.spaceNew(t.W.w), id); t.W.w.thread = 'other'; assert.equal(t.P.spaceNew(t.W.w), '', 'only the new chat itself is filed');
  }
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

test('#3317 a new chat\'s project cannot change under a recording voice note', () => {
  const t = projects({ chans: [CHAN('trip'), CHAN('ops')] }), tap = { target: { closest: s => (s === '[data-pjpick]' ? {} : null) } };
  t.W.w.thread = '__new__'; t.W.w.newIn = { project: 'trip', agent: '' }; t.t0.rec = '__new__';
  assert.equal(t.P.click(tap, 'w', t.W.w), true); assert.match(t.calls.at(-1)[2], /voice note first/); assert.equal(t.W.w.newIn.project, 'trip');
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

test('#3317 a project archived while its new chat is being written: the box says None, and nothing is filed there', () => {
  const chans = [CHAN('trip')], t = projects({ chans }); t.W.w.thread = '__new__'; t.W.w.newIn = { project: 'trip', agent: '' };
  assert.equal(t.P.spaceNew(t.W.w), 'trip'); chans[0].archived = true; assert.match(t.P.newPick(t.W.w), /None/); assert.equal(t.P.spaceNew(t.W.w), '');
});

test('#3317 the phone\'s orb in front of a project\'s new chat: its take carries that project, its agent and that draft; with Projects off, as before', () => {
  const ctx = vm.createContext({}); ctx.window = ctx; ctx.WizCore = { appParts: {} }; vm.runInContext(read('web/app-viewvoice.js'), ctx);
  const view = (space, box, agent = '') => { const { viewOf } = ctx.WizCore.appParts.viewvoice({ agentApp: () => ({ agent, name: 'Ops' }), agentWin: () => false, appVars: { W: { w: { id: 'w', app: 'chats', thread: '__new__' } } }, LIVE: null, mainChats: () => false, winTitle: () => 'New chat', CHATS: { winAgent: () => agent, chanSpaceOf: () => space, chanBox: () => box, isHosted: () => false } }); const { box: b, space: s, chanAgent } = viewOf('w'); return [b, s, chanAgent]; };
  assert.deepEqual(view('trip', 'new'), ['new', 'trip', '']); assert.deepEqual(view('ops', 'agentnew:ops', 'ops'), ['agentnew:ops', 'ops', 'ops']);
  assert.deepEqual(view(null, 'new'), ['new', undefined, ''], 'no project: its own words and agent, no filing'); assert.deepEqual(view(null, ''), [undefined, undefined, undefined], 'off');
});

test('#3317 the agent of a project\'s new chat counts only while Projects is on, in the window that writes it', () => {
  const src = read('web/core/chats.js').split('\n').find(l => l.startsWith('  function winAgent(w)')), W = { w: { id: 'w', thread: '__new__', newIn: { project: 'ops', agent: 'ops' } } };
  const ctx = vm.createContext({ W, owner: id => String(id).split('::')[0], focusOf: () => null, focusedAgent: () => '', AGS: () => ({ isOther: a => a === 'ops' }) }); ctx.window = ctx; let on = true; ctx.WizCore = { projectsOn: () => on };
  vm.runInContext(src + ';this.f = winAgent;', ctx);
  assert.equal(ctx.f(W.w), 'ops'); assert.equal(ctx.f({ id: 'w::side', thread: null }), '', 'the list beside it stays as it was');
  W.w.thread = 'other'; assert.equal(ctx.f(W.w), ''); W.w.thread = '__new__'; on = false; assert.equal(ctx.f(W.w), '', 'switched off');
});

test('#3317 with Projects on taking a chat out of nothing says project; off, folder', () => {
  const src = read('web/core/chats-setup.js'), a = src.indexOf('  function fileInGeneral('), b = src.indexOf('\n  }\n', a) + 4; let on = true; const toasts = [];
  const ctx = vm.createContext({ spacesOf: () => [], chanTags: () => true, spaceMember: () => true, toast: (i, t) => toasts.push(t) }); ctx.WizCore = { projectsOn: () => on };
  vm.runInContext(src.slice(a, b) + ';this.f = fileInGeneral;', ctx); ctx.f('x', ''); on = false; ctx.f('x', ''); assert.deepEqual(toasts, ['Not in a project', 'Not in a folder']);
});

test('#3317 words left in a project\'s new chat are in it however the new chat opens again; another project\'s are put aside, never filed there (main, host-profile, container, restricted)', () => {
  for (const id of ['trip', 'ops', 'boxed', 'locked']) {
    const agent = id === 'trip' ? '' : SPACES[id].agent, slot = agent ? 'agentnew:' + agent : 'new', chans = [CHAN(id), { ...CHAN(id), id: 'other', name: 'Other one' }], t = projects({ chans, agent }), into = { project: id, agent };
    const enter = x => { const r = t.P.enter({ id: 'w', thread: null }, x); return r && { ...r }; }, k = t.t0.kept = { [slot]: { text: 'mine', project: id } };
    assert.deepEqual(enter(), into, id); chans[0].archived = true; assert.equal(enter(), null, 'its project gone: a one-off'); chans[0].archived = false;
    assert.deepEqual(enter({ project: 'other', agent }), { project: 'other', agent }); assert.equal(k[slot], undefined, 'the other project\'s box is empty');
    assert.deepEqual(Object.values(k), [{ text: 'mine', project: id }], 'the words are kept, with their project');
    if (agent) { enter(into); assert.equal(k[slot].text, 'mine', 'back in their own'); }
  }
  const off = projects({ on: false }); off.t0.kept = { new: { text: 'x', project: 'trip' } }; assert.equal(off.P.enter({ id: 'w', thread: null }), null, 'off');
});

test('#3317 Stop before a project\'s first message starts puts the words back in a new chat of that project and agent; a one-off\'s in a one-off', async () => {
  for (const [id, agent] of [['trip', ''], ['ops', SPACES.ops.agent], ['', '']]) {
    const t = projects({ chans: [CHAN('trip'), CHAN('ops')], agent: '' }), slot = agent ? 'agentnew:' + agent : 'new', opened = [], w = t.W.w; w.thread = 's1'; for (const x of Object.values(SPACES)) x.threads = x.id === id ? ['s1'] : [];
    t.t0.kept = { new: { text: 'unrelated', project: id ? '' : 'trip' } };
    t.ctx.document.createElement = () => ({ addEventListener() {}, setAttribute() {} }); t.ctx.document.body = { appendChild() {} }; t.ctx.crypto = crypto;
    vm.runInContext(read('web/core/chats-send.js'), t.ctx);
    const S = t.ctx.WizCore.chatsParts.send({ projects: t.P, KIT: t.KIT, W: t.W, ch: x => (t.CH[x] ||= {}), elOf: () => null, H: {}, INC: null, PEND: null, toast() {}, renderChats() {}, renderThreadNow() {}, winAgent: () => '', chanDraftKey: () => '', openChat: (...a) => opened.push(a),
      LIVE: { cancelSend: async () => ({ outcome: 'cancelled', items: [{ id: 'o1', kind: 'new', sessionId: 's1', agent, text: 'plan it' }] }) }, OUTBOX: { remove: async () => {}, onNew() {} } });
    S.stopPendingSend(w, 's1', ''); await new Promise(r => setTimeout(r, 5));
    assert.deepEqual(JSON.parse(JSON.stringify(opened)), [['w', '__new__', { into: { project: id, agent }, keepTrail: true }]]);
    assert.equal(t.t0.kept[slot].text, 'plan it'); assert.equal(t.t0.kept[slot].project || '', id); assert.ok(Object.values(t.t0.kept).some(d => d.text === 'unrelated'), 'the draft that was there is kept');
    for (const x of Object.values(SPACES)) delete x.threads;
  }
});

test('#3317 the draft store keeps the project through typing, a rotation and a caller that does not know it', () => {
  const kept = {}, ctx = vm.createContext({ console, setTimeout, clearTimeout, Date, localStorage: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } }, navigator: {}, location: { origin: 'https://fixture.invalid', href: 'https://fixture.invalid/' }, document: { addEventListener() {}, querySelector: () => null }, addEventListener() {}, dispatchEvent() {}, CustomEvent: class {}, WizCore: { esc: String, clip: x => x } });
  ctx.window = ctx; vm.runInContext(read('web/core/chat-kit.js'), ctx);
  const D = ctx.WosChat.drafts, pj = () => D.all().new?.project;
  D.set('new', 'plan', [], 'trip'); assert.equal(pj(), 'trip'); D.set('new', 'plan it', []); assert.equal(pj(), 'trip');
  assert.equal(D.get('new').project, 'trip'); assert.equal(D.move('new', 'new:a'), true); assert.equal(D.get('new:a').text, 'plan it'); assert.equal(D.move('new', 'new:b'), false); D.set('new', 'b', []); assert.equal(D.move('new', 'new:a'), false, 'never over another draft'); assert.equal(D.get('new:a').text, 'plan it');
  D.set('new:a', 'plan it', [], ''); assert.equal(D.get('new:a').project, undefined);
});

test('#3317 a project\'s own chat never shows under Other chats, even before the box lists it as filed', () => {
  const t = projects({ chans: [CHAN('trip', { coordinator: 'fresh' })], rows: [...ROWS(), { id: 'fresh', title: 'New chat', at: NOW }, { id: 'loose', title: 'Loose', at: NOW }] });
  assert.match(t.P.homeBody(t.W.w), /data-chopen="loose"/);
  assert.doesNotMatch(t.P.homeBody(t.W.w), /data-chopen="fresh"/);
});

test('#3317 a private chat continued from a standard one never lands in the project of words left in a new chat', () => {
  const t = projects({ chans: [CHAN('trip')] }), src = read('web/core/chats.js'), a = src.indexOf('  function continueInAgent('), body = src.slice(a, src.indexOf('\n  }\n', a) + 4), w = t.W.w; w.thread = 's1';
  t.t0.kept = { new: { text: 'for the trip', project: 'trip' } };
  const openChat = (id, sid, opts = {}) => { const into = t.P.enter(w, opts.into); if (into) w.newIn = into; else delete w.newIn; w.thread = sid; };
  const ctx = vm.createContext({ projects: t.P, openChat, W: { w }, ch: x => (t.CH[x] ||= {}), LIVE: { session: () => ({ title: 'A' }) }, carryBlock: () => null, renderThreadNow() {}, toast() {} });
  vm.runInContext(body + ';this.go = continueInAgent;', ctx); ctx.go('w', 's1', { agent: 'locked', name: 'Locked', value: 'm', provider: 'p' });
  assert.equal(t.P.spaceNew(w), '', 'in no project'); assert.equal(t.CH.w.newModel.agent, 'locked');
  assert.deepEqual(Object.entries(t.t0.kept).map(([k, d]) => [/^new:/.test(k), d.text, d.project]), [[true, 'for the trip', 'trip']], 'the words are kept as a saved draft of their project');
});
