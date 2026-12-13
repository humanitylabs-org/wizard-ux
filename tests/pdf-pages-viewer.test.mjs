// wizard-messenger issue 768: where the browser has no PDF reader (the Android app's WebView, Android Chrome), the media
// viewer draws a PDF's pages itself with the vendored PDF.js, instead of a card that says "Download it to open it in a
// PDF app". The real chat-kit.js viewer runs on the tiny DOM; its dynamic import loads a stand-in PDF.js that records
// what the viewer asks of it, and a second test opens a real PDF with the vendored PDF.js itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';

const kit = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');

// A stand-in PDF.js at <tmp>/vendor/pdfjs/build/pdf.min.mjs, beside a pretend <tmp>/core/chat-kit.js (the kit finds vendor/
// next to its own script).
const root = mkdtempSync(join(tmpdir(), 'pdf-pages-'));
mkdirSync(join(root, 'vendor/pdfjs/build'), { recursive: true }); mkdirSync(join(root, 'core'));
writeFileSync(join(root, 'vendor/pdfjs/build/pdf.min.mjs'), `
export const GlobalWorkerOptions = {};
export const calls = [];
export function getDocument(o) {
  calls.push(['open', o.isEvalSupported, o.data.length, o.cMapUrl, o.cMapPacked]);
  if (globalThis.__pdfLocked) return { promise: Promise.reject(Object.assign(new Error('locked'), { name: 'PasswordException' })), destroy() { calls.push(['destroy task']); } };
  const page = n => ({ getViewport: ({ scale }) => ({ width: 600 * scale, height: (n === 2 ? 400 : 800) * scale }),
    render: ({ viewport }) => { calls.push(['draw', n, Math.round(viewport.width)]); return { promise: Promise.resolve(), cancel() { calls.push(['cancel', n]); } }; } });
  return { promise: Promise.resolve({ numPages: 3, getPage: async n => page(n), destroy() { calls.push(['destroy']); } }) };
}`);
const kitURL = pathToFileURL(join(root, 'core/chat-kit.js')).href;
const fake = await import(pathToFileURL(join(root, 'vendor/pdfjs/build/pdf.min.mjs')).href);
const tick = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };

function world({ pdfViewer = false, ua = 'Mozilla/5.0 (Linux; Android 14) WizardOS-Android/0.10.15', src = kitURL, observer = true } = {}) {
  const document = createDocument(), observers = [], canvases = [];
  document.currentScript = { src };
  const make = document.createElement;
  document.createElement = tag => { const el = make(tag); if (tag === 'canvas') { el.getContext = () => ({}); canvases.push(el); } return el; };
  class IO { constructor(cb, o) { this.cb = cb; this.o = o; this.els = []; observers.push(this); } observe(el) { this.els.push(el); } disconnect() { this.off = true; } }
  const window = { devicePixelRatio: 2 };
  const ctx = { window, document, navigator: { userAgent: ua, pdfViewerEnabled: pdfViewer }, location: new URL('https://box.test/wizard-os-home/'),
    URL, Blob, File, AbortController, setTimeout, clearTimeout, console, requestAnimationFrame: f => f(), getComputedStyle: () => ({}), performance,
    addEventListener() {}, ...(observer ? { IntersectionObserver: IO } : {}),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/pdf' }, blob: async () => new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' }) }) };
  vm.createContext(ctx);
  vm.runInContext(kit, ctx, { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
  const V = window.WosChat.viewer, stage = () => document.querySelector('.mv-stage');
  // A page "comes on screen": the observer reports it (the tiny DOM has no layout, so it gets a width here).
  const show = (n, width = 396) => { const io = observers.at(-1), el = io.els[n - 1]; Object.defineProperty(el, 'clientWidth', { value: width, configurable: true }); io.cb([{ target: el, isIntersecting: true }]); };
  const hide = n => { const io = observers.at(-1); io.cb([{ target: io.els[n - 1], isIntersecting: false }]); };
  return { V, document, stage, show, hide, observers, canvases };
}
const pdf = { kind: 'file', name: 'Centro Rama 9.pdf', mime: 'application/pdf', bytes: 805000, url: '/att/doc.pdf' };

test('a phone with no PDF reader shows the PDF\'s pages in the viewer, not a download card', async () => {
  fake.calls.length = 0;
  const w = world(); w.V.open([pdf]); await tick();
  assert.equal(w.stage().querySelector('.mv-file'), null, 'no "Download it to open it in a PDF app" card');
  assert.doesNotMatch(w.stage().textContent, /PDF app/);
  const pages = w.stage().querySelectorAll('.mv-pages .mv-page');
  assert.equal(pages.length, 3, 'one place per page, in order');
  assert.deepEqual(pages.map(p => p.style.aspectRatio), ['600 / 800', '600 / 400', '600 / 800'], 'each keeps its own shape before it is drawn');
  assert.equal(fake.calls[0][0], 'open'); assert.equal(fake.calls[0][1], false, 'PDF.js never evaluates code from the file (CSP has no unsafe-eval)');
  assert.equal(fake.calls[0][3], new URL('../vendor/pdfjs/cmaps/', kitURL).href, 'CJK text finds the vendored character maps');
  assert.equal(fake.calls[0][4], true);
  assert.equal(w.document.querySelector('.mv-zoom').hidden, false, 'the − / % / + zoom buttons show');
  assert.equal(w.observers.at(-1).o.rootMargin, '100% 0px', 'pages a screen away are drawn ahead');
  // only pages near the screen are drawn, at the screen's width × pixel ratio
  w.show(1); await tick();
  assert.deepEqual(fake.calls.filter(c => c[0] === 'draw'), [['draw', 1, 792]]);
  assert.equal(pages[0].querySelectorAll('canvas').length, 1, 'page 1 holds its drawing');
  assert.equal(pages[1].querySelectorAll('canvas').length, 0, 'page 2 is not drawn until it nears the screen');
  // a page that scrolls far away gives its drawing back
  w.hide(1); assert.equal(pages[0].querySelectorAll('canvas').length, 0);
  assert.equal(w.canvases[0].width, 0, 'its memory is handed back at once');
  w.V.close();
  assert.equal(fake.calls.at(-1)[0], 'destroy', 'closing the viewer frees the document');
});

test('zoom: the buttons widen the pages and redraw them sharp at the new size', async () => {
  fake.calls.length = 0;
  const w = world(); w.V.open([pdf]); await tick(); w.show(1); await tick();
  const col = w.stage().querySelector('.mv-pcol'), label = () => w.document.querySelector('[data-mv="zfit"]').textContent;
  // a tap on a button reaches the viewer's own click handler
  const tap = sel => { const t = w.document.querySelector(sel); const el = w.document.querySelector('.mviewer'); for (const l of el.listeners.click || []) l.f({ target: t, detail: 1, preventDefault() {}, stopPropagation() {} }); };
  tap('[data-mv="zin"]');
  assert.equal(label(), '150%'); assert.equal(col.style.width, '150.00%');
  w.show(1, 594); await new Promise(r => setTimeout(r, 250)); await tick();
  assert.deepEqual(fake.calls.filter(c => c[0] === 'draw').map(c => c[2]), [792, 1188], 'redrawn at 1.5× the width');
  tap('[data-mv="zfit"]'); assert.equal(label(), '100%'); assert.equal(col.style.width, '100.00%');
  tap('[data-mv="zout"]'); assert.equal(label(), '100%', 'never smaller than the screen');
  for (let i = 0; i < 10; i++) tap('[data-mv="zin"]');
  assert.equal(label(), '800%', 'up to 8× like a photo');
  w.V.close();
});

test('a desktop browser with its own PDF reader keeps it; with nothing to draw with, the card stays', async () => {
  fake.calls.length = 0;
  const d = world({ pdfViewer: true, ua: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/141' }); d.V.open([pdf]); await tick();
  assert.ok(d.stage().querySelector('iframe.mv-pdf'), 'desktop still frames the browser\'s PDF reader');
  assert.equal(fake.calls.length, 0, 'PDF.js is never loaded there');
  d.V.close();
  const old = world({ observer: false }); old.V.open([pdf]); await tick();
  assert.equal(old.stage().querySelector('.mv-dl')?.textContent, '⤓ Download', 'an old WebView without IntersectionObserver gets the card and Download');
  old.V.close();
  globalThis.__pdfLocked = true; fake.calls.length = 0;
  const locked = world(); locked.V.open([pdf]); await tick();
  globalThis.__pdfLocked = false;
  assert.match(locked.stage().textContent, /locked with a password/, 'a locked PDF says why it can\'t show');
  assert.deepEqual(fake.calls.at(-1), ['destroy task'], 'a PDF that never opened gives back its loading task and worker');
  assert.equal(locked.stage().querySelector('.mv-dl')?.dataset.mv, 'save');
  locked.V.close();
});

test('an image sent as a file opens as the picture, not a file card', async () => {
  const w = world(); w.V.open([{ kind: 'file', name: 'IMG-0001.jpg', mime: 'image/jpeg', bytes: 1200, url: '/att/img.jpg' }]); await tick(2);
  const img = w.stage().querySelector('img');
  assert.equal(img?.getAttribute('src'), '/att/img.jpg');
  assert.equal(w.stage().querySelector('.mv-file'), null);
  assert.equal(w.V.state.kind, 'image');
  w.V.close();
  const z = world(); z.V.open([{ kind: 'file', name: 'notes.zip', mime: 'application/zip', url: '/att/x.zip' }]); await tick(2);
  assert.ok(z.stage().querySelector('.mv-file .mv-dl'), 'other files keep the card with Download');
  z.V.close();
});

// A tiny PDF from objects (xref offsets computed), for the real PDF.js below.
function pdfBytes(objs) {
  let body = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}
test('the vendored PDF.js opens a real PDF in Node', async () => {
  const lib = await import(new URL('../web/vendor/pdfjs/build/pdf.min.mjs', import.meta.url).href);
  lib.GlobalWorkerOptions.workerSrc = new URL('../web/vendor/pdfjs/build/pdf.worker.min.mjs', import.meta.url).href;
  const doc = await lib.getDocument({ data: pdfBytes(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] >>']), isEvalSupported: false, verbosity: 0 }).promise;
  assert.equal(doc.numPages, 2);
  const vp = (await doc.getPage(2)).getViewport({ scale: 1 });
  assert.deepEqual([vp.width, vp.height], [842, 595], 'a landscape page keeps its shape');
  await doc.destroy();
});

test('Chinese text in a PDF (a GB-EUC-H font the PDF does not carry) reads only with the vendored character maps', async () => {
  const lib = await import(new URL('../web/vendor/pdfjs/build/pdf.min.mjs', import.meta.url).href);
  lib.GlobalWorkerOptions.workerSrc = new URL('../web/vendor/pdfjs/build/pdf.worker.min.mjs', import.meta.url).href;
  const text = 'BT /F1 24 Tf 72 700 Td <C4E3BAC3> Tj ET';
  const data = () => pdfBytes(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /GB-EUC-H /DescendantFonts [6 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 7 0 R >>',
    '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>']);
  const words = async opts => {
    const doc = await lib.getDocument({ data: data(), isEvalSupported: false, verbosity: 0, ...opts }).promise;
    const items = (await (await doc.getPage(1)).getTextContent()).items; await doc.destroy();
    return items.map(i => i.str).join('');
  };
  assert.equal(await words({}), '', 'without the maps the words are lost');
  // the viewer's cMapUrl (vendor/pdfjs/cmaps/ beside build/); Node's PDF.js reads it as a path
  assert.equal(await words({ cMapUrl: fileURLToPath(new URL('../web/vendor/pdfjs/cmaps/', import.meta.url)), cMapPacked: true }), '你好');
});
