// Background chats in Inbox or Sent (humanitylabs-org/wizard-ux#3383).
// The box store (place, placed), the list rule and the menu rule, run from the shipped files; the served shell on a real
// Agent Service is tests/qa-background-in-lists.cjs. Main and routed (host-profile, container, restricted) chats alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withLiveParts } from './fixtures/live-parts.mjs';

const file = p => readFileSync(new URL('../web/' + p, import.meta.url), 'utf8');
const live = withLiveParts(file('live.js')), running = file('core/chats-running.js');
const slice = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, `${a} is in the file`); return src.slice(i, j); };
const model = (() => { const ctx = {}; ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(file('core/chats-list-model.js'), ctx); return ctx.WizChatsListModel; })();
const AGENTS = ['hermes', 'host-ops', 'box', 'locked'], T0 = Date.parse('2026-12-31T10:00:00Z'), at = ms => new Date(T0 + ms).toISOString();

// One box with its placed list; any number of devices read and write it.
function box() {
  const placed = new Map(), calls = []; let refuse = 0, clock = T0;
  const device = () => {
    const ctx = {}; vm.createContext(ctx);
    vm.runInContext(slice(live, '  /* ---- agent inbox (wizard-ux issue 1569)', '/* ---- end agent inbox ---- */') + '\nthis.agentInbox = agentInbox;', ctx);
    const req = async (path, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null; calls.push({ path, body });
      if (path.endsWith('/place')) {
        if (refuse) throw Object.assign(new Error('no'), { status: refuse });
        const agent = body.agent || 'hermes', key = agent + ' ' + body.thread_id;
        if (body.on === false) placed.delete(key); else placed.set(key, { agent, thread_id: body.thread_id, at: clock += 1000 });
        return { json: async () => ({ placed: placed.get(key) || null }) };
      }
      return { json: async () => ({ records: [], placed: [...placed.values()] }) };
    };
    return ctx.agentInbox({ req, emit: () => {}, every: 0 });
  };
  return { device, calls, refuse: n => { refuse = n; } };
}

test('Send to inbox is kept on the box per agent, shows on the tap frame, and a refusal takes it back', async () => {
  const b = box(), one = b.device();
  for (const agent of AGENTS) {
    const p = one.place('wizard_same', true, agent);
    assert.ok(one.placedAt(agent, 'wizard_same') > 0, `${agent}: placed on the tap frame`);
    await p; await one.read();
    assert.ok(Number.isFinite(one.placedAt(agent, 'wizard_same')), `${agent}: the box's own time once it answers`);
  }
  assert.deepEqual(b.calls.filter(c => c.path.endsWith('/place')).map(c => ({ ...c.body })), [{ thread_id: 'wizard_same' }, ...AGENTS.slice(1).map(agent => ({ thread_id: 'wizard_same', agent }))]);
  await one.place('wizard_same', false, 'box'); await one.read();
  assert.deepEqual(AGENTS.map(a => one.placedAt(a, 'wizard_same') > 0), [true, true, false, true], 'Undo takes back only that agent\'s chat');
  b.refuse(405);
  await assert.rejects(one.place('wizard_old_box', true), e => e.status === 405);
  assert.equal(one.placedAt('hermes', 'wizard_old_box'), 0, 'an older box refuses it: back in Sent');
  await assert.rejects(one.place('../etc'), e => e.status === 400);
});

test('two devices: a stale one and a simultaneous tap both end with every chat placed', async () => {
  const b = box(), one = b.device(), two = b.device();
  await one.read(); await two.read();
  await Promise.all([one.place('wizard_a'), two.place('wizard_b')]);
  await one.read(); await two.read(); await one.read(); await two.read();
  for (const d of [one, two]) assert.ok(d.placedAt('hermes', 'wizard_a') > 0 && d.placedAt('hermes', 'wizard_b') > 0);
  await two.place('wizard_a', false); await one.read(); await one.read();
  assert.equal(one.placedAt('hermes', 'wizard_a'), 0, 'taken back on the other device');
});

// The shell's facts and menu rule, from core/chats-running.js.
function facts({ placed = {}, needs = [], votedOut = 0, inbox = [], sent = true, moves = [], stays = [], archived = [], ui = null } = {}) {
  const LIVE = { ownerOf: s => s.agent && s.agent !== 'hermes' ? s.agent : '', session: () => null, agentInbox: { placedAt: (a, id) => placed[`${a} ${id}`] || 0, needs: a => needs.filter(r => r.agent === a), archiveThread: async id => { archived.push(id); needs = needs.filter(r => r.thread !== id); return []; }, place: async (...x) => { moves.push(x); } } };
  const window = { WizCore: { inboxIds: () => new Set(inbox), attentionVotes: { votedOutAt: () => votedOut } }, WizChatsListModel: model };
  const ctx = { window, LIVE, W: { w: { id: 'w' } }, ch: () => ({ sent }), inboxBoxOn: () => true, inboxStays: (w, s) => stays.includes(s.id), inboxRepaint() {}, toast: (...a) => ui?.toasts.push(a[1]), actUndo: ui ? (label, undo) => { ui.undos.push({ label, undo }); return true; } : undefined };
  vm.createContext(ctx);
  vm.runInContext(slice(running, '  const bgAgent = s =>', '  /* Signal sweep card') + '\nthis.api = { canPlace: inboxCanSend, place: bgPlace };', ctx);
  return { ...window.WizCore.backgroundLists, ...ctx.api };
}
const chat = (more = {}) => ({ id: 'c', status: 'completed', lastUserAt: at(0), lastAssistantAt: at(1000), previewRole: 'assistant', attention: { state: 'done', ask: 'Filed.' }, ...more });
const lists = (s, f, { smart = true, votes = {}, working = false } = {}) => {
  const place = { sent: model.sentIndex([{ id: 's', thread: 'c', at: T0, route: 'dump', state: 'done', text: 'file it', rules: [] }]), smart, ...votes, ...(f.facts() || {}) };
  const g = model.activityGroups({ working: working ? [s] : [], ready: working ? [] : [s] }, { needs: x => x.attention?.state === 'needs_you', unread: () => false, at: x => Date.parse(x.lastAssistantAt || x.lastUserAt) }, { inbox: { quiet: () => false, pin: () => 0 }, place });
  return g.ready.length ? 'inbox' : 'sent';
};

test('a finished background chat is in Sent until he sends it to Inbox; his next message or a later vote wins', () => {
  for (const agent of AGENTS) {
    const s = chat({ agent }), silent = chat({ agent, attention: { state: 'done', ask: '' }, preview: '[SILENT]' }), key = `${agent} c`;
    if (agent === 'hermes') assert.equal(lists(s, facts()), 'sent');
    for (const x of [s, silent]) assert.equal(lists(x, facts({ placed: { [key]: T0 + 5000 } })), 'inbox', `${agent}: placed`);
  }
  assert.equal(lists(chat(), facts({ placed: { 'box c': T0 + 5000 } })), 'sent', 'another agent\'s chat of the same id does not count');
  assert.equal(lists(chat({ lastUserAt: at(9000), lastAssistantAt: at(9500) }), facts({ placed: { 'hermes c': T0 + 5000 } })), 'sent', 'he wrote there since: the normal rule again');
  assert.equal(lists(chat(), facts({ placed: { 'hermes c': T0 + 5000 }, votedOut: T0 + 6000 })), 'sent', 'Didn\'t need me after it');
  assert.equal(lists(chat(), facts({ placed: { 'hermes c': T0 + 5000 }, votedOut: T0 + 1000 }), { votes: { kept: () => 'sent' } }), 'inbox', 'sent to Inbox after an older vote');
  assert.equal(lists(chat({ status: 'running' }), facts({ placed: { 'hermes c': T0 + 5000 } }), { working: true }), 'sent', 'running: Sent, with its mark');
});

test('a background task that asks or failed is in Inbox as its own chat, until he answers', () => {
  const ask = { agent: 'hermes', thread: 'c', updatedAt: T0 + 2000, ask: 'Stalled', failed: true }, unanswered = chat({ lastAssistantAt: null, previewRole: 'user', messageCount: 1, attention: null });
  for (const smart of [true, false]) {
    assert.equal(lists(unanswered, facts(), { smart }), 'sent');
    assert.equal(lists(unanswered, facts({ needs: [ask] }), { smart }), 'inbox', `Smart inbox ${smart}`);
  }
  assert.equal(lists(unanswered, facts({ needs: [ask], votedOut: T0 + 1000 }), { votes: { kept: () => 'sent' } }), 'inbox', 'an older Didn\'t need me does not hide a new failure');
  assert.equal(lists(unanswered, facts({ needs: [ask], votedOut: T0 + 3000 }), { votes: { kept: () => 'sent' } }), 'sent', 'voted out after it');
  // Mark done and Dismiss end the record, so the amber does not come back; a chat with no record writes nothing.
  const archived = [], d = facts({ needs: [ask], archived });
  d.settle(chat({ id: 'other' })); d.settle(chat({ agent: 'box' })); assert.deepEqual(archived, []);
  d.settle(unanswered); assert.deepEqual(archived, ['c']); assert.equal(lists(unanswered, d), 'sent', 'done: out of Inbox');
  d.settle(unanswered); assert.deepEqual(archived, ['c'], 'once');
  const f = facts({ needs: [ask] });
  assert.equal(f.waits(chat({ lastUserAt: at(5000) })), null, 'answered');
  assert.equal(f.waits(chat({ archived: true })), null);
  assert.equal(f.waits(chat({ agent: 'box' })), null, 'a routed chat of the same id');
});

test('Mark done in the shell ends the background task\'s record with the chat\'s ask', async () => {
  const settled = [], row = { id: 'c' }, ctx = { WizCore: { backgroundLists: { settle: s => settled.push(s.id) } }, merge: a => a || { threads: {} }, readLocal: () => null, writeLocal() {}, seenKeyOf: s => s.id, seenRecord: () => ({}), handledRev: () => at(0), putSeen: async v => v };
  ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext('this.L = { ' + slice(live, '    markHandled(ids) {', '    handled(s) {') + ' seen: null, emit() {} };', ctx);
  assert.equal(await ctx.L.markHandled(row), true);
  assert.deepEqual(settled, ['c']);
});

test('the menu offers it on a finished chat in Sent only, and it posts the chat\'s own agent', async () => {
  const can = (o, s = chat()) => facts(o).canPlace('w', s);
  assert.equal(can({}), true);
  assert.equal(can({ sent: false }), false, 'Inbox');
  assert.equal(can({ inbox: ['c'] }), false, 'already in Inbox');
  assert.equal(can({ stays: ['c'] }), false, 'a Daily or Alerts chat');
  for (const more of [{ status: 'running' }, { archived: true }, { hidden: true }, { optimistic: true }]) assert.equal(can({}, chat(more)), false, JSON.stringify(more));
  const moves = [];
  for (const agent of AGENTS) await facts({ moves }).place('c', chat({ agent }));
  assert.deepEqual(moves.map(m => [...m]), AGENTS.map(a => ['c', true, a]));
});

test('Send to inbox shows Undo, which takes that agent\'s chat back out', async () => {
  const moves = [], ui = { undos: [], toasts: [] };
  await facts({ moves, ui }).place('c', chat({ agent: 'box' }));
  assert.equal(ui.undos[0].label, 'In your Inbox');
  ui.undos[0].undo(); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(moves.map(m => [...m]), [['c', true, 'box'], ['c', false, 'box']]);
  assert.deepEqual(ui.toasts, [], 'the Undo replaces the toast');
});
