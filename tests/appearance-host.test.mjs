import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../web/core/appearance-host.js', import.meta.url), 'utf8');

test('late skin-package stylesheet invalidates cached Appearance scheme without reloading app', async () => {
  const events = new Map(), messages = [], root = { dataset:{ skin:'obsidian-light' } };
  let scheme = 'dark';
  const f = { src:'https://box.test/apps/habits/', isConnected:true, contentDocument:{}, closest:s => s === '.win' ? { classList:{ add() {}, remove() {} } } : null,
    classList:{ add() {}, remove() {} }, contentWindow:{ location:{ origin:'https://box.test', pathname:'/apps/habits/' }, postMessage:m => messages.push(m) } };
  const document = { documentElement:root, readyState:'loading', querySelectorAll:() => [f],
    addEventListener:(name, fn) => events.set('doc:' + name, fn) };
  const window = { WizCore:{ apps:() => ({ APPS:[{ url:f.src, source:'apps.json' }] }) } };
  vm.runInNewContext(source, { window, WizCore:window.WizCore, document, URL, location:{ origin:'https://box.test' },
    getComputedStyle:() => ({ colorScheme:scheme, getPropertyValue:() => '' }),
    addEventListener:(name, fn) => events.set(name, fn), queueMicrotask });
  events.get('message')({ origin:'https://box.test', source:f.contentWindow, data:{ type:'wizard:appearance:ready', version:1 } });
  assert.equal(messages.at(-1).appearance.colorScheme, 'dark');
  scheme = 'light';
  events.get('doc:load')({ target:{ tagName:'LINK', rel:'stylesheet' } });
  await new Promise(resolve => queueMicrotask(resolve));
  assert.equal(messages.at(-1).appearance.colorScheme, 'light');
  assert.equal(messages.length, 2);
  assert.equal(f.src, 'https://box.test/apps/habits/');
});

test('a page Settings embeds (.st-embed) follows the skin but never marks the Settings window themed', async () => {
  const events = new Map(), messages = [], root = { dataset:{ skin:'obsidian-light' } }, marks = [];
  const win = { classList:{ add:c => marks.push('+' + c), remove:c => marks.push('-' + c) } };
  // Not a registered app path: the shell's own Settings tab built this frame (Settings › Connections).
  const f = { src:'/wizard-os-home/store-install/_connections/?embed=settings', isConnected:true, contentDocument:{},
    closest:s => s === '.st-embed' ? {} : s === '.win' ? win : null,
    contentWindow:{ location:{ origin:'https://box.test', pathname:'/wizard-os-home/store-install/_connections/' }, postMessage:m => messages.push(m) } };
  const other = { ...f, closest:s => s === '.win' ? win : null, contentWindow:{ ...f.contentWindow, postMessage:m => messages.push({ other:m }) } };
  const document = { documentElement:root, readyState:'loading', querySelectorAll:sel => sel.includes('.st-embed iframe') ? [f, other] : [other],
    addEventListener:(name, fn) => events.set('doc:' + name, fn) };
  const window = { WizCore:{ apps:() => ({ APPS:[{ url:'/apps/habits/', source:'apps.json' }] }) } };
  vm.runInNewContext(source, { window, WizCore:window.WizCore, document, URL, location:{ origin:'https://box.test' },
    getComputedStyle:() => ({ colorScheme:'light', getPropertyValue:() => '' }),
    addEventListener:(name, fn) => events.set(name, fn), queueMicrotask });
  events.get('message')({ origin:'https://box.test', source:f.contentWindow, data:{ type:'wizard:appearance:ready', version:1 } });
  const a = messages.at(-1).appearance;
  assert.equal(a.colorScheme, 'light'); assert.equal(a.skin, 'obsidian-light'); assert.equal(a.tokens.canvas, 'transparent');
  events.get('message')({ origin:'https://box.test', source:f.contentWindow, data:{ type:'wizard:appearance:ack', version:1, revision:a.revision } });
  assert.deepEqual(marks, [], 'the Settings window keeps its own look');
  // The same unregistered page outside Settings still gets nothing.
  const n = messages.length;
  events.get('message')({ origin:'https://box.test', source:other.contentWindow, data:{ type:'wizard:appearance:ready', version:1 } });
  assert.equal(messages.length, n);
});

test('the Welcome Bring your AI frame (.wl-embed) takes the skin when it shows a registered app, and marks no window', async () => {
  const events = new Map(), messages = [], root = { dataset:{ skin:'landscapes-light' } }, marks = [];
  const win = { classList:{ add:c => marks.push('+' + c), remove:c => marks.push('-' + c) } };
  const f = { src:'/importer/?embedded=1', isConnected:true, contentDocument:{}, closest:s => s === '.wl-embed' ? {} : s === '.win' ? win : null,
    contentWindow:{ location:{ origin:'https://box.test', pathname:'/importer/' }, postMessage:m => messages.push(m) } };
  const stranger = { ...f, contentWindow:{ location:{ origin:'https://box.test', pathname:'/not-an-app/' }, postMessage:m => messages.push({ stranger:m }) } };
  const document = { documentElement:root, readyState:'loading', querySelectorAll:sel => sel.includes('.wl-embed iframe') ? [f, stranger] : [],
    addEventListener:(name, fn) => events.set('doc:' + name, fn) };
  const window = { WizCore:{ apps:() => ({ APPS:[{ url:'/importer/', source:'apps.json' }] }) } };
  vm.runInNewContext(source, { window, WizCore:window.WizCore, document, URL, location:{ origin:'https://box.test' },
    getComputedStyle:() => ({ colorScheme:'light', getPropertyValue:() => '' }),
    addEventListener:(name, fn) => events.set(name, fn), queueMicrotask });
  events.get('message')({ origin:'https://box.test', source:f.contentWindow, data:{ type:'wizard:appearance:ready', version:1 } });
  const a = messages.at(-1).appearance;
  assert.equal(a.skin, 'landscapes-light'); assert.equal(a.colorScheme, 'light');
  events.get('message')({ origin:'https://box.test', source:f.contentWindow, data:{ type:'wizard:appearance:ack', version:1, revision:a.revision } });
  assert.deepEqual(marks, []);
  const n = messages.length; // an unregistered page in the same frame slot still gets nothing
  events.get('message')({ origin:'https://box.test', source:stranger.contentWindow, data:{ type:'wizard:appearance:ready', version:1 } });
  assert.equal(messages.length, n);
});

// wizard-ux#2523: hosted apps get an opaque panel colour for sheets, menus, toasts and sticky bars, derived from the
// skin base like kit/wizard-tokens.css, so `var(--wz-panel, …)` resolves solid when hosted.
test('the appearance context carries opaque --wz-panel and --wz-panel-raised derived from the skin base', () => {
  const run = (props, createElement) => {
    const events = new Map(), messages = [];
    const f = { src:'https://box.test/apps/habits/', isConnected:true, contentDocument:{}, closest:s => s === '.win' ? { classList:{ add() {}, remove() {} } } : null,
      contentWindow:{ location:{ origin:'https://box.test', pathname:'/apps/habits/' }, postMessage:m => messages.push(m) } };
    const document = { documentElement:{ dataset:{ skin:'nebula' } }, readyState:'loading', querySelectorAll:() => [f], addEventListener:(n, fn) => events.set('doc:' + n, fn), createElement };
    const window = { WizCore:{ apps:() => ({ APPS:[{ url:f.src }] }) } };
    vm.runInNewContext(source, { window, WizCore:window.WizCore, document, URL, location:{ origin:'https://box.test' },
      getComputedStyle:() => ({ colorScheme:'dark', getPropertyValue:k => props[k] || '' }), addEventListener:(n, fn) => events.set(n, fn), queueMicrotask });
    events.get('message')({ origin:'https://box.test', source:f.contentWindow, data:{ type:'wizard:appearance:ready', version:1 } });
    return messages.at(-1).appearance.tokens;
  };
  const plain = run({ '--bg':'#05030c', '--ink':'#f3efff' });
  assert.equal(plain.panel, 'color-mix(in srgb, #f3efff 10%, #05030c)', 'the kit recipe: 10% ink over the skin base');
  assert.equal(plain['panel-raised'], 'color-mix(in srgb, #f3efff 14%, #05030c)');
  assert.equal(plain.canvas, 'transparent', 'the canvas stays the window glass');
  // With a canvas the colour is resolved to one solid colour; a see-through skin base loses its alpha first.
  const asked = [], px = v => /^rgba\(5,3,12/.test(v) ? [5, 3, 12, 128] : / 10%, /.test(v) ? [29, 27, 36, 255] : / 14%, /.test(v) ? [38, 36, 45, 255] : null;
  const canvas = () => ({ getContext:() => { let fill = ''; return { set fillStyle(v) { asked.push(v); if (px(v) || /^(black|white)$/.test(v)) fill = v; }, get fillStyle() { return fill; }, clearRect() {}, fillRect() {}, getImageData:() => ({ data:px(fill) || [0, 0, 0, 255] }) }; } });
  const solid = run({ '--bg':'rgba(5,3,12,.5)', '--ink':'#f3efff' }, canvas);
  assert.equal(solid.panel, 'color(srgb 0.1137 0.1059 0.1412)'); assert.equal(solid['panel-raised'], 'color(srgb 0.149 0.1412 0.1765)');
  assert.ok(asked.includes('color-mix(in srgb, #f3efff 10%, color(srgb 0.0196 0.0118 0.0471))'), 'mixed over the base with its alpha dropped');
});

// One app frame (wizard-ux issue 2544, switch wizard/app-frame): an app is told Wizard draws its header only in a window
// that has one; edge to edge (immersive) the shell draws none, so the app keeps its own title and Search.
test('frame: true reaches an app only with the switch on and only in a window, never edge to edge', () => {
  const run = ({ on, immersive }) => {
    const events = new Map(), messages = [], root = { dataset:{ skin:'nebula' } };
    const f = { src:'https://box.test/messenger/', isConnected:true, contentDocument:{}, classList:{ add() {}, remove() {} },
      closest:s => s === '.win' ? { classList:{ add() {}, remove() {} } } : s.includes('.device.immersive') ? (immersive ? {} : null) : null,
      contentWindow:{ location:{ origin:'https://box.test', pathname:'/messenger/' }, postMessage:m => messages.push(m) } };
    const document = { documentElement:root, readyState:'loading', querySelectorAll:() => [f], addEventListener:(name, fn) => events.set('doc:' + name, fn) };
    const window = { WizCore:{ apps:() => ({ APPS:[{ url:f.src, source:'apps.json' }] }) }, WizAppServices:{ frame:() => on } };
    vm.runInNewContext(source, { window, WizCore:window.WizCore, document, URL, location:{ origin:'https://box.test' },
      getComputedStyle:() => ({ colorScheme:'dark', getPropertyValue:() => '' }), addEventListener:(name, fn) => events.set(name, fn), queueMicrotask });
    events.get('message')({ origin:'https://box.test', source:f.contentWindow, data:{ type:'wizard:appearance:ready', version:1 } });
    const a = messages.at(-1).appearance; return [a.presentation, a.frame === true];
  };
  assert.deepEqual(run({ on:true, immersive:false }), ['window', true]);
  assert.deepEqual(run({ on:true, immersive:true }), ['immersive', false]);
  assert.deepEqual(run({ on:false, immersive:false }), ['window', false]);
});
