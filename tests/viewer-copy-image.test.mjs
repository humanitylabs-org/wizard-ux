import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// wizard-ux issue 3077: the image viewer's own menu (right-click / long-press) replaced the browser's, which had Copy
// image. Copy image now puts the picture on the clipboard as PNG bytes. This runs the real chat-kit.js copy code with
// a fake clipboard and canvas; the real-Chromium proof (paste gives the same picture, JPEG/WebP too, wide/narrow/phone
// windows) is tests/qa-viewer-copy-image.cjs.
const source = fs.readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
const start = source.indexOf('  /* Copy image (wizard-ux issue 3077)');
const part = source.slice(start, source.indexOf('  const save = it => once(', start));

function load({ swipe = false, clipboard = 'ok', fetched = { type: 'image/png' }, supports, noItem = false, shown = { complete: true, naturalWidth: 40, naturalHeight: 20 } } = {}) {
  const log = [];
  let current = shown;
  const V_shown = () => current;
  class ClipboardItem { constructor(parts) { this.parts = parts; } }
  if (supports) ClipboardItem.supports = supports;
  class Image { set src(u) { this.u = u; this.naturalWidth = 64; this.naturalHeight = 40; queueMicrotask(() => this.onload()); } }
  const ctx = vm.createContext({
    log, Promise, URL: { createObjectURL: () => 'blob:x', revokeObjectURL: u => log.push(['revoke', u]) }, Image, setTimeout, clearTimeout,
    ClipboardItem: noItem ? undefined : ClipboardItem,
    navigator: { clipboard: { write: async items => { log.push(['write', Object.keys(items[0].parts)]); const blob = await items[0].parts['image/png']; log.push(['bytes', blob]); if (clipboard !== 'ok') throw new Error('NotAllowedError'); } } },
    fetchMedia: async url => { log.push(['fetch', url]); if (swipe) current = { complete: true, naturalWidth: 99, naturalHeight: 99, u: 'next photo' }; if (!fetched) throw new Error('HTTP 403'); return { blob: fetched, name: '' }; },
    document: { createElement: () => ({ getContext: () => ({ drawImage: (src, x, y, w, h) => log.push(['draw', src.u || 'shown', w, h]) }), toBlob(cb, type) { cb({ type, from: 'canvas', w: this.width, h: this.height }); } }) },
    V: { i: 0, items: [], el: { querySelector: sel => sel === '.mv-stage img' ? V_shown() : null } },
    K: { notify: (icon, text) => log.push(['notify', text]) },
  });
  vm.runInContext(part + '\nglobalThis.api = { canCopyImage, copyImage };', ctx);
  const copy = it => { ctx.V.items = [it]; ctx.V.i = 0; return ctx.api.copyImage(it); };
  return { api: { ...ctx.api, copyImage: copy }, log };
}

test('a PNG goes on the clipboard as it is, as image/png, and says Copied', async () => {
  const { api, log } = load({ fetched: { type: 'image/png', id: 'orig' } });
  await api.copyImage({ url: '/messenger/api/unified/media/1', kind: 'image' });
  assert.deepEqual([...log.find(l => l[0] === 'write')[1]], ['image/png']);
  assert.equal(log.find(l => l[0] === 'bytes')[1].id, 'orig');
  assert.ok(!log.some(l => l[0] === 'draw'), 'no canvas round trip for a PNG');
  assert.deepEqual([...log.at(-1)], ['notify', 'Copied']);
});

test('a JPEG or WebP is drawn on a canvas and copied as PNG at its own size', async () => {
  for (const type of ['image/jpeg', 'image/webp']) {
    const { api, log } = load({ fetched: { type } });
    await api.copyImage({ url: '/x.jpg', kind: 'image' });
    const bytes = log.find(l => l[0] === 'bytes')[1];
    assert.equal(bytes.type, 'image/png', type);
    assert.equal(bytes.from, 'canvas');
    assert.equal(bytes.w, 64); assert.equal(bytes.h, 40);
    assert.ok(log.some(l => l[0] === 'revoke'), 'the temporary address is let go');
    assert.deepEqual([...log.at(-1)], ['notify', 'Copied']);
  }
});

test('when the box refuses the read, the picture already on screen is copied', async () => {
  const { api, log } = load({ fetched: null });
  await api.copyImage({ url: '/x', kind: 'image' });
  assert.deepEqual([...log.find(l => l[0] === 'draw')], ['draw', 'shown', 40, 20]);
  assert.deepEqual([...log.at(-1)], ['notify', 'Copied']);
});

test('a photo swiped away while its bytes are read: the tapped picture is copied, never the next one', async () => {
  const { api, log } = load({ fetched: null, swipe: true });
  await api.copyImage({ url: '/x', kind: 'image' });
  assert.deepEqual([...log.find(l => l[0] === 'draw')], ['draw', 'shown', 40, 20]);
});

test('a clipboard that refuses says Couldn’t copy and nothing throws', async () => {
  const { api, log } = load({ clipboard: 'refuse' });
  await api.copyImage({ url: '/x.png', kind: 'image' });
  assert.deepEqual([...log.at(-1)], ['notify', 'Couldn’t copy']);
  const none = load({ fetched: null, shown: null });
  await none.api.copyImage({ url: '/x', kind: 'image' });
  assert.deepEqual([...none.log.at(-1)], ['notify', 'Couldn’t copy']);
});

test('Copy image is offered only where the clipboard takes a picture (never a dead button)', () => {
  assert.equal(load().api.canCopyImage(), true);
  assert.equal(load({ supports: t => t === 'image/png' }).api.canCopyImage(), true);
  assert.equal(load({ supports: () => false }).api.canCopyImage(), false);
  assert.equal(load({ noItem: true }).api.canCopyImage(), false);
});
