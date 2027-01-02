// A chat leaves Working for a wait only on its run's own word (wizard-ux issue 3462; web/live-streams.js waitApply): the
// list the box answers can be seconds old, and an approval can clear by itself. The real function, main and routed rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../web/live-streams.js', import.meta.url), 'utf8');
const settle = () => new Promise(r => setImmediate(r));

function harness(agent = '') {
  const timers = [], box = { status: 'running', fail: false, asked: [] };
  const L = { sessions: [], agentSessions: {}, emits: 0, emit() { this.emits++; },
    list() { return agent ? (this.agentSessions[agent] || []) : this.sessions; },
    session(id) { return this.list().find(s => s.id === id) || null; },
    async run(id) { box.asked.push(id); if (box.fail) throw new Error('no answer'); return { status: box.status }; } };
  const document = { readyState: 'complete', hidden: false, addEventListener() {} };
  const ctx = vm.createContext({ console, document, setTimeout: (fn, ms) => { timers.push({ fn, ms }); } });
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInContext(SRC, ctx);
  const { waitApply } = ctx.WizCore.liveParts.streams({ AG: () => null, iso: x => x, L, otherAgent: a => !!a, PEND: new Map(), PEND_MAX: 1, RELEASED: new Set(), req: async () => ({}), syncPending() {}, unPend() {} });
  timers.length = 0; // (the part's own start)
  // A list read: new rows, each through applyLocal's step, then they are the list.
  const read = status => { const s = { id: 'c1', runId: 'r1', agent, status }; waitApply(s); if (agent) L.agentSessions[agent] = [s]; else L.sessions = [s]; return s; };
  const tick = async () => { const t = timers.shift(); assert.ok(t, 'a check is due'); t.fn(); await settle(); return t.ms; };
  return { L, box, timers, document, read, tick };
}

for (const agent of ['', 'host-profile', 'container', 'restricted']) test(`a wait the run is past never moves the chat (${agent || 'main'})`, async () => {
  const h = harness(agent);
  h.read('running');
  assert.equal(h.timers.length, 0, 'a working chat is not asked about');
  const s = h.read('waiting_for_approval');
  assert.equal(s.status, 'running', 'stays Working until the run has answered');
  await h.tick();
  assert.deepEqual(h.box.asked, ['r1']);
  assert.equal(s.status, 'running');
  assert.equal(h.read('waiting_for_approval').status, 'running', 'the next old list changes nothing');
  // The list catches up: nobody asks any more.
  assert.equal(h.read('running').status, 'running');
  await h.tick();
  assert.equal(h.box.asked.length, 1); assert.equal(h.timers.length, 0);
});

test('a wait that is real goes to Inbox on the first answer, and back to Working when the run goes on', async () => {
  const h = harness(); h.box.status = 'waiting_for_approval';
  h.read('running'); const s = h.read('waiting_for_approval');
  await h.tick();
  assert.equal(s.status, 'waiting_for_approval'); assert.equal(h.L.emits, 1);
  h.box.status = 'running';
  assert.equal(await h.tick(), 1500);
  assert.equal(s.status, 'running', 'without a new list read'); assert.equal(h.L.emits, 2);
});

test('no answer, or a chat first seen waiting: the list is believed', async () => {
  const h = harness(); h.box.fail = true;
  h.read('running'); const s = h.read('unknown');
  await h.tick(); assert.equal(s.status, 'unknown');
  const cold = harness(); cold.box.status = 'waiting_for_approval';
  assert.equal(cold.read('waiting_for_approval').status, 'waiting_for_approval');
  await cold.tick(); assert.equal(cold.L.emits, 0);
  cold.document.hidden = true; const n = cold.box.asked.length;
  await cold.tick(); assert.equal(cold.box.asked.length, n, 'nothing is asked while hidden');
  cold.L.sessions = []; await cold.tick(); assert.equal(cold.timers.length, 0, 'a chat that left the list is not asked about');
});
