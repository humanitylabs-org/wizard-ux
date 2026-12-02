// wizard-ux issue 2295: a photo or file staged in a chat composer with no typed words keeps the mic beside Send, so a
// voice note can go out with it. Runs the real core/chats-attach.js syncSend: Send shows for anything to send
// (.has-text: words or files) and the mic hides only for typed words (.has-words, read by core/chat-power.css).
// The look itself (mic and Send on screen, the voice send carrying the photo, thread and channel box, phone and
// desktop) is proven in a real browser by tests/qa-compose-mic-with-attachment.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/core/chats-attach.js', import.meta.url), 'utf8');
const ctx = { console, document: { addEventListener() {}, removeEventListener() {} } }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
const parts = ctx.WizCore.chatsParts.attach({ ch: () => ({}), draftsLate() {}, KIT: {}, W: {}, esc: String, elOf: () => null });

// A composer form with a textarea holding `text`; its class list as a set.
function form(text) {
  const cls = new Set(['ch-compose']);
  return { cls, querySelector: s => s === 'textarea' ? { value: text } : null, classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } } };
}
const classes = (text, files) => { const f = form(text); parts.syncSend(f, { files }); return [...f.cls].sort().join(' '); };
const photo = { id: 'f1', name: 'photo.png', mime: 'image/png' }, uploading = { key: 'k', name: 'p.png', uploading: true };

test('empty box: neither class (the mic only)', () => assert.equal(classes('', []), 'ch-compose'));
test('a photo staged (or still uploading), no words: has-text without has-words, so mic and Send both show', () => {
  assert.equal(classes('', [photo]), 'ch-compose has-text');
  assert.equal(classes('   ', [uploading]), 'ch-compose has-text');
});
test('typed words, with or without a photo: has-words too (Send only)', () => {
  assert.equal(classes('hello', []), 'ch-compose has-text has-words');
  assert.equal(classes('hello', [photo]), 'ch-compose has-text has-words');
});
test('clearing the words with the photo still staged brings the mic back', () => {
  const f = form('hello'); parts.syncSend(f, { files: [photo] }); assert.ok(f.cls.has('has-words'));
  f.querySelector = s => s === 'textarea' ? { value: '' } : null; parts.syncSend(f, { files: [photo] });
  assert.equal([...f.cls].sort().join(' '), 'ch-compose has-text');
});
