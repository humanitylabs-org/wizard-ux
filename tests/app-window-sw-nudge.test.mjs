// wizard-ux issue 2496 (reopened): an app's own window kept the page it first opened, so the dictation fix never reached
// James's Messenger window. Its page now looks for a new Wizard itself (core/single-app-session.js); when a new service
// worker takes over (web/sw.js) it also tells every app window (index.html?app-session=<id>) to look now, so a window in
// the background picks up the release with its own guards. The worker itself never reloads a window: only the page
// knows about app holds, recordings and typed text. The main Wizard window is not told (it has its own Update).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ORIGIN = 'https://box.example', WORKER_URL = ORIGIN + '/wizard-os-home/sw.js';
function worker(clients) {
  const on = {};
  const ctx = {
    registration: { scope: ORIGIN + '/wizard-os-home/' }, location: new URL(WORKER_URL),
    navigator: { onLine: true }, skipWaiting() {}, clients: { claim: async () => {}, matchAll: async () => clients },
    caches: { keys: async () => [], delete: async () => true, open: async () => ({ match: async () => undefined, put: async () => {}, keys: async () => [] }) },
    addEventListener(n, fn) { (on[n] ||= []).push(fn); },
    URL, Set, Map, Promise, TypeError, setTimeout, clearTimeout, Date, JSON, String,
  };
  ctx.self = ctx;
  const context = vm.createContext(ctx);
  ctx.importScripts = (...specs) => { for (const s of specs) vm.runInContext(readFileSync(new URL('../web/' + s.replace(/^\.\//, ''), import.meta.url), 'utf8'), context); };
  vm.runInContext(readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8'), context, { filename: 'web/sw.js' });
  return { activate: async () => { const work = []; for (const fn of on.activate || []) fn({ waitUntil: p => work.push(p) }); await Promise.all(work); } };
}
function client(path, hidden = true) {
  const c = { url: ORIGIN + path, visibilityState: hidden ? 'hidden' : 'visible', said: [], navigated: [],
    postMessage(msg) { c.said.push(msg.type); }, async navigate(u) { c.navigated.push(u); return c; } };
  return c;
}

test('a new worker tells every app window to look for the new build, and reloads none itself', async () => {
  const messenger = client('/wizard-os-home/index.html?app-session=messenger');
  const notes = client('/wizard-os-home/?app-session=notes', false);
  const shell = client('/wizard-os-home/index.html');
  const other = client('/messenger/?app-session=x');
  await worker([messenger, notes, shell, other]).activate();
  assert.deepEqual(messenger.said, ['wos-pin-check'], 'the background Messenger window is told to look');
  assert.deepEqual(notes.said, ['wos-pin-check']);
  assert.deepEqual(shell.said, [], 'the main Wizard keeps its own Update');
  assert.deepEqual(other.said, [], 'nothing outside the shell scope');
  for (const c of [messenger, notes, shell, other]) assert.deepEqual(c.navigated, [], 'only the page decides to reload (app holds, recordings, typed text)');
});
