// Attention votes (wizard-ux issue 2112, switch wizard/attention-votes, off by default; Service half
// wizard-agent-service issue 746): one quiet "Didn't need me" (Inbox) / "Should've notified me" (Sent) under an idle
// thread's last agent message. Runs the real WizCore.attentionVotes (core/chats-threadacts.js) against a fake box:
// which words show where, nothing while running or with the switch off, one tap = ✓ Noted (PUT), a second takes it
// back (DELETE), a failed save rolls back quietly, the box's votes show on open (every device), a new turn starts
// fresh, and the only requests ever made are to /wizard/v1/attention-votes. Browser proof: tests/qa-attention-votes.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/attention-votes';
const nap = ms => new Promise(r => setTimeout(r, ms));

function box({ on = true, smart = false, inbox = [], fail = false, votes = {}, agents = {}, shared = null, gate = null } = {}) {
  const calls = [], buttons = [], keys = [];
  // shared: one box for two devices; gate(method): a promise a request waits on (a slow read, a race).
  const store = shared || new Map(Object.entries(votes).map(([sid, v]) => [sid, new Map(Object.entries(v))]));
  const fetch = async (url, o = {}) => {
    const method = o.method || 'GET'; calls.push({ method, url, body: o.body ? JSON.parse(o.body) : null }); keys.push(o.headers?.['Idempotency-Key'] || '');
    const u = new URL(url, 'https://box.test'), m = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(u.pathname);
    if (!m) return { ok: false, status: 451, json: async () => ({}) };
    if (fail && method !== 'GET') return { ok: false, status: 500, json: async () => ({}) };
    const sid = decodeURIComponent(m[1]), t = store.get(sid) || new Map(); store.set(sid, t);
    const snapshot = [...t]; // a read answers with what the box held when the request arrived
    if (gate) await gate(method);
    if (method === 'GET') return { ok: true, status: 200, json: async () => ({ votes: snapshot.map(([turn, vote]) => ({ turn, vote })) }) };
    if (method === 'PUT') { const b = JSON.parse(o.body); t.set(b.turn, b.vote); return { ok: true, status: 200, json: async () => ({ vote: b }) }; }
    if (method === 'DELETE') { t.delete(u.searchParams.get('turn')); return { ok: true, status: 200, json: async () => ({}) }; }
    return { ok: true, status: 200, json: async () => ({ votes: [...t].map(([turn, vote]) => ({ turn, vote })) }) };
  };
  const document = { documentElement: { dataset: { tweaks: on ? `wizard/archive-hold ${ID}${smart ? ' wizard/smart-inbox' : ''}` : 'wizard/archive-hold' } }, querySelectorAll: () => buttons };
  const ctx = vm.createContext({ document, fetch, setTimeout, clearTimeout, URL, JSON, Map, Set, Date, Promise, console });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.WizLive = { agentOf: sid => agents[sid] || '' };
  vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
  // The lists' own place facts (core/chats-ready.js inboxPlace / inboxIds), as the shell hands them over.
  ctx.WizCore.inboxPlace = () => ({ sent: new Map(), smart, pinned: () => false });
  ctx.WizCore.inboxIds = () => new Set(inbox);
  // A drawn button the way the shell has it on screen (dataset + text), so paint() and tap() run on it.
  const mount = html => {
    const m = /<button[^>]*data-chvote="([^"]+)" data-chvote-sid="([^"]+)" data-chvote-turn="([^"]+)" data-chvote-in="(\w+)" aria-pressed="(\w+)"[^>]*>([^<]*)<\/button>/.exec(html);
    assert.ok(m, 'a vote button: ' + html);
    const cls = new Set();
    const b = { dataset: { chvote: m[1], chvoteSid: m[2], chvoteTurn: m[3], chvoteIn: m[4] }, textContent: m[6].replace('&#39;', "'"), attrs: { 'aria-pressed': m[5] },
      setAttribute(k, v) { this.attrs[k] = v; }, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), has: c => cls.has(c) } };
    buttons.push(b); return b;
  };
  return { V: ctx.WizCore.attentionVotes, calls, mount, store, keys };
}
const agentTurn = (id, at = 1000) => ({ u: { text: 'hi', at: at - 10 }, a: { id, text: 'Done.', at, final: true }, steps: 0, notes: [], media: [], steers: [] });
const userOnly = at => ({ u: { text: 'and then?', at }, a: null, steps: 0, notes: [], media: [], steers: [] });
const label = html => /<button[^>]*>([^<]*)<\/button>/.exec(html)?.[1];
// Every agent kind: the main agent, and routed host-profile, container and restricted agents.
const KINDS = [['main', ''], ['host-ops', 'host-profile'], ['box', 'container'], ['locked', 'restricted']];

test('switch off: nothing shows and nothing is read', async () => {
  const { V, calls } = box({ on: false });
  assert.equal(V.html({ s: { id: 's1' }, turns: [agentTurn('m1')] }), '');
  await nap(5); assert.deepEqual(calls, []);
});

test('an idle thread ending on the agent: Didn\'t need me in Inbox, Should\'ve notified me in Sent, every agent kind', async () => {
  for (const [agent, kind] of KINDS) {
    const s = { id: 'in-' + agent, ...(kind ? { agent, agentKind: kind } : {}) }, s2 = { id: 'out-' + agent, ...(kind ? { agent, agentKind: kind } : {}) };
    const { V, calls } = box({ smart: true, inbox: [s.id], agents: kind ? { [s.id]: agent, [s2.id]: agent } : { [s.id]: 'hermes' } });
    const a = V.html({ s, turns: [agentTurn('m1')] }), b = V.html({ s: s2, turns: [agentTurn('m2')] });
    assert.equal(label(a), 'Didn’t need me', kind || 'main'); assert.match(a, /data-chvote-in="inbox"/); assert.match(a, /aria-pressed="false"/);
    assert.equal(label(b), 'Should’ve notified me', kind || 'main'); assert.match(b, /data-chvote-in="sent"/);
    assert.match(a, /aria-describedby="(avd-\w+)".*id="\1" hidden>, tells Wizard to learn from this</, 'its description');
    await nap(5);
    const q = kind ? `?agent=${agent}` : '';
    assert.deepEqual(calls.map(c => c.method + ' ' + c.url), [`GET /wizard/v1/attention-votes/${s.id}${q}`, `GET /wizard/v1/attention-votes/${s2.id}${q}`], 'the box is asked for each thread\'s votes, scoped to its agent');
  }
  // Smart inbox off: every thread is in Inbox, so only Didn't need me.
  const { V } = box({ smart: false, inbox: [] });
  assert.equal(label(V.html({ s: { id: 'x' }, turns: [agentTurn('m1')] })), 'Didn’t need me');
});

test('no footer while running, with a send on its way, or when the last message is his', () => {
  const { V } = box();
  const s = { id: 's1' };
  assert.equal(V.html({ s, turns: [agentTurn('m1')], working: true }), '', 'running');
  assert.equal(V.html({ s, turns: [agentTurn('m1')], pending: 1 }), '', 'a send pending');
  assert.equal(V.html({ s, turns: [agentTurn('m1'), userOnly(2000)] }), '', 'his message last');
  // A steer sent mid-run sits above the final answer: the thread still ends on the agent, so the footer shows.
  assert.equal(label(V.html({ s, turns: [{ ...agentTurn('m1'), steers: [{ text: 'also' }] }] })), 'Didn’t need me', 'a steered run that finished');
  assert.equal(V.html({ s, turns: [{ ...agentTurn('m1'), a: { id: 'm1', text: 'x', at: 1, final: false } }] }), '', 'an unfinished agent step');
  assert.equal(V.html({ s, turns: [] }), '');
});

test('one tap is ✓ Noted (PUT turn, vote, shown_in); a second tap takes it back (DELETE ?turn=); nothing else is called', async () => {
  const { V, calls, mount, store, keys } = box({ smart: true, inbox: [] });
  const s = { id: 'thread 1' };
  const b = mount(V.html({ s, turns: [agentTurn('m7')] }));
  await nap(5); calls.length = 0;
  const tap = V.tap(b);
  assert.equal(b.textContent, '✓ Noted', 'optimistic, on the tap'); assert.equal(b.attrs['aria-pressed'], 'true'); assert.ok(b.classList.has('noted'));
  await tap;
  assert.deepEqual(calls, [{ method: 'PUT', url: '/wizard/v1/attention-votes/thread%201', body: { turn: 'm7', vote: 'needed', shown_in: 'sent' } }]);
  assert.equal(store.get('thread 1').get('m7'), 'needed');
  assert.equal(label(V.html({ s, turns: [agentTurn('m7')] })), '✓ Noted', 'a repaint keeps it');
  await V.tap(b);
  assert.equal(b.textContent, 'Should’ve notified me'); assert.equal(b.attrs['aria-pressed'], 'false');
  assert.deepEqual(calls[1], { method: 'DELETE', url: '/wizard/v1/attention-votes/thread%201?turn=m7', body: null });
  assert.equal(store.get('thread 1').has('m7'), false);
  assert.ok(calls.every(c => c.url.startsWith('/wizard/v1/attention-votes/')), 'only the vote route');
  // Vote, take back, vote again: each tap is its own write (the shell's write guard replays an identical write in 10 s).
  await V.tap(b);
  const w = keys.slice(-3); assert.ok(w.every(Boolean) && new Set(w).size === 3, 'one Idempotency-Key per tap ' + JSON.stringify(w));
  assert.equal(store.get('thread 1').get('m7'), 'needed', 'the third tap reached the box');
});

test('a failed save puts the old label back with Couldn\'t save for 3 s, no other change', async () => {
  const { V, mount } = box({ fail: true });
  const b = mount(V.html({ s: { id: 's1' }, turns: [agentTurn('m1')] }));
  await V.tap(b);
  assert.equal(b.textContent, 'Couldn’t save'); assert.equal(b.attrs['aria-pressed'], 'false');
  assert.equal(label(V.html({ s: { id: 's1' }, turns: [agentTurn('m1')] })), 'Couldn’t save');
  const st = V._state.get('s1'); st.err.set('m1', Date.now() - 1); V.paint('s1');
  assert.equal(b.textContent, 'Didn’t need me', 'the old label after the 3 s');
});

test('the box\'s vote shows as ✓ Noted on open (reload, another device); a new agent turn starts fresh', async () => {
  const { V, mount } = box({ votes: { s1: { m1: 'not_needed' } } });
  const s = { id: 's1' };
  const b = mount(V.html({ s, turns: [agentTurn('m1')] }));
  await nap(5);
  assert.equal(b.textContent, '✓ Noted', 'read from the box'); assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(label(V.html({ s, turns: [agentTurn('m1')] })), '✓ Noted');
  assert.equal(label(V.html({ s, turns: [agentTurn('m1'), agentTurn('m2', 3000)] })), 'Didn’t need me', 'the new turn has its own footer');
  assert.match(V.html({ s, turns: [agentTurn('m1'), agentTurn('m2', 3000)] }), /data-chvote-turn="m2"/);
});

test('the thread paint\'s own statement: a footer only for an idle, settled thread with turns (not new, an alert, the Daily view or an approval wait)', async () => {
  const paint = read('web/core/chats-threadpaint.js'), i = paint.indexOf('    const avote = ');
  const stmt = paint.slice(i, paint.indexOf('\n', i));
  const { V } = box();
  const run = vars => { const ctx = vm.createContext({ globalThis: { WizCore: { attentionVotes: V } }, isNew: false, NV: null, DL: null, held: false, working: false, pend: [], s: { id: 's1', status: 'completed' }, turns: [agentTurn('m1')], ...vars }); vm.runInContext(`${stmt}\nthis.out = avote;`, ctx); return ctx.out; };
  assert.equal(label(run({})), 'Didn’t need me');
  for (const [why, vars] of [['new chat', { isNew: true }], ['an alert', { NV: {} }], ['the Daily view', { DL: {} }], ['a held send', { held: true }], ['running', { working: true }], ['a send pending', { pend: [{}] }],
    ['an approval wait', { s: { id: 's1', status: 'waiting_for_approval' } }], ['not loaded', { turns: null }], ['no thread', { s: null }]]) assert.equal(run(vars), '', why);
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(cat.tweaks.includes(ID) && !cat.defaults.includes(ID), 'listed, off by default');
  const man = JSON.parse(read(`web/tweaks/${ID}/manifest.json`));
  assert.deepEqual(man.issues, ['humanitylabs-org/wizard-ux#2112', 'humanitylabs-org/wizard-agent-service#746']);
});

test('a routed agent\'s thread votes under its agent (?agent=), PUT and DELETE alike', async () => {
  for (const [agent, kind] of KINDS.slice(1)) {
    const { V, calls, mount } = box({ agents: { r1: agent } });
    const b = mount(V.html({ s: { id: 'r1', agent, agentKind: kind }, turns: [agentTurn(42)] }));
    await nap(5); calls.length = 0;
    await V.tap(b); await V.tap(b);
    assert.deepEqual(calls.map(c => c.method + ' ' + c.url), [`PUT /wizard/v1/attention-votes/r1?agent=${agent}`, `DELETE /wizard/v1/attention-votes/r1?turn=42&agent=${agent}`], kind);
    assert.deepEqual(calls[0].body, { turn: '42', vote: 'not_needed', shown_in: 'inbox' });
  }
});

test('a turn id the Service would refuse falls back to the message time', () => {
  const { V } = box();
  assert.equal(V.turnOf([agentTurn('m 1/x', 1234.5)]), 'at:1234.5');
  assert.equal(V.turnOf([agentTurn(7)]), '7');
});

test('a read that started before a tap never undoes it when it lands late', async () => {
  let release; const slow = new Promise(r => { release = r; });
  let first = true;
  const { V, mount, store } = box({ gate: async method => { if (method === 'GET' && first) { first = false; await slow; } } });
  const s = { id: 's1' };
  const b = mount(V.html({ s, turns: [agentTurn('m1')] })); // the open's read is now in flight, holding an empty box
  await V.tap(b); // PUT saved while the read is still out
  assert.equal(store.get('s1').get('m1'), 'not_needed');
  release(); await nap(5);
  assert.equal(b.textContent, '✓ Noted', 'the stale read did not revert the saved vote');
  await V.tap(b); // so the next tap takes it back (DELETE), never a second PUT
  assert.equal(store.get('s1').has('m1'), false);
  assert.equal(b.textContent, 'Didn’t need me');
});

test('two devices, one box: a stale device catches up on its next read, and simultaneous taps settle per turn', async () => {
  const shared = new Map();
  const A = box({ shared }), B = box({ shared });
  const s = { id: 's1' }, turns = [agentTurn('m1')];
  const a = A.mount(A.V.html({ s, turns })), b = B.mount(B.V.html({ s, turns }));
  await nap(5);
  // Stale: A votes; B, opened before, still shows the old label until it reads again (a reopen after 30 s, a reload).
  await A.V.tap(a);
  assert.equal(b.textContent, 'Didn’t need me');
  await B.V.read('s1', true); await nap(5);
  assert.equal(b.textContent, '✓ Noted', 'the other device shows the vote once it reads');
  // B takes it back; A's next read shows it gone. Nothing else on the box was touched.
  await B.V.tap(b); await A.V.read('s1', true); await nap(5);
  assert.equal(a.textContent, 'Didn’t need me');
  // Simultaneous: both tap at once from the same state; each write is per (thread, turn), so the box holds one vote and
  // both devices agree after their next read.
  let go; const both = new Promise(r => { go = r; }); let n = 0;
  const gate = async method => { if (method !== 'GET') { n++; if (n === 2) go(); await both; } };
  const A2 = box({ shared, gate }), B2 = box({ shared, gate });
  const a2 = A2.mount(A2.V.html({ s, turns })), b2 = B2.mount(B2.V.html({ s, turns }));
  await nap(5);
  await Promise.all([A2.V.tap(a2), B2.V.tap(b2)]);
  assert.deepEqual([...shared.get('s1')], [['m1', 'not_needed']], 'one vote for the turn');
  await A2.V.read('s1', true); await B2.V.read('s1', true); await nap(5);
  assert.deepEqual([a2.textContent, b2.textContent], ['✓ Noted', '✓ Noted']);
});
