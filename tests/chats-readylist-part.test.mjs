// The Chats ready-list part runs and hands back the alert-card renderers it takes from the drafts part (wizard-ux issue
// 2214: its return still named the removed noteStackHtml, so building Chats threw and no Chats window drew). Runs the
// real web/core/chats-readylist.js in node:vm, every part it calls stubbed with functions that say where they came from.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../web/core/chats-readylist.js', import.meta.url), 'utf8');
// a part: any name asked of it is a function tagged with the part and the name
const part = name => () => new Proxy({}, { get: (_, k) => typeof k === 'string' ? Object.assign(() => {}, { from: `${name}.${k}` }) : undefined });
function readylist() {
  const window = { addEventListener() {}, WizCore: { chatsParts: Object.fromEntries(['events', 'notes', 'drafts', 'tracker'].map(n => [n, part(n)])) } };
  vm.runInNewContext(src, { window, localStorage: { getItem: () => null } });
  // the closure names chats.js passes in: plain stubs
  return window.WizCore.chatsParts.readylist(new Proxy({}, { get: (_, k) => typeof k === 'string' ? () => {} : undefined }));
}

test('the ready-list part builds without throwing and hands back the drafts part\'s alert-card renderers', () => {
  const out = readylist();
  for (const n of ['noteCardsHtml', 'noteCardsHead', 'noteTactsHtml', 'notifAct', 'notifCardGo', 'notifCardDone', 'notifDoneAll', 'notifHandleAll', 'notifRoute'])
    assert.equal(out[n]?.from, `drafts.${n}`, n);
  assert.ok(!('noteStackHtml' in out), 'the removed pass-through is gone');
  assert.equal(typeof out.bindLate, 'function');
});
