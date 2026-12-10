// Chat actions that fit the moment (wizard-ux issue 2719, switch wizard/context-chat-actions, off by default). Runs the
// real WizCore.contextActions and WizCore.attentionVotes (core/chats-threadacts.js) with the real list model, the real
// canMarkDone / Needs you line (core/chats-done.js) and the real archive hold (web/live.js): while work is underway (a
// run, a background helper, a follow-up watcher) Mark done is not offered anywhere and Archive reads "Archive for now";
// Archive for now's hold lets the result bring the chat back; no Didn't need me on an answer to his own question; and
// with the switch off every one of them is as before. Browser proof: tests/qa-context-chat-actions.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { modelContext } from './fixtures/chats-list-model.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ID = 'wizard/context-chat-actions';
const cut = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };

function shell(on = true) {
  const document = { documentElement: { dataset: { tweaks: on ? `wizard/update-bug-reports ${ID}` : 'wizard/update-bug-reports' } }, querySelectorAll: () => [] };
  const fetch = async () => ({ ok: true, status: 200, json: async () => ({ votes: [] }) });
  const ctx = vm.createContext({ document, fetch, setTimeout, clearTimeout, URL, JSON, Map, Set, Date, Promise, console });
  ctx.window = ctx; ctx.globalThis = ctx;
  modelContext(ctx);
  ctx.WizLive = { agentOf: () => '', emit() {} };
  vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
  ctx.WizCore.inboxPlace = () => ({ sent: new Map(), smart: false, pinned: () => false });
  ctx.WizCore.inboxIds = () => new Set();
  return ctx;
}
// Every agent kind: main, and routed host-profile, container and restricted rows.
const KINDS = [{}, { agent: 'host-ops', agentKind: 'host-profile' }, { agent: 'box', agentKind: 'container' }, { agent: 'locked', agentKind: 'restricted' }];
const ASK = { state: 'needs_you', ask: 'Pick a colour for the desk lamp' };
const ROWS = {
  settled: { status: 'completed', attention: ASK },
  run: { status: 'running', runId: 'r1', lastRunStatus: 'running', attention: ASK },
  helper: { status: 'completed', background: 'helper', helperStatus: { phase: 'running', pending: 1 }, attention: ASK },
  watcher: { status: 'completed', followUp: { active: true, count: 1, names: ['Parcel'] }, attention: ASK },
  approval: { status: 'waiting_for_approval', followUp: { active: true, count: 1, names: ['Parcel'] } },
};

test('work underway = its run, a background helper or a follow-up watcher, every agent kind; switch off: never', () => {
  const on = shell(true).WizCore.contextActions, off = shell(false).WizCore.contextActions;
  for (const k of KINDS) {
    for (const [name, row] of Object.entries(ROWS)) {
      const s = { id: 's1', ...k, ...row };
      assert.equal(on.underway(s), ['run', 'helper', 'watcher'].includes(name), `${name} ${k.agentKind || 'main'}`);
      assert.equal(off.underway(s), false, `off: ${name}`);
    }
    assert.equal(on.underway({ id: 's1', ...k, ...ROWS.helper, archived: true }), false, 'an archived chat offers Restore, not Archive');
  }
});

test('a direct question: a "?" or words that open like one; a request is not one', () => {
  const { asked, answered } = shell(true).WizCore.contextActions;
  for (const t of ['What time does the pharmacy close today?', 'when is the next train', 'Is it raining in Lisbon', 'how much was the bill', 'Remind me: did I pay it?', '“Who called?”'])
    assert.equal(asked(t), true, t);
  for (const t of ['Book the table for 8 at Rosa', 'Can you tidy the inbox', 'Send this: https://example.test/a?b=1', 'Thanks', ''])
    assert.equal(asked(t), false, t);
  const turn = (u, extra = {}) => ({ u, a: { id: 'm1', text: 'It closes at 9.', at: 2, final: true }, notes: [], media: [], steers: [], ...extra });
  assert.equal(answered([turn({ text: 'What time does it close?', at: 1 })]), true);
  assert.equal(answered([turn({ text: 'Book it', at: 1 })]), false);
  assert.equal(answered([turn(null, { note: { text: 'Daily check' } })]), false, 'a turn an agent note started is not his question');
  assert.equal(answered([turn({ text: 'What time?', at: 1 }), turn({ text: 'Book it', at: 3 })]), false, 'only the last turn counts');
});

const vote = (ctx, s, text) => ctx.WizCore.attentionVotes.html({ s, turns: [{ u: { text, at: 1 }, a: { id: 'm1', text: 'Answer.', at: 2, final: true }, notes: [], media: [], steers: [] }] });
const label = html => /<span class="ch-avote-t">([^<]*)<\/span>/.exec(html)?.[1] || '';

test('no Didn\'t need me on the answer to his own question, still on a request; switch off: as before', () => {
  for (const k of KINDS) {
    const on = shell(true), off = shell(false), s = { id: 's1', status: 'completed', ...k };
    assert.equal(vote(on, s, 'What time does the pharmacy close today?'), '', k.agentKind || 'main');
    assert.equal(label(vote(on, s, 'Book the table for 8')), 'Didn’t need me', 'a plain request keeps it');
    assert.equal(label(vote(off, s, 'What time does the pharmacy close today?')), 'Didn’t need me', 'off: unchanged');
    // In Sent (Smart inbox) the chip asks Should've notified me: that stays on an answer too.
    on.document.documentElement.dataset.tweaks += ' wizard/smart-inbox';
    on.WizCore.inboxPlace = () => ({ sent: new Map(), smart: true, pinned: () => false });
    assert.equal(label(vote(on, s, 'What time does the pharmacy close today?')), 'Should’ve notified me');
  }
});

test('no vote while the work is underway (it belongs on the result); switch off: as before', () => {
  const on = shell(true), off = shell(false);
  for (const name of ['helper', 'watcher']) {
    const s = { id: 's1', ...ROWS[name] };
    assert.equal(vote(on, s, 'Find me lamps'), '', name);
    assert.equal(label(vote(off, s, 'Find me lamps')), 'Didn’t need me', `off: ${name}`);
  }
});

// The real Mark done rule and Needs you line (core/chats-done.js), with the real switch reader on globalThis.
function done(on) {
  const sh = shell(on);
  const ctx = vm.createContext({ globalThis: sh, window: sh, document: sh.document, attOf: s => s.attention, esc: v => String(v), LIVE: { markHandled: () => true, handled: () => false, isNew: () => true },
    isWorking: s => ['running', 'queued', 'submitting', 'stopping'].includes(s.status) });
  vm.runInContext(cut(read('web/core/chats-done.js'), "  const MARK_DONE_SVG", "  // inThread:") + cut(read('web/core/chats-done.js'), '  const needsAsk = s =>', '  // Which reply carries the line') + '\nthis.T = { canMarkDone, needsLineHtml };', ctx);
  return ctx.T;
}

test('Mark done is not offered while work is underway (menus, row, Needs you line); settled chats keep it', () => {
  const on = done(true), off = done(false);
  for (const k of KINDS) {
    for (const name of ['helper', 'watcher']) {
      const s = { id: 's1', ...k, ...ROWS[name] };
      assert.equal(on.canMarkDone(s), false, `${name}: no Mark done in menus or the row`);
      assert.doesNotMatch(on.needsLineHtml(s), /data-chmarkdone/, `${name}: no Mark done on the Needs you line`);
      assert.match(on.needsLineHtml(s), /Needs you/, 'the ask itself still shows');
      assert.equal(off.canMarkDone(s), true, `off: ${name} offers Mark done as before`);
      assert.match(off.needsLineHtml(s), /data-chmarkdone/);
    }
    const settled = { id: 's1', ...k, ...ROWS.settled };
    assert.equal(on.canMarkDone(settled), true, 'a settled ask keeps Mark done');
    assert.match(on.needsLineHtml(settled), /data-chmarkdone/);
  }
});

test('Archive reads "Archive for now" while work is underway', () => {
  const chats = read('web/core/chats.js');
  const sh = shell(true), off = shell(false);
  const label = ctx => { const c = vm.createContext({ globalThis: ctx, ACT: { done: { label: 'Archive' }, stop_watch: { label: 'Stop watching' } }, followUpActive: s => s?.followUp?.active === true });
    vm.runInContext(cut(chats, '  const actionLabel = ', '  const owner = id =>') + '\nthis.f = actionLabel;', c); return c.f; };
  assert.equal(label(sh)({ id: 's1', ...ROWS.helper }, 'done'), 'Archive for now');
  assert.equal(label(sh)({ id: 's1', ...ROWS.run }, 'done'), 'Archive for now');
  assert.equal(label(sh)({ id: 's1', ...ROWS.settled }, 'done'), 'Archive');
  assert.equal(label(off)({ id: 's1', ...ROWS.helper }, 'done'), 'Archive', 'off: as before');
  assert.equal(label(off)({ id: 's1', ...ROWS.watcher }, 'done'), 'Archive for now', 'off: a watcher already read Archive for now');
});

test('Archive for now: the result of the work that was going brings the chat back; plain Archive keeps holding it', () => {
  const live = read('web/live.js');
  const run = forNow => {
    const store = {}, writes = [], clock = { now: Date.parse('2026-12-10T10:00:00Z') };
    const ctx = vm.createContext({ Date: class extends Date { static now() { return clock.now; } },
      localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
      PEND: new Map(), WORKING: new Set(['submitting', 'queued', 'running', 'stopping']), inWorking: () => false,
      needsApproval: () => false, titleScope: s => `${s.agent || 'hermes'}:${s.id}`, DAY: 864e5, J: {}, aq: () => '',
      req: (url, init) => { writes.push(JSON.parse(init.body)); return Promise.resolve({ ok: true }); }, setTimeout: fn => fn(), isFinite, JSON, Math, Object, Map });
    vm.runInContext(cut(live, '  const HOLD_KEY =', '  const STOPPING = new Map();') + '\nthis.H = { holdStart, holdApply, BACK };', ctx);
    ctx.H.holdStart({ id: 's1', status: 'running', runId: 'run-w1' }, forNow);
    clock.now += 120e3;
    // The run ends; the Agent Service re-opens the thread with its result.
    const s = { id: 's1', status: 'completed', runId: 'run-w1', archived: false, lastUserAt: new Date(clock.now - 300e3).toISOString(), lastAssistantAt: new Date(clock.now - 1000).toISOString() };
    ctx.H.holdApply(s);
    return { archived: s.archived, back: !!ctx.H.BACK['hermes:s1'], writes };
  };
  assert.deepEqual(run(true), { archived: false, back: true, writes: [] }, 'Archive for now: back with the result, tagged');
  assert.deepEqual(run(false), { archived: true, back: false, writes: [{ archived: true }] }, 'plain Archive (switch off): held');
});

test('any archive of work still underway is "for now" with the switch on (every surface, every device), as before with it off', async () => {
  const live = read('web/live.js');
  const run = async (on, opt) => {
    const store = {}, sh = shell(on), s = { id: 's1', archived: false, status: 'running', runId: 'run-w1', lastRunStatus: 'running' };
    const ctx = vm.createContext({ Date, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
      PEND: new Map(), WORKING: new Set(['submitting', 'queued', 'running', 'stopping']), inWorking: () => false, needsApproval: () => false,
      titleScope: x => `${x.agent || 'hermes'}:${x.id}`, DAY: 864e5, J: {}, aq: () => '', isFinite, JSON, Math, Object, Map, Promise, Error, encodeURIComponent,
      OVER: new Map(), hasNew: () => false, S: s, readRestored: () => ({}), writeRestored() {}, req: async () => ({ ok: true }), setTimeout: () => 1, clearTimeout() {} });
    ctx.globalThis = { WizCore: sh.WizCore };
    vm.runInContext(cut(live, '  const HOLD_KEY =', '  const STOPPING = new Map();') + '\nthis.H = { HOLD };', ctx);
    const L = vm.runInContext(`({ session: () => S, emit() {}, refresh() {}, seenOf() {}, agentOf: () => '',\n${cut(live, '    busy(id) {', '    // Stop exactly the watcher')} })`, ctx);
    assert.equal(await L.archive('s1', opt), true);
    return ctx.H.HOLD['hermes:s1'].run;
  };
  assert.equal(await run(true), '', 'switch on, a swipe or key with no option: for now');
  assert.equal(await run(true, { source: 'row', forNow: true }), '');
  assert.equal(await run(false), 'run-w1', 'switch off: the run is remembered, as before');
});
