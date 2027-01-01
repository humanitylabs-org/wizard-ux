// A file still uploading belongs to the unsent message it was added to (wizard-ux issue 3441): whatever a window shows
// when the upload ends, it is saved there, and a failure is said. The real addFiles, draft store and new-chat rotation;
// the browser run of the issue's steps is tests/qa-draft-upload-switch.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { withParts } from './fixtures/chats-parts.mjs';
const read = f => readFileSync(new URL('../web/core/' + f, import.meta.url), 'utf8');
const source = withParts(read('chats.js'));
const cut = (a, b) => { const s = source.indexOf(a), e = source.indexOf(b, s); assert.ok(s > 0 && e > s, a); return source.slice(s, e); };
const pend = cut('  const pendRef = f =>', '\n');
function shell(windows) {
  const store = new Map(), toasts = [], uploads = [];
  const ctx = { location: { origin: 'https://w.example', hostname: 'w.example', href: 'https://w.example/' }, CustomEvent: class { constructor(type) { this.type = type; } },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) }, navigator: {}, document: { addEventListener() {} },
    addEventListener() {}, dispatchEvent() {}, setTimeout, clearTimeout, console, Intl, Date, performance, AbortController, URL: { createObjectURL: () => 'blob:x' },
    INC: null, PEND: null, PREVIEW: {}, chanDraftKey: () => '', fileUrl: id => '/f/' + id, refreshCompose() {}, paintUpload() {}, toast: (_, t) => toasts.push(t),
    uploadFile: (file, { signal }) => new Promise((ok, no) => { uploads.push({ ok: id => ok({ id, name: file.name, mime: file.type, bytes: 1 }), no }); signal.addEventListener('abort', () => no(new Error('aborted'))); }) };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('chat-kit.js'), ctx); vm.runInContext(read('chats-attach.js'), ctx);
  const W = {}, CH = {};
  for (const [id, w] of Object.entries(windows)) { W[id] = { id, thread: '__new__', ...w }; CH[id] = {}; }
  Object.assign(ctx, { KIT: ctx.WosChat, W, CH, ch: id => CH[id], winAgent: w => w.agent || '' });
  vm.runInContext(cut('  const draftKey = w =>', '\n  /* Typing into a composer') + cut('  const holding = row', '  const fileKind') + cut('  async function addFiles(', '  const UPLOAD_ABORT') + '\nconst UPLOAD_ABORT = new Map();\n'
    + cut('  function untouchedNotif', '  // Remove legacy saved slots') + ';Object.assign(this, { loadDraft, saveDraft, addFiles, rotateNew, dropUploads, draftKey, leaveTrays });', ctx);
  const saved = key => { const d = ctx.KIT.drafts.get(key); return [d.text, d.files.map(f => f.id).join()]; };
  const type = (id, text) => { CH[id].draft = text; ctx.saveDraft(id); }, tray = id => CH[id].files.map(f => f.id || 'up').join();
  for (const id of Object.keys(W)) ctx.loadDraft(W[id]);
  const fresh = id => { ctx.saveDraft(id); assert.ok(ctx.rotateNew('', id)); ctx.loadDraft(W[id]); };
  const slot = text => Object.keys(ctx.KIT.drafts.all()).find(k => ctx.KIT.drafts.get(k).text === text);
  return { ctx, W, CH, uploads, toasts, saved, type, tray, fresh, slot, add: id => ctx.addFiles(id, [{ name: 'p.png', type: 'image/png', size: 1 }]), load: id => ctx.loadDraft(W[id]) };
}
test('another unsent chat opened meanwhile: the photo ends on the first one, never on the second', async () => {
  const f = shell({ a: {} }); f.type('a', 'Words A'); const run = f.add('a'); f.fresh('a'); f.type('a', 'Words B');
  assert.equal(f.tray('a'), ''); assert.equal(f.ctx.WizCore.draftUploads.busy(), true, 'an app update waits for it');
  f.uploads[0].ok('photo'); await run;
  assert.deepEqual(f.saved('new'), ['Words B', '']); assert.deepEqual(f.saved(f.slot('Words A')), ['Words A', 'photo']); assert.equal(f.tray('a'), '');
  assert.equal(f.ctx.WizCore.draftUploads.busy(), false);
});
test('opened again while it uploads: the photo is there, and finishes there', async () => {
  const f = shell({ a: {} }); f.type('a', 'Words A'); const run = f.add('a'); f.fresh('a'); f.type('a', 'Words B');
  assert.ok(f.ctx.rotateNew(f.slot('Words A'), 'a')); f.load('a'); assert.equal(f.tray('a'), 'up');
  f.uploads[0].ok('photo'); await run; assert.deepEqual(f.saved('new'), ['Words A', 'photo']); assert.deepEqual(f.saved(f.slot('Words B')), ['Words B', '']);
});
test('a chat with only a photo still uploading is kept once it is there', async () => {
  const f = shell({ a: {} }); const run = f.add('a'); f.fresh('a'); f.uploads[0].ok('photo'); await run;
  const all = f.ctx.KIT.drafts.all(), key = Object.keys(all)[0]; assert.match(key, /^new:/); assert.deepEqual(f.saved(key), ['', 'photo']);
});
for (const [kind, agent] of [['main', ''], ['host-profile', 'host'], ['container', 'box'], ['restricted', 'locked']])
  test(`a reply in a thread keeps its photo when another thread opens (${kind} agent)`, async () => {
    const f = shell({ a: { thread: 't1', agent } }); f.type('a', 'Reply'); const run = f.add('a'); f.W.a.thread = 't2'; f.load('a'); f.type('a', 'Other');
    f.uploads[0].ok('photo'); await run; assert.deepEqual(f.saved('direct:t1'), ['Reply', 'photo']); assert.deepEqual(f.saved('direct:t2'), ['Other', '']);
  });
test('two windows on one chat both show it; taken off or failed, it leaves both', async () => {
  const f = shell({ a: {}, b: {} }); let run = f.add('a'); assert.deepEqual([f.tray('a'), f.tray('b')], ['up', 'up']);
  f.uploads[0].no(new Error('down')); await run; assert.deepEqual([f.tray('a'), f.tray('b')], ['', '']); assert.deepEqual(f.toasts, ['Upload failed · not attached']);
  run = f.add('b'); f.uploads[1].ok('photo'); await run; assert.deepEqual([f.tray('a'), f.tray('b')], ['photo', 'photo']); assert.deepEqual(f.saved('new'), ['', 'photo']);
});
test('an unsent chat thrown away never comes back with its photo; a sent one never leaves it behind', async () => {
  const f = shell({ a: {} }); f.type('a', 'Words A'); let run = f.add('a'); f.fresh('a'); const key = f.slot('Words A');
  f.ctx.dropUploads(key); f.ctx.KIT.drafts.clear(key); await run; assert.deepEqual(Object.keys(f.ctx.KIT.drafts.all()), []); assert.equal(f.toasts.length, 0);
  run = f.add('a'); const row = f.CH.a.files[0]; row.handedOff = true; f.ctx.leaveTrays(row); f.uploads[1].ok('photo'); await run; // (the outbox has it: WizUploads.pending)
  assert.deepEqual(f.saved('new'), ['', '']);
});
test('two windows on one thread: the upload never puts one window\'s old words over the other\'s, and is sent once', async () => {
  const f = shell({ a: { thread: 't1' }, b: { thread: 't1' } }); f.type('a', 'Reply'); let run = f.add('a'); f.uploads[0].ok('photo'); await run;
  assert.deepEqual(f.saved('direct:t1'), ['Reply', 'photo']); assert.deepEqual([f.tray('a'), f.tray('b')], ['photo', 'photo']);
  f.ctx.PEND = { ref: r => { if (r.id) return { id: r.id }; r.handedOff = true; return { id: 'pending:1' }; }, isPending: id => /^pending/.test(id), track: () => null }; vm.runInContext(pend + ';this.pendRef=pendRef', f.ctx);
  assert.equal(f.ctx.pendRef(f.CH.a.files[0]).id, 'photo'); assert.deepEqual([f.tray('a'), f.tray('b')], ['', ''], 'an uploaded one, sent from one window, is gone from both'); f.ctx.KIT.drafts.clear('direct:t1');
  run = f.add('a'); assert.equal(f.ctx.pendRef(f.CH.a.files[0]).id, 'pending:1'); assert.deepEqual([f.tray('a'), f.tray('b')], ['', ''], 'sent from one window: gone from both');
  f.uploads[1].ok('photo-2'); await run; assert.deepEqual([f.tray('a'), f.tray('b')], ['', '']); assert.deepEqual(f.saved('direct:t1'), ['', '']);
});
