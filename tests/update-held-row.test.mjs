import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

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
