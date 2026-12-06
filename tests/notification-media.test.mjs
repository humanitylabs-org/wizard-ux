import { modelContext } from './fixtures/chats-list-model.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// wizard-ux issue 2492: a scheduled job's notification ends its picture with a `MEDIA:/abs/path.png` line. Opened in
// Chats it showed that line as raw text. It must show the picture (served by the Notifications app's
// /notifications/media/<absolute path> route) and never the path; previews drop the line. Browser proof:
// tests/qa-notification-media.cjs.
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ctx = { window: null, URL, Intl, Date, navigator: {}, location: { origin: 'https://wizard.example', href: 'https://wizard.example/' },
  document: { addEventListener() {}, querySelector() { return null; } }, addEventListener() {} };
ctx.window = ctx; modelContext(ctx); vm.runInContext(read('web/core/chat-kit.js'), ctx);
const KIT = ctx.WosChat;
const BODY = '**Thailand AI events this week**\n\nThree meetups.\n\nMEDIA:/srv/wizard/.hermes/cache/images/ai-events-week-2026-12-07.png\n\nFull list in the calendar.';

test('a notification body shows its MEDIA picture line as a thumbnail from the Notifications app, never the path', () => {
  const h = KIT.noteMedia.md(BODY);
  assert.doesNotMatch(h, /MEDIA:/);
  const imgs = [...h.matchAll(/<img src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(imgs, ['/notifications/media/srv/wizard/.hermes/cache/images/ai-events-week-2026-12-07.png']);
  assert.match(h, /data-nmedia="\/notifications\/media\/srv\/wizard\/\.hermes\/cache\/images\/ai-events-week-2026-12-07\.png"/);
  assert.match(h, /<strong>Thailand AI events this week<\/strong>/);
  assert.match(h, /<p>Three meetups\.<\/p>[\s\S]*class="mgrid n1 nmedia"[\s\S]*<p>Full list in the calendar\.<\/p>/);
});

test('a picture line inside a paragraph, with spaces or odd characters, still becomes the picture (path encoded)', () => {
  const h = KIT.noteMedia.md('Chart:\n  MEDIA: /x/a b#1?.JPG  \nDone');
  assert.match(h, /<img src="\/notifications\/media\/x\/a%20b%231%3F\.JPG"/);
  assert.doesNotMatch(h, /MEDIA:/);
  assert.match(h, /<p>Chart:<\/p>/); assert.match(h, /<p>Done<\/p>/);
});

test('a non-image or relative MEDIA line says Picture unavailable; a body without one renders as before', () => {
  const h = KIT.noteMedia.md('See:\nMEDIA:/srv/wizard/report.pdf\nMEDIA:relative.png');
  assert.equal((h.match(/Picture unavailable/g) || []).length, 2);
  assert.doesNotMatch(h, /MEDIA:|<img/);
  const plain = 'Hello **there**\n\n- one\n- two';
  assert.equal(KIT.noteMedia.md(plain), KIT.md(plain));
  assert.equal(KIT.noteMedia.strip(BODY).includes('MEDIA:'), false);
});

test('the notification view and the quiet stack both render bodies through noteMedia; previews drop MEDIA lines', () => {
  const paint = read('web/core/chats-threadpaint.js');
  assert.equal((paint.match(/noteMd\(NV\.item\?\.message \?\? NV\.reply\.message\)/g) || []).length, 2);
  assert.doesNotMatch(paint, /[^e]md\(NV\.item\?\.message/);
  const bind = read('web/core/chats-bind.js');
  assert.match(bind, /closest\('\[data-nmedia\]'\)[^\n]*KIT\.noteMedia\?\.open/);
  // notePlain (Inbox rows, More from, stack cards) and the unified inbox preview
  const nctx = { window: {} }; nctx.window.WizCore = {}; vm.createContext(nctx); vm.runInContext(read('web/core/chats-notes.js'), nctx);
  const notes = nctx.window.WizCore.chatsParts.notes({ ago: () => '', clip: s => s, esc: s => s, LIVE: {}, stiKind: () => '', withNotes: () => {} });
  assert.equal(notes.notePlain(BODY).includes('MEDIA'), false);
  assert.equal(notes.noteTitle({ message: 'MEDIA:/x/a.png\nThe chart' }), 'The chart');
  assert.match(read('web/core/unified-inbox.js'), /const plain = t => String\(t \|\| ''\)\.replace\(\/\^\[ \\t\]\*MEDIA:/);
});

test('an alert\'s original body (plain text, never markdown) also shows its picture line as the picture', () => {
  const h = KIT.noteMedia.text('**raw** <b>x</b>\nMEDIA:/srv/wizard/a.png\nMEDIA:/srv/wizard/b.txt');
  assert.match(h, /^\*\*raw\*\* &lt;b&gt;x&lt;\/b&gt;\n<div class="mgrid n1 nmedia">/);
  assert.match(h, /<img src="\/notifications\/media\/srv\/wizard\/a\.png"/);
  assert.match(h, /Picture unavailable/); assert.doesNotMatch(h, /MEDIA:/);
  const paint = read('web/core/chats-threadpaint.js');
  assert.equal((paint.match(/noteText\(NV\.item\.details\)/g) || []).length, 2);
  assert.doesNotMatch(paint, /esc\(NV\.item\.details\)/);
});

test('a tweak package\'s notification rows (skin-host-rows) drop MEDIA lines from titles too', () => {
  const rows = read('web/core/skin-host-rows.js');
  assert.match(rows, /const notePlain = t => String\(t \|\| ''\)\.replace\(\/\^\[ \\t\]\*MEDIA:/);
  assert.match(rows, /split\('\\n'\)\.find\(l => notePlain\(l\)\)/);
});
