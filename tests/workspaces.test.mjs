import test from 'node:test';
import { withSkinHostParts } from './fixtures/skin-host-parts.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { withWebParts } from './fixtures/web-parts.mjs';
import { world, deskWorld, layout, FakePointerEvent } from './fixtures/ai-apps-world.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';
import { cascade } from './fixtures/mini-css.mjs';
const root = new URL('../', import.meta.url);
const read = p => withWebParts(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const source = read('web/core/workspaces.js');
const plain = x => JSON.parse(JSON.stringify(x));
// The AI apps view itself (tests/fixtures/ai-apps-world.mjs), with a shared switcher stand-in that records its use.
const LIST = [{ id: 'this', name: 'Miguel', current: true }, { id: 'g1', name: 'Carlos', org: 'Acme', current: false, url: 'https://carlos.example' }, { id: 'g2', name: 'Ana', current: false }];
async function aiView(shell, { visible = false } = {}) {
  const made = shell === 'desktop' ? deskWorld() : { w: world() }, w = made.w, used = [];
  w.api.workspaces.list = () => LIST.map(x => ({ ...x }));
  globalThis.WizWorkspaces = { visible, openMenu: el => used.push(['menu', el.className]), switch: id => (used.push(['switch', id]), Promise.resolve()), subscribe: () => () => {}, close() {} };
  (await layout()).default(w.api);
  return { w, used, keys: made.keys };
}
const openList = (v, shell) => {
  if (shell === 'desktop') v.w.q('.aad-ws').dispatchEvent(new FakePointerEvent('click'));
  else { v.w.q('.aa-menu').dispatchEvent(new FakePointerEvent('click')); v.w.q('.aa-dws').dispatchEvent(new FakePointerEvent('click')); }
};

class El extends EventTarget {
  constructor(tag) { super(); this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attrs = {}; this.style = {}; this.textContent = ''; this.namespaceURI = 'http://www.w3.org/2000/svg'; this.className = ''; this.classList = { contains: s => this.className.split(' ').includes(s), add: s => { this.className += ' ' + s; }, toggle: (s, on) => { this.className = this.className.split(' ').filter(x => x !== s).concat(on ? [s] : []).join(' '); } }; }
  append(...nodes) { for (const n of nodes) { n.remove(); n.parentNode = this; this.children.push(n); } }
  prepend(n) { const rest = this.children; this.children = []; this.append(n); this.children.push(...rest); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  toggleAttribute(k, on) { if (on) this.setAttribute(k, ''); else this.removeAttribute(k); }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(n => n !== this); this.parentNode = null; }
  contains(n) { return n === this || this.children.some(c => c.contains(n)); }
  focus() { this.focused = true; }
  getBoundingClientRect() { return { left: 12, top: 12, bottom: 56, width: 44, height: 44 }; }
  querySelectorAll(s) { const all = this.children.flatMap(n => [n, ...n.querySelectorAll('*')]); return all.filter(n => s === '*' || s === n.tagName.toLowerCase() || (s.startsWith('.') && n.className.split(' ').includes(s.slice(1))) || (s.startsWith('[data-workspace-id=') && n.dataset.workspaceId === s.match(/="([^"]+)"/)[1])); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
}
function boot({ native = false, items = [], devices = { this: { wizard: 'Local Wizard' }, devices: [], managed: [] }, local = [], shell = 'desktop', call, hash = '', timers = null, reach = null, tweaks = '', clock = null } = {}) {
  const win = new EventTarget(), body = new El('body'), html = new El('html'), slot = new El('div'), data = new Map([['wos.workspaces.v1', JSON.stringify(local)], ...(reach ? [['wos.workspaces.reach.v1', JSON.stringify(reach)]] : [])]), stack = [], toasts = [], calls = [], nav = [], replaced = [], hooks = {};
  const document = { body, documentElement: html, createElement: tag => new El(tag), createElementNS: (_ns, tag) => new El(tag), querySelector: () => slot, querySelectorAll: () => [], getElementById: () => body };
  const host = { env: { shell }, route: () => ({ view: 'desk', desk: 0 }), on: (k, fn) => { hooks[k] = fn; }, listen: (el, k, fn) => el.addEventListener(k, fn), mount: n => body.append(n), toast: x => toasts.push(x), back: { push(fn) { stack.push(fn); return () => { const at = stack.indexOf(fn); if (at >= 0) stack.splice(at, 1); }; } } };
  let setup; html.dataset.tweaks = tweaks;
  win.wizardUX = { native: { workspaces: native } };
  win.WizCore = { bridge: { call: async (method, params) => { calls.push({ method, params }); return call ? call(method, params) : method === 'workspaces.list' ? { active: items[0]?.id, items } : { ok: true }; } } };
  win.WosResources = { state: { devices } };
  win.WosSkinHost = { builtin: (_id, fn) => { setup = fn; } };
  win.WosSettings = { register: f => { assert.equal(typeof f.html, 'function'); win.settings = f; } };
  win.innerWidth = 1280;
  const storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
  const custom = class extends Event { constructor(k, opts) { super(k); this.detail = opts.detail; } };
  vm.runInNewContext(source, { window: win, document, localStorage: storage, location: { origin: 'https://here.test', hostname: 'here.test', pathname: '/wizard-os-home/', search: '', hash, assign: x => nav.push(x) }, history: { state: null, replaceState: (_s, _t, u) => { replaced.push(u); } }, URL, ...(clock ? { Date: class extends Date { static now() { return clock(); } } } : {}), CustomEvent: custom, AbortController, AbortSignal, CSS: { escape: v => v }, crypto: { randomUUID }, fetch: () => { throw new Error('fixture must not fetch'); }, setTimeout: timers ? (fn, ms) => timers.push({ fn, ms }) : () => { throw new Error('no idle timers'); }, setInterval: () => { throw new Error('no polling'); } });
  return { w: win.WizWorkspaces, start: () => setup(host), win, body, slot, stack, toasts, calls, nav, data, hooks, replaced };
}
const remote = (id = 'other', extra = {}) => ({ id, name: 'Other Wizard', url: 'https://other.test', kind: 'remote', status: 'ready', ...extra });
const managed = (extra = {}) => remote('managed', { kind: 'managed', role: 'technical-admin', org: 'Example group', ...extra });
test('desktop: one Wizard hides the stock control; two: icon only', async () => {
  const b = boot({ shell: 'desktop' }); const stop = b.start(); await b.w.list();
  const control = b.slot.querySelector('button');
  assert.equal(control.hidden, true);
  await b.w.add({ name: 'Second', url: 'http://private-box:8923' });
  assert.equal(control.hidden, false); assert.equal(control.textContent, ''); assert.equal(control.querySelectorAll('svg').length, 1);
  assert.match(control.getAttribute('aria-label'), /Local Wizard/); stop();
});
test('native list renders active check, status, role and grouping', async () => {
  const b = boot({ native: true, items: [remote('mac', { name: 'My Mac', kind: 'this-mac' }), managed()] });
  b.start(); await b.w.list(); b.w.openMenu(b.slot.querySelector('button'));
  const panel = b.body.querySelector('.wz-workspaces-panel');
  assert.equal(panel.querySelectorAll('[data-workspace-id="mac"]')[0].getAttribute('aria-checked'), 'true');
  assert.equal(panel.querySelectorAll('h3')[0].textContent, 'My Wizards');
  assert.equal(panel.querySelectorAll('h3')[1].textContent, 'Managed · Example group');
  assert.match(panel.querySelectorAll('small')[1].textContent, /Technical Admin/);
});
test('web fallback merges devices managed before per-device saved entries; no duplicates', async () => {
  const b = boot({ devices: { this: { wizard: 'Local' }, managed: [managed(), managed({ id: 'not-ready', url: '' })] }, local: [remote(), remote('duplicate', { url: 'https://other.test' })] });
  const state = await b.w.list();
  assert.deepEqual(plain(state.items.map(v => v.id)), ['this', 'managed', 'not-ready']);
  assert.equal(state.items.find(v => v.id === 'not-ready').url, '');
  const c = boot({ devices: { managed: [managed()] }, local: [remote('saved', { url: 'https://saved.test' })] });
  assert.deepEqual(plain((await c.w.list()).items.map(v => v.id)), ['this', 'managed', 'saved']);
});
test('group only when both My and Managed exist; organization is display-only', async () => {
  const b = boot(); await b.w.list();
  assert.equal(b.w.groups([managed()])[0].label, '');
  assert.equal(b.w.groups([remote()])[0].label, '');
  assert.deepEqual(plain(b.w.groups([remote(), managed()]).map(v => v.label)), ['My Wizards', 'Managed · Example group']);
});
test('switch synchronously marks retained menu item busy+active and closes before native resolves', async () => {
  let resolve;
  const b = boot({ native: true, items: [remote('one'), remote('two')], call: method => method === 'workspaces.list' ? { active: 'one', items: [remote('one'), remote('two')] } : new Promise(r => { resolve = r; }) });
  b.start(); await b.w.list(); b.w.openMenu(b.slot.querySelector('button'));
  const row = b.body.querySelector('[data-workspace-id="two"]'), p = b.w.switch('two');
  assert.equal(b.body.querySelector('.wz-workspaces-panel'), null);
  assert.equal(row.getAttribute('aria-busy'), 'true'); assert.equal(row.getAttribute('aria-checked'), 'true');
  assert.equal(b.w.snapshot().active, 'two'); assert.equal(b.stack.length, 0);
  assert.equal(b.slot.querySelector('button').getAttribute('aria-busy'), 'true');
  assert.deepEqual(plain(b.calls.at(-1)), { method: 'workspaces.switch', params: { id: 'two' } });
  resolve({ ok: true }); await p;
});
test('failed native switch rolls back and toasts, no navigation', async () => {
  const b = boot({ native: true, items: [remote('one'), remote('two')], call: method => method === 'workspaces.list' ? { active: 'one', items: [remote('one'), remote('two')] } : Promise.reject(new Error('offline')) });
  b.start(); await b.w.list(); await assert.rejects(b.w.switch('two'), /offline/);
  assert.equal(b.w.snapshot().active, 'one'); assert.equal(b.toasts.length, 1); assert.equal(b.nav.length, 0);
});
test('navigation fallback keeps shell path only for an origin, drops current query/thread state', async () => {
  const b = boot({ local: [remote()] }); await b.w.list(); await b.w.switch('other');
  assert.equal(b.nav.length, 1); assert.match(b.nav[0], /^https:\/\/other\.test\/wizard-os-home\/#wzfrom=/);
  assert.equal(b.w.destination('http://private-box:8923'), 'http://private-box:8923/wizard-os-home/');
  assert.equal(b.w.destination('https://other.test/a/'), 'https://other.test/a/');
});
test('add validates http/https, credentials, name, duplicates and storage; rename/remove only forget', async () => {
  const b = boot(); await b.w.list();
  for (const url of ['javascript:alert(1)', 'file:///tmp', 'ftp://box', 'box', 'https://user:pass@box']) await assert.rejects(b.w.add({ name: 'No', url }), /http/);
  await assert.rejects(b.w.add({ url: 'https://other.test', name: ' ' }), /name/);
  await b.w.add({ url: 'http://private-box:8923', name: 'Private computer' });
  const entry = b.w.snapshot().items.at(-1); assert.equal(entry.kind, 'remote');
  await assert.rejects(b.w.add({ url: entry.url, name: 'Duplicate' }), /already/);
  await b.w.rename(entry.id, 'Renamed'); assert.equal(b.w.snapshot().items.at(-1).name, 'Renamed');
  await b.w.remove(entry.id); assert.equal(b.w.snapshot().items.length, 1);
  assert.deepEqual(JSON.parse(b.data.get('wos.workspaces.v1')), []);
  await assert.rejects(b.w.remove('this'), /at least one/);
});
test('native add, rename, remove call bridge; last removal is refused without bridge call', async () => {
  const b = boot({ native: true, items: [remote('one'), remote('two')] }); await b.w.list();
  await b.w.add(); await b.w.rename('two', 'New name'); await b.w.remove('two');
  for (const action of ['add', 'rename', 'remove']) assert.ok(b.calls.some(c => c.method === 'workspaces.' + action));
  const only = boot({ native: true, items: [remote('one')] }); await only.w.list();
  await assert.rejects(only.w.remove('one'), /at least one/); assert.equal(only.calls.length, 1);
});
test('no URL stays greyed and explains why, never switches or navigates', async () => {
  const b = boot({ devices: { managed: [managed({ url: '' })] } }); b.start(); await b.w.list(); b.w.openMenu(b.slot.querySelector('button'));
  const row = b.body.querySelector('[data-workspace-id="managed"]');
  assert.equal(row.getAttribute('aria-disabled'), 'true'); row.dispatchEvent(new Event('click'));
  assert.match(b.body.querySelector('.wz-workspaces-why').textContent, /isn’t running Wizard yet/);
  await assert.rejects(b.w.switch('managed'), /isn’t running/); assert.equal(b.nav.length, 0);
});
test('wizard-ux#1640: the Add a Wizard sheet survives the keyboard resize; the anchored menu still closes', async () => {
  for (const shell of ['phone', 'desktop']) {
    const b = boot({ shell, local: [remote()] }); b.start(); await b.w.list();
    await b.w.add();
    const sheet = b.body.querySelector('.wz-workspaces-panel');
    assert.match(sheet.className, /is-sheet/);
    const url = sheet.querySelectorAll('input').find(n => n.name === 'url'); assert.equal(url.focused, true);
    b.win.dispatchEvent(new Event('resize'));
    assert.equal(b.body.querySelector('.wz-workspaces-panel'), sheet, shell + ': sheet stays open after the keyboard resize');
    assert.equal(b.stack.length, 1); b.stack.at(-1)(); assert.equal(b.body.querySelector('.wz-workspaces-panel'), null);
    b.w.openMenu(b.slot.querySelector('button') || b.body.querySelector('button'));
    assert.ok(b.body.querySelector('.wz-workspaces-panel'));
    b.win.dispatchEvent(new Event('resize'));
    assert.equal(b.body.querySelector('.wz-workspaces-panel'), null, shell + ': anchored menu still closes on resize');
  }
});
test('wizard-ux#1640: with only one Wizard, a shell repaint keeps the Add a Wizard sheet open', async () => {
  for (const shell of ['phone', 'desktop']) {
    const b = boot({ shell }); b.start(); await b.w.list(); assert.equal(b.w.visible, false);
    await b.w.add(); const sheet = b.body.querySelector('.wz-workspaces-panel');
    for (const k of ['render', 'route', 'home']) b.hooks[k]();
    b.win.dispatchEvent(new Event('resize'));
    assert.equal(b.body.querySelector('.wz-workspaces-panel'), sheet, shell + ': sheet stays open with one Wizard');
  }
});
test('menu Back registration and teardown stay bounded across 100 opens', async () => {
  const b = boot({ local: [remote()] }); const stop = b.start(); await b.w.list();
  for (let i = 0; i < 100; i++) { b.w.openMenu(b.slot.querySelector('button')); assert.equal(b.stack.length, 1); b.stack.at(-1)(); assert.equal(b.stack.length, 0); }
  stop(); assert.equal(b.body.children.length, 0);
});
test('native event refresh and web storage events use bounded state without timers', async () => {
  const b = boot({ native: true, items: [remote('one')] }); await b.w.list();
  const event = new Event('wizard:workspaces'); event.detail = { active: 'two', items: [remote('one'), remote('two')] }; b.win.dispatchEvent(event);
  assert.equal(b.w.snapshot().active, 'two'); assert.equal(b.w.visible, true);
  const many = boot({ local: Array.from({ length: 1000 }, (_, i) => remote('id-' + i, { url: 'https://box-' + i + '.test' })) });
  await many.w.list(); assert.equal(many.w.snapshot().items.length, 100);
  const off = many.w.subscribe(() => {}); off();
});
test('registry read path preserves validated workspace address, kind and role', async () => {
  const { cleanRegistry } = await import('../tools/system-devices.mjs');
  const result = cleanRegistry({ managed: [managed({ id: 'team', kind: 'company', url: 'http://private-box:8923' }), managed({ id: 'unsafe', url: 'javascript:alert(1)' })] }).managed;
  assert.equal(result[0].url, 'http://private-box:8923/'); assert.equal(result[0].kind, 'company'); assert.equal(result[0].role, 'technical-admin');
  assert.equal(result[1].url, undefined);
});
test('another Wizard of the same owner (kind remote) lists under My Wizards, switchable', async () => {
  const { cleanRegistry } = await import('../tools/system-devices.mjs');
  const reg = cleanRegistry({ managed: [{ id: 'wizard-james', name: 'WizardOS 2', kind: 'remote', url: 'https://wizard-james.example.ts.net:8796/wizard-os-home/', role: 'owner' }] });
  assert.equal(reg.managed[0].kind, 'remote');
  const b = boot({ devices: reg });
  const state = await b.w.list();
  const it = state.items.find(v => v.id === 'wizard-james');
  assert.equal(it.kind, 'remote'); assert.equal(it.name, 'WizardOS 2'); assert.equal(b.w.groups(state.items)[0].label, '');
  await b.w.switch('wizard-james'); assert.equal(b.nav.length, 1); assert.match(b.nav[0], /^https:\/\/wizard-james\.example\.ts\.net:8796\/wizard-os-home\/#wzfrom=/);
});
test('switching carries a safe way back; the target saves it once and strips the hash', async () => {
  const a = boot({ local: [remote()], devices: { this: { wizard: 'WizardOS 1' } } }); await a.w.list(); await a.w.switch('other');
  const hash = new URL(a.nav[0]).hash;
  const carried = JSON.parse(decodeURIComponent(hash.slice('#wzfrom='.length)));
  assert.deepEqual(plain(carried), { name: 'WizardOS 1', url: 'https://here.test/wizard-os-home/' });
  const b = boot({ hash }); // the target Wizard (its own origin is simulated by a different saved list)
  assert.deepEqual(b.replaced, ['/wizard-os-home/']);
  assert.deepEqual(JSON.parse(b.data.get('wos.workspaces.v1')).map(v => v.url), []);  // same origin as itself: never saved
  const c = boot({ hash: '#wzfrom=' + encodeURIComponent(JSON.stringify({ name: 'WizardOS 1', url: 'https://first.test/wizard-os-home/' })) });
  const saved = JSON.parse(c.data.get('wos.workspaces.v1')); assert.equal(saved.length, 1); assert.equal(saved[0].name, 'WizardOS 1'); assert.equal(saved[0].url, 'https://first.test/wizard-os-home/');
  assert.deepEqual(plain((await c.w.list()).items.map(v => v.name)), ['Local Wizard', 'WizardOS 1']);
  const bad = boot({ hash: '#wzfrom=' + encodeURIComponent(JSON.stringify({ name: 'X', url: 'javascript:alert(1)' })) });
  assert.equal(bad.data.get('wos.workspaces.v1'), '[]');
  const junk = boot({ hash: '#wzfrom=%E0%A4%A' }); assert.equal(junk.data.get('wos.workspaces.v1'), '[]');
});
test('both shells load module; bridge.handle preserves native capability', async () => {
  for (const f of ['web/index.html', 'web/desktop.html']) {
    const h = read(f), d = createDocument(); d.documentElement.innerHTML = h.slice(h.indexOf('<head'), h.lastIndexOf('</html>'));
    assert.ok(d.querySelectorAll('script[src]').some(x => x.getAttribute('src') === 'core/workspaces.js'), f);
  }
  // the bridge adds its fields beside what the native side already put on window.wizardUX
  const bridge = read('web/core/bridge.js'), bl = bridge.slice(bridge.indexOf('window.wizardUX = { ...window.wizardUX,'), bridge.indexOf('\n', bridge.indexOf('window.wizardUX = { ...window.wizardUX,')));
  const win = { wizardUX: { native: 'android', handle: 'kept' }, WIZ_SHELL: 'phone' };
  vm.runInNewContext(bl, { window: win, VERSION: 'v', EVENTS: [] });
  assert.equal(win.wizardUX.native, 'android'); assert.equal(win.wizardUX.handle, 'kept'); assert.equal(win.wizardUX.shell, 'phone');
});
test('the AI-apps sidebar/phone workspace lists offer a switch for a Wizard with an address', async () => {
  for (const shell of ['desktop', 'phone']) {
    const v = await aiView(shell); openList(v, shell);
    const rows = v.w.qa(shell === 'desktop' ? '.aad-wr' : '.aa-sh-row').filter(r => r.textContent.includes('Carlos') || r.textContent.includes('Ana'));
    const carlos = rows.find(r => r.textContent.includes('Carlos')), ana = rows.find(r => r.textContent.includes('Ana'));
    assert.ok(carlos && ana, shell);
    assert.match(carlos.textContent, /Another Wizard · tap to switch/, `${shell}: a Wizard with an address can be switched to`);
    assert.equal(carlos.getAttribute('tabindex'), '0'); assert.doesNotMatch(ana.textContent, /tap to switch/, `${shell}: no address, no switch`);
    for (const key of ['Enter', ' ']) { const e = new FakePointerEvent('keydown', { key }); carlos.dispatchEvent(e); assert.ok(e.defaultPrevented, `${shell} ${JSON.stringify(key)}`); }
    carlos.dispatchEvent(new FakePointerEvent('click'));
    assert.deepEqual(v.used.filter(u => u[0] === 'switch').map(u => u[1]), ['g1', 'g1', 'g1'], `${shell}: Enter, Space and a tap switch`);
  }
  // the host hands the view an address only when it is a web address (the real skin-host workspaces list())
  const host = withSkinHostParts(readFileSync(new URL('../web/core/skin-host.js', import.meta.url), 'utf8')), from = host.indexOf('      workspaces: Object.freeze({');
  const managed = [{ id: 'g1', name: 'Carlos', url: 'https://carlos.example' }, { id: 'g2', name: 'Ana', url: 'javascript:alert(1)' }, { id: 'g3', name: 'Eve', url: 'carlos.example' }, { id: 'g4', name: 'Hal', url: 'HTTP://hal.example' }];
  const c = { live: () => true, isDoc: true, window: { WosResources: { state: { devices: { this: { wizard: 'Mine' }, managed } } }, WizConfig: { owner: () => 'Owner' } } };
  vm.createContext(c); vm.runInContext(`this.api = ({ ${host.slice(from, host.indexOf('      aiUsage: Object.freeze({', from))} });`, c);
  assert.deepEqual(JSON.parse(JSON.stringify(c.api.workspaces.list().map(w => [w.id, w.url ?? null]))), [['this', null], ['g1', 'https://carlos.example'], ['g2', null], ['g3', null], ['g4', 'HTTP://hal.example']]);
});
test('Android app: the switcher asks the app to switch in place and never navigates the WebView to another origin', async () => {
  const asked = [];
  const b = boot({ devices: { this: { wizard: 'Archimedes' }, managed: [managed({ id: 'wizard-james', name: 'WizardOS 2', kind: 'remote', url: 'https://wizard-james.example.ts.net:8796/wizard-os-home/' })] } });
  b.win.WizardOSNative = { switchWizard: origin => { asked.push(origin); return 'started'; } };
  b.start(); await b.w.list(); await b.w.switch('wizard-james');
  assert.deepEqual(asked, ['https://wizard-james.example.ts.net:8796']);
  assert.equal(b.nav.length, 0, 'location.assign would leave the app for the phone browser');
  assert.equal(b.w.snapshot().active, 'wizard-james');
  b.w.switchFailed(); // the app could not switch (Tailscale off, recording in progress): the open Wizard stays active
  assert.equal(b.w.snapshot().active, 'this'); b.w.switchFailed(); assert.equal(b.w.snapshot().active, 'this');
});
test('Android app refusing an address keeps the old navigation fallback', async () => {
  const b = boot({ local: [remote()] });
  b.win.WizardOSNative = { switchWizard: () => 'refused' };
  await b.w.list(); await b.w.switch('other');
  assert.equal(b.nav.length, 1); assert.match(b.nav[0], /^https:\/\/other\.test\/wizard-os-home\/#wzfrom=/);
});

// James, 9 Nov 2026: on the desktop AI apps view the stock bar icon sat over the chat's own title and hid in other arrangements, so
// the switcher looked missing. The sidebar header name is the switcher while the sidebar shows; the collapsed rail has its own layers button.
test('AI apps view: no stock bar icon over the chat title; the rail carries the shared switcher button', async () => {
  const d = createDocument(); d.documentElement.setAttribute('data-shell', 'desktop'); d.documentElement.setAttribute('data-layout', 'ai-apps');
  d.body.innerHTML = '<div id="bar"><button class="wz-workspaces-control"></button></div>';
  assert.equal(cascade(d.querySelector('.wz-workspaces-control'), read('web/layouts/ai-apps/desktop.css')).display?.value, 'none');
  for (const visible of [false, true]) {
    const v = await aiView('desktop', { visible }), rail = v.w.q('.aad-rail'), ws = rail && rail.children.find(c => /aad-rws/.test(c.className));
    assert.ok(ws, 'the rail has the switcher button'); assert.equal(ws.hidden, !visible, 'icon only shows with two or more Wizards');
    if (visible) { ws.dispatchEvent(new FakePointerEvent('click')); assert.deepEqual(v.used.filter(u => u[0] === 'menu').length, 1, 'the one shared menu, not a second implementation'); }
  }
  const P = await import(new URL('web/layouts/ai-apps/parts.js', root).href);
  assert.ok(typeof P.appLayers === 'function');
});

test('AI apps header name opens the shared switcher menu with two or more Wizards, so a box without the devices registry still lists its way back', async () => {
  for (const shell of ['desktop', 'phone']) {
    const v = await aiView(shell, { visible: true });
    if (shell === 'phone') v.w.q('.aa-menu').dispatchEvent(new FakePointerEvent('click'));
    v.w.q(shell === 'desktop' ? '.aad-ws' : '.aa-dws').dispatchEvent(new FakePointerEvent('click'));
    assert.equal(v.used.filter(u => u[0] === 'menu').length, 1, `${shell}: the shared menu`);
    const solo = await aiView(shell, { visible: false });
    openList(solo, shell); assert.equal(solo.used.length, 0, `${shell}: one Wizard: the view's own list`);
  }
});

test('wizard-ux#1209: ⌥O opens the same shared menu as the header name, and Manage workspaces opens Settings › Connections', async () => {
  const v = await aiView('desktop', { visible: true });
  const down = v.keys.map(k => k.down({ altKey: true, code: 'KeyO', key: 'o' }));
  assert.ok(down.includes(true));
  assert.equal(v.used.filter(u => u[0] === 'menu').length, 1, 'the shortcut never opens the registry-only list over two or more Wizards');
  for (const shell of ['desktop', 'phone']) {
    const s1 = await aiView(shell); openList(s1, shell);
    s1.w.q(shell === 'desktop' ? '.aad-wm' : '.aa-sh-manage').dispatchEvent(new FakePointerEvent('click'));
    assert.equal(s1.w.st.settings.at(-1), 'connections', `${shell}: not Network & security`);
  }
});

// Settings › Connections › Wizards (wizard-ux#1670). `act` gets the tapped element; this stands in for it.
const tap = (attr, id) => ({ closest: s => s === `[${attr}]` ? { dataset: { [attr.replace(/^data-/, '').replace(/-(\w)/g, (_m, c) => c.toUpperCase())]: id } } : null });
const sheetSubmit = async (b, values) => {
  const panel = b.body.querySelector('.wz-workspaces-panel'), form = panel.querySelector('form');
  for (const input of panel.querySelectorAll('input')) if (input.name in values) input.value = values[input.name];
  form.dispatchEvent(new Event('submit', { cancelable: true })); for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  return panel;
};
// owner-correction: humanitylabs-org/wizard-ux#1670 · 2026-11-20 · "we should probably have a Manage Wizards section with an easy way to update these or manage them"
test('wizard-ux#1670: Settings lists every saved Wizard; Rename, Change address and Remove (with Undo) work from there', async () => {
  const timers = [], old = remote('old', { name: 'Forum', url: 'https://forum-old.test' }), dead = remote('dead', { name: 'Gone', url: 'https://gone.test' });
  const b = boot({ local: [old, dead], timers, reach: { 'https://gone.test': { ok: Date.now() - 40 * 864e5 } } }); b.start(); await b.w.list();
  const f = b.win.settings; assert.deepEqual(plain(f.aliases), ['saved-wizards', 'wizards']);
  let html = f.html();
  for (const v of ['Local Wizard', 'Forum', 'forum-old.test', 'Gone', 'gone.test', 'Add a Wizard']) assert.ok(html.includes(v), v);
  assert.match(html, /data-saved-wizard="dead"[^>]*|is-stale[^>]*data-saved-wizard="dead"/);
  assert.match(html, /class="st-row static wz-saved is-stale" data-saved-wizard="dead"/, 'a Wizard not reached for a long time is marked plainly');
  assert.match(html, /Unreachable for a long time · last reached/);
  assert.match(html, /Not reached from this device yet/, 'never reached from here says so');
  for (const id of ['old', 'dead']) for (const a of ['rename', 'address', 'remove']) assert.ok(html.includes(`data-wizard-${a}="${id}"`), a + ' ' + id);
  assert.ok(!html.includes('data-wizard-remove="this"'), 'the Wizard you are on has no Remove');
  // Rename
  assert.equal(f.act({}, tap('data-wizard-rename', 'old')), true);
  let panel = b.body.querySelector('.wz-workspaces-panel'); assert.equal(panel.querySelectorAll('input')[0].value, 'Forum');
  await sheetSubmit(b, { name: 'Forum (James)' });
  assert.equal(b.body.querySelector('.wz-workspaces-panel'), null, 'the sheet closes once saved');
  assert.equal(b.w.snapshot().items.find(v => v.id === 'old').name, 'Forum (James)');
  // Change address: a bad one and a duplicate are refused in the sheet; a good one is saved under the same entry.
  f.act({}, tap('data-wizard-address', 'old'));
  panel = await sheetSubmit(b, { url: 'forum-new' });
  assert.match(panel.querySelector('.wz-workspaces-error').textContent, /http/);
  panel = await sheetSubmit(b, { url: 'https://gone.test' });
  assert.match(panel.querySelector('.wz-workspaces-error').textContent, /already/);
  await sheetSubmit(b, { url: 'https://forum-new.test' });
  assert.equal(b.body.querySelector('.wz-workspaces-panel'), null);
  const moved = b.w.snapshot().items.find(v => v.id === 'old');
  assert.equal(moved.url, 'https://forum-new.test/'); assert.equal(moved.name, 'Forum (James)');
  assert.ok(f.html().includes('forum-new.test') && !f.html().includes('forum-old.test'));
  // Remove: one tap, no typed confirmation; Undo puts the same entry back.
  f.act({}, tap('data-wizard-remove', 'dead')); for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  assert.ok(!b.w.snapshot().items.some(v => v.id === 'dead'), 'removed at once');
  assert.ok(!f.html().includes('data-saved-wizard="dead"'));
  const bar = b.body.querySelector('.wz-workspaces-undo'); assert.match(bar.querySelector('span').textContent, /Removed Gone/);
  assert.equal(timers.at(-1).ms, 6000, 'the Undo bar goes after about six seconds');
  bar.querySelector('button').dispatchEvent(new Event('click')); for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  assert.equal(b.body.querySelector('.wz-workspaces-undo'), null);
  assert.deepEqual(plain(b.w.snapshot().items.find(v => v.id === 'dead')), plain({ ...dead, url: 'https://gone.test/', status: 'unknown', subtitle: '', role: '', org: '', source: 'local' }));
  // Removed for good once the bar is gone: its timer drops it.
  f.act({}, tap('data-wizard-remove', 'dead')); for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  timers.at(-1).fn(); assert.equal(b.body.querySelector('.wz-workspaces-undo'), null);
  assert.deepEqual(JSON.parse(b.data.get('wos.workspaces.v1')).map(v => v.id), ['old']);
});
test('wizard-ux#1670: the switcher menu has Manage Wizards, which opens Settings › Connections › Wizards', async () => {
  const b = boot({ local: [remote()] }), routed = []; b.start(); await b.w.list();
  b.win.WizCore.deeplink = { route: href => { routed.push(href); return true; } };
  b.w.openMenu(b.slot.querySelector('button'));
  const man = b.body.querySelector('.wz-workspaces-manage'); assert.equal(man.textContent, 'Manage Wizards'); assert.equal(man.getAttribute('role'), 'menuitem');
  man.dispatchEvent(new Event('click'));
  assert.deepEqual(routed, ['https://here.test/wizard-os-home/?view=saved-wizards']);
  assert.equal(b.body.querySelector('.wz-workspaces-panel'), null, 'the menu closes');
  const c = boot({ local: [remote()] }); c.start(); await c.w.list(); c.w.manage();
  assert.match(c.toasts.at(-1), /Settings › Connections/, 'without the deep link it says where to go');
});
test('wizard-ux#1670: a failed switch in the Android app marks that Wizard unreachable; a switch that went through marks it reached', async () => {
  const b = boot({ local: [remote('gone', { name: 'Gone', url: 'https://gone.test' }), remote('up', { name: 'Up', url: 'https://up.test' })] }); b.start(); await b.w.list();
  b.win.WizardOSNative = { switchWizard: () => 'started' };
  await b.w.switch('gone'); b.w.switchFailed();
  let html = b.win.settings.html();
  assert.match(html, /class="st-row static wz-saved is-stale" data-saved-wizard="gone"/);
  assert.match(html, /gone\.test · Not reachable</);
  await b.w.switch('up'); b.win.dispatchEvent(new Event('pagehide'));
  html = b.win.settings.html();
  assert.match(html, /data-saved-wizard="up"><span class="st-tx"><b>Up<\/b><small>up\.test · Online/);
  assert.ok(Object.hasOwn(JSON.parse(b.data.get('wos.workspaces.reach.v1')), 'https://up.test'));
});
test('wizard-ux#1670: arriving from another Wizard marks it reached; managed and native entries keep their own rules', async () => {
  const hash = '#wzfrom=' + encodeURIComponent(JSON.stringify({ name: 'Studio', url: 'https://studio.test/wizard-os-home/' }));
  const b = boot({ hash }); b.start(); await b.w.list();
  assert.ok(JSON.parse(b.data.get('wos.workspaces.reach.v1'))['https://studio.test'].ok > 0);
  const m = boot({ devices: { this: { wizard: 'Local' }, managed: [managed({ status: 'offline', url: 'https://managed.test' })] }, local: [remote()] }); m.start(); await m.w.list();
  const html = m.win.settings.html();
  assert.ok(!html.includes('data-wizard-remove="managed"'), 'a Wizard listed by this Wizard’s devices is managed there');
  assert.match(html, /is-stale" data-saved-wizard="managed"/); assert.ok(html.includes('data-wizard-remove="other"'));
  const n = boot({ native: true, items: [remote('one'), remote('two')] }); n.start(); await n.w.list();
  const nh = n.win.settings.html();
  assert.ok(nh.includes('data-wizard-rename="two"') && nh.includes('data-wizard-remove="two"'));
  assert.ok(!nh.includes('data-wizard-address='), 'the native app owns addresses in its own list');
  await assert.rejects(n.w.move('two', 'https://x.test'), /app that owns/);
});

// wizard-ux#2690 (on for everyone): the phone switcher shows with one Wizard as its name, opens a
// bottom sheet, and a QR scanned from that sheet saves the Wizard and switches to it at once. Desktop stays hidden.
const words = n => n.querySelectorAll('b')[0]?.textContent ?? n.textContent;
test('always switcher: phone shows the current Wizard with one, as a name; desktop stays hidden', async () => {
  for (const [shell, shown] of [['phone', true], ['desktop', false]]) {
    const b = boot({ shell }); b.start(); await b.w.list();
    const control = (shell === 'desktop' ? b.slot : b.body).querySelector('button');
    assert.equal(control.hidden, !shown, shell);
    assert.equal(control.querySelector('.wz-workspaces-name')?.textContent ?? '', shown ? 'Local Wizard' : '');
    assert.equal(control.querySelector('.wz-workspaces-avatar')?.textContent ?? '', shown ? 'L' : '');
    assert.equal(control.getAttribute('aria-haspopup'), shown ? 'dialog' : 'menu');
  }
});
test('always switcher: one Wizard opens the bottom sheet; Add a Wizard scans and switches at once', async () => {
  const b = boot({ shell: 'phone' }); b.start(); await b.w.list();
  const scans = [], switched = [];
  b.win.WizardOSNative = { scanWizardQr: () => { scans.push(1); return 'started'; }, switchWizard: o => { switched.push(o); return 'started'; }, knownWizards: () => '[]' };
  b.body.querySelector('button').dispatchEvent(new Event('click'));
  const panel = b.body.querySelector('.wz-workspaces-panel');
  assert.ok(panel?.className.includes('is-picker'), 'the switcher sheet is open'); assert.equal(panel.getAttribute('role'), 'dialog');
  const rows = panel.querySelectorAll('button');
  assert.deepEqual(rows.map(words), ['Local Wizard', 'Add a Wizard', 'Enter an address instead'], 'no Manage Wizards with one');
  assert.equal(rows[0].getAttribute('aria-checked'), 'true');
  rows[1].dispatchEvent(new Event('click')); assert.equal(scans.length, 1, 'one tap opens the camera');
  b.win.dispatchEvent(Object.assign(new Event('wos-wizard-scan'), { detail: { ok: true, origin: 'https://mac.test' } }));
  await new Promise(r => setImmediate(r));
  assert.deepEqual(plain(b.w.snapshot().items.map(v => v.url)), ['https://here.test/', 'https://mac.test/'], 'saved');
  assert.deepEqual(switched, ['https://mac.test'], 'switched to it, no Wizard added step');
  assert.equal(b.body.querySelector('.wz-workspaces-panel'), null, 'sheet closed');
});
test('always switcher: two Wizards list both with Manage; a tap switches; no camera keeps the typed Add sheet', async () => {
  const b = boot({ shell: 'phone', local: [remote()] }); b.start(); await b.w.list();
  b.body.querySelector('button').dispatchEvent(new Event('click'));
  const rows = b.body.querySelector('.wz-workspaces-panel').querySelectorAll('button');
  assert.deepEqual(rows.map(words), ['Local Wizard', 'Other Wizard', 'Add a Wizard', 'Manage Wizards']);
  assert.deepEqual(rows.slice(0, 2).map(r => r.getAttribute('aria-checked')), ['true', 'false']);
  rows[2].dispatchEvent(new Event('click'));
  const sheet = b.body.querySelector('.is-sheet');
  assert.ok(sheet && !sheet.className.includes('is-picker'), 'typed Add a Wizard sheet');
  assert.equal(sheet.querySelectorAll('input').length, 2);
  b.stack.at(-1)(); b.body.querySelector('button').dispatchEvent(new Event('click'));
  b.body.querySelector('.wz-workspaces-panel').querySelectorAll('button')[1].dispatchEvent(new Event('click'));
  await new Promise(r => setImmediate(r));
  assert.equal(b.nav.length, 1, 'a browser opens the other Wizard'); assert.match(b.nav[0], /^https:\/\/other\.test\//);
});
// wizard-ux#3434 (switch wizard/wizard-menu-drop, off by default): in the phone's AI Chats header the same picker hangs
// under its button. Home, and every place with the switch off, keep the sheet.
test('switcher under its button: only in AI Chats with the switch on; same rows and actions, and it follows the button', async () => {
  const at = async (tweaks, chats) => {
    const b = boot({ shell: 'phone', local: [remote()], tweaks }); b.start(); await b.w.list();
    const control = b.body.querySelector('button'); control.classList.contains = s => s === 'in-chats' && chats; // (no chat list in this fixture to sit in)
    b.win.WizCore.phoneBar = { point: (panel, tile) => { b.pointed = [panel, tile]; } };
    const make = b.body.append.bind(b.body); // the layer is added to the body: give its panel a style that records
    b.body.append = (...n) => { for (const p of n[0]?.querySelectorAll?.('.wz-workspaces-panel') || []) p.style = { setProperty(k, v) { this[k] = v; } }; make(...n); };
    control.dispatchEvent(new Event('click')); return { b, control, panel: b.body.querySelector('.wz-workspaces-panel') };
  };
  for (const [tweaks, chats] of [['', true], ['wizard/wizard-menu-drop', false]]) assert.equal((await at(tweaks, chats)).panel.className, 'wz-workspaces-panel is-sheet is-picker');
  const { b, control, panel } = await at('wizard/done-collapsed wizard/wizard-menu-drop', true);
  assert.match(panel.className, /\bis-drop ap-panel$/); assert.equal(panel.getAttribute('role'), 'dialog');
  assert.deepEqual([panel.style['--drop-x'], panel.style['--drop-y']], ['12px', '56px']); assert.deepEqual(b.pointed, [panel, control]);
  assert.deepEqual(panel.querySelector('.ap-body').querySelectorAll('button').map(words), ['Local Wizard', 'Other Wizard', 'Add a Wizard', 'Manage Wizards']);
  control.getBoundingClientRect = () => ({ left: 40, bottom: 50, width: 44 }); b.win.dispatchEvent(new Event('resize'));
  assert.deepEqual([panel.style['--drop-x'], panel.style['--drop-y']], ['40px', '50px'], 'follows a turned phone');
  control.getBoundingClientRect = () => ({ left: 0, bottom: 0, width: 0 }); b.w.add({ name: 'Third', url: 'https://third.test' });
  assert.equal(b.body.querySelector('.wz-workspaces-panel'), null, 'the button went: closed, no error'); control.getBoundingClientRect = () => ({ left: 12, bottom: 56, width: 44 });
  control.dispatchEvent(new Event('click'));
  b.stack.at(-1)(); assert.equal(b.body.querySelector('.wz-workspaces-panel'), null, 'Back closes it'); assert.equal(b.w.snapshot().active, 'this');
  control.dispatchEvent(new Event('click')); b.body.querySelector('[data-workspace-id="other"]').dispatchEvent(new Event('click'));
  await new Promise(r => setImmediate(r)); assert.match(b.nav[0], /^https:\/\/other\.test\//);
});
// wizard-ux issue 3118: the Android app checks the listed Wizards in the background; one that never answered (or not
// for 7 days) folds under "Not reachable (N)", and comes back when it answers. Every row shows its host and status.
for (const shell of ['phone', 'desktop']) test(`issue 3118, ${shell}: dead Wizards fold under Not reachable, each row shows host and status`, async () => {
  const day = 864e5, now = Date.now();
  const b = boot({ shell, local: [remote('forum', { name: 'forum', url: 'https://forum.test' }), remote('w1', { name: 'wizard-1', url: 'https://wizard-1.test' }), remote('up', { name: 'Up', url: 'https://up.test' }), remote('old', { name: 'Old', url: 'https://old.test' })],
    devices: { this: { wizard: 'Archimedes' }, managed: [managed({ id: 'm', name: 'Forum', url: 'https://wizard-james-privacy.test', org: '' })] },
    reach: { 'https://old.test': { ok: now - 9 * day, fail: now - 8 * day, down: now - 8 * day } } });
  b.start(); await b.w.list();
  const checked = [];
  b.win.WizardOSNative = { checkWizards: j => { checked.push(JSON.parse(j)); return 'started'; }, knownWizards: () => '[]', switchWizard: () => 'started' };
  const open = () => shell === 'phone' ? b.body.querySelector('button').dispatchEvent(new Event('click')) : b.w.openMenu(b.slot.querySelector('button'));
  open();
  assert.deepEqual(checked, [['https://forum.test', 'https://wizard-1.test', 'https://up.test', 'https://old.test']], 'the app is asked once, saved Wizards only');
  let panel = b.body.querySelector('.wz-workspaces-panel');
  assert.equal(panel.querySelector('.wz-workspaces-fold')?.textContent, 'Not reachable (1)', 'silent for 8 days, last answered 9 days ago');
  // The app answers: forum and wizard-1 never answered, Up did.
  b.win.dispatchEvent(Object.assign(new Event('wos-wizard-reach'), { detail: { results: { 'https://forum.test': false, 'https://wizard-1.test': false, 'https://up.test': true, 'https://evil.test': true } } }));
  panel = b.body.querySelector('.wz-workspaces-panel');
  const fold = panel.querySelector('.wz-workspaces-fold'), gone = panel.querySelector('.wz-workspaces-gone');
  assert.equal(fold.textContent, 'Not reachable (3)'); assert.equal(fold.getAttribute('aria-expanded'), 'false'); assert.equal(gone.hidden, true);
  assert.deepEqual(gone.querySelectorAll('.wz-workspaces-item').map(n => n.dataset.workspaceId), ['forum', 'w1', 'old']);
  const shown = panel.children.filter(n => n.className.includes('wz-workspaces-item')).map(n => n.dataset.workspaceId);
  assert.deepEqual(shown.filter(id => id !== 'this'), shell === 'phone' ? ['m', 'up'] : ['up', 'm']);
  const line = id => panel.querySelectorAll('.wz-workspaces-item').find(n => n.dataset.workspaceId === id).querySelector('small').textContent;
  assert.equal(line('up'), 'up.test · Online');
  assert.equal(line('forum'), 'forum.test · Not reachable', 'host tells forum from the managed Forum');
  assert.match(line('m'), /^wizard-james-privacy\.test/);
  assert.match(line('old'), /^old\.test · Not reachable · last reached /);
  fold.dispatchEvent(new Event('click')); assert.equal(gone.hidden, false); assert.equal(fold.getAttribute('aria-expanded'), 'true');
  assert.ok(!JSON.parse(b.data.get('wos.workspaces.reach.v1'))['https://evil.test'], 'only listed Wizards are recorded');
  // forum answers again: it comes back.
  b.win.dispatchEvent(Object.assign(new Event('wos-wizard-reach'), { detail: { results: { 'https://forum.test': true } } }));
  panel = b.body.querySelector('.wz-workspaces-panel');
  assert.equal(panel.querySelector('.wz-workspaces-fold').textContent, 'Not reachable (2)');
  assert.ok(panel.children.some(n => n.dataset?.workspaceId === 'forum'));
  // A failure after answering is Offline since, not folded yet.
  b.win.dispatchEvent(Object.assign(new Event('wos-wizard-reach'), { detail: { results: { 'https://up.test': false } } }));
  assert.match(b.win.settings.html(), /up\.test · Offline since today/);
});
// A check that fails in the same millisecond as the last answer still reads as offline (CI hit this: the fast fixture
// answered and failed within one tick, so fail == ok and the row said Online).
test('issue 3118: a failure right after an answer, same millisecond, is Offline since', async () => {
  const t = Date.now();
  const b = boot({ shell: 'desktop', local: [remote('up', { name: 'Up', url: 'https://up.test' })], clock: () => t });
  b.start(); await b.w.list();
  b.win.WizardOSNative = { checkWizards: () => 'started', knownWizards: () => '[]', switchWizard: () => 'started' };
  b.win.dispatchEvent(Object.assign(new Event('wos-wizard-reach'), { detail: { results: { 'https://up.test': true } } }));
  assert.match(b.win.settings.html(), /up\.test · Online/);
  b.win.dispatchEvent(Object.assign(new Event('wos-wizard-reach'), { detail: { results: { 'https://up.test': false } } }));
  assert.match(b.win.settings.html(), /up\.test · Offline since today/);
});
test('issue 3118: same host under the same name is one row; another name on that host stays its own', async () => {
  const b = boot({ local: [remote('a', { name: 'Forum', url: 'https://forum.test' }), remote('b', { name: 'forum', url: 'https://forum.test:8443' }), remote('c', { name: 'Lab', url: 'https://forum.test:9000' })] });
  const state = await b.w.list();
  assert.deepEqual(plain(state.items.map(v => v.id)), ['this', 'a', 'c']);
});
