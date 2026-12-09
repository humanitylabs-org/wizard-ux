// ux#2662 (and wizard-messenger#713): an app hands Wizard's viewer a file (Markdown, text, PDF, zip) and the viewer
// gets it as a file, with its name, type and size, so it opens its file branch (Markdown rendered, text, PDF inline,
// the file card) instead of a broken photo. Both ways in: a same-origin frame (app-services media.view) and a
// sandboxed one (app-client shellMedia → the shell's boundaryMedia). WizardApp.media.files says the shell does this.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import { withServicesParts } from './fixtures/app-services-parts.mjs';
import { appClient } from './fixtures/app-client-harness.mjs';
const source = withServicesParts(readFileSync(new URL('../web/core/app-services.js', import.meta.url), 'utf8'));
function shell() {
  const opened = [], location = new URL('https://wizard.example/wizard-os-home/');
  const child = {location: new URL('/messenger/', location), document: {}, addEventListener(){}, postMessage(){}};
  const frame = {tagName: 'IFRAME', src: child.location.href, isConnected: true, contentWindow: child, hasAttribute: () => false, addEventListener(){}, removeEventListener(){}};
  const window = {WizCore: {apps: () => ({APPS: [{id: 'messenger', kind: 'wizard', url: '/messenger/'}]})}, dispatchEvent(){}, WizConfig: {},
    WosChat: {viewer: {open(items, i) { opened.push({items: JSON.parse(JSON.stringify(items)), i}); return true; }}}};
  vm.runInNewContext(source, {window, location, URL, addEventListener(){}, setInterval(){}, setTimeout, clearTimeout, document: {hidden: false, readyState: 'loading', addEventListener(){}}, CustomEvent: class{}, navigator: {}});
  window.WizAppServices.attach(frame, {appId: 'messenger', path: '/messenger/', isVisible: () => true});
  return {service: window.WizAppServices.connect(child, {}), opened, boundary: window.WizAppServices};
}
const NOTES = {url: 'api/unified/media/m1', kind: 'file', name: 'notes.md', mime: 'text/markdown', bytes: 120, download: 'api/unified/media/m1?save=notes.md'};

test('same-origin app: a file item reaches the viewer as a file with its name, type, size and download address', () => {
  const f = shell();
  assert.equal(f.service.media.view([NOTES, {url: 'a/zip', kind: 'file', name: 'photos.zip'}, {url: 'p.jpg'}, {url: 'v.mp4', kind: 'video'}, {url: 'n.ogg', kind: 'audio', name: 'Voice'}], 0), true);
  assert.deepEqual(f.opened[0].items, [
    {url: 'https://wizard.example/messenger/api/unified/media/m1', kind: 'file', name: 'notes.md', mime: 'text/markdown', bytes: 120, download: 'https://wizard.example/messenger/api/unified/media/m1?save=notes.md'},
    {url: 'https://wizard.example/messenger/a/zip', kind: 'file', name: 'photos.zip', mime: ''}, // no type given: the viewer goes by the name
    {url: 'https://wizard.example/messenger/p.jpg', kind: 'image', name: '', mime: 'image/jpeg'}, // photos and videos exactly as before
    {url: 'https://wizard.example/messenger/v.mp4', kind: 'video', name: '', mime: 'video/mp4'},
    {url: 'https://wizard.example/messenger/n.ogg', kind: 'audio', name: 'Voice', mime: ''}]);
  // An unknown kind is still a picture, and a file off this origin is left out like a photo would be.
  f.service.media.view([{url: 'x.png', kind: 'sticker'}, {url: 'https://evil.example/notes.md', kind: 'file', name: 'notes.md'}], 0);
  assert.deepEqual(f.opened[1].items.map(x => [x.kind, x.url]), [['image', 'https://wizard.example/messenger/x.png']]);
  // A size that is not a number never reaches the viewer.
  f.service.media.view([{...NOTES, bytes: 'lots'}], 0);
  assert.equal('bytes' in f.opened[2].items[0], false);
});

test('sandboxed app: WizardApp.media.view sends a file item to the shell as a file, its bytes when it is the page\'s own blob', async () => {
  const app = appClient({opaque: true, path: '/messenger/'}), asked = [];
  // The boundary client (browser-boundary-client.js) carries the request to the shell.
  app.ctx.WizBoundaryClient = {connect() {}, request: (op, args) => { asked.push({op, args}); return Promise.resolve(op === 'ready' ? {version: 1, hosted: true} : true); }};
  await app.api.ready();
  assert.equal(app.api.media.files, true, 'apps can tell this shell opens files');
  assert.equal(app.api.media.view([{...NOTES, download: '/messenger/api/unified/media/m1?save=notes.md'}, {url: 'p.jpg', placeholder: 'p.jpg?thumb'}], 0), true);
  await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
  const req = asked.filter(r => r.op === 'media.view').at(-1);
  assert.ok(req, 'the request went to the shell');
  assert.deepEqual(JSON.parse(JSON.stringify(req.args.items)), [
    {kind: 'file', name: 'notes.md', mime: 'text/markdown', bytes: 120, download: 'https://wizard.example/messenger/api/unified/media/m1?save=notes.md', url: 'https://wizard.example/messenger/api/unified/media/m1'},
    {kind: 'image', name: '', placeholder: 'https://wizard.example/messenger/p.jpg?thumb', url: 'https://wizard.example/messenger/p.jpg'}]);
});

test('same-origin app: WizardApp.media.files is true and view hands the file to the shell\'s service as is', () => {
  const seen = [];
  const app = appClient({service: {media: {view: (items, i) => { seen.push([items, i]); return true; }}}, path: '/messenger/'});
  app.api.ready();
  assert.equal(app.api.media.files, true);
  assert.equal(app.api.media.view([NOTES], 0), true);
  assert.equal(seen[0][0][0].kind, 'file');
});

// What the owner sees: the Markdown file an app hands over reaches Wizard's viewer as a file, and the viewer's own
// rules (chat-kit.js show(): TEXTY / TEXT_EXT, then isMd) render it as Markdown, not as a photo or a download.
const kit = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
function viewerShows(it) {
  const ctx = {it, window: null, URL, Intl, Date, navigator: {}, location: {origin: 'https://wizard.example', href: 'https://wizard.example/'}, document: {addEventListener() {}, querySelector() { return null; }}, addEventListener() {}};
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(kit, ctx);
  const rules = kit.slice(kit.indexOf('  const TEXTY = '), kit.indexOf('\n', kit.indexOf('  const TEXT_EXT = ')) + 1);
  const isMd = kit.slice(kit.indexOf('const isMd = '), kit.indexOf(';', kit.indexOf('const isMd = ')) + 1);
  vm.runInContext(`${rules}\n${isMd}\nthis.text = it.kind !== 'image' && it.kind !== 'video' && it.kind !== 'audio' && (TEXTY.test(it.mime || '') || TEXT_EXT.test(it.name || '')); this.markdown = isMd;`, ctx);
  return {text: ctx.text, markdown: ctx.markdown, html: ctx.WosChat.md('# Trip notes\n\n- pack **boots**\n')};
}
// owner-correction: humanitylabs-org/wizard-messenger#713 · 2026-12-09 · "We have a viewer for MD files built into the app. When someone sends an MD file, it should use that and open it."
test('a Markdown file an app opens is shown by Wizard\'s viewer as rendered Markdown', () => {
  const f = shell();
  assert.equal(f.service.media.view([NOTES], 0), true, 'the viewer opens');
  const it = f.opened[0].items[0];
  assert.equal(it.kind, 'file', 'a file, never forced into a photo');
  assert.equal(it.name, 'notes.md', 'titled with its own name');
  const shown = viewerShows(it);
  assert.equal(shown.text, true, 'the viewer reads it as a document');
  assert.equal(shown.markdown, true, 'and renders it as Markdown');
  assert.match(shown.html, /<h1[^>]*>Trip notes<\/h1>/);
  assert.match(shown.html, /<strong>boots<\/strong>/);
});
