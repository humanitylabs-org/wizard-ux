// Browser owner boundary, sandboxed app frames (wizard-os#133): web/core/browser-boundary.js (shell) and
// web/core/browser-boundary-client.js (app), talking through a fake postMessage bus with real origin/source checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deskWorld, layout as aiAppsLayout } from './fixtures/ai-apps-world.mjs';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { withAppParts } from './fixtures/app-parts.mjs';
import { withShellParts } from './fixtures/shell-parts.mjs';
import { withWebParts } from './fixtures/web-parts.mjs';
import { appClient } from './fixtures/app-client-harness.mjs';
import { withServicesParts } from './fixtures/app-services-parts.mjs';

const read = p => withShellParts(withWebParts(readFileSync(new URL('../' + p, import.meta.url), 'utf8')));
const SHELL_SRC = read('web/core/browser-boundary.js');
const CLIENT_SRC = read('web/core/browser-boundary-client.js');
const FIELD_SRC = read('web/core/focused-field.js');
const ORIGIN = 'https://box.example.ts.net';
const tick = () => new Promise(r => setTimeout(r, 0));
const clone = v => JSON.parse(JSON.stringify(v));

function listeners() {
  const map = new Map();
  return {
    add: (type, fn) => { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); },
    remove: (type, fn) => map.get(type)?.delete(fn),
    clear: () => map.clear(),
    fire: (type, e) => { for (const fn of [...(map.get(type) || [])]) fn(e); },
  };
}
function classes() { const s = new Set(); return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c) }; }

function shell({ on = true } = {}) {
  const ev = listeners(), log = [];
  const g = { setTimeout, clearTimeout, crypto: globalThis.crypto, JSON, console, Promise, Object, String, Map, Set };
  g.window = g; g.top = g; g.URL = URL; g.location = { href: ORIGIN + '/wizard-os-home/', origin: ORIGIN };
  g.WizShellBoundary = on ? { on: true } : undefined;
  g.addEventListener = ev.add; g.removeEventListener = ev.remove;
  g.document = { activeElement: null };
  g.WizAppearance = { sync: () => log.push('appearance-sync') };
  vm.createContext(g);
  vm.runInContext(SHELL_SRC, g);
  return { g, ev, log, B: g.WizBrowserBoundary };
}

// An app document inside a frame. sandbox: the attribute value (null = no sandbox attribute).
function frame(sh, { sandbox = 'allow-scripts allow-forms allow-downloads', client = true, mac = false } = {}) {
  const app = listeners(), sent = [], win = { cls: classes() };
  const fev = listeners(), doc = listeners();
  const a = { setTimeout, clearTimeout, crypto: globalThis.crypto, JSON, console, Promise, Object, String, Map, Set, Error };
  a.window = a; a.origin = 'null';
  if (mac) a.navigator = { platform: 'MacIntel' };
  a.location = { origin: ORIGIN, href: ORIGIN + '/notes/' };
  a.addEventListener = app.add; a.removeEventListener = app.remove;
  a.InputEvent = class { constructor(type, init) { this.type = type; Object.assign(this, init); } };
  a.document = { activeElement: null, addEventListener: doc.add };
  // App -> shell. Origin is opaque, so the shell sees 'null'; the client must address the shell's real origin.
  a.parent = { postMessage(data, target) {
    sent.push({ data: clone(data), target });
    if (target !== ORIGIN) return;
    queueMicrotask(() => sh.ev.fire('message', { source: a, origin: 'null', data: clone(data) }));
  } };
  // Shell -> app.
  a.postMessage = (data, target) => {
    sh.log.push({ to: 'app', op: data.op, target });
    queueMicrotask(() => app.fire('message', { source: a.parent, origin: ORIGIN, data: clone(data) }));
  };
  vm.createContext(a);
  const attrs = new Map(sandbox === null ? [] : [['sandbox', sandbox]]);
  const el = {
    tagName: 'IFRAME', isConnected: true, contentWindow: a,
    hasAttribute: n => attrs.has(n), getAttribute: n => attrs.get(n) ?? null, setAttribute: (n, v) => attrs.set(n, v),
    addEventListener: fev.add, removeEventListener: fev.remove,
    closest: sel => (sel === '.win' ? { classList: win.cls } : null),
    getClientRects: () => [1],
  };
  if (client) vm.runInContext(CLIENT_SRC, a);
  return { a, el, app, sent, win, doc, load: () => fev.fire('load', {}) };
}

test('off: without the box switch nothing is defined and frames are untouched', () => {
  const sh = shell({ on: false });
  assert.equal(sh.B, undefined);
});

test('a frame shell page never turns the boundary on', () => {
  const ev = listeners();
  const g = { WizShellBoundary: { on: true }, addEventListener: ev.add, document: {} };
  g.window = g; g.top = {};
  vm.createContext(g); vm.runInContext(SHELL_SRC, g);
  assert.equal(g.WizBrowserBoundary, undefined);
});

test('on: frames are sandboxed without same-origin, and only such frames attach', () => {
  const sh = shell();
  assert.equal(sh.B.enabled, true);
  assert.match(sh.B.frameAttributes(), /^sandbox="[^"]*allow-scripts[^"]*"$/);
  assert.doesNotMatch(sh.B.frameAttributes(), /allow-same-origin|allow-top-navigation|allow-popups-to-escape/);
  const same = frame(sh, { sandbox: 'allow-scripts allow-same-origin', client: false });
  sh.B.attach(same.el);
  assert.equal(sh.B.owns(same.el), false, 'a same-origin sandbox is no boundary: not attached');
  // An unsandboxed app page (not one of the shell's own pages) is reloaded sandboxed, then attached.
  const bare = frame(sh, { sandbox: null, client: false });
  bare.a.location.pathname = '/notes/';
  sh.B.attach(bare.el);
  assert.equal(bare.el.getAttribute('sandbox'), 'allow-scripts allow-forms allow-downloads');
  assert.equal(sh.B.owns(bare.el), true);
  const f = frame(sh, { client: false });
  sh.B.attach(f.el);
  assert.equal(sh.B.owns(f.el), true);
});

test('hello / ready on a per-load channel; the theme follows and is acked', async () => {
  const sh = shell(), f = frame(sh);
  const applied = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false, onTheme: a => { applied.push(a.revision); return true; } });
  sh.B.attach(f.el);
  await tick();
  assert.ok(f.a.WizBoundaryClient.ready, 'the client answered a hello');
  assert.ok(sh.log.filter(x => x.to === 'app').every(x => x.target === '*'), 'an opaque frame is addressed with *');
  assert.ok(f.sent.every(m => m.target === ORIGIN), 'the app addresses the shell origin, never *');
  sh.B.theme(f.el, { revision: 7, colorScheme: 'dark' });
  await tick();
  assert.deepEqual(applied, [7]);
  assert.equal(f.win.cls.contains('wz-themed'), true, 'themed only after the app acknowledged the revision');
  // A reload gets a new channel, drops the marker and re-sends the last theme on ready.
  const before = f.sent.filter(m => m.data.op === 'ready').at(-1).data.channel;
  f.load(); assert.equal(f.win.cls.contains('wz-themed'), false);
  await tick();
  const after = f.sent.filter(m => m.data.op === 'ready').at(-1).data.channel;
  assert.notEqual(after, before);
  assert.deepEqual(applied, [7, 7]);
  assert.ok(sh.log.includes('appearance-sync'));
});

test('skin layer: the shell\'s skin stylesheets and My skin travel with the theme, also again after a reload', async () => {
  const sh = shell(), f = frame(sh);
  const got = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false, onTheme: (a, layer) => { got.push(clone(layer)); return true; } });
  sh.B.attach(f.el);
  await tick();
  const layer = { sheets: ['/wizard-os-home/core/skins.css', '/wizard-os-home/skins/grove/skin.css?v=3'], mine: '.wz-btn{border-radius:0}' };
  sh.B.theme(f.el, { revision: 3, colorScheme: 'dark' }, layer);
  await tick();
  assert.deepEqual(got, [layer]);
  f.load(); await tick();
  assert.deepEqual(got, [layer, layer], 'a reloaded app gets the same layer with the theme');
  sh.B.theme(f.el, { revision: 4, colorScheme: 'dark' });
  await tick();
  assert.equal(got.at(-1), null, 'no layer sent means none');
});

test('Back: handled stays in the app, atRoot runs the shell step, a timeout stays put', async () => {
  const sh = shell(), f = frame(sh);
  let canBack = true; const steps = [];
  f.a.WizBoundaryClient.connect({ onBack: () => { if (canBack) { steps.push('app'); return true; } return false; } });
  assert.equal(sh.B.back(f.el, () => steps.push('shell')), 'stay', 'not attached yet');
  sh.B.attach(f.el); await tick();
  assert.equal(sh.B.back(f.el, () => steps.push('shell')), 'pending');
  assert.equal(sh.B.back(f.el, () => steps.push('shell')), 'pending', 'a second press while waiting is not a second step');
  await tick(); await tick();
  assert.deepEqual(steps, ['app']);
  canBack = false;
  sh.B.back(f.el, () => steps.push('shell')); await tick(); await tick();
  assert.deepEqual(steps, ['app', 'shell']);
  // No client answering: the shell never guesses.
  f.a.WizBoundaryClient.connect({});
  sh.B.back(f.el, () => steps.push('shell')); await tick(); await tick();
  assert.deepEqual(steps, ['app', 'shell'], 'refused is neither handled nor at root');
});

test('Home (wizard-ux issue 1332): one ask, the app\'s own first view; an older app (refused) gets one Back', async () => {
  const sh = shell(), f = frame(sh);
  const steps = [];
  f.a.WizBoundaryClient.connect({ onBack: () => { steps.push('back'); return true; }, onHome: () => { steps.push('home'); return true; } });
  assert.equal(sh.B.home(f.el), 'stay', 'not attached yet');
  sh.B.attach(f.el); await tick();
  assert.equal(sh.B.home(f.el), 'pending');
  assert.equal(sh.B.home(f.el), 'pending', 'a second tap while waiting is not a second ask');
  await tick(); await tick();
  assert.deepEqual(steps, ['home'], 'the app went home itself, no Back step');
  // an app on a WizardApp without Home: the client refuses, and the shell asks for today's one Back
  f.a.WizBoundaryClient.connect({ onBack: () => { steps.push('back'); return true; } });
  sh.B.home(f.el); await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(steps, ['home', 'back']);
});

test('an app without the client is notReady (the shell keeps its own Back steps)', async () => {
  const sh = shell(), f = frame(sh, { client: false });
  sh.B.attach(f.el); await tick();
  assert.equal(sh.B.back(f.el, () => {}), 'notReady');
});

test('messages from anything but the frame on its current channel are ignored', async () => {
  const sh = shell(), f = frame(sh), other = frame(sh);
  const steps = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el); await tick();
  const channel = f.sent.filter(m => m.data.op === 'ready').at(-1).data.channel;
  // A forged reply: same-origin page (origin not null), another window, or a stale channel.
  sh.B.back(f.el, () => steps.push('shell'));
  const id = sh.log.length; // the back ask went out; forge answers before the real one lands
  sh.ev.fire('message', { source: f.a, origin: ORIGIN, data: { type: 'wizard:boundary', version: 1, channel, op: 'ready' } });
  sh.ev.fire('message', { source: other.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel, op: 'reply', id: 'wb-1', status: 'atRoot' } });
  sh.ev.fire('message', { source: f.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel: 'old', op: 'reply', id: 'wb-1', status: 'atRoot' } });
  assert.ok(id > 0);
  await tick(); await tick();
  assert.deepEqual(steps, ['shell'], 'only the real answer (atRoot from the app itself) counted, once');
  // The client ignores a hello that is not from its parent at the shell origin.
  const c = frame(sh);
  c.app.fire('message', { source: {}, origin: ORIGIN, data: { type: 'wizard:boundary', version: 1, op: 'hello', channel: 'x' } });
  c.app.fire('message', { source: c.a.parent, origin: 'https://evil.example', data: { type: 'wizard:boundary', version: 1, op: 'hello', channel: 'x' } });
  assert.equal(c.a.WizBoundaryClient.ready, false);
});

test('field insertion: pinned field gets the text once, a field typed in meanwhile is stale', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  const input = (value = 'hello', at = 5) => {
    const ev = listeners(), el = { isConnected: true, value, selectionStart: at, selectionEnd: at, disabled: false, readOnly: false,
      matches: () => true, closest: () => null, addEventListener: ev.add, removeEventListener: ev.remove,
      setRangeText(t, s, e) { this.value = this.value.slice(0, s) + t + this.value.slice(e); }, dispatchEvent: e => ev.fire(e.type, e), fire: ev.fire };
    return el;
  };
  sh.B.attach(f.el); await tick();
  const el = input(); f.a.document.activeElement = el;
  assert.equal(await sh.B.pinField(f.el), null, 'only the focused frame');
  sh.g.document.activeElement = f.el;
  const pin = await sh.B.pinField(f.el);
  assert.ok(pin);
  assert.equal(await pin.insert('world'), true);
  assert.equal(el.value, 'hello world');
  assert.equal(await pin.insert('again'), false, 'one insert per pin');
  const el2 = input('abc', 3); f.a.document.activeElement = el2;
  const pin2 = await sh.B.pinField(f.el);
  el2.value = 'abcd'; el2.fire('input', {});
  assert.equal(await pin2.insert('x'), false);
  assert.equal(el2.value, 'abcd');
});

test('client requests: only the served methods, and it waits for the first hello', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  await assert.rejects(f.a.WizBoundaryClient.request('orb.set', {}), e => e.code === 'unavailable');
  const r = f.a.WizBoundaryClient.request('ready', null, 2000);
  sh.B.attach(f.el);
  assert.deepEqual(clone(await r), { version: 1, hosted: true });
});

test('badge and title bar: served by the one registered server; taps come back; a reload clears and the app re-sends', async () => {
  const sh = shell(), f = frame(sh);
  const taps = [], calls = [], resets = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false, onTool: d => taps.push(clone(d)) });
  sh.B.attach(f.el);
  await tick();
  // No server yet: closed like any other service.
  await assert.rejects(f.a.WizBoundaryClient.request('badge.set', { n: 1 }, 2000), e => e.code === 'unavailable');
  assert.equal(sh.B.serve((el, method, args) => { calls.push([el === f.el, method, clone(args)]); if (args?.bad) throw new Error('Invalid title-bar tool'); return method === 'titlebar.set' ? true : { leak: 1 }; }), true);
  assert.equal(sh.B.serve(() => true), false, 'only one server, registered once');
  sh.B.onReset(el => resets.push(el === f.el));
  assert.equal(await f.a.WizBoundaryClient.request('badge.set', { n: 3 }, 2000), null, 'only a boolean ever crosses back');
  assert.equal(await f.a.WizBoundaryClient.request('titlebar.set', { tools: [{ id: 'older', kind: 'button' }] }, 2000), true);
  await assert.rejects(f.a.WizBoundaryClient.request('titlebar.set', { bad: true }, 2000), e => e.code === 'refused' && /Invalid/.test(e.message));
  await assert.rejects(f.a.WizBoundaryClient.request('orb.set', {}, 2000), e => e.code === 'unavailable');
  // Sharing out needs the browser's transient user activation (a real tap in the app); this shell has none.
  await assert.rejects(f.a.WizBoundaryClient.request('share.text', { text: 'x' }, 2000), e => e.code === 'refused' && /tap/.test(e.message));
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [[true, 'badge.set'], [true, 'titlebar.set'], [true, 'titlebar.set']]);
  // A tap: only to this frame, only on its current channel, only a tool id (and a picker value).
  assert.equal(sh.B.tool(f.el, 'older'), true);
  assert.equal(sh.B.tool(f.el, 'date', 'b'), true);
  assert.equal(sh.B.tool(f.el, 'Not An Id'), false);
  // wizard-messenger issue 828: a tab hold carries the held tab's rect (numbers only; anything else is left out).
  assert.equal(sh.B.tool(f.el, '--tab-hold', 'unread', { x: 176, y: 712, width: 164, height: 36, extra: 'no' }), true);
  assert.equal(sh.B.tool(f.el, '--tab-hold', 'unread', { x: 'a', y: 1, width: 2, height: 3 }), true);
  await tick();
  assert.deepEqual(taps, [{ id: 'older' }, { id: 'date', value: 'b' }, { id: '--tab-hold', value: 'unread', rect: { x: 176, y: 712, width: 164, height: 36 } }, { id: '--tab-hold', value: 'unread' }]);
  // A reload: the shell clears that window's tools (reset) and the app sends its last badge and title bar again.
  calls.length = 0; resets.length = 0;
  f.load();
  await tick(); await tick();
  assert.deepEqual(resets, [true]);
  assert.deepEqual(calls.map(c => c[1]).sort(), ['badge.set', 'titlebar.set']);
  const again = calls.find(c => c[1] === 'titlebar.set')[2];
  assert.equal(again.bad, true, 'the last title bar the app asked for');
  assert.equal(again.base, 'https://box.example.ts.net/notes/', 'with the page\'s own address as the base for relative links');
  // A detached frame gets no taps.
  sh.B.attach(f.el)(); assert.equal(sh.B.tool(f.el, 'older'), false);
});

// Timers of the shell code run in these tests never hold the test process open.
const quiet = (f, ms, ...a) => { const t = setTimeout(f, ms, ...a); t.unref?.(); return t; };
const sliceFn = (src, start, end = '\n  }\n') => { const i = src.indexOf(start); assert.ok(i >= 0, start); const j = src.indexOf(end, i); assert.ok(j > i, start); return src.slice(i, j + end.length); };

test('wiring: pages load the boundary right after shell-token.js; app frames get the sandbox only when it is on', async () => {
  for (const page of ['web/index.html', 'web/desktop.html']) {
    // the scripts the browser runs, in the parsed page's document order
    const doc = createDocument(); doc.documentElement.innerHTML = read(page).replace(/^<!doctype html>/i, '');
    const order = doc.querySelectorAll('script[src]').map(e => e.getAttribute('src').split('?')[0]);
    const at = n => { const i = order.indexOf(n); assert.ok(i >= 0, `${page} runs ${n}`); return i; };
    assert.ok(at('core/browser-boundary.js') > at('core/shell-token.js'), `${page}: the boundary after shell-token.js`);
    assert.ok(at('core/browser-boundary.js') < at('core/appearance-host.js') && at('core/browser-boundary.js') < at('core/app-services.js'), page);
  }
  // The phone's and the desktop's real app-frame markup (app-frame.js renderFrameCore, desktop-resize.js bodyHtml),
  // with the real boundary's frame attributes when it is on.
  const sh = shell(), esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const render = (on, which) => {
    const window = { WizBrowserBoundary: on ? sh.B : undefined, WosOwnViews: null, WizReach: {} };
    const ctx = vm.createContext({ window, esc, ico: () => '', MOD: '⌥', listW: () => 300, appOf: () => ({ id: 'notes', name: 'Notes', url: '/notes/' }) });
    if (which === 'phone') { vm.runInContext(sliceFn(read('web/app-frame.js'), '  function renderFrameCore(w, a) {') + '\nthis.html = w => renderFrameCore(w, { id: "notes", name: "Notes", url: "/notes/" });', ctx); }
    else vm.runInContext(sliceFn(read('web/desktop/desktop-resize.js'), '  function bodyHtml(w) {') + '\nthis.html = bodyHtml;', ctx);
    return ctx.html({ app: 'frame', appId: 'notes', url: '/notes/' });
  };
  for (const which of ['phone', 'desktop']) {
    const on = render(true, which), off = render(false, which);
    const tag = h => /<iframe [^>]*>/.exec(h)[0];
    assert.match(tag(on), /\bsandbox="allow-scripts[^"]*"/, `${which}: a sandboxed app frame with the boundary on`);
    assert.ok(!/allow-same-origin/.test(tag(on)), `${which}: never same-origin under the boundary`);
    assert.doesNotMatch(tag(off), /\bsandbox=/, `${which}: untouched with it off`);
    assert.match(tag(off), /src="\/notes\/"/);
  }
  // app-services.js hands a sandboxed frame's attach and Back to the boundary.
  const calls = [], location = new URL(ORIGIN + '/wizard-os-home/');
  const child = { location: new URL('/notes/', location), document: {}, addEventListener() {}, postMessage() {} };
  const el = { tagName: 'IFRAME', src: child.location.href, isConnected: true, contentWindow: child, hasAttribute: () => true, getAttribute: () => 'allow-scripts', addEventListener() {}, removeEventListener() {} };
  const window = { WizCore: { apps: () => ({ APPS: [{ id: 'notes', kind: 'wizard', url: '/notes/' }] }) }, dispatchEvent() {},
    WizBrowserBoundary: { enabled: true, attach: (f, o) => { calls.push(['attach', o.home]); return () => calls.push(['detach']); }, owns: f => f === el, back: (f, onRoot) => (calls.push(['back', typeof onRoot]), 'pending') } };
  vm.runInNewContext(withServicesParts(read('web/core/app-services.js')), { window, location, URL, addEventListener() {}, setInterval() {}, setTimeout: quiet, clearTimeout,
    document: { hidden: false, readyState: 'loading', addEventListener() {} }, CustomEvent: class {}, navigator: {} });
  const detach = window.WizAppServices.attach(el, { appId: 'notes', path: '/notes/', isVisible: () => true });
  assert.deepEqual(clone(calls), [['attach', '/notes/']], 'attached through the boundary, with the app\'s home');
  assert.equal(window.WizAppServices.back(el, () => {}), 'pending'); assert.deepEqual(clone(calls.at(-1)), ['back', 'function']);
  // Home (wizard-ux issue 1332): a boundary without it is unsupported (the layout steps Back instead)
  assert.equal(window.WizAppServices.home(el), 'unsupported');
  detach(); assert.deepEqual(clone(calls.at(-1)), ['detach']);
  // The app SDK in a sandboxed (opaque) frame loads the boundary client; a same-origin one does not.
  const scripts = c => c.ctx.document.head.children.map(n => n.src);
  assert.ok(scripts(appClient({ opaque: true })).includes('/wizard-os-home/core/browser-boundary-client.js'));
  assert.ok(!scripts(appClient()).includes('/wizard-os-home/core/browser-boundary-client.js'));
});

// A text input inside the app document (the fake client document).
function appInput(value = 'hello', at = value.length) {
  const ev = listeners();
  return { tagName: 'INPUT', type: 'text', isConnected: true, value, selectionStart: at, selectionEnd: at, disabled: false, readOnly: false,
    matches: () => true, closest: () => null, addEventListener: ev.add, removeEventListener: ev.remove,
    setRangeText(t, s, e) { this.value = this.value.slice(0, s) + t + this.value.slice(e); }, dispatchEvent: e => ev.fire(e.type, e), fire: ev.fire };
}
// The shell's shared dictation (core/focused-field.js) wired to the boundary, the way app.js / desktop.js create it.
function shellFields(sh, frames, admit = () => true) {
  vm.runInContext(FIELD_SRC, sh.g);
  const top = { activeElement: null, location: { href: 'https://box/' }, addEventListener() {},
    defaultView: { addEventListener() {}, MutationObserver: class { observe() {} } } };
  sh.g.document = top;
  const changes = [];
  const F = sh.g.WizCore.focusedField.create({ document: top, frames, admit, onChange: c => changes.push(!!c), boundary: () => sh.B });
  return { F, top, changes };
}

test('dictation: a sandboxed app reports field focus as booleans only; the orb offers dictation and the words land', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el); await tick();
  const { F, top, changes } = shellFields(sh, () => [f.el]);
  top.activeElement = f.el;
  assert.equal(F.refresh(), null, 'no field focused in the app yet');
  const el = appInput('note'); f.a.document.activeElement = el;
  f.doc.fire('focusin', {}); await tick();
  const report = f.sent.filter(m => m.data.op === 'field.focus').at(-1).data;
  assert.deepEqual(Object.keys(report).sort(), ['channel', 'editable', 'op', 'type', 'typing', 'version'], 'only two booleans leave the app');
  assert.equal(report.editable, true);
  assert.equal(report.typing, true, 'and that it opens a keyboard (wizard-ux issue 3454)');
  assert.equal(sh.B.fieldState(f.el).typing, true);
  assert.equal(changes.at(-1), true, 'the shell repainted on the app report');
  assert.equal(F.current.remote, true);
  // The orb takes the press (keyboard focus on a shell control): the remembered field still counts.
  const seal = F.capture();
  assert.ok(seal && seal.remote);
  const done = F.insert(seal, 'world');
  seal.release(); // callers release right after insert; a sandboxed insert finishes first
  assert.equal(await done, true);
  assert.equal(el.value, 'note world');
  assert.equal(await F.insert(seal, 'again'), false, 'one insert per seal');
});

test('dictation: a reload, a field typed in meanwhile, or an unadmitted window never gets the words', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el); await tick();
  let admitted = true;
  const { F, top } = shellFields(sh, () => [f.el], () => admitted);
  top.activeElement = f.el;
  let el = appInput('a'); f.a.document.activeElement = el; f.doc.fire('focusin', {}); await tick();
  // Typed in meanwhile: stale.
  let seal = F.capture(); await seal.pin; el.value = 'ab'; el.fire('input', {});
  assert.equal(await F.insert(seal, 'x'), false); assert.equal(el.value, 'ab');
  // The app document reloads: the seal belongs to the old document.
  el = appInput('c'); f.a.document.activeElement = el; f.doc.fire('focusin', {}); await tick();
  seal = F.capture(); f.load(); await tick();
  assert.equal(await F.insert(seal, 'x'), false); assert.equal(el.value, 'c');
  // Another window has focus now (admit says no).
  f.doc.fire('focusin', {}); await tick();
  seal = F.capture(); admitted = false;
  assert.equal(await F.insert(seal, 'x'), false); assert.equal(el.value, 'c');
  admitted = true;
  // Focus left the app's field: nothing to dictate into.
  f.a.document.activeElement = null; f.doc.fire('focusin', {}); await tick();
  assert.equal(F.refresh(), null);
  // Another frame has the focus: it never borrows this frame's field.
  f.a.document.activeElement = el; f.doc.fire('focusin', {}); await tick();
  top.activeElement = { tagName: 'IFRAME' };
  assert.equal(await sh.B.pinField(f.el), null);
});

// A rich-text (contenteditable) region in the app document: a focused inner node belongs to its editable root.
function appRich(html = 'note') {
  const ev = listeners(), text = { nodeType: 3, data: html };
  const root = { isConnected: true, isContentEditable: true, innerHTML: html, parentElement: { isContentEditable: false },
    matches: () => false, closest: () => null, contains: n => n === text || n === root || n === inner,
    addEventListener: ev.add, removeEventListener: ev.remove, dispatchEvent: e => ev.fire(e.type, e), fire: ev.fire, focus() {} };
  const inner = { isConnected: true, isContentEditable: true, parentElement: root, matches: () => false, closest: () => null };
  const range = { startContainer: text, endContainer: text, startOffset: html.length, cloneRange() { return this; } };
  return { root, inner, text, range };
}
function richDoc(f, r, { selection = true, typed = null } = {}) {
  const d = f.a.document, edits = [];
  d.body = {};
  d.getSelection = () => ({ rangeCount: selection ? 1 : 0, getRangeAt: () => r.range, removeAllRanges() {}, addRange() {} });
  d.execCommand = (cmd, _, t) => { edits.push([cmd, t]); r.text.data += t; r.root.innerHTML = r.text.data; return true; };
  return edits;
}

test('dictation: a rich-text region in a sandboxed app is offered and the words land once at the caret', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el); await tick();
  const { F, top } = shellFields(sh, () => [f.el]);
  top.activeElement = f.el;
  const r = appRich('note'), edits = richDoc(f, r);
  f.a.document.activeElement = r.inner; f.doc.fire('focusin', {}); await tick();
  assert.equal(f.sent.filter(m => m.data.op === 'field.focus').at(-1).data.editable, true, 'a contenteditable counts as a field');
  const seal = F.capture();
  const done = F.insert(seal, 'world'); seal.release();
  assert.equal(await done, true);
  assert.deepEqual(edits, [['insertText', ' world']], 'through the browser\'s own editing, with a space against the word');
  assert.equal(r.root.innerHTML, 'note world');
  // Changed meanwhile (an editor's own update or typing): stale, nothing lands.
  const seal2 = F.capture(); await seal2.pin; r.text.data += '!'; r.root.innerHTML = r.text.data;
  assert.equal(await F.insert(seal2, 'x'), false); assert.equal(r.root.innerHTML, 'note world!');
  // No caret inside the region: refused at the pin.
  const r3 = appRich('b'); richDoc(f, r3, { selection: false });
  f.a.document.activeElement = r3.root; f.doc.fire('focusin', {}); await tick();
  assert.equal(await sh.B.pinField(f.el), null);
  // A region that opts out is never offered.
  const r4 = appRich('c'); r4.root.closest = () => ({}); r4.inner.closest = () => ({});
  f.a.document.activeElement = r4.inner; f.doc.fire('focusin', {}); await tick();
  assert.equal(f.sent.filter(m => m.data.op === 'field.focus').at(-1).data.editable, false);
});

test('dictation wiring: phone and desktop await the insert (a sandboxed insert answers later)', async () => {
  const later = v => new Promise(r => setTimeout(() => r(v), 5));
  // Phone (app-transcribe.js, the real part): a later "not inserted" keeps the words, a later "inserted" finishes.
  for (const answer of [false, true]) {
    const log = [], window = { WizCore: {}, WosCancelled: { retainWeb: async () => (log.push('retained'), true) }, WizConfig: { transcribe: async () => ({ text: 'hello there' }), voicePrompt: () => '' } };
    vm.runInNewContext(read('web/app-transcribe.js'), { window, setTimeout: quiet, clearTimeout, AbortController, Blob, Promise, String });
    const V = { captureEpoch: 1, acc: 2000, field: { release: () => log.push('release') } };
    const T = window.WizCore.appParts.transcribe({ V, FIELDS: { insert: () => later(answer) }, OUTBOX: { TRANSCRIBE_TIMEOUT_MS: 1000, remove: async () => {} }, recDone: () => log.push('done'),
      setVoice: v => log.push('voice:' + v), showDictationCopy: () => log.push('copy'), toast() {}, txHide: () => log.push('hide') });
    await T.transcribeDictation([new Blob(['x'.repeat(2000)])], 'n1');
    assert.deepEqual(log, answer ? ['release', 'done', 'voice:idle', 'hide'] : ['release', 'retained', 'done', 'voice:idle', 'copy'], `phone, inserted=${answer}`);
  }
  // Desktop (desktop.js dictate): a later "not inserted" falls back to the clipboard instead of claiming it landed.
  const desktop = read('web/desktop/desktop.js');
  for (const answer of [false, true]) {
    const copied = [], removed = [];
    const ctx = vm.createContext({ VOICE: { state: 'listen', finish: async () => ({ blob: {}, captureId: 'c' }) }, CHATS: { incognitoActive: () => false }, focused: () => null, document: { activeElement: null },
      dictationFinishing: false, vMode: 'dictate', dictTarget: { release() {} }, toast() {}, clip: s => s, fields: () => ({ insert: () => later(answer) }), navigator: { clipboard: { writeText: async t => copied.push(t) } },
      window: { WosOutbox: { retainDictation: async () => ({ id: 't1' }), transcribeDictation: async () => ({ text: 'hello there', durable: true, id: 't1' }), remove: id => removed.push(id) } } });
    vm.runInContext(sliceFn(desktop, "  async function dictate(action = 'toggle') {").replace("async function dictate", "var dictationFinishing = false, vMode = 'dictate', dictTarget = { release() {} };\nasync function dictate") + '\nthis.dictate = dictate;', ctx);
    assert.equal(await ctx.dictate(), answer ? 'inserted' : 'copied', `desktop, inserted=${answer}`);
    assert.deepEqual(copied, answer ? [] : ['hello there']);
  }
});

// Desktop keys and clicks from a sandboxed app (Esc, ⌥ chords, click-to-focus).
function keyEvent(init) {
  const e = { altKey: false, shiftKey: false, metaKey: false, ctrlKey: false, repeat: false, isComposing: false, keyCode: 0, ...init, prevented: false, stopped: false };
  e.preventDefault = () => { e.prevented = true; }; e.stopImmediatePropagation = () => { e.stopped = true; };
  return e;
}
async function keyed({ activation = true, mac = false } = {}) {
  const sh = shell(), f = frame(sh, { mac }), got = [];
  sh.g.navigator = { userActivation: { isActive: activation } };
  sh.g.document.activeElement = f.el; sh.g.document.hasFocus = () => true;
  sh.B.keys(['KeyN', 'KeyW', 'Minus', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Digit1']);
  sh.B.onInput((fr, ev) => got.push({ same: fr === f.el, ...ev }));
  f.a.WizBoundaryClient.connect({});
  sh.B.attach(f.el); await tick();
  return { sh, f, got, press: async (init, type = 'keydown') => { const e = keyEvent(init); f.app.fire(type, e); await tick(); await tick(); return e; } };
}

test('keys: Esc and the named ⌥ codes are taken from the app page and reach the shell; other keys never leave the app', async () => {
  const { f, got, press } = await keyed();
  const esc = await press({ key: 'Escape', code: 'Escape' });
  assert.equal(esc.prevented && esc.stopped, true, 'Esc is the shell\'s Back, as before the boundary');
  const n = await press({ key: '˜', code: 'KeyN', altKey: true });
  assert.equal(n.prevented, true, '⌥N is the shell\'s: the app page never types its dead key');
  const e = await press({ key: '´', code: 'KeyE', altKey: true });
  assert.equal(e.prevented, false, 'an unnamed ⌥ letter stays the app\'s alone (accents, the app\'s own ⌥ keys)');
  const plain = await press({ key: 'a', code: 'KeyA' });
  const cmd = await press({ key: 'w', code: 'KeyW', metaKey: true });
  assert.equal(plain.prevented || cmd.prevented, false);
  assert.deepEqual(got.map(x => [x.type, x.code, x.same]), [['keydown', 'Escape', true], ['keydown', 'KeyN', true]]);
  assert.ok(f.sent.every(m => m.data.op !== 'input' || !['KeyA', 'KeyE', 'KeyW'].includes(m.data.code)), 'plain, unnamed and ⌘ keys are never posted');
  await press({ key: 'Alt', code: 'AltLeft', altKey: false }, 'keyup');
  assert.deepEqual(got.at(-1), { same: true, kind: 'key', type: 'keyup', key: 'Alt', code: 'AltLeft', altKey: false, shiftKey: false, metaKey: false, ctrlKey: false, repeat: false, field: false, readOnly: false });
});

test('keys: word moves and Mac ⌥- in a text field stay the field\'s; the field flag says only that', async () => {
  const { f, got, press } = await keyed();
  f.a.document.activeElement = { tagName: 'TEXTAREA', readOnly: false };
  const left = await press({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true });
  const sel = await press({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, shiftKey: true });
  const up = await press({ key: 'ArrowUp', code: 'ArrowUp', altKey: true });
  assert.deepEqual([left.prevented, sel.prevented, up.prevented], [false, false, true]);
  assert.equal((await press({ key: '–', code: 'Minus', altKey: true })).prevented, true, 'off a Mac ⌥- is the shell\'s narrower');
  assert.deepEqual(got.map(x => x.code), ['ArrowUp', 'Minus'], 'only the keys the shell takes are posted');
  assert.equal(got.at(-1).field, true);
  assert.equal(Object.keys(got.at(-1)).some(k => /value|text|name|id/i.test(k)), false);
  const mac = await keyed({ mac: true });
  mac.f.a.document.activeElement = { tagName: 'INPUT', type: 'text', readOnly: false };
  assert.equal((await mac.press({ key: '–', code: 'Minus', altKey: true })).prevented, false, 'on a Mac ⌥- types – in the field');
  mac.f.a.document.activeElement = { tagName: 'INPUT', type: 'text', readOnly: true };
  assert.equal((await mac.press({ key: '–', code: 'Minus', altKey: true })).prevented, true, 'a read-only field types nothing');
  assert.equal(mac.got.at(-1).readOnly, true);
});

test('keys: without a real keypress (user activation) or focus, posted ⌥ keys and clicks are ignored; Esc and bare ⌥ need focus only', async () => {
  const { sh, f, got, press } = await keyed({ activation: false });
  await press({ key: '˜', code: 'KeyN', altKey: true });
  f.app.fire('pointerdown', {}); await tick(); await tick();
  assert.deepEqual(got, [], 'a page posting messages cannot drive ⌥N or focus');
  await press({ key: 'Escape', code: 'Escape' });
  await press({ key: 'Alt', code: 'AltLeft', altKey: true });
  assert.deepEqual(got.map(x => x.code), ['Escape', 'AltLeft']);
  sh.g.navigator.userActivation.isActive = true;
  f.app.fire('pointerdown', {}); await tick(); await tick();
  assert.equal(got.at(-1).kind, 'pointer');
  sh.g.document.activeElement = {};
  await press({ key: 'Escape', code: 'Escape' });
  assert.equal(got.at(-1).kind, 'pointer', 'a frame without focus gets no keys');
  // A forged input from another window, or a ⌘ chord dressed up as a shell key, is dropped.
  sh.g.document.activeElement = f.el;
  const channel = f.sent.filter(m => m.data.op === 'ready').at(-1).data.channel;
  const other = frame(sh, { client: false });
  sh.ev.fire('message', { source: other.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel, op: 'input', kind: 'key', event: 'keydown', key: 'Escape', code: 'Escape' } });
  sh.ev.fire('message', { source: f.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel, op: 'input', kind: 'key', event: 'keydown', key: 'w', code: 'KeyW', metaKey: true } });
  // With activation, a made-up ⌥ chord the shell did not name (⌥V: a new voice chat) is still refused.
  sh.ev.fire('message', { source: f.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel, op: 'input', kind: 'key', event: 'keydown', key: '√', code: 'KeyV', altKey: true } });
  assert.equal(got.at(-1).kind, 'pointer');
});

test('layout keys: a running layout adds its own ⌥ window keys; they reach the shell only with a real keypress, and off() gives them back', async () => {
  const { sh, f, got, press } = await keyed();
  assert.equal((await press({ key: '˙', code: 'KeyH', altKey: true })).prevented, false, 'without a layout ⌥H stays the app\'s');
  const off = sh.B.layoutKeys(['KeyH', 'KeyK', 42, 'x'.repeat(40)]); await tick();
  const h = await press({ key: '˙', code: 'KeyH', altKey: true });
  assert.equal(h.prevented && h.stopped, true, '⌥H is the view\'s Home: the app page never sees it');
  assert.equal((await press({ key: '˚', code: 'KeyK', altKey: true })).prevented, true);
  assert.equal((await press({ key: '¬', code: 'KeyL', altKey: true })).prevented, false, 'a code nobody named stays the app\'s');
  assert.deepEqual(got.map(x => x.code), ['KeyH', 'KeyK']);
  got.length = 0;
  // The desktop renaming its own list keeps the layout's.
  assert.equal((await press({ key: '˜', code: 'KeyN', altKey: true })).prevented, true, 'the desktop\'s own keys still come across');
  sh.B.keys(['Digit2']); await tick();
  assert.equal((await press({ key: '˜', code: 'KeyN', altKey: true })).prevented, false);
  assert.equal((await press({ key: '˙', code: 'KeyH', altKey: true })).prevented, true, 'the layout\'s stay');
  // A page posting ⌥H without a real keypress is dropped like any other named key.
  sh.g.navigator.userActivation.isActive = false;
  const channel = f.sent.filter(m => m.data.op === 'ready').at(-1).data.channel;
  sh.ev.fire('message', { source: f.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel, op: 'input', kind: 'key', event: 'keydown', key: '˙', code: 'KeyH', altKey: true } });
  await tick();
  assert.deepEqual(got.map(x => x.code), ['KeyN', 'KeyH']);
  sh.g.navigator.userActivation.isActive = true;
  off(); off(); await tick();
  assert.equal((await press({ key: '˙', code: 'KeyH', altKey: true })).prevented, false, 'the layout gone (Classic): ⌥H is the app\'s again');
  assert.equal((await press({ key: '…', code: 'Digit2', altKey: true })).prevented, true, 'a second off() never drops the desktop\'s keys');
  assert.deepEqual(got.map(x => x.code), ['KeyN', 'KeyH', 'Digit2']);
});

test('layout keys wiring: the AI apps view takes its own window keys from a sandboxed app while it runs, never voice, send or chat keys', async () => {
  // the real AI apps desktop view (tests/fixtures/ai-apps-world.mjs deskWorld) with a boundary that records the claim
  const { w } = deskWorld(), claims = [], released = [];
  globalThis.WizBrowserBoundary = { layoutKeys: keys => { const list = [...keys]; claims.push(list); return () => released.push(list); } };
  try {
    const off = (await aiAppsLayout()).default(w.api);
    assert.equal(claims.length, 1, 'the view claims its window keys once it runs');
    const keys = claims[0];
    assert.ok(keys.includes('KeyH') && keys.includes('KeyK'), '⌥H Home and ⌥K search come across');
    for (const k of ['KeyN', 'KeyS', 'KeyW', 'KeyD', 'KeyV', 'KeyC', 'Space', 'KeyE', 'KeyX', 'KeyZ', 'KeyB', 'KeyP', 'ArrowUp', 'ArrowDown', 'KeyU', 'KeyI'])
      assert.equal(keys.includes(k), false, k + ' stays the app\'s while it has the keyboard');
    assert.deepEqual(released, [], 'held while the view runs');
    off?.();
    assert.deepEqual(released, [keys], 'the view lets go when it is torn down');
  } finally { delete globalThis.WizBrowserBoundary; }
});

test('keys: the claimed list reaches an app that is already connected', async () => {
  const { sh, press } = await keyed();
  assert.equal((await press({ key: 'Ω', code: 'KeyZ', altKey: true })).prevented, false);
  sh.B.keys(['KeyZ']); await tick();
  assert.equal((await press({ key: 'Ω', code: 'KeyZ', altKey: true })).prevented, true);
});

test('on: the shell\'s own pages (Store, Agents, Setup) stay same-origin; every other frame is sandboxed', () => {
  const sh = shell();
  for (const url of ['/wizard-os-home/store/index.html', '/wizard-os-home/store/index.html?app=notes', '/wizard-os-home/agents/index.html', '/wizard-os-home/setup/index.html', '/wizard-ux/setup/'])
    assert.equal(sh.B.frameAttributes(url), '', url);
  for (const url of ['/notes/', '/troubleshoot/', '/wizard-os-home/index.html', '/wizard-os-home/store/evil.html', 'https://evil.example/wizard-os-home/store/index.html', '/pages/store/index.html', undefined])
    assert.match(sh.B.frameAttributes(url), /^sandbox="allow-scripts allow-forms allow-downloads"$/, String(url));
});

test('on: an unsandboxed shell frame that lands on any other same-origin page is reloaded sandboxed', () => {
  const sh = shell();
  const listeners = new Map(), attrs = new Map();
  const loc = { href: 'about:blank', origin: 'null', pathname: 'blank' };
  const el = {
    tagName: 'IFRAME', isConnected: true, src: '/wizard-os-home/store/index.html',
    contentWindow: { get location() { return loc; }, postMessage() {} },
    hasAttribute: n => attrs.has(n), getAttribute: n => attrs.get(n) ?? null, setAttribute: (n, v) => attrs.set(n, v),
    addEventListener: (n, fn) => listeners.set(n, (listeners.get(n) || []).concat(fn)), removeEventListener() {},
    closest: () => null, getClientRects: () => [1],
  };
  const fire = () => { for (const fn of listeners.get('load') || []) fn({}); };
  const origin = sh.g.location.origin;
  sh.B.attach(el);
  assert.equal(attrs.has('sandbox'), false, 'about:blank is left alone');
  Object.assign(loc, { href: origin + '/wizard-os-home/store/index.html', origin, pathname: '/wizard-os-home/store/index.html' }); fire();
  assert.equal(attrs.has('sandbox'), false, 'the Store stays same-origin');
  Object.assign(loc, { href: 'https://other.example/x', origin: 'https://other.example', pathname: '/x' }); fire();
  assert.equal(attrs.has('sandbox'), false, 'another site cannot reach the shell: left alone');
  Object.assign(loc, { href: origin + '/notes/', origin, pathname: '/notes/' }); fire();
  assert.equal(attrs.get('sandbox'), 'allow-scripts allow-forms allow-downloads');
  assert.equal(el.src, origin + '/notes/', 'reloaded, now sandboxed');
  assert.equal(sh.B.owns(el), true, 'and on the boundary channel like any app frame');
});

test('on: the disposer of a guarded shell window also ends the session the guard started later', () => {
  const sh = shell();
  const attrs = new Map(), listeners = new Set();
  const origin = sh.g.location.origin;
  const loc = { href: origin + '/wizard-os-home/agents/index.html', origin, pathname: '/wizard-os-home/agents/index.html' };
  const el = {
    tagName: 'IFRAME', isConnected: true, src: loc.href,
    contentWindow: { get location() { return loc; }, postMessage() {} },
    hasAttribute: n => attrs.has(n), getAttribute: n => attrs.get(n) ?? null, setAttribute: (n, v) => attrs.set(n, v),
    addEventListener: (n, fn) => listeners.add(fn), removeEventListener: (n, fn) => listeners.delete(fn),
    closest: () => null, getClientRects: () => [1],
  };
  const dispose = sh.B.attach(el);
  assert.equal(sh.B.attach(el), dispose, 'one guard per window');
  Object.assign(loc, { href: origin + '/notes/', pathname: '/notes/' });
  for (const fn of [...listeners]) fn({});
  assert.equal(sh.B.owns(el), true);
  dispose();
  assert.equal(sh.B.owns(el), false, 'closing the window lets go of its session');
  assert.equal(listeners.size, 0, 'and of every load listener');
});

test('share and transcription: async answers are protocol data only, share needs a tap, a reload drops the answer', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el);
  await tick();
  const calls = [], later = [];
  sh.B.serve((el, method, args) => {
    calls.push([method, clone({ ...args, file: undefined })]);
    if (method === 'voice.transcribe') return args.slow ? new Promise(r => later.push(r)) : Promise.resolve({ text: 'hello', provider: 'secret', key: 'k' });
    if (method === 'share.text') return Promise.resolve('shared');
    if (method === 'share.file') return Promise.reject(new Error('Share failed'));
    return true;
  });
  assert.deepEqual(clone(await f.a.WizBoundaryClient.request('voice.transcribe', { language: 'en' }, 2000)), { text: 'hello' }, 'only the transcript crosses back');
  // No activation API or no tap: refused before the server sees it.
  await assert.rejects(f.a.WizBoundaryClient.request('share.text', { text: 'a' }, 2000), e => e.code === 'refused');
  assert.equal(calls.some(c => c[0] === 'share.text'), false);
  sh.g.navigator = { userActivation: { isActive: true } };
  // A tap elsewhere in the shell activates it too, but this frame does not have focus then.
  await assert.rejects(f.a.WizBoundaryClient.request('share.text', { text: 'a' }, 2000), e => e.code === 'refused');
  assert.equal(calls.some(c => c[0] === 'share.text'), false);
  sh.g.document.activeElement = f.el;
  assert.equal(await f.a.WizBoundaryClient.request('share.text', { text: 'a' }, 2000), 'shared');
  assert.equal(calls.at(-1)[1].base, 'https://box.example.ts.net/notes/', 'the page\'s own address for a relative link');
  await assert.rejects(f.a.WizBoundaryClient.request('share.file', { options: {} }, 2000), e => e.code === 'refused' && /Share failed/.test(e.message));
  // At most 4 at once per window.
  const slow = [1, 2, 3, 4].map(() => f.a.WizBoundaryClient.request('voice.transcribe', { slow: true }, 2000));
  await tick(); await tick();
  await assert.rejects(f.a.WizBoundaryClient.request('voice.transcribe', {}, 2000), e => e.code === 'busy');
  // The window loads a new document before the answer: the answer is not sent to it.
  const old = later.splice(0), sent = sh.log.length;
  f.load(); await tick(); await tick();
  for (const r of old) r({ text: 'old channel' });
  await tick(); await tick();
  assert.equal(sh.log.slice(sent).filter(m => m.op === 'service.reply').length, 0, 'no answer on the new channel for the old one');
  // The same document asks again on its new channel (the client re-sends open requests), within a fresh in-flight count.
  assert.equal(later.length, 4);
  for (const r of later) r({ text: 'new channel' });
  assert.deepEqual((await Promise.all(slow)).map(clone), [1, 2, 3, 4].map(() => ({ text: 'new channel' })));
});

test('share to Wizard needs a tap in the window; update holds are placed again on every new channel', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el);
  await tick();
  const calls = []; let n = 0; const held = new Set();
  sh.B.serve((el, method, args) => {
    calls.push([method, clone(args)]);
    if (method === 'share.wizard') return Promise.resolve('sent');
    if (method === 'update.hold') { const id = 'as-' + (++n); held.add(id); return id; }
    if (method === 'update.release') return held.delete(args.id);
    return true;
  });
  sh.B.onReset(() => held.clear());
  // Share to Wizard opens a shell sheet: no tap, refused before the server sees it.
  await assert.rejects(f.a.WizBoundaryClient.request('share.wizard', { text: 'a' }, 2000), e => e.code === 'refused' && /tap/.test(e.message));
  assert.equal(calls.some(c => c[0] === 'share.wizard'), false);
  sh.g.navigator = { userActivation: { isActive: true } }; sh.g.document.activeElement = f.el;
  assert.equal(await f.a.WizBoundaryClient.request('share.wizard', { text: 'a' }, 2000), 'sent');
  // A hold: the app gets its own id; the shell's id stays inside the client.
  const h = await f.a.WizBoundaryClient.request('update.hold', { reason: 'Unsaved note', keepId: 'keep-1' }, 2000);
  assert.match(h, /^hold-/); assert.deepEqual([...held], ['as-1']);
  assert.equal(calls.at(-1)[1].keepId, undefined, 'no keep callback id crosses');
  // The shell loads the window again (a new channel) and drops its holds; the same document places its hold again.
  sh.B.attach(f.el); f.load(); await tick(); await tick(); await tick();
  assert.deepEqual([...held], ['as-2']);
  // Releasing the app's id lets go of the shell's current one.
  assert.equal(await f.a.WizBoundaryClient.request('update.release', { id: h }, 2000), true);
  await tick(); await tick();
  assert.deepEqual([...held], []);
  assert.equal(await f.a.WizBoundaryClient.request('update.release', { id: h }, 2000), false, 'only once');
  // Released while the hold is being placed again on a new channel: the shell's id is let go as soon as it arrives.
  const id = await f.a.WizBoundaryClient.request('update.hold', { reason: 'x' }, 2000);
  assert.equal(held.size, 1);
  f.load(); await tick(); await tick();
  const placing = calls.filter(c => c[0] === 'update.hold').length;
  await f.a.WizBoundaryClient.request('update.release', { id }, 2000);
  for (let i = 0; i < 6; i++) await tick();
  assert.ok(calls.filter(c => c[0] === 'update.hold').length >= placing);
  assert.deepEqual([...held], []);
});

// Slice 19: the shell's notices (update ready, read your data again) reach a sandboxed app on its channel only.
test('notices: update and refresh reach the ready app on its current channel, as protocol data only', async () => {
  const sh = shell(), f = frame(sh);
  const updates = [], refreshes = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false, onUpdate: v => updates.push(v), onRefresh: r => refreshes.push(r) });
  assert.equal(sh.B.notice(f.el, 'update', { available: { version: 'v:1' } }), false, 'not attached: nothing');
  sh.B.attach(f.el);
  assert.equal(sh.B.notice(f.el, 'refresh', { reason: 'poll' }), false, 'not ready yet: nothing');
  await tick(); await tick();
  assert.equal(sh.B.notice(f.el, 'update', { available: { version: 'v:1', changes: [{ thread: 'private' }] } }), true);
  assert.equal(sh.B.notice(f.el, 'refresh', { reason: 'agent' }), true);
  assert.equal(sh.B.notice(f.el, 'refresh', { reason: 'javascript:1' }), false, 'unknown reason');
  assert.equal(sh.B.notice(f.el, 'open', {}), false, 'unknown notice');
  await tick(); await tick();
  assert.deepEqual(clone(updates), [{ version: 'v:1' }], 'only the version crosses');
  assert.deepEqual(refreshes, ['agent']);
  // A message on an old channel, or from another window, is ignored by the client.
  const stale = { type: 'wizard:boundary', version: 1, channel: 'old', op: 'notice', kind: 'refresh', reason: 'poll' };
  f.app.fire('message', { source: f.a.parent, origin: ORIGIN, data: stale });
  const cur = f.sent.findLast(s => s.data.op === 'ready').data.channel;
  f.app.fire('message', { source: {}, origin: ORIGIN, data: { ...stale, channel: cur } });
  f.app.fire('message', { source: f.a.parent, origin: 'https://evil.example', data: { ...stale, channel: cur } });
  assert.deepEqual(refreshes, ['agent']);
  assert.ok(sh.log.filter(l => l.to === 'app').every(l => l.target === '*'));
});

// Slice 37: pieces of a streamed answer (net notices): bytes, end or a short error only, for one call key.
test('notices: a streamed answer\'s pieces reach the app as bytes / end / error only, and a new channel ends its streams', async () => {
  const sh = shell(), f = frame(sh);
  const got = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false, onNet: d => got.push(d) });
  sh.B.attach(f.el);
  await tick(); await tick();
  got.length = 0; // the first hello's reset (nothing open yet)
  assert.equal(sh.B.notice(f.el, 'net', { key: 'nf-1', event: 'chunk', chunk: new ArrayBuffer(4) }), true);
  assert.equal(sh.B.notice(f.el, 'net', { key: 'nf-1', event: 'chunk', chunk: 'text' }), false, 'bytes only');
  assert.equal(sh.B.notice(f.el, 'net', { key: '', event: 'end' }), false, 'a call key');
  assert.equal(sh.B.notice(f.el, 'net', { key: 'nf-1', event: 'open' }), false, 'unknown event');
  assert.equal(sh.B.notice(f.el, 'net', { key: 'nf-1', event: 'error', message: 'x'.repeat(500), stack: 'shell' }), true);
  assert.equal(sh.B.notice(f.el, 'net', { key: 'nf-1', event: 'end', extra: 1 }), true);
  await tick(); await tick();
  // (The test channel copies messages as JSON, so the bytes themselves are checked in real Chromium.)
  assert.deepEqual(clone(got), [{ key: 'nf-1', event: 'error', message: 'x'.repeat(200) }, { key: 'nf-1', event: 'end', message: '' }]);
  f.load(); await tick(); await tick();
  assert.deepEqual(clone(got.at(-1)), { event: 'reset' }, 'a new channel: open streams end');
});

// Slice 20: receiving shares. The app registers and pulls for its own window; a waiting share is announced on its
// channel; a pending item crosses as its own share fields only.
test('receiving shares: served methods, item fields only, and a share notice that makes the app pull', async () => {
  const sh = shell(), f = frame(sh);
  const shares = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false, onShare: () => shares.push('pull') });
  sh.B.attach(f.el);
  await tick(); await tick();
  const calls = [];
  sh.B.serve((el, method, args) => {
    calls.push([method, clone(args)]);
    if (method === 'share.pending') return [
      { id: 'sh-1', kind: 'text', text: 'hello', title: 'T', target: 'p1', claim: { owner: 'shell record' }, appId: 'notes', at: 1 },
      { id: 'sh-2', kind: 'script', text: 'x' },
      { kind: 'text', text: 'no id' },
      { id: 'sh-3', kind: 'url', url: 'https://example.com/a', text: 'y'.repeat(200001), size: 3 },
    ];
    return method === 'share.ack' ? args.id === 'sh-1' : true;
  });
  // No tap needed: receiving opens no shell sheet; the app only reads what the owner already sent to it.
  assert.equal(await f.a.WizBoundaryClient.request('share.receive', { accepts: ['text'] }, 2000), true);
  assert.equal(await f.a.WizBoundaryClient.request('share.targets', { targets: [{ id: 'p1', name: 'Ann' }] }, 2000), true);
  assert.deepEqual(clone(await f.a.WizBoundaryClient.request('share.pending', {}, 2000)), [
    { id: 'sh-1', kind: 'text', target: 'p1', text: 'hello', title: 'T' },
    { id: 'sh-3', kind: 'url', target: null, url: 'https://example.com/a', size: 3 },
  ], 'only the item\'s share fields; the shell\'s claim and an unknown kind never cross');
  assert.equal(await f.a.WizBoundaryClient.request('share.ack', { id: 'sh-1' }, 2000), true);
  assert.deepEqual(calls.map(c => c[0]), ['share.receive', 'share.targets', 'share.pending', 'share.ack']);
  assert.equal(sh.B.notice(f.el, 'share'), true);
  await tick(); await tick();
  assert.deepEqual(shares, ['pull']);
  f.load(); // a new channel: the old document's notice target is gone until it answers again
  assert.equal(sh.B.notice(f.el, 'share'), false, 'not ready on the new channel yet: nothing');
});

// Slice 21: Wizard Music ducking and the fingerprint vault cross as protocol data only; vault codes reach the app.
test('duck and vault: served methods, only a secret or saved flags cross back, vault errors keep their code', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el);
  await tick(); await tick();
  const calls = [];
  sh.B.serve((el, method, args) => {
    calls.push(method);
    if (method === 'audio.duck') return Promise.resolve(args.on === true);
    if (method === 'vault.has') return Promise.resolve({ available: true, saved: true, appId: 'other', path: '/x' });
    if (method === 'vault.open') return args.title === 'no' ? Promise.reject(new Error('vault:cancelled')) : Promise.resolve({ secret: 'fixture-secret', key: 'k' });
    if (method === 'vault.seal') return Promise.resolve({ secret: 'x'.repeat(4097), saved: true });
    return Promise.resolve({ saved: false, extra: 1 });
  });
  const req = (m, a) => f.a.WizBoundaryClient.request(m, a, 2000);
  assert.equal(await req('audio.duck', { on: true }), true);
  assert.deepEqual(clone(await req('vault.has', {})), { available: true, saved: true });
  assert.deepEqual(clone(await req('vault.open', { title: 'Unlock' })), { secret: 'fixture-secret' }, 'only the secret crosses back');
  assert.deepEqual(clone(await req('vault.seal', { secret: 's' })), { saved: true }, 'an over-long secret never crosses');
  assert.deepEqual(clone(await req('vault.forget', {})), { saved: false });
  await assert.rejects(req('vault.open', { title: 'no' }), e => e.message === 'vault:cancelled');
  assert.deepEqual(calls, ['audio.duck', 'vault.has', 'vault.open', 'vault.seal', 'vault.forget', 'vault.open']);
});

// AI Look up (wizard-agent-service issue 885): a sandboxed app's WizardApp.lookup.explain crosses as protocol data.
test('look up: served over the channel, the words go out and only the answer comes back', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el);
  await tick(); await tick();
  const asked = [];
  sh.B.serve((el, method, args) => { asked.push([method, clone(args)]); return Promise.resolve(args.text === 'none' ? { unavailable: true, reason: 'Ask AI needs a connected Claude, ChatGPT or Tinfoil subscription.', key: 'never' } : { text: 'The divine word or reason.', model: 'claude-haiku-4-5', provider: 'claude' }); });
  assert.deepEqual(clone(await f.a.WizBoundaryClient.request('lookup.explain', { text: 'logos', before: 'In the beginning was the', after: '.' }, 2000)), { text: 'The divine word or reason.', model: 'claude-haiku-4-5' });
  assert.deepEqual(asked, [['lookup.explain', { text: 'logos', before: 'In the beginning was the', after: '.' }]]);
  assert.deepEqual(clone(await f.a.WizBoundaryClient.request('lookup.explain', { text: 'none' }, 2000)), { unavailable: true, reason: 'Ask AI needs a connected Claude, ChatGPT or Tinfoil subscription.' }, 'the plain reason crosses, nothing else');
});

// Slice 22: Wizard ID crosses as protocol data only: the owner's public info, a well-formed signed event, a NIP-44
// result, or denied / cancelled / none. Anything else the shell holds stays behind.
test('identity: served methods, only public info, a signed event or a NIP-44 result cross back', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el);
  await tick(); await tick();
  const ev = { id: 'a'.repeat(64), pubkey: 'b'.repeat(64), created_at: 1700000000, kind: 1, tags: [['p', 'c'.repeat(64)]], content: 'hi', sig: 'd'.repeat(128) };
  const calls = [];
  sh.B.serve((el, method, args) => {
    calls.push(method);
    if (method === 'identity.info') return Promise.resolve({ npub: 'npub1x', pubkey: 'b'.repeat(64), name: 'Owner', backed_up: false, nsec: 'never' });
    if (method === 'identity.sign') return Promise.resolve(args.event.kind === 2 ? { denied: true, why: 'x' } : args.event.kind === 3 ? { ...ev, sig: 'zz' } : { ...ev, requester: 'Notes' });
    if (method === 'identity.nip44_encrypt') return Promise.resolve({ ciphertext: 'Aq==', key: 'k' });
    return Promise.resolve({ plaintext: 'hello', shared: 'k' });
  });
  const req = (m, a) => f.a.WizBoundaryClient.request(m, a, 2000);
  assert.deepEqual(clone(await req('identity.info', {})), { npub: 'npub1x', pubkey: 'b'.repeat(64), name: 'Owner', backed_up: false });
  assert.deepEqual(clone(await req('identity.sign', { event: { kind: 1 } })), ev, 'only the signed event\'s own fields');
  assert.deepEqual(clone(await req('identity.sign', { event: { kind: 2 } })), { denied: true });
  assert.equal(await req('identity.sign', { event: { kind: 3 } }), null, 'a malformed event never crosses');
  assert.deepEqual(clone(await req('identity.nip44_encrypt', { pubkey: 'c'.repeat(64), plaintext: 'hi' })), { ciphertext: 'Aq==' });
  assert.deepEqual(clone(await req('identity.nip44_decrypt', { pubkey: 'c'.repeat(64), ciphertext: 'Aq==' })), { plaintext: 'hello' });
  assert.deepEqual(calls, ['identity.info', 'identity.sign', 'identity.sign', 'identity.sign', 'identity.nip44_encrypt', 'identity.nip44_decrypt']);
});

// Slice 23: recording (capture.*). Preparing needs a tap; the server is told whether a start came with one; the
// recorder's data crosses as plain data only; its events reach the app as `capture` notices.
test('capture: prepare needs a tap, start carries the tap to the server, answers and events are plain data only', async () => {
  const sh = shell(), f = frame(sh), heard = [], hellos = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false, onCapture: d => heard.push(clone(d)), onReady: () => hellos.push(1) });
  sh.B.attach(f.el);
  await tick();
  assert.ok(hellos.length >= 1, 'onReady runs after the hello');
  const calls = [];
  class Shell { constructor() { this.secret = 'shell'; } }
  sh.B.serve((el, method, args, ctx) => {
    calls.push([method, ctx.tapped]);
    if (method === 'capture.start') return Promise.resolve({ capture: { id: 't1', info: { phase: 'recording', durationMs: 5, hook() {}, owner: new Shell() } } });
    if (method === 'capture.prepare') return { capture: { id: 'p1' } };
    return { capture: [{ id: 't0', meta: { a: 1 }, run: () => 1 }] };
  });
  await assert.rejects(f.a.WizBoundaryClient.request('capture.prepare', { opts: {} }, 2000), e => e.code === 'refused' && /Recording needs a tap/.test(e.message));
  assert.equal(calls.length, 0, 'no tap: the server never sees a prepare');
  assert.deepEqual(clone(await f.a.WizBoundaryClient.request('capture.start', { opts: {} }, 2000)), { capture: { id: 't1', info: { phase: 'recording', durationMs: 5 } } },
    'only plain data crosses: no function, no shell object');
  sh.g.navigator = { userActivation: { isActive: true } }; sh.g.document.activeElement = f.el;
  assert.deepEqual(clone(await f.a.WizBoundaryClient.request('capture.prepare', { opts: {} }, 2000)), { capture: { id: 'p1' } });
  await f.a.WizBoundaryClient.request('capture.start', { opts: {} }, 2000);
  assert.deepEqual(clone(await f.a.WizBoundaryClient.request('capture.pending', {}, 2000)), { capture: [{ id: 't0', meta: { a: 1 } }] });
  assert.deepEqual(calls, [['capture.start', false], ['capture.prepare', true], ['capture.start', true], ['capture.pending', true]]);
  assert.equal(sh.B.notice(f.el, 'capture', { id: 't1', event: 'level', value: 0.5 }), true);
  assert.equal(sh.B.notice(f.el, 'capture', { event: 'current', value: { id: 't1', phase: 'recording', fn() {} } }), true);
  assert.equal(sh.B.notice(f.el, 'capture', { id: 't1', event: 'eval', value: 1 }), false, 'unknown event');
  await tick(); await tick();
  assert.deepEqual(heard, [{ event: 'level', id: 't1', value: 0.5 }, { event: 'current', value: { id: 't1', phase: 'recording' } }]);
});

// App keys (data-wz-key) under the boundary: the AI apps view presses an app's own ⌥ keys (wizard-os#133 slice 24).
async function appKeyed() {
  const k = await keyed(), pressed = [];
  const rect = { left: 10, top: 20, width: 30, height: 12 };
  let live = [{ el: { getBoundingClientRect: () => rect }, key: 'j', label: 'Next note' }];
  k.f.a.WizBoundaryClient.connect({ keys: () => live, press: key => { pressed.push(key); return true; } });
  await tick(); await tick();
  return { ...k, pressed, setLive: l => { live = l; } };
}

test('app keys: only while a layout presses them does the app report, hold back and press its own ⌥ keys', async () => {
  const { sh, f, got, press, pressed } = await appKeyed();
  // No layout presses app keys (Classic desktop): ⌥J stays the page's, nothing is reported.
  assert.equal((await press({ key: '∆', code: 'KeyJ', altKey: true })).prevented, false);
  assert.equal(sh.B.appKeys(f.el).length, 0);
  assert.equal(f.sent.some(m => m.data.op === 'keys.app'), false);
  const off = sh.B.pressAppKeys(() => f.el); await tick(); await tick();
  const keys = sh.B.appKeys(f.el);
  assert.deepEqual(clone(keys.map(t => [t.key, t.label])), [['j', 'Next note']]);
  const r = keys[0].el.getBoundingClientRect();
  assert.deepEqual([r.left, r.top, r.right, r.bottom], [10, 20, 40, 32], 'its box in the app window, for the keycap');
  assert.equal(keys[0].el.ownerDocument.elementFromPoint(0, 0), keys[0].el, 'the guide hit test lands on the stand-in');
  const j = await press({ key: '∆', code: 'KeyJ', altKey: true });
  assert.equal(j.prevented, true, '⌥J is pressed by the shell, never typed by the page');
  assert.deepEqual(got.at(-1) && [got.at(-1).type, got.at(-1).code], ['keydown', 'KeyJ']);
  // keys the app does not mark, ⇧ variants and ⌥E in a field stay the page's
  assert.equal((await press({ key: '˚', code: 'KeyK', altKey: true })).prevented, false);
  assert.equal((await press({ key: 'Ô', code: 'KeyJ', altKey: true, shiftKey: true })).prevented, false);
  keys[0].el.click(); await tick(); await tick();
  assert.deepEqual(pressed, ['j'], 'the stand-in asks the app to press its own control');
  off(); await tick(); await tick();
  assert.equal(sh.B.appKeys(f.el).length, 0);
  assert.equal((await press({ key: '∆', code: 'KeyJ', altKey: true })).prevented, false, 'the view gone: ⌥J is the page\'s again');
});

test('app keys: forged or reserved keys are dropped; a press only reaches a key that is live now; a reload clears them', async () => {
  const { sh, f, got, press, pressed, setLive } = await appKeyed();
  sh.B.pressAppKeys(() => f.el); await tick(); await tick();
  const channel = f.sent.filter(m => m.data.op === 'ready').at(-1).data.channel;
  const post = data => sh.ev.fire('message', { source: f.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel, ...data } });
  post({ op: 'keys.app', keys: [{ key: 'h', label: 'Home', x: 0, y: 0, w: 10, h: 10 }, { key: 'v', x: 0, y: 0, w: 10, h: 10 }, { key: 'q', x: 0, y: 0, w: 0, h: 10 }, { key: 'm', x: 'a', y: 0, w: 10, h: 10 }, { key: 'k', label: 'x'.repeat(300), x: 1, y: 2, w: 3, h: 4 }] });
  assert.deepEqual(clone(sh.B.appKeys(f.el).map(t => [t.key, t.label.length])), [['k', 64]], 'Wizard\'s own keys and bad boxes never become app keys');
  // a made-up ⌥H (Wizard's Home) is not an app key even if posted as one
  sh.g.document.activeElement = f.el;
  post({ op: 'input', kind: 'key', event: 'keydown', key: '˙', code: 'KeyH', altKey: true });
  assert.notEqual(got.at(-1)?.code, 'KeyH');
  // the page no longer has ⌥J: a stale stand-in press does nothing
  const stale = sh.B.appKeys(f.el)[0];
  setLive([]);
  stale.el.click(); await tick(); await tick();
  assert.deepEqual(pressed, []);
  setLive([{ el: { getBoundingClientRect: () => ({ left: 1, top: 1, width: 5, height: 5 }) }, key: 'j', label: '' }]);
  f.load(); await tick(); await tick();
  stale.el.click(); await tick(); await tick();
  assert.deepEqual(pressed, [], 'a stand-in from the old document never presses on the new one');
  assert.deepEqual(clone(sh.B.appKeys(f.el).map(t => t.key)), ['j'], 'the new document reports its keys on its own channel');
  void press;
});

test('app keys wiring: the AI apps view presses app keys while it runs and reads a sandboxed app\'s keys from the boundary', async () => {
  const layout = read('web/layouts/ai-apps/desktop.js'), keys = read('web/layouts/ai-apps/desktop-keys.js');
  // desktop-keys.js: the view asks the boundary to press app keys for the app in front, and reads a sandboxed app's keys from it.
  const asked = [];
  let front = true;
  const pane = { id: 'pane-frame' };
  const B = { pressAppKeys: get => { asked.push(get()); const off = () => asked.push('off'); off.sync = () => asked.push(['sync', get()]); return off; },
    owns: f => f === pane, appKeys: () => [{ el: {}, key: 'j' }, { el: null, key: 'k' }, { el: {}, key: '' }] };
  const ctx = vm.createContext({ globalThis: { WizBrowserBoundary: B }, appFront: () => front, paneFrame: () => pane, isAppKey: k => !!k });
  vm.runInContext(keys.slice(keys.indexOf('  var offAppKeys = '), keys.indexOf('\n', keys.indexOf('  var offAppKeys = '))) + '\nthis.off = () => offAppKeys;\n' + sliceFn(keys, '  function frameKeys(f) {') + '\nthis.frameKeys = frameKeys;', ctx);
  assert.deepEqual(asked, [pane], 'pressed while the view runs, for the app in front');
  front = false; ctx.off().sync(); assert.deepEqual(asked.at(-1), ['sync', null], 'the app in front is synced (none now)');
  ctx.off()(); assert.equal(asked.at(-1), 'off');
  assert.deepEqual(clone(ctx.frameKeys(pane).map(t => t.key)), ['j'], 'a sandboxed app\'s keys come from the boundary, only those with a control and a key');
  // The whole real AI apps desktop view (ai-apps-world.mjs deskWorld): every repaint syncs, teardown lets go.
  const { w } = deskWorld(), seen = [];
  globalThis.WizBrowserBoundary = { pressAppKeys: () => { seen.push('press'); const off = () => seen.push('off'); off.sync = () => seen.push('sync'); return off; } };
  try {
    const offView = (await aiAppsLayout()).default(w.api);
    assert.equal(seen[0], 'press', 'pressed once the view runs');
    const synced = () => seen.filter(x => x === 'sync').length, before = synced();
    w.st.route = { ...w.st.route, view: 'list', thread: null }; w.emit('route', w.st.route); w.run();
    assert.ok(synced() > before, 'the app in front is synced on every repaint');
    assert.ok(!seen.includes('off'), 'held while the view runs');
    offView?.(); assert.equal(seen.filter(x => x === 'off').length, 1, 'the view lets go when it is torn down');
  } finally { delete globalThis.WizBrowserBoundary; }
  // The SDK hands its own key list and press to the boundary client (app-client.js boundaryHooks), in a sandboxed frame.
  const app = appClient({ opaque: true });
  let hooks = null; app.ctx.WizBoundaryClient = { connect: h => { hooks = h; } };
  const script = app.ctx.document.head.children.find(n => n.src === '/wizard-os-home/core/browser-boundary-client.js');
  script.onload();
  assert.equal(typeof hooks.keys, 'function'); assert.equal(typeof hooks.press, 'function');
  assert.deepEqual([...hooks.keys()], [], 'no keys on a page with none');
});

test('app keys: only the app in front holds back its ⌥ keys; another app window keeps its own shortcuts', async () => {
  const { sh, f, press, pressed } = await appKeyed();
  let front = null;
  const view = sh.B.pressAppKeys(() => front); await tick(); await tick();
  assert.equal((await press({ key: '∆', code: 'KeyJ', altKey: true })).prevented, false, 'not the app in front: ⌥J stays its own');
  assert.equal(sh.B.appKeys(f.el).length, 0);
  front = f.el; view.sync(); await tick(); await tick();
  assert.equal((await press({ key: '∆', code: 'KeyJ', altKey: true })).prevented, true, 'in front: the view presses it');
  sh.B.appKeys(f.el)[0].el.click(); await tick(); await tick();
  assert.deepEqual(pressed, ['j']);
  front = null; view.sync(); await tick(); await tick();
  assert.equal((await press({ key: '∆', code: 'KeyJ', altKey: true })).prevented, false, 'another app came to the front: ⌥J is this page\'s again');
  assert.equal(sh.B.appKeys(f.el).length, 0);
});

test('app keys: ⌥E/U/I in a text field stay accents on a Mac only', async () => {
  for (const mac of [true, false]) {
    const k = await keyed({ mac });
    k.f.a.WizBoundaryClient.connect({ keys: () => [{ el: { getBoundingClientRect: () => ({ left: 1, top: 1, width: 9, height: 9 }) }, key: 'e', label: 'Edit' }], press: () => true });
    k.sh.B.pressAppKeys(() => k.f.el); await tick(); await tick();
    k.f.a.document.activeElement = { tagName: 'INPUT', type: 'text', readOnly: false };
    assert.equal((await k.press({ key: '´', code: 'KeyE', altKey: true })).prevented, !mac, mac ? 'Mac: an accent' : 'elsewhere: the app key');
  }
});

// Slice 34: a sandboxed app's own saved settings (its localStorage stand-in in core/app-client.js) live in the shell.
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, dump: () => Object.fromEntries(m) };
}
function storeShell(init) {
  const sh = shell(); sh.g.localStorage = memStorage(init);
  sh.g.WizCore = { apps: () => ({ APPS: [{ id: 'notes', url: '/notes/' }, { id: 'deep', url: '/apps/deep/index.html' }, { id: 'far', url: 'https://elsewhere.example/far/' }] }) };
  return sh;
}

test('saved settings: kept per installed app id, applied in order, never another app\'s', () => {
  const sh = storeShell(), S = sh.B.appStorage;
  assert.equal(S.save('notes', [{ k: 'draft', v: 'Buy figs' }, { k: 'mode', v: 'dark' }, { k: 'gone', v: 'x' }, { k: 'gone', d: 1 }]), true);
  assert.deepEqual(JSON.parse(sh.g.localStorage.getItem('wos.app-storage.v1.notes')), { draft: 'Buy figs', mode: 'dark' });
  assert.deepEqual(Object.fromEntries(S.load('notes').store), { draft: 'Buy figs', mode: 'dark' });
  assert.equal(S.load('other').store.size, 0, 'another app reads none of it');
  assert.equal(S.save('notes', [{ c: 1 }, { k: 'mode', v: 'light' }]), true);
  assert.deepEqual(JSON.parse(sh.g.localStorage.getItem('wos.app-storage.v1.notes')), { mode: 'light' });
  assert.equal(S.save('notes', [{ c: 1 }]), true);
  assert.equal(sh.g.localStorage.getItem('wos.app-storage.v1.notes'), null, 'empty: the key goes');
});

test('saved settings: bad ids, bad changes and too much are refused whole; __proto__ is just a key', () => {
  const sh = storeShell(), S = sh.B.appStorage;
  for (const id of ['', 'Notes', '../x', 'agent:x', 'a'.repeat(65), null]) assert.equal(S.save(id, [{ k: 'a', v: 'b' }]), false, String(id));
  assert.equal(S.save('notes', [{ k: 'a', v: 'b' }, { k: 'n', v: 5 }]), false);
  assert.equal(S.save('notes', [{ k: 'a', v: 'b' }, null]), false);
  assert.equal(S.save('notes', 'ops'), false);
  assert.equal(sh.g.localStorage.getItem('wos.app-storage.v1.notes'), null, 'nothing of a refused batch is written');
  assert.equal(S.save('notes', [{ k: 'big', v: 'x'.repeat(512 * 1024) }]), false, 'over 512K characters per app');
  assert.equal(S.save('notes', [{ k: '__proto__', v: 'p' }]), true);
  assert.deepEqual([...S.load('notes').store], [['__proto__', 'p']]);
  assert.equal(Object.getPrototypeOf(S.load('notes').store), Map.prototype);
});

test('saved settings: all apps together stay under 1.5M characters of the shell\'s storage', () => {
  const half = 'y'.repeat(500 * 1024);
  const sh = storeShell({ 'wos.app-storage.v1.a': JSON.stringify({ k: half }), 'wos.app-storage.v1.b': JSON.stringify({ k: half }), 'wos.app-storage.v1.c': JSON.stringify({ k: half }) });
  assert.equal(sh.B.appStorage.save('notes', [{ k: 'k', v: 'z'.repeat(60 * 1024) }]), false);
  assert.equal(sh.B.appStorage.save('a', [{ k: 'k', v: 'small' }]), true, 'an app may still shrink its own');
});

test('saved settings: a new app window gets them in its frame name with its own path, escaped for the markup', () => {
  const sh = storeShell(), B = sh.B;
  const unescape = v => v.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const nameOf = attrs => { const m = attrs.match(/^sandbox="allow-scripts allow-forms allow-downloads" name="([^"]*)"$/); assert.ok(m, attrs); return unescape(m[1]); };
  assert.deepEqual(JSON.parse(nameOf(B.frameAttributes('/notes/', 'notes')).slice(6)), { p: '/notes/', l: {} }, 'nothing saved yet: the path only');
  B.appStorage.save('notes', [{ k: 'q"<b>&', v: '"x"' }]);
  const name = nameOf(B.frameAttributes('/notes/#/n/1', 'notes'));
  assert.equal(name, B.storageName('notes'));
  assert.deepEqual(JSON.parse(name.slice('wzst1:'.length)), { p: '/notes/', l: { 'q"<b>&': '"x"' } });
  assert.deepEqual(JSON.parse(B.storageName('deep').slice(6)).p, '/apps/deep/', 'a file url: its folder');
  for (const id of ['far', 'unknown', 'agent:x']) assert.equal(B.storageName(id), '', id + ': not an installed app on this host, no name');
  assert.doesNotMatch(B.frameAttributes('/notes/'), /name=/, 'no app id: no name');
  assert.equal(B.frameAttributes('/wizard-os-home/store/', 'notes'), '', 'the shell\'s own pages stay as they are');
});

test('app backend (net.fetch): its own budget beside the other services, only the answer\'s shape crosses, never sent twice', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el);
  await tick();
  const calls = [], later = [];
  sh.B.serve((el, method, args) => {
    calls.push(method);
    if (method === 'net.fetch') {
      if (args.url.endsWith('/out')) return Promise.reject(Object.assign(new Error('Outside this app'), { code: 'outside' }));
      if (args.url.endsWith('/slow')) return new Promise(r => later.push(r));
      return Promise.resolve({ net: { status: 201, statusText: 'Created', headers: [['x-v', '7'], ['bad', 1]], body: new ArrayBuffer(3), url: args.url, redirected: false, shell: 'leak' } });
    }
    if (method === 'voice.transcribe') return new Promise(r => later.push(r));
    return true;
  });
  const got = await f.a.WizBoundaryClient.request('net.fetch', { url: 'https://box.example.ts.net/notes/api/x' }, 2000);
  // (This harness copies messages as JSON, so the body bytes are checked in real Chromium: qa-browser-boundary-backend.cjs.)
  assert.deepEqual(clone({ ...got.net, body: undefined }), { status: 201, statusText: 'Created', headers: [['x-v', '7']], url: 'https://box.example.ts.net/notes/api/x', redirected: false });
  await assert.rejects(f.a.WizBoundaryClient.request('net.fetch', { url: 'https://box.example.ts.net/other/out' }, 2000), e => e.code === 'outside');
  // Four slow services fill their budget; backend calls still go (their own 8), and Back-related services are not blocked by them.
  const slowSvc = [1, 2, 3, 4].map(() => f.a.WizBoundaryClient.request('voice.transcribe', {}, 2000));
  const slowNet = [1, 2, 3, 4, 5, 6, 7, 8].map(() => f.a.WizBoundaryClient.request('net.fetch', { url: 'https://box.example.ts.net/notes/slow', method: 'POST' }, 2000));
  await tick(); await tick();
  await assert.rejects(f.a.WizBoundaryClient.request('net.fetch', { url: 'https://box.example.ts.net/notes/slow' }, 2000), e => e.code === 'busy');
  assert.equal(later.length, 12);
  // A new channel in the same document: the open backend calls fail instead of running again on the server.
  const before = calls.filter(m => m === 'net.fetch').length;
  const settled = Promise.allSettled(slowNet);
  f.load(); await tick(); await tick();
  assert.ok((await settled).every(r => r.status === 'rejected' && r.reason.code === 'failed'));
  assert.equal(calls.filter(m => m === 'net.fetch').length, before, 'no backend call was sent again');
  for (const r of later) r({ text: 'x' });
  await Promise.allSettled(slowSvc);
});

// Slice 49: a backend call the page makes just as its window finishes loading (Outline asks for its config at once) used
// to reach the shell on the channel the load had just ended. The shell dropped it and the page got "Failed to fetch".
test('app backend (net.fetch): a call the shell never took goes again on the new channel, exactly once', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el);
  await tick();
  const calls = [], later = [];
  sh.B.serve((el, method, args) => {
    if (method !== 'net.fetch') return true;
    calls.push(args.url);
    if (args.url.endsWith('/slow')) return new Promise(r => later.push(r));
    return Promise.resolve({ net: { status: 200, statusText: 'OK', headers: [], body: new ArrayBuffer(0), url: args.url, redirected: false } });
  });
  // The page's call is on its way (a message not yet delivered) when the frame's load gives the window a new channel.
  const early = f.a.WizBoundaryClient.request('net.fetch', { url: 'https://box.example.ts.net/notes/api/config' }, 2000);
  f.load();
  const got = await early;
  assert.equal(got.net.status, 200);
  assert.deepEqual(calls, ['https://box.example.ts.net/notes/api/config'], 'sent to the server once, on the new channel');
  const hellos = sh.log.filter(x => x.op === 'hello');
  assert.ok(hellos.length >= 2);
  // A call the page stopped (net.abort) before the new hello came is never sent again (Codex P2).
  const stoppedCall = f.a.WizBoundaryClient.request('net.fetch', { key: 'k-stop', url: 'https://box.example.ts.net/notes/api/save', method: 'POST' }, 2000);
  f.load();
  f.a.WizBoundaryClient.request('net.abort', { key: 'k-stop' }, 2000).catch(() => {});
  await assert.rejects(stoppedCall, e => e.code === 'failed');
  await tick(); await tick();
  assert.deepEqual(calls, ['https://box.example.ts.net/notes/api/config'], 'the stopped POST never reached the server');
  // A call the shell did take is never sent twice: a new load fails it, as before, and so does attaching the frame again.
  const slow = f.a.WizBoundaryClient.request('net.fetch', { url: 'https://box.example.ts.net/notes/slow', method: 'POST' }, 2000);
  await tick(); await tick();
  assert.equal(calls.length, 2);
  f.load();
  await assert.rejects(slow, e => e.code === 'failed');
  await tick();
  assert.equal(calls.length, 2, 'the taken POST was not sent again');
  const slow2 = f.a.WizBoundaryClient.request('net.fetch', { url: 'https://box.example.ts.net/notes/slow', method: 'POST' }, 2000);
  await tick(); await tick();
  assert.equal(calls.length, 3);
  const off = sh.B.attach(f.el); off();
  sh.B.attach(f.el);
  await assert.rejects(slow2, e => e.code === 'failed');
  await tick();
  assert.equal(calls.length, 3, 'attaching the frame again does not send the taken call twice');
  for (const r of later) r({ net: { status: 200, headers: [], body: new ArrayBuffer(0) } });
});

// wizard-os issue 2017: a link gives an open app a new place (`#item=…`). The frame fires load though its document is the
// same, and the app's calls in flight (also an answer half in) were cut off: "Failed to fetch" instead of the item.
test('a new #place in the same document keeps the channel and the calls in flight', async () => {
  const sh = shell(), f = frame(sh), resets = [];
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.onReset(el => resets.push(el));
  sh.B.attach(f.el);
  await tick();
  let answer; const calls = [];
  sh.B.serve((el, method, args) => { calls.push(args.method); return new Promise(r => { answer = r; }); });
  const url = ORIGIN + '/notes/api/item', call = f.a.WizBoundaryClient.request('net.fetch', { key: 'k', url, method: 'POST' }, 2000);
  await tick();
  const gen = sh.B.gen(f.el), before = resets.length;
  sh.B.moving(f.el, ORIGIN + '/notes/#note=b.md'); f.a.location.href = ORIGIN + '/notes/#note=b.md'; f.load();
  await tick(); await tick();
  assert.equal(sh.B.gen(f.el), gen, 'the same channel'); assert.equal(resets.length, before, 'nothing was stopped');
  assert.equal(sh.B.said(f.el), ORIGIN + '/notes/#note=b.md', 'the shell knows the new address');
  answer({ net: { status: 200, statusText: 'OK', headers: [], body: new ArrayBuffer(0), url, redirected: false } });
  assert.equal((await call).net.status, 200); assert.deepEqual(calls, ['POST'], 'asked once');
  f.load(); // the page reloads by itself: a new channel, as before
  assert.notEqual(sh.B.gen(f.el), gen);
});

test('a #place that loads a new document still gets a new channel, and the question never names the old one', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el);
  await tick();
  const gen = sh.B.gen(f.el), asked = [];
  // The new document: its own client, which has no channel yet.
  const next = frame(sh); f.el.contentWindow = next.a; next.app.add('message', e => { if (e.data.op === 'still') asked.push(e.data); });
  sh.B.moving(f.el, ORIGIN + '/notes/other#x'); f.load();
  await tick(); await tick();
  assert.equal(asked.length, 1); assert.equal('channel' in asked[0], false);
  assert.notEqual(sh.B.gen(f.el), gen, 'a new channel');
  assert.equal(sh.B.ready(f.el), true); assert.equal(next.a.WizBoundaryClient.ready, true);
  // One without the client says nothing: the hello comes after the wait, and an answer on a made-up channel is no proof.
  const now = sh.B.gen(f.el), timers = []; sh.g.setTimeout = (fn, ms) => { timers.push([fn, ms]); return timers.length; }; next.app.clear();
  sh.B.moving(f.el, '/notes/#y'); f.load();
  sh.ev.fire('message', { source: next.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, op: 'still', ask: 2, channel: 'guess' } });
  assert.equal(sh.B.gen(f.el), now); assert.equal(timers.length, 1); timers[0][0]();
  assert.notEqual(sh.B.gen(f.el), now);
});

// Slice 43: the window's own app path reaches the page in each hello, so its links that leave it go to the shell.
test('the hello names the window\'s app path (home); a bad one is never sent', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el, { home: '/notes/' }); await tick();
  assert.equal(f.a.WizBoundaryClient.home, '/notes/');
  f.load(); await tick();
  assert.equal(f.a.WizBoundaryClient.home, '/notes/', 'every new channel names it again');
  // An installed app under an encoded path (as within() admits it) is named too.
  const shE = shell(), e = frame(shE);
  e.a.WizBoundaryClient.connect({ onBack: () => false });
  shE.B.attach(e.el, { home: '/my%20app/' }); await tick();
  assert.equal(e.a.WizBoundaryClient.home, '/my%20app/');
  for (const home of ['/', 'notes/', '/notes', '/a/../b/', '/a%2f/', '/a%2E%2E/', '/a%25/', 'https://evil.example/x/', '/' + 'a'.repeat(600) + '/']) {
    const sh2 = shell(), g = frame(sh2);
    g.a.WizBoundaryClient.connect({ onBack: () => false });
    sh2.B.attach(g.el, { home }); await tick();
    assert.ok(g.a.WizBoundaryClient.ready);
    assert.equal(g.a.WizBoundaryClient.home, '', home.slice(0, 20));
  }
});

test('link.open is served only right after a real tap in this focused, visible window', async () => {
  const sh = shell(), f = frame(sh), seen = [];
  sh.B.serve((frameEl, method, args) => { seen.push([method, args.href]); return true; });
  f.a.WizBoundaryClient.connect({ onBack: () => false });
  sh.B.attach(f.el, { home: '/notes/' }); await tick();
  const ask = () => f.a.WizBoundaryClient.request('link.open', { href: 'https://example.com/' }).then(v => v, e => e.code);
  assert.equal(await ask(), 'refused', 'no tap: nothing opens');
  sh.g.navigator = { userActivation: { isActive: true } };
  assert.equal(await ask(), 'refused', 'a tap elsewhere in the shell (the frame has no focus) is not enough');
  sh.g.document.activeElement = f.el;
  assert.equal(await ask(), true);
  assert.deepEqual(seen, [['link.open', 'https://example.com/']]);
  // Beside the chat (AI apps) the app's workspace keeps `hidden` though the layout draws it (tasks#10); a hidden one stays refused.
  const inside = drawn => sel => sel.split(/,\s*/).some(one => one.startsWith('[hidden]') && !(drawn && one.endsWith(':not(.wsp[data-aad-role])'))) ? {} : null;
  f.el.closest = inside(true); assert.equal(await ask(), true);
  f.el.closest = inside(false); assert.equal(await ask(), 'refused');
});

// wizard-ux issue 2372: the shell's orb floats over a sandboxed app; the app (which the shell can't read) says how far
// up the orb must move to leave its own bottom controls tappable, as one number, again after a reload.
test('orb over a sandboxed app: the app answers how far up the orb moves, only a number', async () => {
  const sh = shell(), f = frame(sh);
  f.a.WizBoundaryClient.connect({ onBack: () => false, onTheme: () => true });
  // The app's page: a search bar along the bottom (top 744 of an 800 px window) that stays on the screen.
  const bar = { nodeType: 1, parentElement: null, closest() { return this; }, getBoundingClientRect: () => ({ top: 744, bottom: 788, left: 12, right: 400, width: 388, height: 44 }) };
  Object.assign(f.a, { innerWidth: 412, innerHeight: 800, getComputedStyle: () => ({ position: 'static', overflowY: 'visible' }), MutationObserver: class { observe() {} disconnect() {} } });
  Object.assign(f.a.document, { documentElement: {}, scrollingElement: { scrollHeight: 800, clientHeight: 800 }, elementFromPoint: (x, y) => (y >= 744 && y <= 788 ? bar : null) });
  sh.B.attach(f.el);
  await tick();
  const seen = []; sh.B.onOrbLift(fr => seen.push(sh.B.orbLift(fr)));
  assert.equal(sh.B.orbLift(f.el), 0, 'no orb over the window yet');
  sh.B.orbSpot(f.el, { x: 344, y: 740, w: 52, h: 52 });
  await tick(); await tick(); await tick();
  assert.equal(sh.B.orbLift(f.el), 740 + 52 - 744 + 8, 'the orb ends 8 px above the bar');
  const msg = f.sent.filter(m => m.data.op === 'orb.lift').at(-1).data;
  assert.deepEqual(Object.keys(msg).sort(), ['aside', 'channel', 'op', 'px', 'type', 'version'], 'nothing but the number and a yes/no crosses');
  assert.equal(msg.aside, false); assert.equal(sh.B.orbAside(f.el), false);
  // A reload: a new document says it again on the new channel (the shell sends the spot again on ready).
  f.load(); assert.equal(sh.B.orbLift(f.el), 0);
  await tick(); await tick(); await tick();
  assert.equal(sh.B.orbLift(f.el), 56);
  // Nothing under the orb any more: it rests.
  f.a.document.elementFromPoint = () => null;
  sh.B.orbSpot(f.el, { x: 344, y: 741, w: 52, h: 52 });
  await tick(); await tick(); await tick();
  assert.equal(sh.B.orbLift(f.el), 0);
  assert.ok(seen.includes(56) && seen.at(-1) === 0, JSON.stringify(seen));
  // The page scrolled to the end of a list whose last row's switch sits under the orb: the orb steps aside.
  const sw = { nodeType: 1, parentElement: null, closest() { return this; }, getBoundingClientRect: () => ({ top: 744, bottom: 784, left: 348, right: 396, width: 48, height: 40 }) };
  Object.assign(f.a.document, { scrollingElement: { scrollHeight: 3000, clientHeight: 800, scrollTop: 2200 }, elementFromPoint: (x, y) => (x >= 348 && y >= 744 && y <= 784 ? sw : null) });
  sh.B.orbSpot(f.el, { x: 344, y: 742, w: 52, h: 52 });
  await tick(); await tick(); await tick();
  assert.equal(sh.B.orbAside(f.el), true);
  assert.equal(sh.B.orbLift(f.el), 0);
  // A made-up answer is only ever a number within the window; with no orb over the window it counts for nothing.
  sh.ev.fire('message', { source: f.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel: f.sent.at(-1).data.channel, op: 'orb.lift', px: 'all' } });
  assert.equal(sh.B.orbLift(f.el), 0);
  sh.B.orbSpot(f.el, null);
  sh.ev.fire('message', { source: f.a, origin: 'null', data: { type: 'wizard:boundary', version: 1, channel: f.sent.at(-1).data.channel, op: 'orb.lift', px: 300 } });
  assert.equal(sh.B.orbLift(f.el), 0);
});
