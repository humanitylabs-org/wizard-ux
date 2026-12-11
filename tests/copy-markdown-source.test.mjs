// wizard-ux#2810: chat Copy keeps the message's Markdown source (text/markdown + an HTML comment marker for
// Android), while text/plain and the visible text/html stay as they were. Real browser paste proof:
// tests/copy-markdown-source.browser.cjs. Run: node --test tests/copy-markdown-source.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');

// A minimal page: execCommand('copy') fires the registered copy listeners with a recording clipboardData.
function load({ refuseMarkdown = false, execOk = true, clipboardItem = null } = {}) {
  const listeners = new Set(), data = {}, writes = [];
  const el = () => ({ style: {}, remove() {}, focus() {} });
  const document = {
    addEventListener: (t, f) => { if (t === 'copy') listeners.add(f); },
    removeEventListener: (t, f) => listeners.delete(f),
    querySelector: () => null, createElement: el, body: { appendChild() {} }, activeElement: null,
    createRange: () => ({ selectNodeContents() {} }),
    execCommand: c => {
      if (c !== 'copy' || !execOk) return false;
      const clipboardData = { setData: (t, v) => { if (refuseMarkdown && t === 'text/markdown') throw new Error('refused'); data[t] = v; } };
      for (const f of listeners) f({ clipboardData, preventDefault() {} });
      return true;
    },
  };
  const ctx = {
    location: { origin: 'https://w.example', hostname: 'w.example', href: 'https://w.example/' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: clipboardItem ? { clipboard: { write: async items => { writes.push(...items); } } } : {},
    document, getSelection: () => ({ rangeCount: 0, removeAllRanges() {}, addRange() {} }),
    addEventListener() {}, setTimeout, clearTimeout, console, URL, Intl, Date, TextEncoder, btoa, Blob,
  };
  if (clipboardItem) ctx.ClipboardItem = clipboardItem;
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { kit: ctx.WosChat, data, writes };
}

const SOURCE = '## Plan 🚀\n\n- first **item**\n- ภาษาไทย\n\n1. one';
const PARTS = { html: '<h2>Plan 🚀</h2><div><div>• first <strong>item</strong></div></div>', text: 'Plan 🚀\n\n• first item' };
const marker = h => /<!--wizard-markdown:([A-Za-z0-9+/=]+)-->$/.exec(h)?.[1];

test('copy with a source: text/markdown and the HTML marker both equal the source byte for byte', async () => {
  const { kit, data } = load();
  assert.equal(await kit.copyParts(PARTS, SOURCE), true);
  assert.equal(data['text/markdown'], SOURCE);
  assert.equal(Buffer.from(marker(data['text/html']), 'base64').toString('utf8'), SOURCE);
  assert.equal(data['text/html'], PARTS.html + `<!--wizard-markdown:${Buffer.from(SOURCE, 'utf8').toString('base64')}-->`);
  assert.equal(data['text/plain'], PARTS.text);
});

test('selection copy (no source) is unchanged: no text/markdown, no marker', async () => {
  const { kit, data } = load();
  assert.equal(await kit.copyParts(PARTS), true);
  assert.deepEqual(Object.keys(data).sort(), ['text/html', 'text/plain']);
  assert.equal(data['text/html'], PARTS.html);
  assert.equal(data['text/plain'], PARTS.text);
});

test('a clipboard that refuses text/markdown still copies html (with marker) and plain text', async () => {
  const { kit, data } = load({ refuseMarkdown: true });
  assert.equal(await kit.copyParts(PARTS, SOURCE), true);
  assert.equal(data['text/plain'], PARTS.text);
  assert.equal(Buffer.from(marker(data['text/html']), 'base64').toString('utf8'), SOURCE);
});

test('ClipboardItem fallback adds text/markdown only when supported', async () => {
  for (const supported of [false, true]) {
    class Item { constructor(f) { this.f = f; } static supports(t) { return supported || t !== 'text/markdown'; } }
    const { kit, writes } = load({ execOk: false, clipboardItem: Item });
    assert.equal(await kit.copyParts(PARTS, SOURCE), true);
    const f = writes[0].f;
    assert.equal('text/markdown' in f, supported);
    const html = await f['text/html'].text();
    assert.equal(Buffer.from(marker(html), 'base64').toString('utf8'), SOURCE);
    if (supported) assert.equal(await f['text/markdown'].text(), SOURCE);
  }
});
