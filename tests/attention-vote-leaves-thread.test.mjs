// owner-correction: humanitylabs-org/wizard-ux#2246 · 2026-12-01 · "\"Didn't need me\" should automatically move the thread and return me to the previous screen (chat list, etc.)"
// Didn't need me leaves the thread in the same tap (wizard-ux issue 2246, switch wizard/attention-votes with Smart inbox
// on): the vote is saved, the thread moves to Sent (issue 2182) and the owner lands where Archive lands, through the same
// leaveFinishedThread: the phone's list, a linked thread's parent, and on desktop the list with no thread selected (never
// the next chat). A take-back, Should've notified me and a vote that moves nothing (Smart inbox off) stay in the thread;
// a failed save says the thread is back in Inbox. Runs the real WizCore.attentionVotes, the real chip tap lines of
// core/chats-bind.js and the real leaveFinishedThread of core/chats.js. Browser proof: phone and desktop, issue 2246.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withParts } from './fixtures/chats-parts.mjs';
import { between } from './fixtures/source-slice.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const chats = withParts(read('web/core/chats.js')), bindSrc = read('web/core/chats-bind.js');
const nap = ms => new Promise(r => setTimeout(r, ms));
const turn = id => ({ u: { text: 'hi', at: 1 }, a: { id, text: 'Done.', at: 2, final: true }, steps: 0, notes: [], media: [], steers: [] });

function shell({ phone = true, smart = true, triage = false, inbox = ['t1'], fail = false, trail = [], agent = '' } = {}) {
  const log = [], toasts = [], writes = [], c = { trail };
  const fetch = async (url, o = {}) => {
    const method = o.method || 'GET';
    if (method !== 'GET') writes.push(method + ' ' + url);
    if (fail && method !== 'GET') return { ok: false, status: 500, json: async () => ({}) };
    if (method === 'PUT') return { ok: true, status: 200, json: async () => ({ vote: { ...JSON.parse(o.body), at: 5 } }) };
    return { ok: true, status: 200, json: async () => ({ votes: [] }) };
  };
  const tweaks = ['wizard/attention-votes', smart ? 'wizard/smart-inbox' : ''].join(' ');
  const document = { documentElement: { dataset: { tweaks } }, querySelectorAll: () => [] };
  const ctx = vm.createContext({ document, fetch, setTimeout, clearTimeout, URL, JSON, Map, Set, Date, Promise, console, log, toasts, c,
    PHONE: () => phone, ch: () => c, LIVE: { session: id => ({ id }) },
    chatsBack: w => { log.push('list'); w.thread = null; }, threadBack: w => { log.push('threadBack'); w.thread = null; },
    archiveAdvance: (w, sid) => log.push('next-chat'), toast: (i, t) => toasts.push(t) });
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.WizLive = { agentOf: () => agent, emit: () => {} };
  vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
  ctx.WizCore.inboxPlace = () => ({ sent: new Map(), smart, pinned: () => false });
  ctx.WizCore.inboxIds = () => new Set(inbox);
  if (triage) ctx.WizCore.attentionTriage = { on: () => true, active: () => true, read: async () => {} };
  vm.runInContext(`${between(chats, '  function leaveFinishedThread(w, sid) {', '  // Repaint every chats list')}
this.click = (w, btn) => { const e = { target: { closest: q => (q === '[data-chvote-sid]' ? btn : null) } };
${between(bindSrc, "    const avb = e.target.closest('[data-chvote-sid]');", "    // The actions row's Mark done")} return false; };`, ctx);
  // The chip as the thread draws it (dataset only: the tap reads nothing else).
  const chip = sid => {
    const html = ctx.WizCore.attentionVotes.html({ s: { id: sid }, turns: [turn('m1')] });
    const m = /data-chvote="([^"]+)" data-chvote-sid="([^"]+)" data-chvote-turn="([^"]+)" data-chvote-in="(\w+)"/.exec(html);
    assert.ok(m, 'a chip: ' + html);
    return { dataset: { chvote: m[1], chvoteSid: m[2], chvoteTurn: m[3], chvoteIn: m[4] }, setAttribute() {}, classList: { toggle() {} } };
  };
  return { ctx, log, toasts, writes, chip, V: ctx.WizCore.attentionVotes };
}

test('phone: Didn\'t need me saves the vote and goes back to the list in the same tap', async () => {
  const p = shell({ phone: true }), w = { id: 'w', thread: 't1' };
  const b = p.chip('t1'); assert.equal(b.dataset.chvote, 'not_needed');
  p.ctx.click(w, b);
  assert.deepEqual(p.log, ['list'], 'back on the list on the tap itself');
  assert.equal(w.thread, null);
  await nap(5);
  assert.deepEqual(p.writes, ['PUT /wizard/v1/attention-votes/t1'], 'the vote is the only write: nothing archived, snoozed or read');
  assert.equal(p.V.placeVote({ id: 't1' }), 'sent', 'the list it lands on has it in Sent');
  assert.deepEqual(p.toasts, []);
});

// Every agent kind: the main agent, and routed host-profile, container and restricted agents (AGENTS.md, Agent chat parity).
const KINDS = [['main', ''], ['host-profile', 'host-ops'], ['container', 'box'], ['restricted', 'locked']];

test('every agent kind: the vote is saved for that agent and the same tap leaves its thread, phone and desktop', async () => {
  for (const [kind, agent] of KINDS) for (const phone of [true, false]) {
    const p = shell({ phone, agent }), w = { id: 'w', thread: 't1' };
    p.ctx.click(w, p.chip('t1'));
    assert.deepEqual(p.log, ['list'], `${kind}, phone=${phone}: back to the list`);
    assert.equal(w.thread, null);
    await nap(5);
    assert.deepEqual(p.writes, [`PUT /wizard/v1/attention-votes/t1${agent ? `?agent=${agent}` : ''}`], `${kind}: the vote only, scoped to its agent`);
    const back = p.chip('t1'), bw = { id: 'w', thread: 't1' };
    p.ctx.click(bw, back); await nap(5);
    assert.equal(bw.thread, 't1', `${kind}: the take-back stays`);
    assert.equal(p.writes.at(-1), `DELETE /wizard/v1/attention-votes/t1?turn=m1${agent ? `&agent=${agent}` : ''}`);
  }
});

test('desktop: the list with no thread selected, never the next chat; a linked thread steps back to its parent', async () => {
  const d = shell({ phone: false }), w = { id: 'w', thread: 't1' };
  d.ctx.click(w, d.chip('t1'));
  assert.deepEqual(d.log, ['list'], 'desktop closes the thread to its list (Archive opens the next chat instead)');
  assert.equal(w.thread, null, 'no thread selected');
  for (const phone of [true, false]) {
    const l = shell({ phone, trail: ['t0'] }), lw = { id: 'w', thread: 't1' };
    l.ctx.click(lw, l.chip('t1'));
    assert.deepEqual(l.log, ['threadBack'], `phone=${phone}: opened from a link in t0, one step back to t0 (where Back goes)`);
  }
});

test('take-back and Should\'ve notified me stay in the thread', async () => {
  const p = shell({ phone: true }), b = p.chip('t1');
  p.ctx.click({ id: 'w', thread: 't1' }, b); await nap(5);
  p.log.length = 0;
  const again = p.chip('t1'); // reopened: ✓ Moved to Sent
  assert.equal(p.V.leaves(again), false);
  const w = { id: 'w', thread: 't1' }; p.ctx.click(w, again); await nap(5);
  assert.deepEqual(p.log, [], 'the take-back tap does not navigate');
  assert.equal(w.thread, 't1');
  assert.ok(p.writes.at(-1).startsWith('DELETE '), 'the take-back is saved');
  const s = shell({ phone: true, inbox: [] }), sw = { id: 'w', thread: 't2' }, sb = s.chip('t2');
  assert.equal(sb.dataset.chvote, 'needed');
  s.ctx.click(sw, sb); await nap(5);
  assert.deepEqual(s.log, [], 'Should\'ve notified me keeps its current behaviour');
  assert.equal(sw.thread, 't2');
});

test('Smart inbox off: the vote moves nothing, so the tap stays; Attention triage on: it moves to the feed and leaves', async () => {
  const p = shell({ smart: false }), w = { id: 'w', thread: 't1' };
  p.ctx.click(w, p.chip('t1')); await nap(5);
  assert.deepEqual(p.log, []); assert.equal(w.thread, 't1');
  const t = shell({ smart: false, triage: true }), tw = { id: 'w', thread: 't1' };
  t.ctx.click(tw, t.chip('t1'));
  assert.deepEqual(t.log, ['list']);
});

test('a failed save says the thread is back in Inbox', async () => {
  const p = shell({ fail: true }), w = { id: 'w', thread: 't1' };
  p.ctx.click(w, p.chip('t1'));
  assert.deepEqual(p.log, ['list']);
  await nap(10);
  assert.deepEqual(p.toasts, ['Couldn’t save · thread back in Inbox']);
  assert.equal(p.V.placeVote({ id: 't1' }), '', 'no vote holds: the rule puts it back in Inbox');
});
