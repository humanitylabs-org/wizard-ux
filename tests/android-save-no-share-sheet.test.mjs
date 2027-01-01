// wizard-ux issue 2519: on the Android app, Save on a Messenger photo opened Android's share sheet. Messenger hands the
// viewer its 1600 px view copy as a blob: URL; the shell dropped the original's address (`download`) Messenger can
// give, and Save of a blob: on an Android app with no native saveFile fell back to the share sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { runRecording } from './fixtures/source-slice.mjs';
import { withServicesParts } from './fixtures/app-services-parts.mjs';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const kit = read('../web/core/chat-kit.js');
const OLD_APP = 'Mozilla/5.0 (Linux; Android 15; SM-S938B; wv) Chrome/131.0 Mobile Safari/537.36 WizardOS-Android/0.10.111';

// The Android app's Save port (window.wizardSavePort, MainActivity.installSavePort): answers like the app does.
function savePort(answer = 'saved-downloads') {
  const posts = [], fns = [];
  return { posts, postMessage(m) { posts.push(m); const id = String(m).split('\n')[1]; queueMicrotask(() => fns.forEach(f => f({ data: JSON.stringify({ v: 1, id, result: answer }) }))); }, addEventListener(t, f) { if (t === 'message') fns.push(f); } };
}
function kitWorld({ ua = '', nativeApi = null, port = null, framed = false, size = 3 } = {}) {
  const clicks = [], fetches = [];
  const document = { createElement: tag => ({ tag, addEventListener() {}, click() { clicks.push({ href: this.href, download: this.download }); }, remove() {} }), body: { appendChild() {} }, addEventListener() {} };
  const window = { WizardOSNative: nativeApi }; window.top = framed ? {} : window;
  if (port) window.wizardSavePort = port;
  class File { constructor(parts, name, o) { this.parts = parts; this.name = name; this.type = o.type; this.size = parts?.[0]?.size ?? 3; } }
  class FileReader { readAsDataURL() { this.result = 'data:image/jpeg;base64,QUJD'; this.onload(); } }
  class U extends URL { static createObjectURL() { return 'blob:https://box.test/made'; } static revokeObjectURL() {} }
  runRecording(kit, { window, document, navigator: { userAgent: ua }, location: new URL('https://box.test/wizard-os-home/'), URL: U, File, FileReader, AbortController, setTimeout: () => 0, clearTimeout() {}, console,
    fetch: async url => { fetches.push(url); return { ok: true, status: 200, headers: { get: () => null }, blob: async () => ({ type: 'image/jpeg', size }) }; } });
  return { KIT: window.WosChat, clicks, fetches, window };
}
const photo = { name: 'IMG_2519.jpg', mime: 'image/jpeg', kind: 'image', url: 'blob:https://box.test/view-copy' };

// owner-correction: humanitylabs-org/wizard-ux#2519 · 2026-12-07 · "Messenger photo bug, "save" is popping up a share sheet"
test('Save of a blob: picture on the 0.10.111 Android app (shareFile only) makes no share call', async () => {
  const shared = [], w = kitWorld({ ua: OLD_APP, nativeApi: { shareFile: (...a) => shared.push(a), shareText: (...a) => shared.push(a) } });
  const r = await w.KIT.saveFile(photo);
  assert.deepEqual(shared, [], 'Save never opens the share sheet on the Android app');
  assert.equal(r, 'update-app', 'it says the app needs an update instead');
  assert.deepEqual(w.clicks, []);
});

test('Save with the original as download goes to the Android download manager, also on the 0.10.111 app', async () => {
  const shared = [], w = kitWorld({ ua: OLD_APP, nativeApi: { shareFile: (...a) => shared.push(a) } });
  const r = await w.KIT.saveFile({ ...photo, download: 'https://box.test/messenger/api/unified/media/%24p1' });
  assert.equal(r, 'downloading');
  assert.deepEqual(w.clicks, [{ href: 'https://box.test/messenger/api/unified/media/%24p1', download: 'IMG_2519.jpg' }], 'the full-size original, by its own address');
  assert.deepEqual(w.fetches, [], 'no bytes read here');
  assert.deepEqual(shared, []);
});

test('the Android app with the Save port writes a blob: picture into Downloads itself', async () => {
  const shared = [], port = savePort();
  const app = OLD_APP.replace('0.10.111', '0.10.112');
  const w = kitWorld({ ua: app, nativeApi: { shareFile: (...a) => shared.push(a) }, port });
  assert.equal('wizardSavePort' in w.window, false, 'the shell keeps the port to itself: a same-origin iframe finds no parent.wizardSavePort');
  assert.equal(await w.KIT.saveFile(photo), 'saved-downloads');
  assert.deepEqual(port.posts, ['save1\ns1\nIMG_2519.jpg\nimage%2Fjpeg\nQUJD']);
  assert.deepEqual(shared, []);
  // a real address still goes to the download manager, never through the port as text
  const p2 = savePort(), v = kitWorld({ ua: app, port: p2 });
  assert.equal(await v.KIT.saveFile({ ...photo, url: '/wizard/attachments/abc' }), 'downloading');
  assert.deepEqual(p2.posts, []);
  // the app could not write it: the viewer says it could not save; Android 9 says saving isn't available
  await assert.rejects(kitWorld({ ua: app, port: savePort('failed') }).KIT.saveFile(photo), /not saved/);
  assert.equal(await kitWorld({ ua: app, port: savePort('unsupported') }).KIT.saveFile(photo), 'unsupported');
  // an app's own frame never takes the port (the app answers only the shell's main frame anyway)
  const framed = kitWorld({ ua: app, port: savePort(), framed: true });
  assert.equal('wizardSavePort' in framed.window, true);
});

test('a picture too big for the Save port fails before its bytes are read', async () => {
  const port = savePort(), w = kitWorld({ ua: OLD_APP, port, size: 65 * 1024 * 1024 });
  await assert.rejects(w.KIT.saveFile(photo), /too big/);
  assert.deepEqual(port.posts, [], 'nothing crosses to the app');
});

test('desktop browser Save of a picture: the bytes are read and downloaded under their name, never claimed as saved (issue 3387)', async () => {
  const w = kitWorld();
  assert.equal(await w.KIT.saveFile({ ...photo, download: 'https://box.test/messenger/api/unified/media/%24p1' }), 'requested');
  assert.deepEqual(w.fetches, ['blob:https://box.test/view-copy']);
  assert.deepEqual(w.clicks, [{ href: 'blob:https://box.test/made', download: 'IMG_2519.jpg' }]);
});

// The shell's viewer keeps an app's `download` address (this Wizard's own http(s) only), so Save gets the original.
function services() {
  const opened = [], location = new URL('https://wizard.example/wizard-os-home/');
  const child = { location: new URL('/messenger/', location), document: {}, addEventListener() {}, postMessage() {} };
  const frame = { tagName: 'IFRAME', src: child.location.href, isConnected: true, contentWindow: child, hasAttribute: () => false, addEventListener() {}, removeEventListener() {} };
  const window = { WizCore: { apps: () => ({ APPS: [{ id: 'messenger', kind: 'wizard', url: '/messenger/' }] }) }, dispatchEvent() {}, WizConfig: {},
    WosChat: { viewer: { open(items, i) { opened.push({ items: items.map(x => ({ ...x })), i }); return true; } } } };
  const source = withServicesParts(read('../web/core/app-services.js'));
  vm.runInNewContext(source, { window, location, URL, addEventListener() {}, setInterval() {}, setTimeout, clearTimeout, document: { hidden: false, readyState: 'loading', addEventListener() {} }, CustomEvent: class {}, navigator: {} });
  window.WizAppServices.attach(frame, { appId: 'messenger', path: '/messenger/', isVisible: () => true });
  return { service: window.WizAppServices.connect(child, {}), opened };
}

test('the viewer keeps the app\'s original address as download; foreign or blob ones are dropped', () => {
  const f = services();
  assert.equal(f.service.media.view([
    { url: 'blob:https://wizard.example/v1', kind: 'image', name: 'a.jpg', download: 'api/unified/media/%24a' },
    { url: 'api/unified/media/%24b?kind=view', kind: 'image', name: 'b.jpg', download: 'https://evil.example/b.jpg' },
    { url: 'api/unified/media/%24c?kind=view', kind: 'image', name: 'c.jpg', download: 'blob:https://wizard.example/c' },
    { url: 'api/unified/media/%24d', kind: 'video', name: 'd.mp4' },
  ], 0), true);
  assert.deepEqual([...f.opened[0].items.map(x => x.download)], ['https://wizard.example/messenger/api/unified/media/%24a', undefined, undefined, undefined]);
  assert.equal(f.opened[0].items[0].url, 'blob:https://wizard.example/v1', 'the copy the app shows is still what opens');
});
