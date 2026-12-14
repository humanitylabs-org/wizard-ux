// Attention triage, the shell half (wizard-ux issue 2195; switch wizard/attention-triage, off by default, independent of
// wizard/smart-inbox; the box half is wizard-agent-service issue 771). Runs the real core/chats-attention.js (reads the
// box's ranked list and quiet feed, sends presence) and the real chats-inboxrows.js part drawing Inbox, against a fake
// box. Off: no request and the same Inbox HTML as without the module. On: the top 3 in the box's rank order with their
// why, one "N more waiting" row that opens the rest, the quiet feed, nothing dropped, every result in one place, an
// archive moving #4 up at once, the box's 404 drawing today's Inbox, and only the main agent's list ranked.
// Browser proof against the real Agent Service: the PR's Verified section.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const H = 3600e3, NOW = Date.now(), ID = 'wizard/attention-triage';
const M = modelContext({}).WizChatsListModel;
const iso = t => new Date(t).toISOString();
// 12 waiting threads (t01 newest ... t12 oldest), one running, one archived, two agent-only results (the box's feed).
const row = (id, h, extra = {}) => ({ id, title: 'T ' + id, status: 'completed', at: NOW - h * H, updatedAt: iso(NOW - h * H), lastAssistantAt: iso(NOW - h * H), messageCount: 2, preview: 'Reply of ' + id, previewRole: 'assistant', ...extra });
const ROWS = () => [...Array.from({ length: 12 }, (_, i) => row('t' + String(i + 1).padStart(2, '0'), 1 + i)),
  row('w1', 0.1, { status: 'running' }), row('a1', 0.2, { archived: true }), row('f1', 0.3), row('f2', 0.4)];
// The box's rank: t07, t03, t11 first (deadline, money, needs you), then the rest; f1/f2 are in its feed.
const RANKED = ['t07', 't03', 't11', 't01', 't02', 't04', 't05', 't06', 't08', 't09', 't10', 't12'];
const LIST = { top: RANKED.slice(0, 3).map((thread, i) => ({ thread, rank: i + 1, tier: i + 3, why: 'Why ' + thread })),
  waiting: RANKED.slice(3).map((thread, i) => ({ thread, rank: i + 4, tier: 6, why: 'Why ' + thread })), count: 12, next_batch_at: iso(NOW + H) };
const FEED = { feed: [{ thread: 'f1', line: 'T f1: done quietly', title: 'T f1', link: 'https://x/?session=f1', at: iso(NOW - 0.3 * H) }, { thread: 'f2', line: 'T f2: also done', title: 'T f2', link: '', at: iso(NOW - 0.4 * H) }] };

function box({ status = 200, list = LIST, feed = FEED } = {}) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${url}${opts.body ? ' ' + opts.body : ''}`);
    const body = String(url).startsWith('/wizard/v1/attention/feed') ? feed : String(url).startsWith('/wizard/v1/attention/presence') ? { presence: {} } : list;
    return { status, ok: status === 200, json: async () => JSON.parse(JSON.stringify(body)) };
  };
  return { calls, fetch };
}
/* The real modules in one vm: core/chats-attention.js (optional) and the chats-inboxrows.js part. */
function part({ tweaks = ID, withModule = true, fake = box(), rows = ROWS(), agent = '', inboxOnScreen = true } = {}) {
  const store = new Map(), listeners = [];
  const ctx = vm.createContext({ console, Date, Promise, String, Number, Set, Map, Array, Object, JSON, Math, setTimeout, clearTimeout, setInterval: () => 0 });
  ctx.window = ctx; ctx.globalThis = ctx;
  // A drawn, visible Inbox list (core/chats-attention.js inboxShown) while `inboxOnScreen`.
  const shownList = { getClientRects: () => [1], getBoundingClientRect: () => ({ width: 400 }) };
  ctx.document = { documentElement: { dataset: { tweaks } }, visibilityState: 'visible', addEventListener() {}, querySelectorAll: q => q === '.ch-list .ch-ib' && inboxOnScreen ? [shownList] : [] };
  ctx.addEventListener = () => {};
  ctx.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  ctx.fetch = fake.fetch;
  ctx.WizChatsListModel = M; ctx.WizCore = { chatsParts: {} };
  const byId = new Map(rows.map(s => [s.id, s]));
  ctx.WizLive = { sessions: rows, onChange: fn => listeners.push(fn), emit() {}, session: id => byId.get(id) || null };
  if (withModule) vm.runInContext(read('web/core/chats-attention.js'), ctx);
  vm.runInContext(read('web/core/chats-inboxrows.js'), ctx);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const groups = list => ({ working: list.filter(s => s.status === 'running'), ready: list.filter(s => s.status !== 'running' && !s.archived && !s.deferred), deferred: list.filter(s => s.deferred && !s.archived), archive: list.filter(s => s.archived) });
  const LIVE = { quietReply: () => false, cardAt: s => iso(s.at), workGroups: groups, session: id => byId.get(id) || null, chanDaily: { state: () => null }, sentLog: { state: () => ({ ok: true, rows: [] }) }, agentInbox: { needs: () => [] } };
  const c = {}, renders = [];
  const api = ctx.WizCore.chatsParts.inboxrows({
    actMark: () => '', actNeeds: () => false, actUnread: s => !s.archived && s.status !== 'running',
    AGS: () => ({ sigil: a => `<span class="ag-sig">${a.id}</span>`, defaultId: () => 'hermes' }), agentName: id => id || 'Wizard', agentRec: id => ({ id }),
    ago: t => t ? 'ago' : '', attOf: s => s.attention || null, chanAt: s => s.at, chanFace: n => ({ emoji: '💬', label: n, own: false }),
    chanStore: () => ({ channels: [] }), chatVars: { readyOrder: 'newest', secOpen: {}, rowCur: '' }, ch: () => c, clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc,
    isWorking: s => s.status === 'running', LIVE, noteAt: n => n.at, renderChatList: () => renders.push(1), rowAgent: s => s.agent || 'hermes',
    spacesOf: () => [], threadAct: () => {}, toast: () => {}, W: {}, winAgent: () => agent,
  });
  return { api, ctx, c, rows, byId, fake, renders, T: ctx.WizCore.attentionTriage, draw: () => api.inboxRowsBody({ id: 'w' }, rows, { awake: [], later: [] }) };
}
// The Inbox section's thread rows (Working's own section left out).
const ids = html => [...html.replace(/<section[^>]*data-sec="working"[\s\S]*?<\/section>/, '').matchAll(/<div class="ch-row-wrap ch-ib-wrap[^"]*"[^>]*><button[^>]*data-chopen="([^"]+)"/g)].map(m => m[1]);
const topIds = html => ids((/<div class="ch-at-top" data-att-top>([\s\S]*?)<\/div>(?:<button|$)/.exec(html) || [])[1] || '');

// static-rule: the catalog and the switch's manifest must agree (offered, off, linked to both halves of the feature)
test('switch: offered off by default, in no bundle, linked to this issue and the box half', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(cat.tweaks.includes(ID) && !cat.defaults.includes(ID));
  assert.ok(Object.values(cat.bundles || {}).every(m => !m.includes(ID)));
  const man = JSON.parse(read('web/tweaks/wizard/attention-triage/manifest.json'));
  assert.ok(man.issues.includes('humanitylabs-org/wizard-ux#2195') && man.issues.includes('humanitylabs-org/wizard-agent-service#771'));
});

test('switch off (with and without Smart inbox): no request to the box and the same Inbox as without the module', async () => {
  for (const tweaks of ['', 'wizard/smart-inbox', 'wizard/attention-triagex']) {
    const on = part({ tweaks }), bare = part({ tweaks, withModule: false });
    const html = on.draw();
    assert.equal(html, bare.draw(), tweaks || 'no switches');
    assert.doesNotMatch(html, /ch-at-/);
    assert.equal(on.T.read(true), null); on.T.shown('t01', {}); await on.T.presence(true);
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(on.fake.calls, [], 'nothing read or sent');
    assert.deepEqual(ids(html), RANKED.slice().sort().concat(['f1', 'f2']).sort((a, b) => on.byId.get(b).at - on.byId.get(a).at), 'today: every row, newest first');
  }
});

test('on: Inbox is the top 3 in the box\'s rank with its why, then "9 more waiting" that opens all 12 in rank order', async () => {
  const f = part();
  await f.T.read(true);
  assert.deepEqual(f.fake.calls, ['GET /wizard/v1/attention?seen=1', 'GET /wizard/v1/attention/feed']);
  const html = f.draw();
  assert.deepEqual(topIds(html), ['t07', 't03', 't11'], 'exactly 3, in rank order');
  assert.match(html, / aria-description="Why t07"[\s\S]*?<span class="ch-at-rk" aria-label="Number 1:">1<\/span>T t07<\/b>/, 'its place and the box\'s why (the row\'s description since slim rows, issue 2225)');
  assert.match(html, /<button type="button" class="ch-at-more" data-chattmore aria-expanded="false"><span>9 more waiting<\/span>/);
  assert.equal(ids(html).length, 3, 'the rest stays folded');
  assert.equal(f.c.inboxN, undefined); // no title bar here; with one the count is the whole list
  f.c.tbar = 'inbox'; f.draw(); assert.equal(f.c.inboxN, 12, 'the count is everything waiting (running and feed results are not)');
  // One tap opens the rest.
  const tap = sel => f.api.inboxRowsClick({ target: { closest: q => q.split(',').some(x => x.trim() === sel) ? { hasAttribute: a => sel === `[${a}]` } : null } }, { id: 'w' });
  assert.equal(tap('[data-chattmore]'), true); assert.equal(f.c.attMore, true); assert.equal(f.renders.length, 1);
  const open = f.draw();
  assert.deepEqual(ids(open), RANKED, 'all 12 in rank order');
  assert.match(open, /aria-expanded="true"><span>9 more waiting/);
  assert.ok(!ids(open).includes('w1'), 'a running thread stays in Working and doesn\'t count');
  assert.match(open, /data-sec="working"/);
});

test('?seen=1 (which opens the box\'s last batch ping) only while Inbox is on screen and no chat is open over it', async () => {
  const away = part({ inboxOnScreen: false });
  await away.T.read(true);
  assert.deepEqual(away.fake.calls, ['GET /wizard/v1/attention', 'GET /wizard/v1/attention/feed'], 'reading a chat, Settings or another app: no seen');
  const reading = part();
  reading.T.shown('t03', { isConnected: true, querySelector: () => ({ getClientRects: () => [1], getBoundingClientRect: () => ({ width: 300 }) }) });
  await reading.T.read(true);
  assert.ok(reading.fake.calls.includes('GET /wizard/v1/attention'), 'a chat open in front: no seen');
  assert.ok(!reading.fake.calls.some(c => c.includes('seen=1')));
});

test('on: the quiet feed holds the finished results the box didn\'t list, one line each, and each result is in one place', async () => {
  const f = part();
  await f.T.read(false);
  f.c.attMore = true;
  let html = f.draw();
  assert.match(html, /<button type="button" class="ch-at-feed-h" data-chattfeed aria-expanded="false"><span>Quiet feed<\/span><small>2<\/small>/);
  assert.ok(!ids(html).includes('f1') && !ids(html).includes('f2'), 'feed results are not also waiting');
  f.c.attFeed = true; html = f.draw();
  const lines = [...html.matchAll(/<button type="button" class="ch-at-fl" data-chopen="([^"]+)"[^>]*><span class="ch-at-fl-t">([^<]*)<\/span>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(lines, [['f1', 'T f1: done quietly'], ['f2', 'T f2: also done']], 'newest first, one line, tap opens the chat');
  assert.doesNotMatch(/<div class="ch-at-feed"[\s\S]*$/.exec(html)[0], /ch-chan-dot|unread|needs/, 'no badge or dot');
  const all = [...ids(html), ...lines.map(l => l[0])];
  assert.equal(new Set(all).size, all.length, 'every result in exactly one place');
  assert.equal(all.length, 14);
});

test('on: archiving one of the 3 moves #4 up at once (before the box answers again); a snoozed or archived feed line leaves', async () => {
  const f = part();
  await f.T.read(false);
  f.byId.get('t07').archived = true;
  f.rows.find(s => s.id === 't07').archived = true;
  assert.deepEqual(topIds(f.draw()), ['t03', 't11', 't01'], '#4 moved up with no new read');
  assert.match(f.draw(), /<span>8 more waiting<\/span>/);
  f.byId.get('f1').archived = true; f.c.attFeed = true;
  assert.doesNotMatch(f.draw(), /data-chopen="f1"/);
});

test('on: nothing drops: a row the box doesn\'t rank follows the ranked ones; a box thread missing from today\'s Inbox still shows', async () => {
  const rows = ROWS(); rows.push(row('x1', 0.05)); // newer than everything, unknown to the box
  const f = part({ rows });
  await f.T.read(false); f.c.attMore = true;
  assert.deepEqual(ids(f.draw()), [...RANKED, 'x1']);
  const g = part({ fake: box({ list: { ...LIST, waiting: [...LIST.waiting, { thread: 'a1', rank: 13, tier: 8, why: '' }, { thread: 'w1', rank: 14, tier: 8, why: '' }] } }) });
  await g.T.read(false); g.c.attMore = true;
  assert.deepEqual(ids(g.draw()), RANKED, 'an archived or running thread is never drawn from the box\'s list');
});

test('a box without the routes (404) or with the switch not on yet: today\'s Inbox', async () => {
  const f = part({ fake: box({ status: 404 }) }), bare = part({ withModule: false });
  await f.T.read(true);
  assert.equal(f.draw(), bare.draw());
});

test('main versus routed agents (host-profile, container, restricted): only the main agent\'s list is ranked', async () => {
  for (const agent of ['host-profile', 'container', 'restricted']) {
    const f = part({ agent }), bare = part({ agent, withModule: false });
    await f.T.read(false);
    assert.equal(f.draw(), bare.draw(), agent);
  }
  const main = part({ agent: 'hermes' }); await main.T.read(false);
  assert.deepEqual(topIds(main.draw()), ['t07', 't03', 't11']);
  // A routed agent's thread of each kind in the main list: never pulled into the ranked list (even when a list names
  // it), and it keeps its row after the ranked ones, as in today's Inbox.
  for (const kind of ['host-profile', 'container', 'restricted']) {
    const rows = ROWS(); rows.push(row('r-' + kind, 0.05, { agent: kind }));
    const listed = { ...LIST, top: [{ thread: 'r-' + kind, rank: 1, tier: 1, why: 'Why routed' }, ...LIST.top.slice(0, 2)], waiting: [LIST.top[2], ...LIST.waiting] };
    const f = part({ rows, fake: box({ list: listed }) });
    await f.T.read(false); f.c.attMore = true;
    const html = f.draw();
    assert.deepEqual(topIds(html), ['t07', 't03', 't11'], kind + ': not ranked');
    assert.equal(ids(html).at(-1), 'r-' + kind, kind + ': still in Inbox, after the ranked rows');
    assert.doesNotMatch(html, /Why routed/);
  }
});

test('presence: the chat drawn in front, then none when it leaves; typing adds typed_at; only with the switch on', async () => {
  const f = part();
  const view = { isConnected: true, querySelector: () => ({ getClientRects: () => [1], getBoundingClientRect: () => ({ width: 300 }) }) };
  f.T.shown('t03', view);
  await new Promise(r => setTimeout(r, 300));
  assert.deepEqual(f.fake.calls.filter(c => c.startsWith('POST')), ['POST /wizard/v1/attention/presence {"thread":"t03"}']);
  view.querySelector = () => null; // back to the list
  f.T.typedNow();
  await new Promise(r => setTimeout(r, 300));
  const last = f.fake.calls.filter(c => c.startsWith('POST')).at(-1);
  assert.match(last, /^POST \/wizard\/v1\/attention\/presence \{"thread":null,"typed_at":"[^"]+"\}$/);
});
