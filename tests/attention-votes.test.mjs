// Attention votes (wizard-ux issue 2112, on for everyone since James's yes: switch wizard/attention-votes removed; Service half
// wizard-agent-service issue 746): one quiet "Didn't need me" (Inbox) / "Should've notified me" (Sent) under an idle
// thread's last agent message. Runs the real WizCore.attentionVotes (core/chats-threadacts.js) against a fake box:
// which words show where, nothing while running, one tap = ✓ Noted (PUT), a second takes it
// back (DELETE), a failed save rolls back quietly, the box's votes show on open (every device), a new turn starts
// fresh, and the only requests ever made are to /wizard/v1/attention-votes. Browser proof: tests/qa-attention-votes.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, existsSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/attention-votes';
const nap = ms => new Promise(r => setTimeout(r, ms));

function box({ smart = false, inbox = [], fail = false, votes = {}, agents = {}, shared = null, gate = null, listRoute = true, clock = null, listAgents = null } = {}) {
  const calls = [], buttons = [], keys = [];
  // The box's vote times (thread\nturn -> ms): a PUT stamps it, like the Service; `clock()` is the box's now.
  const ats = shared?.ats || new Map(); if (shared) shared.ats = ats;
  const boxNow = () => (clock ? clock() : Date.now());
  // shared: one box for two devices; gate(method): a promise a request waits on (a slow read, a race).
  const store = shared || new Map(Object.entries(votes).map(([sid, v]) => [sid, new Map(Object.entries(v))]));
  const fetch = async (url, o = {}) => {
    const method = o.method || 'GET'; calls.push({ method, url, body: o.body ? JSON.parse(o.body) : null }); keys.push(o.headers?.['Idempotency-Key'] || '');
    const u = new URL(url, 'https://box.test'), m = /^\/wizard\/v1\/attention-votes\/([^/]+)$/.exec(u.pathname);
    // Every thread's newest vote (wizard-agent-service, for wizard-ux issue 2182); an older box: 404.
    if (u.pathname === '/wizard/v1/attention-votes' && method === 'GET') {
      if (!listRoute) return { ok: false, status: 404, json: async () => ({}) };
      const all = [];
      for (const [sid, t] of store) for (const [turn, vote] of t) all.push({ thread_id: sid, turn, vote, at: ats.get(sid + '\n' + turn) || 1, ...((listAgents || agents)[sid] && (listAgents || agents)[sid] !== 'hermes' ? { agent: (listAgents || agents)[sid] } : {}) });
      all.sort((a, b) => b.at - a.at); const seen = new Set();
      if (gate) await gate('LIST');
      return { ok: true, status: 200, json: async () => ({ votes: all.filter(v => !seen.has(v.thread_id) && seen.add(v.thread_id)) }) };
    }
    if (!m) return { ok: false, status: 451, json: async () => ({}) };
    if (fail && method !== 'GET') return { ok: false, status: 500, json: async () => ({}) };
    const sid = decodeURIComponent(m[1]), t = store.get(sid) || new Map(); store.set(sid, t);
    const snapshot = [...t]; // a read answers with what the box held when the request arrived
    if (gate) await gate(method);
    if (method === 'GET') return { ok: true, status: 200, json: async () => ({ votes: snapshot.map(([turn, vote]) => ({ turn, vote, ...(ats.has(sid + '\n' + turn) ? { at: ats.get(sid + '\n' + turn) } : {}) })) }) };
    if (method === 'PUT') { const b = JSON.parse(o.body), at = boxNow(); t.set(b.turn, b.vote); ats.set(sid + '\n' + b.turn, at); return { ok: true, status: 200, json: async () => ({ vote: { ...b, at } }) }; }
    if (method === 'DELETE') { t.delete(u.searchParams.get('turn')); ats.delete(sid + '\n' + u.searchParams.get('turn')); return { ok: true, status: 200, json: async () => ({}) }; }
    return { ok: true, status: 200, json: async () => ({ votes: [...t].map(([turn, vote]) => ({ turn, vote })) }) };
  };
  const document = { documentElement: { dataset: { tweaks: `wizard/update-bug-reports${smart ? ' wizard/smart-inbox' : ''}` } }, querySelectorAll: () => buttons };
  const ctx = vm.createContext({ document, fetch, setTimeout, clearTimeout, URL, JSON, Map, Set, Date, Promise, console });
  ctx.window = ctx; ctx.globalThis = ctx;
  const emits = [];
  ctx.WizLive = { agentOf: sid => agents[sid] || '', emit: () => emits.push(Date.now()) };
  vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
  // The lists' own place facts (core/chats-ready.js inboxPlace / inboxIds), as the shell hands them over.
  ctx.WizCore.inboxPlace = () => ({ sent: new Map(), smart, pinned: () => false });
  ctx.WizCore.inboxIds = () => new Set(inbox);
  // A drawn button the way the shell has it on screen (dataset + text), so paint() and tap() run on it.
  const mount = html => {
    const m = /<button[^>]*data-chvote="([^"]+)" data-chvote-sid="([^"]+)" data-chvote-turn="([^"]+)" data-chvote-in="(\w+)" aria-pressed="(\w+)"[^>]*>/.exec(html);
    if (m) m[6] = /<span class="ch-avote-t">([^<]*)<\/span>/.exec(html)?.[1] ?? '';
    assert.ok(m, 'a vote button: ' + html);
    const cls = new Set();
    const b = { dataset: { chvote: m[1], chvoteSid: m[2], chvoteTurn: m[3], chvoteIn: m[4] }, textContent: m[6].replace('&#39;', "'"), attrs: { 'aria-pressed': m[5] },
      setAttribute(k, v) { this.attrs[k] = v; }, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), has: c => cls.has(c) } };
    buttons.push(b); return b;
  };
  const setTweaks = t => { document.documentElement.dataset.tweaks = t; };
  return { V: ctx.WizCore.attentionVotes, calls, mount, store, keys, emits, ats, setTweaks, ctx };
}
const agentTurn = (id, at = 1000) => ({ u: { text: 'hi', at: at - 10 }, a: { id, text: 'Done.', at, final: true }, steps: 0, notes: [], media: [], steers: [] });
const userOnly = at => ({ u: { text: 'and then?', at }, a: null, steps: 0, notes: [], media: [], steers: [] });
// The chip's words (wizard-ux issue 2183: icons, then the label span, inside the button).
const label = html => /<span class="ch-avote-t">([^<]*)<\/span>/.exec(html)?.[1];
// Every agent kind: the main agent, and routed host-profile, container and restricted agents.
const KINDS = [['main', ''], ['host-ops', 'host-profile'], ['box', 'container'], ['locked', 'restricted']];

test('no switch: with no tweaks set the vote shows and its thread is read', async () => {
  const { V, calls, ctx } = box();
  ctx.document.documentElement.dataset.tweaks = '';
  assert.equal(label(V.html({ s: { id: 's1' }, turns: [agentTurn('m1')] })), 'Didn’t need me');
  await nap(5); assert.deepEqual(calls.map(c => c.method + ' ' + c.url), ['GET /wizard/v1/attention-votes/s1']);
  assert.equal(V.on(), true, 'callers that ask get on');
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
  assert.equal(b.textContent, 'Moved to Inbox', 'optimistic, on the tap (issue 2182: Smart inbox on, it moved)'); assert.equal(b.attrs['aria-pressed'], 'true'); assert.ok(b.classList.has('noted'));
  await tap;
  assert.deepEqual(calls, [{ method: 'PUT', url: '/wizard/v1/attention-votes/thread%201', body: { turn: 'm7', vote: 'needed', shown_in: 'sent' } }]);
  assert.equal(store.get('thread 1').get('m7'), 'needed');
  assert.equal(label(V.html({ s, turns: [agentTurn('m7')] })), 'Moved to Inbox', 'a repaint keeps it');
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
  assert.equal(b.textContent, 'Noted', 'read from the box'); assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(label(V.html({ s, turns: [agentTurn('m1')] })), 'Noted');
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
  for (const k of Object.keys(cat)) if (Array.isArray(cat[k])) assert.ok(!cat[k].includes(ID), `no switch left in catalog ${k}`);
  assert.ok(!existsSync(new URL(`../web/tweaks/${ID}`, import.meta.url)), 'no tweak package left');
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
  assert.equal(b.textContent, 'Noted', 'the stale read did not revert the saved vote');
  await V.tap(b); // so the next tap takes it back (DELETE), never a second PUT
  assert.equal(store.get('s1').has('m1'), false);
  assert.equal(b.textContent, 'Didn’t need me');
});

test('issue 2183: a read sent while the take-back is on its way, answered with the old vote after it, never brings it back', async () => {
  const hold = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };
  const del = hold(), get = hold(); let on = false;
  const { V, mount, store } = box({ gate: async method => { if (!on) return; if (method === 'DELETE') await del.p; if (method === 'GET') await get.p; } });
  const s = { id: 's1' };
  const b = mount(V.html({ s, turns: [agentTurn('m1')] })); await nap(5);
  await V.tap(b); assert.equal(b.textContent, 'Noted');
  on = true;
  const back = V.tap(b); // the take-back: DELETE on its way, not applied yet
  const r = V.read('s1', true); await nap(1); // a read sent now: the box still holds the vote
  del.go(); await back; // the box takes it back and answers
  assert.equal(store.get('s1').has('m1'), false);
  get.go(); await r; // the read's older answer lands last
  assert.equal(b.textContent, 'Didn’t need me', 'the older answer does not bring the vote back');
  on = false; await V.read('s1', true); assert.equal(b.textContent, 'Didn’t need me', 'a read after the box answered is the truth');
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
  assert.equal(b.textContent, 'Noted', 'the other device shows the vote once it reads');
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
  assert.deepEqual([a2.textContent, b2.textContent], ['Noted', 'Noted']);
});

/* ---- Attention votes move the thread (wizard-ux issue 2182, same switch; James, 30 Nov 2026: "When I mark a thread
 * didn't need me, it should automatically move it. Likewise, when I mark a thread needed me ... it should move it to the
 * inbox."). placeVote(s) is the `vote` fact the lists' placeOf reads (core/chats-ready.js inboxPlace). ---- */
const iso = t => new Date(t).toISOString();

test('issue 2182: Didn\'t need me moves an Inbox thread to Sent on the tap, Should\'ve notified me a Sent one to Inbox; the words say where and never flip', async () => {
  const { V, mount, emits } = box({ smart: true, inbox: ['in1'] });
  const s = { id: 'in1', lastAssistantAt: iso(Date.now() - 60e3) }, o = { id: 'out1', lastAssistantAt: iso(Date.now() - 60e3) };
  const a = mount(V.html({ s, turns: [agentTurn('m1')] })), b = mount(V.html({ s: o, turns: [agentTurn('m2')] }));
  await nap(5);
  assert.equal(V.placeVote(s), '', 'no vote: the rule decides');
  const e0 = emits.length, tapping = V.tap(a);
  assert.equal(V.placeVote(s), 'sent', 'moved on the tap, before the box answers');
  assert.ok(emits.length > e0, 'the lists are told at once');
  assert.equal(a.textContent, 'Moved to Sent');
  await tapping;
  assert.equal(V.placeVote(s), 'sent', 'still moved once saved');
  // The thread now sits in Sent: a repaint keeps the voted words, never the Sent tab's "Should've notified me".
  const moved = V.html({ s, turns: [agentTurn('m1')] });
  assert.equal(label(moved), 'Moved to Sent'); assert.match(moved, /aria-pressed="true"/);
  await V.tap(b);
  assert.equal(V.placeVote(o), 'inbox'); assert.equal(b.textContent, 'Moved to Inbox');
  // The second tap takes it back: the rule places it again.
  await V.tap(a);
  assert.equal(V.placeVote(s), ''); assert.equal(a.textContent, 'Didn’t need me');
  await V.tap(b);
  assert.equal(V.placeVote(o), ''); assert.equal(b.textContent, 'Should’ve notified me');
});

test('issue 2182: the move holds only for the voted turn: a newer agent reply puts the thread back under the rule', async () => {
  const { V, mount } = box({ smart: true, inbox: ['t1'] });
  const s = { id: 't1', lastAssistantAt: iso(Date.now() - 60e3) };
  await V.tap(mount(V.html({ s, turns: [agentTurn('m1')] })));
  assert.equal(V.placeVote(s), 'sent');
  assert.equal(V.placeVote({ ...s, lastAssistantAt: iso(Date.now() + 60e3) }), '', 'the agent wrote again after the vote');
  assert.equal(V.placeVote({ id: 't1', previewRole: 'assistant', previewAt: iso(Date.now() + 60e3) }), '', 'a list row with only the agent\'s preview time');
  assert.equal(V.placeVote({ id: 't1', previewRole: 'user', previewAt: iso(Date.now() + 60e3) }), 'sent', 'his own newer message is not a new agent turn');
  // The new turn's footer starts fresh.
  assert.equal(label(V.html({ s: { ...s, lastAssistantAt: iso(Date.now() + 60e3) }, turns: [agentTurn('m1'), agentTurn('m2', Date.now() + 60e3)] })), 'Didn’t need me');
});

test('issue 2182: Smart inbox off: the vote is stored, nothing moves, ✓ Noted; nothing moves on a fresh device either', async () => {
  const { V, mount, calls, store } = box({ smart: false });
  const s = { id: 's1', lastAssistantAt: iso(Date.now() - 60e3) }, b = mount(V.html({ s, turns: [agentTurn('m1')] }));
  await V.tap(b);
  assert.equal(store.get('s1').get('m1'), 'not_needed', 'stored as today');
  assert.equal(b.textContent, 'Noted'); assert.equal(V.placeVote(s), '');
  await nap(5);
  assert.ok(!calls.some(c => c.url === '/wizard/v1/attention-votes'), 'no list read without Smart inbox');
  const off = box({ smart: false, votes: { s1: { m1: 'not_needed' } } });
  assert.equal(off.V.placeVote(s), ''); await nap(5);
  assert.deepEqual(off.calls, [], 'Smart inbox off: no list read');
});

test('issue 2182: another device moves the thread after its next list read; a take-back there moves it back', async () => {
  const shared = new Map();
  const A = box({ shared, smart: true, inbox: ['t1'] }), B = box({ shared, smart: true, inbox: ['t1'] });
  const s = { id: 't1', lastAssistantAt: iso(Date.now() - 60e3) };
  await A.V.tap(A.mount(A.V.html({ s, turns: [agentTurn('m1')] })));
  assert.equal(B.V.placeVote(s), '', 'B has not read yet');
  await nap(5); // the list read placeVote started
  assert.ok(B.calls.some(c => c.method === 'GET' && c.url === '/wizard/v1/attention-votes'), 'B reads every thread\'s newest vote');
  assert.equal(B.V.placeVote(s), 'sent', 'B shows it in Sent after its refresh');
  assert.ok(B.emits.length > 0, 'B\'s lists are told');
  // A takes it back; B's next read (every 15 s; forced here) moves it back.
  await A.V.tap(A.mount(A.V.html({ s, turns: [agentTurn('m1')] })));
  await B.V.readList(true);
  assert.equal(B.V.placeVote(s), '');
  // Should've notified me from B, seen on A.
  await B.V.tap(B.mount(B.V.html({ s: { id: 't2', lastAssistantAt: iso(Date.now() - 60e3) }, turns: [agentTurn('n1')] })));
  await A.V.readList(true);
  assert.equal(A.V.placeVote({ id: 't2', lastAssistantAt: iso(Date.now() - 60e3) }), 'inbox');
  // Polled, not on every list paint.
  const n = B.calls.filter(c => c.url === '/wizard/v1/attention-votes').length;
  for (let i = 0; i < 20; i++) B.V.placeVote(s);
  await nap(5);
  assert.equal(B.calls.filter(c => c.url === '/wizard/v1/attention-votes').length, n, 'no read storm: one read per 15 s');
});

test('issue 2182: a routed agent\'s vote only moves that agent\'s thread', async () => {
  // The box lists r1's vote under agent ops; this device has r1 under another agent, then under ops.
  for (const [mine, want] of [['other', ''], ['ops', 'sent'], ['', '']]) {
    const { V } = box({ smart: true, agents: { r1: mine }, listAgents: { r1: 'ops' }, votes: { r1: { m1: 'not_needed' } } });
    await V.readList(true);
    assert.equal(V.placeVote({ id: 'r1', lastAssistantAt: iso(0) }), want, `listed under ops, here under ${mine || 'main'}`);
  }
});

test('issue 2182: an older box without the list route: this device\'s own vote and the open thread\'s votes still move it, and the route is not asked again', async () => {
  const { V, mount, calls } = box({ smart: true, inbox: ['s1'], listRoute: false, votes: { other: { x1: 'needed' } } });
  const s = { id: 's1', lastAssistantAt: iso(Date.now() - 60e3) };
  await V.tap(mount(V.html({ s, turns: [agentTurn('m1')] })));
  assert.equal(V.placeVote(s), 'sent');
  await nap(5);
  V.html({ s: { id: 'other' }, turns: [agentTurn('x1')] }); await nap(5);
  assert.equal(V.placeVote({ id: 'other' }), 'inbox', 'read on open');
  const n = calls.filter(c => c.url === '/wizard/v1/attention-votes').length;
  assert.equal(n, 1); V._list.at = 0; V.placeVote(s); await nap(5);
  assert.equal(calls.filter(c => c.url === '/wizard/v1/attention-votes').length, 1, 'a 404 is remembered');
});

test('issue 2182: a list read that started before a tap never undoes the move when it lands late', async () => {
  let release; const slow = new Promise(r => { release = r; }); let first = true;
  const { V, mount } = box({ smart: true, inbox: ['s1'], gate: async m => { if (m === 'LIST' && first) { first = false; await slow; } } });
  const s = { id: 's1', lastAssistantAt: iso(Date.now() - 60e3) };
  V.placeVote(s); // the list read is now out, holding an empty box
  await V.tap(mount(V.html({ s, turns: [agentTurn('m1')] })));
  release(); await nap(5);
  assert.equal(V.placeVote(s), 'sent');
});

test('issue 2182: the list rule: a vote wins over needs you, check and answers to his words, never over a failed run, an approval or a run going; archived and snoozed stay out', () => {
  const M = modelContext({}).WizChatsListModel;
  const needs = s => s.attention?.state === 'needs_you';
  const asked = [{ id: 'sent_' + 'a'.repeat(24), thread: 'x', at: 1, text: 'what is the weather?', state: 'done', route: 'agent', rules: ['short_question'] }];
  const base = { previewRole: 'assistant', messageCount: 2, lastAssistantAt: iso(5000), status: 'completed' };
  const P = (s, vote, rows = null, extra = {}) => M.placeOf(s, rows, { needs, smart: true, vote: () => vote, ...extra });
  assert.equal(P({ ...base, attention: { state: 'needs_you' } }, 'sent'), 'sent', 'needs you, Didn\'t need me');
  assert.equal(P({ ...base, attention: { state: 'check' } }, 'sent'), 'sent', 'a check ask');
  assert.equal(P({ ...base, attention: { state: 'done' } }, 'sent', asked), 'sent', 'an answer to his words');
  assert.equal(P({ ...base, attention: { state: 'done' } }, 'inbox'), 'inbox', 'Should\'ve notified me');
  assert.equal(P({ ...base, attention: { state: 'done' } }, ''), 'sent', 'no vote: the rule');
  assert.equal(P({ ...base, status: 'failed' }, 'sent'), 'inbox', 'a failed run is news');
  assert.equal(P({ ...base, status: 'waiting_for_approval' }, 'sent'), 'inbox', 'an approval is news');
  assert.equal(P({ ...base }, 'inbox', null, { working: () => true }), 'sent', 'a run going is in Working');
  assert.equal(M.placeOf({ ...base }, null, { needs, smart: false, vote: () => 'sent' }), 'inbox', 'Smart inbox off: no triage, nothing moves');
  // The lists: activityGroups with the vote fact moves the thread out of Inbox (and its count) and into it.
  const rows = [{ id: 'a', ...base, attention: { state: 'needs_you' } }, { id: 'b', ...base, attention: { state: 'done' } }, { id: 'c', ...base, archived: true }, { id: 'd', ...base, deferred: { until: Date.now() + 1e7 } }];
  const groups = { working: [], errors: [], ready: rows.filter(s => !s.archived && !s.deferred), deferred: rows.filter(s => s.deferred), archive: rows.filter(s => s.archived) };
  const run = votes => M.activityGroups(groups, { needs, unread: () => true, at: () => 1 }, { inbox: { quiet: () => false, pin: () => 0 }, place: { sent: new Map(), smart: true, vote: s => votes[s.id] || '' } });
  const g0 = run({}), g1 = run({ a: 'sent', b: 'inbox', c: 'inbox', d: 'inbox' });
  const ids = list => JSON.parse(JSON.stringify(list.map(s => s.id)));
  assert.deepEqual(ids(g0.ready), ['a']);
  assert.deepEqual(ids(g1.ready), ['b'], 'a left for Sent, b came in; archived c and snoozed d did not');
  assert.deepEqual([ids(g1.archive), ids(g1.snoozed)], [['c'], ['d']], 'archived and snoozed stay where they are');
  assert.equal(rows[0].attention.state, 'needs_you', 'the stored attention state is not rewritten');
});

test('issue 2182: a take-back after the thread was redrawn in its new tab reads the words of where it is now', async () => {
  const { V, mount, ctx } = box({ smart: true });
  const s = { id: 'in1', lastAssistantAt: iso(Date.now() - 60e3) };
  // The lists as the shell has them: Inbox unless the vote moved it out.
  ctx.WizCore.inboxIds = () => new Set(V.placeVote(s) === 'sent' ? [] : ['in1']);
  ctx.WizLive.session = id => (id === 'in1' ? s : null);
  await V.tap(mount(V.html({ s, turns: [agentTurn('m1')] })));
  const moved = mount(V.html({ s, turns: [agentTurn('m1')] })); // redrawn while it sits in Sent
  assert.equal(moved.dataset.chvoteIn, 'sent'); assert.equal(moved.textContent, 'Moved to Sent');
  await V.tap(moved);
  assert.equal(V.placeVote(s), '');
  assert.equal(moved.textContent, 'Didn’t need me', 'back in Inbox: its Inbox words');
  assert.equal(moved.dataset.chvoteIn, 'inbox');
});

test('issue 2182: a vote the box saved without a time is dated by its turn when the turn is a time', async () => {
  const { V, ats } = box({ smart: true, votes: { s1: { 'at:5000': 'not_needed' }, s2: { m9: 'not_needed' } } });
  V.html({ s: { id: 's1' }, turns: [agentTurn('x', 5000)] }); V.html({ s: { id: 's2' }, turns: [agentTurn('m9')] });
  for (const k of [...ats.keys()]) ats.delete(k); await nap(5);
  await V.read('s1', true); await V.read('s2', true); await nap(5);
  assert.equal(V.placeVote({ id: 's1', lastAssistantAt: iso(5000) }), 'sent', 'the voted turn is still the last');
  assert.equal(V.placeVote({ id: 's1', lastAssistantAt: iso(9000) }), '', 'a newer reply');
});

test('issue 2182 (tester): a list read that goes out with the tap and lands after the save never undoes the move', async () => {
  // The tap tells the lists, they start a list read at once, the PUT lands, then the read answers with the old box.
  for (const takeBack of [false, true]) {
    let putDone, readOut;
    const saved = new Promise(r => { putDone = r; });
    const { V, mount } = box({ smart: true, inbox: ['s1'], votes: takeBack ? { s1: { m1: 'not_needed' } } : {}, gate: async m => {
      if (m === 'LIST' && readOut) { readOut = false; await saved; await nap(5); }
      if (m === 'PUT' || m === 'DELETE') setTimeout(putDone, 0);
    } });
    const s = { id: 's1', lastAssistantAt: iso(Date.now() - 60e3) }, b = mount(V.html({ s, turns: [agentTurn('m1')] }));
    await nap(5); V._list.at = 0;
    readOut = true;
    const tap = V.tap(b);
    const listing = V.readList(true); // what the lists' placeVote starts on the tap's repaint
    await tap; await listing; await nap(10);
    assert.equal(V.placeVote(s), takeBack ? '' : 'sent', takeBack ? 'the take-back holds' : 'the move holds');
    assert.equal(b.textContent, takeBack ? 'Didn’t need me' : 'Moved to Sent');
    // A read that starts after the save is the truth again.
    await V.readList(true);
    assert.equal(V.placeVote(s), takeBack ? '' : 'sent');
  }
});
