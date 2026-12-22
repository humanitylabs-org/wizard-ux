// Projects (wizard-ux issue 3201, switch wizard/projects, off by default). Runs the real chats-inboxrows.js part (the
// tests/tag-lists.test.mjs harness) and the real WizCore.channelFace from core/chats.js: with the switch on a project's
// page is its overview, every chat once under Needs you (in Inbox or waiting on him), Running (still working) or Done,
// for the main agent and for routed agents (host-profile, container, restricted) alike; the no-folder list is Other.
// Off, the page is today's one plain list and General keeps its name. Browser run: tests/qa-projects.cjs.
// Run: node --test tests/projects.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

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

function part({ tweaks = '', inbox = ['inb'], isNew = () => false } = {}) {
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
    chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: {} }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), closeRowSheet: () => {}, elOf: () => null, esc, inChannel,
    isWorking: s => !s.archived && s.status === 'running', LIVE: { cardAt: s => iso(s.at), isNew, workGroups: () => ({}), agentInbox: { needs: () => [] } }, noteAt: n => n.at, renderChatList: () => {}, rowAgent,
    spacesOf, threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => '',
  });
  return api;
}
const rowsOf = html => [...html.matchAll(/data-chopen="([^"]+)"[\s\S]*?<span class="ch-ib-from">([^<]*)(?:<span class="ch-ib-st" data-tag-place="([^"]*)">([^<]*)<\/span>)?<\/span>/g)].map(m => ({ id: m[1], from: m[2], word: m[4] || '' }));

const secs = html => [...html.matchAll(/data-pjstate="([a-z]+)">[\s\S]*?<span>([^<]+)<\/span><small>(\d+)<\/small>([\s\S]*?)<\/section>/g)].map(m => ({ state: m[1], head: m[2], n: +m[3], ids: [...m[4].matchAll(/data-chopen="([^"]+)"/g)].map(x => x[1]) }));

test('on: a main project is its overview, Needs you · Running · Done, every chat once', () => {
  const api = part({ tweaks: ID });
  const html = api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ROWS());
  assert.deepEqual(secs(html), [
    { state: 'needs', head: 'Needs you', n: 1, ids: ['inb'] },
    { state: 'running', head: 'Running', n: 1, ids: ['run'] },
    { state: 'done', head: 'Done', n: 3, ids: ['sent', 'snz', 'arch'] },
  ]);
  assert.doesNotMatch(html, /data-sec="tag-view"/, 'not the plain list');
});

test('on: a routed agent\'s project (host-profile, container, restricted) sorts its own chats the same way', () => {
  const api = part({ tweaks: ID });
  const ops = secs(api.tagRowsBody({ id: 'w' }, { id: 'ops', name: '🛠️ Ops', agent: 'host-ops' }, ROWS()));
  assert.deepEqual(ops, [
    { state: 'needs', head: 'Needs you', n: 1, ids: ['hostAsk'] },
    { state: 'running', head: 'Running', n: 1, ids: ['hostRun'] },
    { state: 'done', head: 'Done', n: 1, ids: ['host1'] },
  ], 'host-profile');
  for (const [sp, id] of [['boxed', 'box1'], ['locked', 'lock1']]) {
    const c = SPACES[sp];
    assert.deepEqual(secs(api.tagRowsBody({ id: 'w' }, { id: c.id, name: c.name, agent: c.agent }, ROWS())), [{ state: 'done', head: 'Done', n: 1, ids: [id] }], c.agent);
  }
  const trip = secs(api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ROWS())).flatMap(s => s.ids);
  assert.ok(!trip.includes('hostTrip') && !trip.includes('hostRun'), 'a routed agent\'s chat never joins the main project');
});

test('on: Other is the chats in no folder; a folded heading hides its chats', () => {
  const api = part({ tweaks: ID });
  const html = api.tagRowsBody({ id: 'w' }, { id: '__general__', name: 'General', general: true }, ROWS().filter(s => !s.agent));
  assert.deepEqual(secs(html).flatMap(s => s.ids), ['other']);
  assert.match(html, /ch-ib-from">Other</, 'the row says Other');
  assert.match(api.tagRowsBody({ id: 'w' }, { id: 'x', name: 'Empty', agent: 'hermes' }, []), /No chats in Empty/);
});

test('off: the plain list and General, as before', () => {
  const api = part();
  const html = api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ROWS());
  assert.match(html, /data-sec="tag-view"/);
  assert.deepEqual(secs(html), []);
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
