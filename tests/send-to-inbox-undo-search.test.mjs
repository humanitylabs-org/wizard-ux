// Send to inbox can be taken back (humanitylabs-org/wizard-ux#2816): a chat sent to the inbox vanished with no Undo, no
// search hit and nowhere to open it until a sweep. The real code is cut out of its files and run against a fake box:
// the Undo after Send to inbox, each move its own write, the box's hidden threads read for search, and the search row.
// Browser proof: tests/qa-send-to-inbox-undo-search.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withLiveParts } from './fixtures/live-parts.mjs';
import { between } from './fixtures/source-slice.mjs';

const live = withLiveParts(readFileSync(new URL('../web/live.js', import.meta.url), 'utf8'));
const running = readFileSync(new URL('../web/core/chats-running.js', import.meta.url), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));

function inboxReader(answer) {
  const calls = [], ctx = {};
  vm.createContext(ctx);
  vm.runInContext(between(live, '  /* ---- agent inbox (wizard-ux issue 1569)', '/* ---- end agent inbox ---- */') + '\nthis.agentInbox = agentInbox;', ctx);
  const req = async (path, init = {}) => {
    calls.push({ path, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    const a = await answer(path, init);
    if (a.status) { const e = new Error('HTTP ' + a.status); e.status = a.status; throw e; }
    return { json: async () => a.json };
  };
  return { inbox: ctx.agentInbox({ req, emit: () => {} }), calls };
}
const R = c => 'inbox_' + c.repeat(24);

test('background() lists the threads the box keeps hidden: a worker or orb record with no owner turn', async () => {
  const records = [
    { id: R('a'), agent: 'hermes', thread_id: 'meet_wiz', source: 'chats:send', worker: true, kind: 'result', state: 'new', title: 'Meet Wiz', last_update: 'Sent here from Chats. Open it to read.', updated_at: 20 },
    { id: R('b'), agent: 'hermes', thread_id: 'orb_task', source: 'orb:dump', kind: 'note', state: 'archived', title: 'Lisbon flights', updated_at: 30 },
    { id: R('c'), agent: 'hermes', thread_id: 'opened', source: 'chats:send', worker: true, owner_turn_at: 5, state: 'new', title: 'Opened again', updated_at: 40 },
    { id: R('d'), agent: 'hermes', thread_id: 'own_chat', source: 'mail', kind: 'needs_you', state: 'new', title: 'A chat he started', updated_at: 50 },
    { id: R('e'), agent: 'other', thread_id: 'routed', worker: true, state: 'new', title: 'Routed', updated_at: 60 },
  ];
  const f = inboxReader(path => ({ json: path.startsWith('/wizard/v1/agent-inbox?') ? { records } : {} }));
  assert.deepEqual(clone(f.inbox.background()), [], 'nothing before the first answer');
  await f.inbox.readBackground();
  assert.equal(f.calls.at(-1).path, '/wizard/v1/agent-inbox?limit=1000', 'every record, any state');
  assert.deepEqual(clone(f.inbox.background()).map(r => [r.thread, r.title]), [['orb_task', 'Lisbon flights'], ['meet_wiz', 'Meet Wiz']]);
  assert.deepEqual(clone(f.inbox.background('other')).map(r => r.thread), ['routed'], 'per agent');
  // Open takes it out of the list on the tap frame.
  const opening = f.inbox.move('open', 'meet_wiz');
  assert.deepEqual(clone(f.inbox.background()).map(r => r.thread), ['orb_task']);
  await opening;
  const g = inboxReader(() => ({ status: 404 }));
  await g.inbox.readBackground();
  assert.deepEqual(clone(g.inbox.background()), [], 'a box without an agent inbox: none');
});

test('each move is its own write: Send, Undo, Send again never reads as the same write', async () => {
  const f = inboxReader(() => ({ json: { records: [] } }));
  await f.inbox.move('send', 'meet_wiz', { title: 'Meet Wiz' });
  await f.inbox.move('open', 'meet_wiz', { title: 'Meet Wiz' });
  await f.inbox.move('send', 'meet_wiz', { title: 'Meet Wiz' });
  const moves = f.calls.filter(c => c.method === 'POST');
  assert.deepEqual(moves.map(c => c.path.split('/').pop()), ['send', 'open', 'send']);
  const keys = moves.map(c => c.headers['Idempotency-Key']);
  assert.ok(keys.every(k => typeof k === 'string' && k.length > 8), 'every move carries a key');
  assert.equal(new Set(keys).size, 3, 'a different key each tap: ' + keys.join(' '));
  assert.deepEqual(moves[0].body, moves[2].body, 'the same body both times');
});

// chats-running.js inboxMove with its Undo, run with fakes for the list and the Undo pill.
function mover({ fail = 0, undo = true, privateDefault = '', sessions = [] } = {}) {
  const ctx = { CSS: { escape: v => v }, H: { win: () => null }, CH: {}, paintListsNow() {}, renderThreadNow() {} };
  const toasts = [], undos = [], moves = [];
  let release;
  ctx.toast = (...a) => toasts.push(a.slice(0, 2).join(' '));
  ctx.undoPlace = sel => ({ sel, wid: 'w1' });
  ctx.actUndo = undo ? (label, fn, opt) => { undos.push({ label, fn, opt }); return true; } : undefined;
  ctx.LIVE = { sessions, ownerOf: r => r.agent || '', agentInbox: { privateDefault: () => privateDefault }, inboxMove: (kind, id, opts) => { moves.push([kind, id, clone(opts)]); return kind === 'send' ? new Promise((ok, no) => { release = () => (fail ? no(Object.assign(new Error('no'), { status: fail })) : ok({})); }) : Promise.resolve({}); } };
  vm.createContext(ctx);
  vm.runInContext(between(running, '  function inboxPrivate() {', '  // A window or row of an agent other') + between(running, '  function inboxRepaint(id) {', '  /* Chats search finds a chat in the background') + '\nthis.inboxMove = inboxMove;', ctx);
  return { ctx, toasts, undos, moves, release: () => release() };
}

test('Send to inbox shows Undo in the row\'s slot; Undo waits for the send, then opens it again', async () => {
  const m = mover();
  const done = m.ctx.inboxMove('send', 'meet_wiz', { title: 'Meet Wiz', utterance: 'hi' });
  assert.equal(m.undos.length, 1, 'Undo on the tap frame');
  assert.equal(m.undos[0].label, 'Sent to the inbox');
  assert.equal(m.undos[0].opt.title, 'Meet Wiz');
  assert.deepEqual(clone(m.undos[0].opt.place), { sel: '[data-chopen="meet_wiz"]', wid: 'w1' });
  m.undos[0].fn(); // tapped before the box answered
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(m.moves.map(x => x[0]), ['send'], 'the open waits for the send to land');
  m.release(); await done; await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(m.moves, [['send', 'meet_wiz', { title: 'Meet Wiz', utterance: 'hi' }], ['open', 'meet_wiz', { title: 'Meet Wiz' }]]);
  assert.ok(!m.toasts.some(t => /Sent to the inbox/.test(t)), 'the Undo replaces the plain toast');
});

test('a refused send still says so; without the Undo part the old toast stays', async () => {
  const bad = mover({ fail: 409 });
  const p = bad.ctx.inboxMove('send', 'daily_1', { title: 'Daily' }); bad.release(); await p;
  assert.ok(bad.toasts.includes('! This chat stays in Chats'));
  bad.undos[0].fn(); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(bad.moves.map(x => x[0]), ['send'], 'nothing to undo after a refused send');
  const old = mover({ undo: false });
  const q = old.ctx.inboxMove('send', 'meet_wiz', {}); old.release(); await q;
  assert.ok(old.toasts.some(t => /Sent to the inbox/.test(t)));
});

// The search row: chats-running.js inboxSearchHtml with the box's hidden threads.
function searcher({ bg = [], sessions = [], winAgent = '', privateDefault = '' } = {}) {
  const ctx = { window: { WizCore: {} }, esc: v => String(v), clip: (v, n) => String(v).slice(0, n), ago: () => '1h', INBOX_SVG: '<svg/>',
    winAgent: () => winAgent, ch: () => ({}),
    LIVE: { sessions, agentSessions: {}, agentInbox: { background: a => bg.filter(r => r.agent === a), privateDefault: () => privateDefault } } };
  ctx.window.WizCore.chatSearch = { relevance: (row, q) => ({ coverage: String(row.title).toLowerCase().includes(q) ? 1 : 0 }) };
  vm.createContext(ctx);
  vm.runInContext([
    between(running, '  function runningOn(w) {', '  /* The AI apps desktop'),
    between(running, '  function inboxListed(id) {', '  // A window or row of an agent other'),
    between(running, '  function inboxSearchHtml(w, n, seen) {', '  /* Signal sweep card'),
  ].join('\n') + '\nthis.search = inboxSearchHtml;', ctx);
  return ctx;
}

test('Chats search lists a chat in the background by its title, In the background with Open', () => {
  const bg = [{ thread: 'meet_wiz', agent: 'hermes', title: 'Meet Wiz', update: 'Sent here from Chats. Open it to read.', updatedAt: 1 }, { thread: 'lisbon', agent: 'hermes', title: 'Lisbon flights', update: '', updatedAt: 2 }];
  const s = searcher({ bg });
  const html = s.search({ id: 'w1' }, 'wiz', new Set());
  assert.match(html, /data-chrunopen="meet_wiz"/, 'a tap on the row opens it');
  assert.match(html, /In the background/);
  assert.match(html, /data-chinboxopen="meet_wiz"[^>]*>Open</, 'Open moves it back');
  assert.doesNotMatch(html, /lisbon/, 'only titles that match');
  assert.equal(s.search({ id: 'w1' }, '', new Set()), '', 'not without a search');
  assert.equal(s.search({ id: 'w1' }, 'wiz', new Set(['meet_wiz'])), '', 'never twice: already a hit');
  assert.equal(searcher({ bg, sessions: [{ id: 'meet_wiz' }] }).search({ id: 'w1' }, 'wiz'), '', 'listed again: an ordinary row');
  assert.equal(searcher({ bg, winAgent: 'philosopher' }).search({ id: 'w1' }, 'wiz'), '', 'another agent\'s list: none');
  assert.equal(typeof s.window.WizCore.chatsInbox?.searchHtml, 'function', 'the list painter finds it');
  const priv = searcher({ bg: [{ ...bg[0], agent: 'private-ai' }], privateDefault: 'private-ai' }).search({ id: 'w1' }, 'wiz');
  assert.match(priv, /data-agent="private-ai"/, 'a private default agent\'s thread opens with its agent');
});

// live.js MOVED: the box's chat list is a cached snapshot that lags a move; the move holds until a newer read agrees.
function held(store = new Map()) {
  const localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const ctx = { otherAgent: a => !!a && a !== 'hermes', localStorage, normalize: r => ({ id: r.id, title: r.title, updatedAt: r.updated_at }) };
  vm.createContext(ctx);
  vm.runInContext(between(live, '  const MOVED = new Map()', '  // A title write has its own') + '\nthis.api = { MOVED, movedApply, movedSave };', ctx);
  return ctx.api;
}

test('a sent chat stays out of Chats while the box\'s list still carries it, until a newer read leaves it out', () => {
  const { MOVED, movedApply } = held();
  const row = { id: 'meet_wiz', title: 'Meet Wiz', hidden: true };
  MOVED.set('meet_wiz', { hidden: true, at: Date.now(), row, agent: '', settled: 1000 });
  const stale = movedApply([{ id: 'meet_wiz', title: 'Meet Wiz' }, { id: 'other' }], 900); // a read from before the move landed
  assert.equal(stale.length, 2);
  assert.ok(MOVED.has('meet_wiz'), 'held while the list still has it');
  movedApply([{ id: 'meet_wiz' }], 2000); // newer, but the snapshot still lags
  assert.ok(MOVED.has('meet_wiz'), 'still held: the box has not caught up');
  movedApply([{ id: 'other' }], 2000);
  assert.ok(!MOVED.has('meet_wiz'), 'the box agrees: nothing held');
});

test('an opened chat keeps its row while the box\'s list still leaves it out, until a newer read carries it', () => {
  const { MOVED, movedApply } = held();
  const row = { id: 'meet_wiz', title: 'Meet Wiz', hidden: true };
  MOVED.set('meet_wiz', { hidden: false, at: Date.now(), row, agent: '', settled: 1000 });
  const kept = movedApply([{ id: 'other' }], 2000);
  assert.deepEqual(kept.map(s => s.id), ['other', 'meet_wiz'], 'its row stays listed');
  assert.equal(row.hidden, false);
  movedApply([{ id: 'other' }, { id: 'meet_wiz' }], 2000);
  assert.ok(!MOVED.has('meet_wiz'), 'the box lists it: nothing held');
  MOVED.set('old', { hidden: true, at: Date.now() - 11 * 60e3, row: null, agent: '' });
  movedApply([], 0);
  assert.ok(!MOVED.has('old'), 'never held past ten minutes');
});

test('a reload keeps the move: an opened chat is listed again from its title until the box lists it', () => {
  const store = new Map(), a = held(store);
  a.MOVED.set('meet_wiz', { hidden: false, at: Date.now(), settled: 1000, row: { id: 'meet_wiz', title: 'Meet Wiz' }, agent: '' });
  a.MOVED.set('sent_1', { hidden: true, at: Date.now(), settled: 1000, row: null, agent: '' });
  a.movedSave();
  const b = held(store); // the page reloaded
  const rows = b.movedApply([{ id: 'sent_1' }, { id: 'other' }], 2000);
  assert.deepEqual(rows.map(r => [r.id, r.title ?? null]), [['sent_1', null], ['other', null], ['meet_wiz', 'Meet Wiz']]);
  assert.ok(b.MOVED.get('sent_1').hidden, 'the sent one is still held hidden');
});

test('Undo of a private default agent\u2019s chat opens it back in that agent, even after the list dropped the row', async () => {
  const sessions = [{ id: 'p_chat', agent: 'private-ai' }];
  const m = mover({ privateDefault: 'private-ai', sessions });
  const done = m.ctx.inboxMove('send', 'p_chat', { title: 'Private chat' });
  sessions.length = 0; // a list read removed the hidden row before the Undo tap
  m.undos[0].fn(); m.release(); await done; await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(m.moves.at(-1), ['open', 'p_chat', { title: 'Private chat', agent: 'private-ai' }]);
});
