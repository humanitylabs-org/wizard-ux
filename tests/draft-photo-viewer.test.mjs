// A photo waiting in a message box opens in the viewer sent photos open in (wizard-ux issue 3288). The real chip and the
// real attachments part run here; tests/qa-draft-photo-viewer.cjs does the same by hand in both shells.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';

const read = p => readFileSync(new URL('../web/core/' + p, import.meta.url), 'utf8');
function fixture(files) {
  const chat = { files }, opened = [], document = createDocument();
  const ctx = vm.createContext({ document, HTMLImageElement: class {}, CSS: { escape: String }, URL, console, localStorage: { getItem: () => null, setItem() {} }, performance });
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.runInContext(read('attach-chip.js'), ctx); vm.runInContext(read('chats-attach.js'), ctx);
  const box = { querySelector: sel => ({ sel }) };
  const part = ctx.WizCore.chatsParts.attach({ ch: () => chat, draftsLate() {}, esc: String, elOf: () => box, KIT: { viewer: { open: (items, i, opts) => { opened.push({ items: JSON.parse(JSON.stringify(items)), i, opts }); return true; } } }, W: {}, track: box });
  return { chat, opened, part, chip: ctx.WizAttachChip };
}
const png = (key, extra = {}) => ({ key, name: `${key}.png`, mime: 'image/png', bytes: 9, preview: `blob:${key}`, ...extra });

test('a staged photo opens on itself, among this box\'s photos only, and the draft is untouched', () => {
  const files = [png('a', { id: 'f1' }), { key: 'doc', id: 'f2', name: 'x.pdf', mime: 'application/pdf', bytes: 1, preview: '' }, png('b', { uploading: true })];
  const f = fixture(files), before = JSON.stringify(files);
  assert.equal(f.part.openDraftPhoto('w', 'b'), true);
  assert.equal(f.opened[0].i, 1);
  // Uploaded: Wizard's copy, with the thumbnail shown meanwhile. Still uploading: the device's own copy.
  assert.deepEqual(f.opened[0].items.map(x => [x.kind, x.name, x.url, x.placeholder]), [['image', 'a.png', '/wizard/files/f1/content', 'blob:a'], ['image', 'b.png', 'blob:b', '']]);
  assert.match(f.opened[0].opts.back().sel, /data-attopen="b"/, 'focus can return to the photo drawn again meanwhile');
  assert.equal(JSON.stringify(f.chat.files), before);
});

test('a file that is not a photo, or a photo already removed, opens nothing', () => {
  const f = fixture([{ key: 'doc', id: 'f2', name: 'x.pdf', mime: 'application/pdf', bytes: 1, preview: '' }]);
  assert.equal(f.part.openDraftPhoto('w', 'doc'), false);
  assert.equal(f.part.openDraftPhoto('w', 'gone'), false);
  assert.equal(f.opened.length, 0);
});

test('the message box draws a photo as a button beside its own remove button; other files and other callers do not', () => {
  const f = fixture([]);
  const photo = { key: 'a', name: 'Beach "1".png', bytes: 9, kind: 'image', preview: 'blob:a' };
  const tray = f.part.attachTray({ files: [png('a'), { key: 'doc', name: 'x.pdf', mime: 'application/pdf', bytes: 1, preview: '' }] });
  assert.equal(tray.split('data-attopen=').length - 1, 1);
  const html = f.chip.html(photo, { open: true });
  assert.ok(html.indexOf('</button>') < html.indexOf('data-attrm='), 'remove is not inside the open button');
  assert.ok(html.includes('aria-label="Open Beach &quot;1&quot;.png"'));
  assert.equal(f.chip.html(photo).includes('data-attopen'), false);
});
