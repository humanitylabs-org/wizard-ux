// Two windows on the one live new chat (wizard-ux issue 3412): when one window changes that draft, every other window
// showing it reads it again, so its words and files are never another draft's beside this draft's card. The browser
// run of the issue's steps is tests/qa-draft-two-windows.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withParts } from './fixtures/chats-parts.mjs';
const kitSrc = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
const source = withParts(readFileSync(new URL('../web/core/chats.js', import.meta.url), 'utf8'));
const cut = (a, b) => { const s = source.indexOf(a), e = source.indexOf(b, s); assert.ok(s > 0 && e > s, a); return source.slice(s, e); };
const settle = () => new Promise(r => setTimeout(r, 5));
function shell(windows) {
  const store = new Map(), painted = [], cards = [], bus = new EventTarget();
  const ctx = { location: { origin: 'https://w.example', hostname: 'w.example', href: 'https://w.example/' }, CustomEvent, queueMicrotask,
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    navigator: {}, document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) },
    addEventListener: bus.addEventListener.bind(bus), dispatchEvent: bus.dispatchEvent.bind(bus), setTimeout, clearTimeout, console, URL, Intl, Date };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(kitSrc, ctx); vm.runInContext(readFileSync(new URL('../web/core/chats-attach.js', import.meta.url), 'utf8'), ctx);
  const KIT = ctx.WosChat, UPS = ctx.WizCore.draftUploads, W = {}, CH = {}, els = {};
  for (const [id, w] of Object.entries(windows)) { W[id] = { id, thread: '__new__', ...w }; CH[id] = {}; els[id] = { dataset: {} }; }
  const winAgent = w => w.agent || null, draftKey = w => w.thread === '__new__' ? (winAgent(w) ? 'agentnew:' + winAgent(w) : 'new') : 'direct:' + w.thread;
  Object.assign(ctx, { KIT, W, CH, INC: null, SAVED_NEW: /^new(:[a-z0-9]{4,40})?$/, elOf: id => els[id],
    renderChats: w => { painted.push(w.id); if (CH[w.id].draftFor !== draftKey(w)) load(w.id); els[w.id].dataset.draftFor = CH[w.id].draftFor; }, loadDraft: w => load(w.id), refreshReply: id => cards.push(id) });
  const load = id => { const k = draftKey(W[id]), d = KIT.drafts.get(k); Object.assign(CH[id], { draftFor: k, draft: d.text, files: [...d.files, ...UPS.of(k)] }); els[id].dataset.draftFor = k; };
  vm.runInContext(cut('  function untouchedNotif', '  // Remove legacy saved slots') + cut('  let liveBy = ', '  // Chats lists show new chats still') + ';this.rotateNew=rotateNew', ctx);
  const save = (id, text, files = CH[id].files) => { CH[id].draft = text; CH[id].files = files; KIT.drafts.set(draftKey(W[id]), text, files); };
  const see = id => [CH[id].draft, KIT.drafts.get(draftKey(W[id])).reply?.title || ''];
  return { ctx, KIT, UPS, W, CH, painted, cards, load, save, see };
}
const card = id => ({ key: 'tasks:' + id, title: 'Card ' + id, message: 'about ' + id });
const put = (f, slot, id) => { f.KIT.drafts.set(slot, 'Words ' + id, []); f.KIT.drafts.setReply(slot, card(id)); };

test('another unsent chat takes the live place: every window on it shows that one, words and card', async () => {
  const f = shell({ chats: {}, app: {} });
  put(f, 'new', 'A'); f.load('chats'); f.load('app'); put(f, 'new:bbbb', 'B'); f.CH.chats.newModel = { agent: 'private' }; const own = f.CH.app.newModel = { model: 'm' }; await settle();
  f.painted.length = 0;
  f.ctx.rotateNew('new:bbbb', 'app'); f.load('app'); await settle();
  assert.deepEqual(f.see('chats'), ['Words B', 'Card B']); assert.deepEqual(f.see('app'), ['Words B', 'Card B']);
  assert.deepEqual(f.painted, ['chats'], 'only the window left behind is drawn again');
  assert.equal(f.CH.chats.newModel, null, 'a model picked for A never sends B'); assert.equal(f.CH.app.newModel, own, 'a model picked in the window that opened B stays');
  const all = f.KIT.drafts.all(), a = Object.keys(all).find(k => k.startsWith('new:'));
  assert.deepEqual([all[a].text, all[a].reply.title], ['Words A', 'Card A'], 'A stays unsent with its own words');
});
test('typing and sending in one window reach the other; the one typed in is never drawn again', async () => {
  const f = shell({ chats: {}, app: {} });
  put(f, 'new', 'B'); f.load('chats'); f.load('app'); await settle(); f.painted.length = 0;
  f.CH.chats.newModel = { model: 'm' };
  f.save('app', 'Words B, more', [{ id: 'photo-1', name: 'p.png', mime: 'image/png' }, { key: 'k', uploading: true }]); await settle();
  assert.deepEqual(f.see('chats'), ['Words B, more', 'Card B']); assert.equal(f.CH.chats.files.map(x => x.id).join(), 'photo-1');
  assert.deepEqual(f.painted, ['chats']); assert.equal(f.CH.app.files.length, 2, 'an upload in progress stays in its window');
  assert.deepEqual(f.CH.chats.newModel, { model: 'm' }, 'an edit keeps the picked model');
  f.KIT.drafts.clear('new'); f.CH.app.draft = ''; f.CH.app.files = []; await settle(); // sent
  assert.deepEqual(f.see('chats'), ['', '']);
});
test('a file still uploading in one window stays there when the words are edited in the other', async () => {
  const f = shell({ chats: {}, app: {} });
  put(f, 'new', 'B'); f.load('chats'); f.load('app'); await settle();
  const up = { key: 'k', uploading: true }; f.CH.chats.files.push(up); f.UPS.add('new', [up]);
  f.save('app', 'Words B, more'); await settle();
  assert.equal(f.CH.chats.draft, 'Words B, more'); assert.equal(f.CH.chats.files[0], up, 'the same object the upload finishes on');
  Object.assign(up, { id: 'photo-1', uploading: false }); f.save('chats', f.CH.chats.draft); await settle();
  assert.equal(f.CH.app.files.map(x => x.id).join(), 'photo-1', 'once uploaded it shows in both');
  put(f, 'new:cccc', 'C'); const up2 = { key: 'k2', uploading: true }; f.CH.chats.files.push(up2); f.UPS.add('new', [up2]); f.ctx.rotateNew('new:cccc', 'app'); await settle();
  assert.equal(f.CH.chats.files.length, 0, 'never moved to another draft');
});
test('the same words with another card, and a card removed in one window, show in the other', async () => {
  const f = shell({ chats: {}, app: {} });
  f.KIT.drafts.setReply('new', card('A')); f.load('chats'); f.load('app'); f.KIT.drafts.setReply('new:bbbb', card('B')); await settle(); f.painted.length = 0;
  f.ctx.rotateNew('new:bbbb', 'app'); f.load('app'); await settle(); assert.deepEqual(f.painted, ['chats']);
  f.cards.length = 0; f.KIT.drafts.setReply('new', null); await settle(); assert.deepEqual(f.cards, ['chats', 'app']);
});
test('a space typed in an empty new chat is not wiped, and very long words are not cut', async () => {
  const f = shell({ chats: {} }); f.load('chats');
  f.KIT.drafts.setReply('new', card('A')); await settle(); f.painted.length = 0;
  for (const words of ['  ', 'x'.repeat(70000)]) { f.save('chats', words); await settle(); assert.equal(f.CH.chats.draft, words); }
  assert.deepEqual(f.painted, []);
});
// Agent chat parity: each agent's new chat has its own draft, so a change to the main one never touches it.
for (const agent of ['host', 'container', 'restricted']) test(`a new chat with the ${agent} agent and an open thread keep their own words`, async () => {
  const f = shell({ chats: {}, routed: { agent }, thread: { thread: 's1' } });
  for (const id of ['chats', 'routed', 'thread']) { f.load(id); f.save(id, 'mine ' + id); }
  await settle(); f.painted.length = 0; put(f, 'new:bbbb', 'B'); f.ctx.rotateNew('new:bbbb', 'app'); await settle();
  assert.deepEqual(f.painted, ['chats']); assert.equal(f.CH.routed.draft, 'mine routed'); assert.equal(f.CH.thread.draft, 'mine thread');
});
