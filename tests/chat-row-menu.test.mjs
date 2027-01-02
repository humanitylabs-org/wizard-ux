// Holding a row in the AI Chats list opens that row's own menu and nothing more (wizard-os issue 1875: the hold preview
// belongs to Messages, not to AI Chats). The real rowMenu from core/chats-rowacts.js runs in node:vm with small stubs;
// the browser run is tests/qa-chat-row-menu.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../web/core/chats-rowacts.js', import.meta.url), 'utf8');

function scene() {
  const calls = [], drawn = [], sheet = { classList: { add: c => drawn.push(c) }, insertAdjacentHTML: (at, h) => drawn.push(h), querySelector: () => null };
  const chatVars = { rowSheet: null }, session = { id: 't1', title: 'Weather', preview: 'Sunny, 18 °C' };
  const log = k => (...a) => { calls.push([k, ...a.filter(x => typeof x === 'string')]); };
  const ctx = { window: { WizCore: { chatsParts: {} }, WosBell: { item: id => ({ id, title: 'Anna', message: 'Dinner?' }) } }, Date, Map, Array, String, Promise };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  // Any read of the held chat's messages is a preview at work: it is recorded, whatever its name.
  const LIVE = new Proxy({ session: () => session }, { get: (t, k) => t[k] || log('LIVE.' + String(k)) });
  const { rowMenu } = ctx.window.WizCore.chatsParts.rowacts({
    ACT: {}, ch: () => ({}), CH: {}, W: {}, chatVars, esc: String, H: { root: () => sheet }, LIVE, track: { querySelector: () => sheet }, toTurns: r => r, turnHtml: () => 'message',
    openRowSheet: (wid, sid, nid) => { log('row')(wid, sid, nid); chatVars.rowSheet = nid ? { wid, sid, nid } : { wid, sid, row: session }; },
    openRecSheet: (wid, rec) => { log('task')(wid, rec); chatVars.rowSheet = { wid, rec }; },
    openChannelSheet: log('channel'), sentSheet: log('sent'), sentSends: log('sends'),
  });
  return { hold: data => { rowMenu('w1', { dataset: data, querySelector: () => null, getAttribute: () => '' }); return calls.splice(0); }, drawn };
}

test('a held thread, alert, waiting task, Sent row or channel opens its own menu, with no preview of the chat', () => {
  const s = scene();
  assert.deepEqual(s.hold({ chopen: 't1' }), [['row', 'w1', 't1']]);
  assert.deepEqual(s.hold({ chnotif: 'n1' }), [['row', 'w1', 'n1']]);
  assert.deepEqual(s.hold({ chibrecrow: 'inbox_1', chrunopen: 'task-thread' }), [['task', 'w1', 'inbox_1']]);
  assert.deepEqual(s.hold({ chopen: 't1', chsentthread: 'g1' }), [['row', 'w1', 't1'], ['sends', 'w1', 'g1']]);
  assert.deepEqual(s.hold({ chsent: 's1' }), [['sent', 'w1', 's1']]);
  assert.deepEqual(s.hold({ chchan: 'c1' }), [['channel', 'w1', 'c1']]);
  assert.deepEqual(s.drawn, [], 'nothing is added to the menu');
});
