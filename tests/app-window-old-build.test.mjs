// wizard-ux issue 2496 (reopened): an app's own window opened before a release keeps its old page, and that page never
// looks for a new Wizard (James's Messenger window kept the purple orb after the fix went live). When a new service
// worker takes over (web/sw.js), it asks every app window (index.html?app-session=<id>) whether it keeps itself
// current; one that does not answer is a page from before and is reloaded on the same address, but only while hidden
// and only when no app microphone is in use. Windows that answer, visible ones and the main shell are left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ORIGIN = 'https://box.example', WORKER_URL = ORIGIN + '/wizard-os-home/sw.js';
function worker({ clients, held = [] }) {
  const on = {};
  const ctx = {
    registration: { scope: ORIGIN + '/wizard-os-home/' }, location: new URL(WORKER_URL),
    navigator: { onLine: true, locks: { query: async () => ({ held: held.map(name => ({ name })), pending: [] }) } },
    skipWaiting() {}, clients: { claim: async () => {}, matchAll: async () => clients },
    caches: { keys: async () => [], delete: async () => true, open: async () => ({ match: async () => undefined, put: async () => {}, keys: async () => [] }) },
    addEventListener(n, fn) { (on[n] ||= []).push(fn); },
    URL, Set, Map, Promise, TypeError, MessageChannel, setTimeout, clearTimeout, Date, JSON, String,
  };
  ctx.self = ctx;
  const context = vm.createContext(ctx);
  ctx.importScripts = (...specs) => { for (const s of specs) vm.runInContext(readFileSync(new URL('../web/' + s.replace(/^\.\//, ''), import.meta.url), 'utf8'), context); };
  vm.runInContext(readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8'), context, { filename: 'web/sw.js' });
  return { activate: async () => { const work = []; for (const fn of on.activate || []) fn({ waitUntil: p => work.push(p) }); await Promise.all(work); } };
}
function client(id, path, { hidden = true, answers = false } = {}) {
  const c = { id, url: ORIGIN + path, visibilityState: hidden ? 'hidden' : 'visible', navigated: [], asked: 0,
    postMessage(msg, ports) {
      c.asked++;
      assert.equal(msg.type, 'wos-pin-current?');
      if (answers) ports[0].postMessage({ type: 'wos-pin-current', keeps: true });
      else setTimeout(() => ports[0].close(), 2500);
    },
    async navigate(u) { c.navigated.push(u); return c; } };
  return c;
}

test('a new worker reloads a hidden app window left on an old build, and nothing else', async () => {
  const old = client('old', '/wizard-os-home/index.html?app-session=messenger');
  const oldPwa = client('old-pwa', '/wizard-os-home/?app-session=notes');
  const seen = client('seen', '/wizard-os-home/index.html?app-session=calendar', { hidden: false });
  const current = client('current', '/wizard-os-home/index.html?app-session=search', { answers: true });
  const shell = client('shell', '/wizard-os-home/index.html');
  await worker({ clients: [old, oldPwa, seen, current, shell] }).activate();
  assert.deepEqual(old.navigated, [old.url], 'the hidden old Messenger window loads the new build');
  assert.deepEqual(oldPwa.navigated, [oldPwa.url]);
  assert.deepEqual(seen.navigated, [], 'a window in front is never reloaded under the person');
  assert.deepEqual(current.navigated, [], 'a window that keeps itself current is left to do it');
  assert.equal(shell.asked, 0, 'the main Wizard is not asked: it has its own Update');
  assert.deepEqual(shell.navigated, []);
});

test('no app window is reloaded while an app microphone is in use', async () => {
  const old = client('old', '/wizard-os-home/index.html?app-session=recorder');
  await worker({ clients: [old], held: ['wizard-app-capture-v1:microphone'] }).activate();
  assert.deepEqual(old.navigated, []);
});
