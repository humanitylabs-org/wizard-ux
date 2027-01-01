import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { runWithChatsModel } from './fixtures/chats-list-model.mjs';

// wizard-ux issue 3393: the list rule for a chat whose send a WizardOS update holds (live.js pendUpdate). It waits; a
// chat with a real run, queue or helper of its own keeps reading as Working.
const ctx = {}; ctx.globalThis = ctx;
vm.runInNewContext(readFileSync(new URL('../web/core/chats-list-model.js', import.meta.url), 'utf8'), ctx);
const M = ctx.WizChatsListModel, hold = 'Waiting while WizardOS updates · sends when it’s done';
const held = orig => ({ id: 's', status: 'submitting', runId: '', pendUpdate: hold, orig });

test('a held reply and a held new chat only wait', () => {
  for (const s of [held({ status: 'completed' }), held({ status: '' }), { ...held({ status: 'submitting' }), synthetic: true }]) {
    assert.equal(M.updateHeld(s), true); assert.equal(M.followUpWaiting(s), true);
  }
});
test('a chat with work of its own, an archived one and one with no hold do not', () => {
  for (const s of [{ ...held({ status: 'running', runId: 'r' }), status: 'running' }, { ...held({ status: 'completed' }), helperStatus: { phase: 'running', pending: 1 } },
    { ...held({ status: 'completed' }), archived: true }, { id: 's', status: 'submitting', orig: { status: 'completed' } }]) {
    assert.equal(M.updateHeld(s), false); assert.equal(M.followUpWaiting(s), false);
  }
});

// Main and routed threads (host-profile, container, restricted): the list overlay (live.js syncPending) is the same.
const live = readFileSync(new URL('../web/live.js', import.meta.url), 'utf8');
for (const [agent, kind] of [['', 'main'], ['host-ops', 'host-profile'], ['box', 'container'], ['locked', 'restricted']]) {
  test(`${kind}: a held reply and a held new chat carry the update line while it lasts, a running chat keeps running`, () => {
    const now = 1_800_000_000_000, item = (sid, k) => ({ id: 'ob-' + sid, kind: k, sessionId: sid, state: 'queued', createdAt: now - 500, text: 'Book it', ...(agent ? { agent } : {}) });
    const rows = [{ id: 'reply', title: 'Flights', status: 'completed', runId: 'old' }, { id: 'busy', title: 'Busy', status: 'running', runId: 'r1' }].map(s => ({ ...s, ...(agent ? { agent } : {}) }));
    const L = { sessions: agent ? [] : rows, agentSessions: agent ? { [agent]: rows } : {} };
    let updating = true;
    const OB = { _items: new Map([item('reply', 'reply'), item('busy', 'reply'), item('fresh', 'new')].map(it => [it.id, it])), updateHold: it => updating && it.state === 'queued' ? hold : '' };
    const c = { L, OB, WORKING: new Set(['submitting', 'queued', 'running', 'stopping']), otherAgent: a => !!a && a !== 'hermes', AGENT_OF: new Map(),
      Date: class extends Date { static now() { return now; } } };
    runWithChatsModel(live.slice(live.indexOf('  const PEND = new Map()'), live.indexOf('  const commandId =')) + '\nthis.api = { syncPending };', c);
    const row = id => (agent ? L.agentSessions[agent] : L.sessions).find(s => s.id === id);
    assert.equal(c.api.syncPending(OB), true);
    for (const id of ['reply', 'fresh']) { assert.equal(row(id).pendUpdate, hold, id); assert.equal(M.updateHeld(row(id)), true, id); }
    assert.equal(row('busy').status, 'running'); assert.equal(M.updateHeld(row('busy')), false);
    updating = false;
    assert.equal(c.api.syncPending(OB), true, 'the end of the update is a change the lists repaint for');
    for (const id of ['reply', 'fresh', 'busy']) assert.equal(row(id).pendUpdate, undefined, id);
    assert.equal(row('reply').status, 'submitting', 'on its way now');
  });
}
