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

// Only the bell's first read after a start may pass without a redraw (wizard-ux#3459). Skipping every read that brought
// nothing new left a finished answer out of Inbox: the list also moves with these reads.
test('the list skips only the first unchanged read of the bell, and redraws with every later one', () => {
  const run = (...reads) => {
    let items = [{ id: 'n1' }], tell = null, drawn = 0; const out = [];
    const window = { addEventListener() {}, WosSkinHost: { inboxList: true }, WosBell: { items: () => items, watch: fn => { tell = fn; return () => {}; } },
      WizCore: { chatsParts: Object.fromEntries(['events', 'notes', 'drafts', 'tracker'].map(n => [n, part(n)])) } };
    window.WizCore.chatsParts.notes = () => ({ fold: a => a, bindLate() {} });
    vm.runInNewContext(src, { window, localStorage: { getItem: () => null }, clearTimeout() {}, setTimeout: fn => fn() });
    const list = window.WizCore.chatsParts.readylist(new Proxy({ CH: { w1: {} }, W: { w1: { id: 'w1' } } }, { get: (t, k) => t[k] || (() => {}) }));
    list.bindLate({ holdList: () => false, renderChats: () => { drawn++; } });
    list.notes();
    for (const next of reads) { items = next; drawn = 0; tell(); out.push(drawn); }
    return out;
  };
  const same = [{ id: 'n1' }], more = [{ id: 'n1' }, { id: 'n2' }];
  assert.deepEqual(run(same, same, same), [0, 1, 1]);
  assert.deepEqual(run(more, more), [1, 1], 'a first read with something new draws at once');
});
