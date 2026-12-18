// wizard-ux issue 3140: in airplane mode the shell stops asking the box (WosPoll, web/core/poll-clock.js) and says a
// calm offline line (web/core/status.js); the Android app's own signal wins over navigator.onLine (a VPN keeps it true).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const POLL = readFileSync(new URL('../web/core/poll-clock.js', import.meta.url), 'utf8');

function harness({ onLine = true, native = undefined } = {}) {
  let now = 1_800_000_000_000, seq = 0;
  const timers = new Map(), listeners = {}, docListeners = {}, fetches = [], events = [];
  const add = (fn, ms, every) => { const id = ++seq; timers.set(id, { fn, at: now + Math.max(0, ms), every }); return id; };
  const clear = id => timers.delete(id);
  const document = { visibilityState: 'visible', readyState: 'complete', addEventListener: (t, fn) => (docListeners[t] ||= []).push(fn) };
  const win = {
    setTimeout: (fn, ms) => add(fn, ms, 0), clearTimeout: clear,
    setInterval: (fn, ms) => add(fn, ms, Math.max(1, ms)), clearInterval: clear,
    AbortController, URL, TypeError, console, reportError: e => { throw e; },
    navigator: { onLine },
    location: { href: 'https://box.test/wizard-os-home/index.html', origin: 'https://box.test' },
    fetch: url => { fetches.push({ url: String(url), at: now }); return Promise.resolve({ ok: true, status: 200, json: async () => ({}) }); },
    Event: class { constructor(type) { this.type = type; this.isTrusted = false; } },
    addEventListener: (t, fn, capture) => (listeners[t] ||= []).push({ fn, capture }),
    dispatchEvent(e) {
      events.push(e.type);
      let stopped = false; e.stopImmediatePropagation = () => { stopped = true; };
      for (const l of [...(listeners[e.type] || [])].sort((a, b) => Number(!!b.capture) - Number(!!a.capture))) { if (stopped) break; l.fn(e); }
      return true;
    },
  };
  if (native !== undefined) win.WizardOSNative = { deviceOnline: () => native };
  win.window = win; win.document = document;
  const ctx = vm.createContext(win);
  vm.runInContext('Date.now = () => globalThis.__now();', ctx);
  win.__now = () => now;
  vm.runInContext(POLL, ctx);
  async function advance(ms) {
    const end = now + ms;
    for (;;) {
      let next = null;
      for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
      if (!next) break;
      const [id, t] = next; now = t.at;
      if (t.every) t.at += t.every; else timers.delete(id);
      t.fn();
      await new Promise(r => setImmediate(r));
    }
    now = end;
    await new Promise(r => setImmediate(r));
  }
  // A browser event: trusted, like the real one.
  const browser = type => { const e = new win.Event(type); e.isTrusted = true; win.dispatchEvent(e); events.pop(); };
  const shellHeard = type => { let n = 0; win.addEventListener(type, () => n++); return () => n; };
  return { win, advance, fetches, events, browser, shellHeard, P: win.WosPoll };
}

test('browser offline: reads to the box fail at once without the network, intervals stop, nothing is asked', async () => {
  const h = harness();
  let polls = 0;
  h.win.setInterval(() => polls++, 15000);
  await h.advance(31000);
  assert.equal(polls, 2);
  h.win.navigator.onLine = false; h.browser('offline');
  assert.equal(h.P.offline(), true);
  const before = h.fetches.length;
  await assert.rejects(h.win.fetch('/wizard/hermes/api/sessions'), e => e.offline === true);
  await assert.rejects(h.win.fetch('https://box.test/api/system/load'), e => e.offline === true);
  await assert.rejects(h.win.fetch('/troubleshoot/api/status'), e => e.offline === true);
  await h.advance(100000);
  assert.equal(polls, 2, 'no interval ran while offline');
  assert.equal(h.fetches.length, before, 'no request reached the network while offline');
  // Shell files and other origins are not the box's reads: left alone.
  await h.win.fetch('/wizard-os-home/core/look.css');
  assert.equal(h.fetches.length, before + 1);
  h.win.navigator.onLine = true; h.browser('online');
  assert.equal(h.P.offline(), false);
  await h.advance(15000);
  assert.equal(polls, 3, 'intervals run again once online');
  await h.win.fetch('/wizard/hermes/api/sessions');
  assert.equal(h.fetches.at(-1).url, '/wizard/hermes/api/sessions');
});

test('Android airplane mode with a VPN up: the native signal wins over navigator.onLine and tells the shell', async () => {
  const h = harness({ onLine: true, native: 'online' });
  const offlineHeard = h.shellHeard('offline'), onlineHeard = h.shellHeard('online');
  assert.equal(h.P.offline(), false);
  h.P.net(false); // airplane mode: the app's NetworkCallback lost the last non-VPN network
  assert.equal(h.P.offline(), true, 'offline although navigator.onLine stays true');
  assert.equal(offlineHeard(), 1, "the shell's 'offline' listeners ran");
  await assert.rejects(h.win.fetch('/wizard/v1/changes'), e => e.offline === true);
  // A stale browser event that disagrees never reaches the shell.
  h.browser('online');
  assert.equal(onlineHeard(), 0);
  assert.equal(h.P.offline(), true);
  h.P.net(true);
  assert.equal(h.P.offline(), false);
  assert.equal(onlineHeard(), 1, "back online: the shell's 'online' listeners ran at once");
  // The browser's own matching event later is not a second resume.
  h.browser('online');
  assert.equal(onlineHeard(), 1);
});

test('a WebView that wrongly says offline while the Android app has a network stays online', () => {
  const h = harness({ onLine: false, native: 'online' });
  const offlineHeard = h.shellHeard('offline');
  assert.equal(h.P.offline(), false);
  h.browser('offline');
  assert.equal(offlineHeard(), 0);
  assert.equal(h.P.offline(), false);
});

test('an older app (no native signal) that wrongly says offline is checked every 2 minutes and comes back', async () => {
  const h = harness({ onLine: false });
  const onlineHeard = h.shellHeard('online');
  assert.equal(h.P.offline(), true);
  await h.advance(60000);
  assert.equal(h.fetches.length, 0, 'nothing asked in the first minute');
  await h.advance(61000);
  assert.deepEqual(h.fetches.map(f => f.url), ['/troubleshoot/api/status?source=offline-check']);
  assert.equal(h.P.offline(), false, 'the box answered: the flag was wrong');
  assert.equal(onlineHeard(), 1);
});
