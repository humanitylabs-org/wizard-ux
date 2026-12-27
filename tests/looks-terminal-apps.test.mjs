// Terminal (built-in Look, wizard-ux issue 3206): its real look.js run in a small DOM with a fake Look API. `apps --open`
// lists the open apps and `apps --all` the rest (never one twice, each alphabetical, `no apps open.` when none is),
// apps.watch repaints both; ⌥ held numbers the waiting chats 1-9 then 0 and ⌥ + that number opens the chat (the key
// stays the Look's); the arrows walk the lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const HTML = read('web/looks/terminal/index.html'), JS = read('web/looks/terminal/look.js');
const APPS = ['atlas', 'beacon', 'canvas', 'drift', 'ember', 'falcon', 'grove', 'harbor', 'iris', 'juniper'];
const row = (id, open = false, badge = '') => ({ id, name: id[0].toUpperCase() + id.slice(1), icon: '', badge, open });

function terminal({ apps, chats = [] }) {
  const document = createDocument({ url: 'https://box.test/wizard-os-home/looks/terminal/index.html' });
  // (what the small DOM lacks and Terminal uses: replaceChildren, scrollIntoView, a layout box)
  const E = Object.getPrototypeOf(document.body);
  E.replaceChildren ||= function (...ns) { for (const n of [...this.childNodes]) this.removeChild(n); this.append(...ns); };
  E.scrollIntoView ||= function () {};
  E.getClientRects ||= function () { return [1]; };
  // (the page's markup up to its first script tag: the scripts run below, in node:vm)
  document.body.innerHTML = HTML.slice(HTML.indexOf('>', HTML.indexOf('<body')) + 1, HTML.indexOf('<script'));
  const calls = [], watch = {}, timers = [], listeners = {};
  const ok = v => Promise.resolve(v);
  const WizardLook = {
    sent: { mount: () => ({ keep: r => r || [], empty: (el, main) => { el.hidden = main.length > 0; }, count: 0 }) },
    ready: () => ok(true), options: { get: () => ok({}), watch() {} },
    chats: { list: () => ok(chats), watch: fn => { watch.chats = fn; return ok(() => {}); }, open: (id) => { calls.push('chat:' + id); return ok(true); } },
    apps: { list: () => ok(apps), watch: fn => { watch.apps = fn; return ok(() => {}); }, open: id => { calls.push('app:' + id); return ok(true); } },
    compose: { open: () => { calls.push('compose'); return ok(true); } },
    system: { get: () => ok(null), watch: () => ok(() => {}) }, ai: { usage: () => ok([]), watch: () => ok(() => {}) },
  };
  const ctx = { document, WizardLook, Date, Math, JSON, Promise, String, Number, Map, Set, Object, Array,
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null; },
    addEventListener: (t, f) => (listeners[t] ||= []).push(f) };
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(JS, ctx);
  const ids = sel => document.querySelectorAll(sel + ' button[data-app]').map(b => b.dataset.app);
  const key = (type, o) => { const e = { type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...o }; for (const l of document.listeners[type] || []) l.f(e); return e; };
  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
  return { document, calls, watch, timers, ids, key, flush };
}

test('apps --open holds the open apps and apps --all the others: none twice, each alphabetical (3 open of 10)', async () => {
  const t = terminal({ apps: [...APPS].reverse().map(id => row(id, ['grove', 'beacon', 'iris'].includes(id), id === 'iris' ? '2' : '')) });
  await t.flush();
  const cmds = t.document.querySelectorAll('#appsbox .cmd').map(p => p.textContent.replace(/\s+/g, ' ').trim());
  assert.deepEqual(cmds, ['wizard@home:~$ apps --open', 'wizard@home:~$ apps --all']);
  assert.deepEqual(t.ids('#apps-open'), ['beacon', 'grove', 'iris']);
  assert.deepEqual(t.ids('#apps'), ['atlas', 'canvas', 'drift', 'ember', 'falcon', 'harbor', 'juniper']);
  assert.equal(t.document.querySelector('#apps-open button[data-app="iris"]').textContent, '[iris 2]', 'the badge stays (amber, in <b>)');
  assert.equal(t.document.querySelector('#apps-open .none'), null);
  // apps.watch: one closes, another opens.
  t.watch.apps(APPS.map(id => row(id, id === 'atlas' || id === 'grove')));
  assert.deepEqual(t.ids('#apps-open'), ['atlas', 'grove']);
  assert.deepEqual(t.ids('#apps').length, 8);
  t.watch.apps(APPS.map(id => row(id)));
  assert.deepEqual(t.ids('#apps-open'), []);
  assert.equal(t.document.querySelector('#apps-open .none').textContent, 'no apps open.');
  assert.deepEqual(t.ids('#apps'), APPS);
});

test('⌥ held numbers the waiting chats 1-9 then 0; ⌥ + that number opens it and stays the Look\'s key', async () => {
  const chats = Array.from({ length: 11 }, (_, i) => ({ id: 'w' + i, title: 'Wait ' + i, status: 'needs-you', unread: false, time: Date.now() - i * 1000 }));
  const t = terminal({ apps: [], chats });
  await t.flush();
  t.key('keydown', { key: 'Alt', code: 'AltLeft', altKey: true });
  for (const x of t.timers.splice(0)) x.f?.();
  const nums = t.document.querySelectorAll('#l-wait .ln').map(b => b.dataset.key || '');
  assert.deepEqual(nums, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '']);
  assert.equal(t.document.body.dataset.keys, 'true');
  const e = t.key('keydown', { key: '¡', code: 'Digit0', altKey: true });
  assert.ok(e.defaultPrevented, 'the Look keeps ⌥0 (look-api.js does not send it to the shell)');
  assert.deepEqual(t.calls, ['chat:w9'], '⌥0 is the tenth');
  assert.equal(t.document.body.dataset.keys, undefined);
  const n = t.key('keydown', { key: 'n', code: 'KeyN', altKey: true });
  assert.ok(!n.defaultPrevented, '⌥N is Wizard\'s (look-api.js sends it)');
});

test('↓ walks the lines and the brackets in order; a plain letter is left alone', async () => {
  const t = terminal({ apps: [row('mail', true)], chats: [{ id: 'a', title: 'A', status: 'needs-you', time: 2 }, { id: 'b', title: 'B', status: 'ready', time: 1 }] });
  await t.flush();
  const at = () => { const a = t.document.activeElement; return a?.dataset?.id || a?.dataset?.app || a?.id || ''; };
  const walk = [];
  for (let i = 0; i < 4; i++) { const e = t.key('keydown', { key: 'ArrowDown', code: 'ArrowDown' }); assert.ok(e.defaultPrevented); walk.push(at()); }
  assert.deepEqual(walk, ['a', 'b', 'mail', 'new']);
  t.key('keydown', { key: 'ArrowUp', code: 'ArrowUp' });
  assert.equal(at(), 'mail');
  assert.equal(t.key('keydown', { key: 'x', code: 'KeyX' }).defaultPrevented, false);
});

test('a repaint never pulls the keyboard back from an app opened beside Terminal', async () => {
  const t = terminal({ apps: APPS.map(id => row(id)) });
  await t.flush();
  const b = t.document.querySelector('#apps button[data-app="grove"]');
  b.focus();
  t.document.hasFocus = () => true;
  t.watch.apps(APPS.map(id => row(id, id === 'atlas')));
  assert.equal(t.document.activeElement?.dataset?.app, 'grove', 'Terminal has the keyboard: its place survives the repaint');
  // grove opened beside Terminal: the frame's activeElement still names the bracket, but the keyboard is in the app.
  t.document.hasFocus = () => false;
  const proto = Object.getPrototypeOf(b), f0 = proto.focus; let focused = 0;
  proto.focus = function (...a) { focused++; return f0.apply(this, a); };
  try { t.watch.apps(APPS.map(id => row(id, id === 'atlas' || id === 'grove'))); } finally { proto.focus = f0; }
  assert.equal(focused, 0, 'no focus() call while the keyboard is elsewhere');
});
