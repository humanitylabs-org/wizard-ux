// Tags open as chat lists (wizard-ux issue 2236, on for everyone; switch wizard/tag-lists removed). Runs the real
// chats-inboxrows.js part: a tag's list is every chat in that tag (live and archived), newest first, as the same slim
// rows as Inbox, each row's top line the tag's name and then where the chat is (Inbox, Sent or Archived). Only the tag's
// own agent's chats: a main tag and a routed agent's (host-profile, container, restricted) tag never mix.
// Browser run (phone, two skins, the menu, search, the gap): tests/qa-tag-lists.cjs.
// Run: node --test tests/tag-lists.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/tag-lists', H = 3600e3, NOW = Date.now();
const M = modelContext({}).WizChatsListModel;
const iso = t => new Date(t).toISOString();
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
// Tag membership: thread id -> [space id]; each space belongs to one agent.
const SPACES = { trip: { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ops: { id: 'ops', name: '🛠️ Ops', agent: 'host-ops' }, boxed: { id: 'boxed', name: '📦 Boxed', agent: 'box' }, locked: { id: 'locked', name: '🔒 Locked', agent: 'locked' } };
const MEMBERS = { inb: ['trip'], sent: ['trip'], arch: ['trip'], snz: ['trip'], other: [], host1: ['ops'], box1: ['boxed'], lock1: ['locked'], hostTrip: ['trip'] };
const ROWS = () => [row('inb', 1), row('sent', 2), row('arch', 9, { archived: true }), row('snz', 3, { deferred: true, deferredAt: iso(NOW) }), row('other', 0.5),
  row('host1', 4, { agent: 'host-ops' }), row('box1', 5, { agent: 'box' }), row('lock1', 6, { agent: 'locked' }), row('hostTrip', 0.2, { agent: 'host-ops' }), row('hid', 0.1, { hidden: true })];

function part({ tweaks = '', inbox = ['inb'], isNew = () => false } = {}) {
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, setTimeout });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.document = { documentElement: { dataset: { tweaks } } };
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {}, inboxIds: () => new Set(inbox) };
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const AG = { ready: true, list: [{ id: 'hermes', is_default: true }], sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes', onChange: () => () => {} };
  AG.others = () => [];
  const rowAgent = s => s.agent || 'hermes';
  const spacesOf = id => (MEMBERS[id] || []).map(k => SPACES[k]);
  // core/chats-channels.js inChannel for a Space feed: in that Space and that Space's agent.
  const inChannel = (c, s) => c.general ? !spacesOf(s.id).length : spacesOf(s.id).some(sp => sp.id === c.id) && rowAgent(s) === c.agent;
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: () => '', actNeeds: () => false, actUnread: () => false,
    AGS: () => AG, agentName: () => 'Oscar', agentRec: id => ({ id }),
    ago: t => t ? '9:41' : '', attOf: () => null, chanAt: s => s.at, chanFace: n => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(n); return m ? { emoji: m[1], label: m[2], own: true } : { emoji: '💬', label: n, own: false }; },
    chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: {} }, ch: () => ({}), clip: (s, n) => String(s).slice(0, n), closeRowSheet: () => {}, elOf: () => null, esc, inChannel,
    isWorking: s => !s.archived && s.status === 'running', LIVE: { cardAt: s => iso(s.at), isNew, workGroups: () => ({}), agentInbox: { needs: () => [] } }, noteAt: n => n.at, renderChatList: () => {}, rowAgent,
    spacesOf, threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => '',
  });
  return api;
}
const rowsOf = html => [...html.matchAll(/data-chopen="([^"]+)"[\s\S]*?<span class="ch-ib-from">([^<]*)(?:<span class="ch-ib-st" data-tag-place="([^"]*)">([^<]*)<\/span>)?<\/span>/g)].map(m => ({ id: m[1], from: m[2], word: m[4] || '' }));

test('a main tag lists every chat in it, newest first, from Inbox, Sent and Archived, each saying where it is', () => {
  const api = part();
  const html = api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ROWS());
  assert.match(html, /data-sec="tag-view"/);
  assert.doesNotMatch(html, /ch-chan-feed|ch-post/, 'no message feed');
  assert.deepEqual(rowsOf(html), [
    { id: 'inb', from: 'Trip', word: 'Inbox' }, { id: 'sent', from: 'Trip', word: 'Sent' }, { id: 'snz', from: 'Trip', word: 'Inbox' }, { id: 'arch', from: 'Trip', word: 'Archived' },
  ], 'the same rows as Inbox, newest first; a snoozed chat waits in Inbox; another agent\'s chat is not in the main tag');
  assert.match(html, /<span class="ch-ib-av ch-ib-ti" aria-hidden="true" data-tag-icon="plane"><svg class="ch-ti-ic ch-wos-ic" data-icon="plane"/, 'the big icon stays (the tag\'s line icon, issue 2324)');
});

test('a routed agent\'s tag lists only that agent\'s chats (host-profile, container, restricted)', () => {
  const api = part();
  for (const [sp, id] of [['ops', 'host1'], ['boxed', 'box1'], ['locked', 'lock1']]) {
    const c = SPACES[sp], html = api.tagRowsBody({ id: 'w' }, { id: c.id, name: c.name, agent: c.agent }, ROWS());
    assert.deepEqual(rowsOf(html).map(r => [r.id, r.word]), [[id, 'Inbox']], `${c.agent}'s ${sp}: in that agent's own list (no Sent there)`);
  }
  // A host-profile chat tagged with the main agent's Trip id is still not in the main Trip (agent parity).
  const trip = rowsOf(api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ROWS())).map(r => r.id);
  assert.ok(!trip.includes('hostTrip'), 'a routed agent\'s row never joins the main tag');
});

test('a routed agent\'s chat is in its own list: Inbox, also while Working and outside the main Inbox; archived is Archived', () => {
  const api = part({ inbox: ['inb'] });
  for (const agent of ['host-ops', 'box', 'locked']) {
    assert.equal(api.ibPlaceWord(row('r-' + agent, 1, { agent, status: 'running' }), new Set(['inb'])), 'Inbox', agent + ' working');
    assert.equal(api.ibPlaceWord(row('d-' + agent, 1, { agent }), new Set()), 'Inbox', agent + ' done');
    assert.equal(api.ibPlaceWord(row('a-' + agent, 1, { agent, archived: true }), new Set()), 'Archived', agent + ' archived');
  }
  assert.equal(api.ibPlaceWord(row('m', 1), new Set()), 'Sent', 'the main agent keeps its Inbox / Sent split');
});

test('the place word follows the Inbox rule, archive first', () => {
  const api = part({ inbox: ['inb', 'sent'] });
  assert.equal(api.ibPlaceWord(row('sent', 1), new Set(['sent'])), 'Inbox');
  assert.equal(api.ibPlaceWord(row('x', 1, { archived: true }), new Set(['x'])), 'Archived');
  assert.equal(api.ibPlaceWord(row('y', 1), new Set()), 'Sent');
  assert.deepEqual(rowsOf(api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ROWS())).map(r => r.word), ['Inbox', 'Inbox', 'Inbox', 'Archived']);
});

test('an empty tag says so; General lists untagged chats', () => {
  const api = part();
  assert.match(api.tagRowsBody({ id: 'w' }, { id: 'none', name: '🌱 Garden', agent: 'hermes' }, ROWS()), /No chats in Garden/);
  assert.deepEqual(rowsOf(api.tagRowsBody({ id: 'w' }, { id: '__general__', name: 'General', general: true }, ROWS())).map(r => [r.id, r.from]).slice(0, 1), [['other', 'General']]);
});

test('no switch: the tag lists are on with no tweak set, and a plain Inbox row carries no place word', () => {
  const catalog = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!JSON.stringify(catalog).includes(ID), 'the switch is gone from the catalog');
  const api = part({ tweaks: '' });
  assert.equal('tagListsOn' in api, false);
  assert.match(api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, ROWS()), /data-sec="tag-view"/);
  assert.doesNotMatch(api.ibThreadRow(row('inb', 1), 0), /ch-ib-st/);
});

// humanitylabs-org/wizard-ux#3163: a folder has no Working part, so a running chat in it wears the turning arc (amber or
// green inside, as Sent › Working), never the plain ready dot; finished, it gets its normal mark back. Inbox keeps no arc.
const markOf = html => (/data-mark="([^"]*)"/.exec(html) || [])[1] || '';
test('a running chat in a tag list shows the working arc; finished, its normal mark; Inbox rows stay as they were', () => {
  const api = part({ isNew: s => s.id === 'run-new' });
  const trip = { from: 'Trip', word: 'Inbox', name: '✈️ Trip' };
  const run = row('run', 1, { status: 'running' }), runNew = row('run-new', 1, { status: 'running' });
  assert.equal(markOf(api.ibThreadRow(run, 0, null, null, trip)), 'working');
  assert.match(api.ibThreadRow(run, 0, null, null, trip), /<svg class="ch-sm-arc"/);
  assert.equal(markOf(api.ibThreadRow(runNew, 0, null, null, trip)), 'working', 'never a second dot inside the arc (wizard-ux#3278)');
  assert.match(api.ibThreadRow(runNew, 0, null, null, trip), /ch-ib-u/, 'a result to read keeps the bold title');
  // The tag list itself (tagRowsBody), as the folder paints it.
  const body = api.tagRowsBody({ id: 'w' }, { id: 'trip', name: '✈️ Trip', agent: 'hermes' }, [{ ...run, id: 'inb' }, row('sent', 2)]);
  assert.deepEqual([...body.matchAll(/data-chopen="([^"]+)"[\s\S]*?data-mark="([^"]*)"/g)].map(m => [m[1], m[2]]).filter(([, mk]) => mk), [['inb', 'working']]);
  assert.match(body, /<svg class="ch-sm-arc"/);
  // The run ends: the same row, its normal mark (none, unread), no arc.
  assert.equal(markOf(api.ibThreadRow({ ...run, status: 'completed' }, 0, null, null, trip)), '');
  assert.equal(markOf(api.ibThreadRow({ ...runNew, status: 'completed' }, 0, null, null, trip)), '', 'actUnread decides once it has finished');
  assert.doesNotMatch(api.ibThreadRow({ ...run, status: 'completed' }, 0, null, null, trip), /ch-sm-arc/);
  // Inbox and Inbox › Working rows (no tag): no mark but amber, as everywhere else (wizard-ux#3278).
  assert.equal(markOf(api.ibThreadRow(run, 0)), '');
  assert.equal(markOf(api.ibThreadRow(runNew, 0)), '', 'unread is the row itself, never a dot (wizard-ux#3278)');
  assert.doesNotMatch(api.ibThreadRow(runNew, 0), /ch-sm-arc/);
  // Sent › Working keeps its arc.
  assert.equal(markOf(api.ibThreadRow(run, 0, { key: 'k', working: true })), 'working');
});

// Agent chat parity (AGENTS.md): a routed agent's (host-profile, container, restricted) running chat in its own tag's
// list wears the same arc as the main agent's, and its normal mark once the run ends.
test('routed agents: a running chat in their tag list shows the same working arc as the main agent, finished its normal mark', () => {
  const api = part();
  const marks = (feed, rows) => [...api.tagRowsBody({ id: 'w' }, feed, rows).matchAll(/data-chopen="([^"]+)"[\s\S]*?(?:data-mark="([^"]*)"|<\/button>)/g)].map(m => [m[1], m[2] || '']);
  const main = marks({ id: 'trip', name: '✈️ Trip', agent: 'hermes' }, [row('inb', 1, { status: 'running' })]);
  assert.deepEqual(main, [['inb', 'working']]);
  for (const [agent, tagId, id] of [['host-ops', 'ops', 'host1'], ['box', 'boxed', 'box1'], ['locked', 'locked', 'lock1']]) {
    const feed = { id: tagId, name: SPACES[tagId].name, agent };
    assert.deepEqual(marks(feed, [row(id, 4, { agent, status: 'running' })]), [[id, main[0][1]]], agent + ' running: the main agent\'s arc');
    assert.deepEqual(marks(feed, [row(id, 4, { agent, status: 'completed' })]), [[id, '']], agent + ' finished: its normal mark, no arc');
  }
});
