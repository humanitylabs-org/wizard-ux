// web/sw.js: network first, the shell's own files kept for offline starts, nothing private kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { block } from './fixtures/source-slice.mjs';
const src = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://box.example';

// Classic importScripts URLs resolve against sw.js, including nested imports.
const WORKER_URL = ORIGIN + '/wizard-os-home/sw.js';
const IMPORTS = new Set(['core/offline-session-config.js', 'core/offline-sw.js']);
function harness(readScript = readFileSync, worker = src) {
  const stores = new Map(), on = {}, pending = [];
  let online = true, fetched = [];
  const key = k => typeof k === 'string' ? k : k.url;
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return {
        async put(k, res) { m.delete(key(k)); m.set(key(k), res); },
        async match(k) { return m.get(key(k)); },
        async keys() { return [...m.keys()].map(url => ({ url })); },
        async delete(k) { return m.delete(key(k)); },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
  };
  const response = (url, body, headers = {}) => ({ ok: true, status: 200, type: 'basic', redirected: false, url, body,
    headers: { get: n => headers[n.toLowerCase()] ?? null }, clone() { return response(url, body, headers); }, async text() { return body; } });
  const files = new Map();
  // Virtual time: the worker's timers and slow fetches run on this clock, pumped by get()/drain().
  let now = 0, delay = 0, tid = 0; const timers = new Map();
  const setTimeout = (fn, ms) => { timers.set(++tid, { at: now + ms, fn }); return tid; };
  const clearTimeout = id => timers.delete(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const tick = () => new Promise(r => setImmediate(r));
  async function pump(done) {
    for (let i = 0; i < 1000; i++) {
      for (let k = 0; k < 5; k++) await tick();
      if (done()) return;
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) { if (done()) return; continue; }
      timers.delete(next[0]); now = Math.max(now, next[1].at); next[1].fn();
    }
  }
  const fetch = async (req) => {
    const url = key(req); fetched.push(url);
    if (delay) await sleep(delay);
    if (!online) throw new TypeError('Failed to fetch');
    const f = files.get(url.replace(/[?#].*$/, '')) || files.get(url);
    if (!f) return { ok: false, status: 404, type: 'basic', headers: { get: () => null }, clone() { return this; } };
    return response(url, f.body, f.headers);
  };
  const imported = [];
  const ctx = {
    registration: { scope: ORIGIN + '/wizard-os-home/' }, location: new URL(WORKER_URL),
    navigator: { get onLine() { return online; } }, skipWaiting() {}, clients: { claim: async () => {} },
    addEventListener(n, fn) { (on[n] ||= []).push(fn); },
    caches, fetch, URL, Set, Promise, TypeError, Response, setTimeout, clearTimeout,
  };
  ctx.self = ctx; // WorkerGlobalScope: self and globalThis share imported globals.
  const context = vm.createContext(ctx);
  ctx.importScripts = (...specifiers) => {
    for (const specifier of specifiers) {
      const url = new URL(specifier, WORKER_URL);
      const path = url.pathname.slice('/wizard-os-home/'.length);
      assert.ok(url.origin === ORIGIN && url.pathname.startsWith('/wizard-os-home/') &&
        !url.search && !url.hash && IMPORTS.has(path), 'Unsupported worker import: ' + specifier);
      const local = new URL('../web/' + path, import.meta.url);
      const source = readScript(local, 'utf8'); // Missing files throw; never stub imports.
      imported.push(path);
      vm.runInContext(source, context, { filename: local.pathname });
    }
  };
  vm.runInContext(worker, context, { filename: 'web/sw.js' });
  const dispatch = (name, event) => { for (const fn of on[name] || []) fn(event); };
  const request = (path, init = {}) => {
    const headers = new Map(Object.entries(init.headers || {}));
    return { url: ORIGIN + path, method: init.method || 'GET', mode: init.mode || 'cors', cache: init.cache || 'default', headers: { has: n => headers.has(n) } };
  };
  async function get(path, init) {
    let answer = null, owners = 0;
    const event = { request: request(path, init), respondWith(p) { assert.equal(++owners, 1, 'one fetch owner'); answer = p; }, waitUntil(p) { pending.push(p); } };
    dispatch('fetch', event);
    if (!answer) return { passthrough: true };
    let settled = false, out;
    Promise.resolve(answer).then(v => { out = v; }, error => { out = { error }; }).finally(() => { settled = true; });
    await pump(() => settled);
    return out;
  }
  async function drain() { let all = false; Promise.all(pending.splice(0)).finally(() => { all = true; }); await pump(() => all); }
  return { on, dispatch, imported, importScripts: ctx.importScripts, stores, files, get, drain, clock: () => now, setDelay: ms => { delay = ms; }, setOnline: v => { online = v; }, fetched: () => fetched, cached: () => [...(stores.get('wos-shell-v1') || new Map()).keys()],
    page: (release) => ({ body: `<meta charset="utf-8"><meta name="wos-release" content="${release}"><script src="live.js?v=${release}"></script>`, headers: { 'cache-control': 'no-cache' } }),
    flush: () => Promise.all(pending.splice(0)),
    async message(data) { let done = false; dispatch('message', { data, waitUntil: p => pending.push(p) }); Promise.all(pending.splice(0)).finally(() => { done = true; }); await pump(() => done); },
    // A page load as the browser does it: the page, its files, then the page's after-load hand-over (pwa-install.js).
    async visit(path, files = []) {
      const page = await get(path, { mode: 'navigate' });
      for (const f of files) await get(f);
      await this.message({ type: 'wos-shell-warm', urls: [ORIGIN + path, ...files.map(f => ORIGIN + f)] });
      return page;
    } };
}

test('real composed imports share worker globals and reject missing or unreviewed source', async () => {
  const h = harness();
  assert.deepEqual(h.imported, ['core/offline-session-config.js', 'core/offline-sw.js']);
  assert.equal(h.on.fetch.length, 2, 'retain both worker listeners, not just the last');
  h.files.set(ORIGIN + '/wizard-os-home/?app-session=wisdom', h.page('pin'));
  assert.match((await h.get('/wizard-os-home/?app-session=wisdom', { mode: 'navigate' })).body, /pin/);
  assert.deepEqual(h.cached(), [], 'reviewed pin is owned by imported worker, not workspace');
  for (const path of ['https://foreign.example/core/offline-sw.js', 'data:text/javascript,0', './core/unsupported.js', './core/offline-sw.js?other=1', '../outside.js']) {
    assert.throws(() => h.importScripts(path), /Unsupported worker import/);
  }
  assert.throws(() => harness((url, encoding) => {
    if (url.pathname.endsWith('/offline-sw.js')) {
      return readFileSync(new URL('../web/core/missing-worker-test-source.js', import.meta.url), encoding);
    }
    return readFileSync(url, encoding);
  }), { code: 'ENOENT' }, 'a missing real import aborts worker load');
});

test('online reads always go to Wizard; the shell files are kept for later', async () => {
  const h = harness();
  h.files.set(ORIGIN + '/wizard-os-home/', h.page('aaa'));
  h.files.set(ORIGIN + '/wizard-os-home/live.js', { body: 'live A', headers: {} });
  const page = await h.visit('/wizard-os-home/?thread=x', ['/wizard-os-home/live.js?v=aaa']);
  assert.match(page.body, /aaa/);
  assert.deepEqual(h.cached().sort(), [ORIGIN + '/wizard-os-home/', ORIGIN + '/wizard-os-home/live.js?v=aaa']);
  h.files.set(ORIGIN + '/wizard-os-home/live.js', { body: 'live A2', headers: {} });
  assert.equal((await h.get('/wizard-os-home/live.js?v=aaa')).body, 'live A', 'a stamped file is exact for its release: the copy answers at once');
  assert.equal((await h.get('/wizard-os-home/live.js')).body, 'live A2', 'unstamped files and pages: network first, never a stale copy while online');
});

test('offline: the page (any deep link) and its files open from the saved copy', async () => {
  const h = harness();
  h.files.set(ORIGIN + '/wizard-os-home/desktop.html', h.page('aaa'));
  h.files.set(ORIGIN + '/wizard-os-home/live.js', { body: 'live A', headers: {} });
  await h.visit('/wizard-os-home/desktop.html', ['/wizard-os-home/live.js?v=aaa']);
  h.setOnline(false);
  assert.match((await h.get('/wizard-os-home/desktop.html?thread=abc', { mode: 'navigate' })).body, /aaa/);
  assert.equal((await h.get('/wizard-os-home/live.js?v=aaa')).body, 'live A');
  assert.ok((await h.get('/wizard-os-home/live.js?v=bbb')).error, 'never another release\'s file');
});

test('nothing private or explicit no-store is kept; the API stays network-only', async () => {
  const h = harness();
  h.files.set(ORIGIN + '/wizard/hermes/api/sessions', { body: '[]', headers: {} });
  h.files.set(ORIGIN + '/wizard-os-home/ux-version.txt', { body: '1', headers: {} });
  h.files.set(ORIGIN + '/wizard-os-home/private.js', { body: 'x', headers: { 'cache-control': 'no-store' } });
  assert.equal((await h.get('/wizard/hermes/api/sessions')).body, '[]');
  assert.equal((await h.get('/wizard-os-home/ux-version.txt', { cache: 'no-store' })).body, '1');
  await h.get('/wizard-os-home/private.js');
  assert.deepEqual(h.cached(), []);
  assert.deepEqual(await h.get('/wizard/attachments/a.png'), { passthrough: true });
  assert.deepEqual(await h.get('/wizard-os-home/v.mp4', { headers: { range: 'bytes=0-' } }), { passthrough: true });
  assert.deepEqual(await h.get('/wizard-os-home/x', { method: 'POST' }), { passthrough: true });
  h.setOnline(false);
  assert.ok((await h.get('/wizard-os-home/ux-version.txt', { cache: 'no-store' })).error, 'an update check never reads a saved copy');
});

test('a newer release replaces the older one: two releases never mix offline', async () => {
  const h = harness();
  h.files.set(ORIGIN + '/wizard-os-home/', h.page('aaa'));
  h.files.set(ORIGIN + '/wizard-os-home/live.js', { body: 'live', headers: {} });
  await h.visit('/wizard-os-home/', ['/wizard-os-home/live.js?v=aaa']);
  h.files.set(ORIGIN + '/wizard-os-home/', h.page('bbb'));
  await h.visit('/wizard-os-home/', ['/wizard-os-home/live.js?v=bbb']);
  assert.deepEqual(h.cached().sort(), [ORIGIN + '/wizard-os-home/', ORIGIN + '/wizard-os-home/live.js?v=bbb']);
});

test('an update that drops mid-way keeps the complete older release; the next good load completes the new one', async () => {
  const h = harness();
  h.files.set(ORIGIN + '/wizard-os-home/', h.page('aaa'));
  h.files.set(ORIGIN + '/wizard-os-home/live.js', { body: 'live A', headers: {} });
  await h.visit('/wizard-os-home/', ['/wizard-os-home/live.js?v=aaa']);
  // Release bbb: the page arrives, then the link drops before its script does.
  h.files.set(ORIGIN + '/wizard-os-home/', h.page('bbb'));
  await h.get('/wizard-os-home/', { mode: 'navigate' });
  h.setOnline(false);
  await h.get('/wizard-os-home/live.js?v=bbb');
  await h.message({ type: 'wos-shell-warm', urls: [ORIGIN + '/wizard-os-home/', ORIGIN + '/wizard-os-home/live.js?v=bbb'] });
  assert.match((await h.get('/wizard-os-home/', { mode: 'navigate' })).body, /aaa/, 'offline start: the complete old page');
  assert.equal((await h.get('/wizard-os-home/live.js?v=aaa')).body, 'live A', 'with its files');
  h.setOnline(true);
  h.files.set(ORIGIN + '/wizard-os-home/live.js', { body: 'live B', headers: {} });
  await h.visit('/wizard-os-home/', ['/wizard-os-home/live.js?v=bbb']);
  h.setOnline(false);
  assert.match((await h.get('/wizard-os-home/', { mode: 'navigate' })).body, /bbb/);
  assert.equal((await h.get('/wizard-os-home/live.js?v=bbb')).body, 'live B');
  assert.ok((await h.get('/wizard-os-home/live.js?v=aaa')).error, 'old release pruned only once the new one is whole');
});

// Every phone runs the worker from before this release when the release arrives (wizard-ux issue 3459): it took the
// page's release token for the version of every file, so files with versions of their own were all "another release's".
test('updating from the release before: the old worker keeps a copy that starts offline, and the new one tidies up', async () => {
  const before = readFileSync(new URL('./fixtures/sw-before-3459.js', import.meta.url), 'utf8');
  const root = mkdtempSync(join(tmpdir(), 'sw-3459-')), HOME = '/wizard-os-home/';
  mkdirSync(join(root, 'core'));
  writeFileSync(join(root, 'index.html'), '<head><meta charset="utf-8">\n<script src="live.js"></script>\n<script src="core/pin-doc.js"></script>\n</head>');
  writeFileSync(join(root, 'live.js'), 'const live = 1;\n'); writeFileSync(join(root, 'core/pin-doc.js'), 'const pin = 1;\n');
  execFileSync('sh', [fileURLToPath(new URL('../tools/stamp-assets.sh', import.meta.url)), root]);
  const html = readFileSync(join(root, 'index.html'), 'utf8'), named = [...html.matchAll(/src="([^"]+)"/g)].map(m => HOME + m[1]);
  assert.equal(named.length, 2); assert.ok(named.every(f => new URL(f, ORIGIN).searchParams.get('v')));
  const h = harness(readFileSync, before);
  const old = 'aaaaaaaaaaaa'; h.files.set(ORIGIN + HOME, h.page(old)); h.files.set(ORIGIN + HOME + 'live.js', { body: 'live A', headers: {} });
  await h.visit(HOME, [HOME + 'live.js?v=' + old]);
  h.files.set(ORIGIN + HOME, { body: html, headers: { 'cache-control': 'no-cache' } });
  for (const f of ['live.js', 'core/pin-doc.js']) h.files.set(ORIGIN + HOME + f, { body: readFileSync(join(root, f), 'utf8'), headers: {} });
  await h.visit(HOME, named);
  const starts = async w => { w.setOnline(false); const page = await w.get(HOME, { mode: 'navigate' }); assert.equal(page.body, w.files.get(ORIGIN + HOME).body); for (const f of named) assert.ok((await w.get(f)).body, f + ' is saved'); w.setOnline(true); };
  await starts(h);
  const next = harness(); for (const [k, v] of h.stores) next.stores.set(k, v); for (const [k, v] of h.files) next.files.set(k, v);
  await next.visit(HOME, named); await starts(next);
  assert.ok(!next.cached().includes(ORIGIN + HOME + 'live.js?v=' + old), 'the old copy of a file this page uses goes');
  rmSync(root, { recursive: true, force: true });
});

test('a file the release has no version for carries its token: saved as it is, and the page is complete', async () => {
  const h = harness(), BASE = ORIGIN + '/wizard-os-home/', token = 'aaaaaaaaaaaa';
  h.files.set(BASE, h.page(token)); h.files.set(BASE + 'live.js', { body: 'live', headers: {} }); h.files.set(BASE + 'late.txt', { body: 'late', headers: {} });
  await h.message({ type: 'wos-shell-warm', urls: [BASE, BASE + 'live.js?v=' + token, BASE + 'late.txt?v=' + token] });
  assert.deepEqual(h.cached().sort(), [BASE, BASE + 'late.txt?v=' + token, BASE + 'live.js?v=' + token].sort());
});

test('first visit: the page hands over what it loaded, only this scope\'s own files', async () => {
  const h = harness();
  h.files.set(ORIGIN + '/wizard-os-home/', h.page('aaa'));
  h.files.set(ORIGIN + '/wizard-os-home/live.js', { body: 'live', headers: {} });
  h.files.set(ORIGIN + '/wizard/v1/apps', { body: '{}', headers: {} });
  await h.message({ type: 'wos-shell-warm', urls: [ORIGIN + '/wizard-os-home/?thread=1', ORIGIN + '/wizard-os-home/live.js?v=aaa',
    ORIGIN + '/wizard/v1/apps', 'https://elsewhere.example/x.js', ORIGIN + '/wizard-os-home/sw.js', 42] });
  assert.deepEqual(h.cached().sort(), [ORIGIN + '/wizard-os-home/', ORIGIN + '/wizard-os-home/live.js?v=aaa']);
  await h.message({ type: 'other', urls: [ORIGIN + '/wizard-os-home/live.js?v=zzz'] });
  assert.equal(h.cached().length, 2);
});

// One online visit is enough (wizard-ux issue 3364): the phone page's own files, the real pwa-install.js and live.js
// hand-over and the real worker. Red when the page loads more files than are handed over or than the worker keeps.
test('one online visit saves every file index.html loads, so the next start needs no box', async () => {
  const read = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8'), BASE = ORIGIN + '/wizard-os-home/';
  const html = read('index.html'), urls = re => [...html.matchAll(re)].map(m => new URL(m[1], BASE).href + '?v=aaaaaaaaaaaa'); // stamped, as served
  const scripts = urls(/<script\b[^>]*\ssrc="([^"]+)"/g), styles = urls(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g);
  assert.ok(scripts.length + styles.length > 250, 'the page loads more than the browser lists by default');
  const h = harness(); h.files.set(BASE, h.page('aaaaaaaaaaaa'));
  const late = Array.from({ length: 60 }, (_, i) => BASE + 'tweaks/wizard/t' + i + '.js'); // modules no element names
  const files = [...scripts, ...styles, ...late];
  for (const f of files) h.files.set(f.split('?')[0], { body: f, headers: {} });
  // The browser as it is: it lists 250 loaded files unless the page raised that first; one picture is gone.
  let room = 250; const on = {}, sent = [], entries = () => [...files, BASE + 'gone.png'].slice(0, room).map(name => ({ name }));
  const worker = { postMessage: m => sent.push(m) }, reg = { active: worker };
  const window = { addEventListener: (t, f) => { on[t] = f; } }; window.top = window.self = window;
  const ctx = vm.createContext({ window, URL, Set, console, Date, location: new URL(BASE + '?thread=1'), localStorage: { getItem: () => null, setItem() {} },
    addEventListener: (t, f) => { on[t] = f; }, performance: { setResourceTimingBufferSize: n => { room = n; }, getEntriesByType: entries },
    navigator: { serviceWorker: { register: async () => reg, ready: Promise.resolve(reg), addEventListener() {} } },
    document: { currentScript: { dataset: {}, src: BASE + 'pwa-install.js' }, scripts: scripts.map(src => ({ src })), querySelector: () => null, querySelectorAll: () => styles.map(href => ({ href })) } });
  vm.runInContext(read('pwa-install.js'), ctx);
  const live = read('live.js');
  vm.runInContext(`const KEEP_SW = new URL('sw.js', location.href);\n${block(live, '  function keepShellFiles() {')}\n${live.match(/^  const shellHandOver = .*$/m)?.[0] || ''}\nwindow.WizLive = { shellHandOver: () => shellHandOver() };`, ctx);
  await on.load(); await new Promise(r => setImmediate(r));
  assert.ok(sent.length, 'the page handed its files over');
  for (const m of sent) await h.message({ type: m.type, urls: [...m.urls] });
  h.setOnline(false);
  assert.match((await h.get('/wizard-os-home/', { mode: 'navigate' })).body || '', /aaa/, 'the page opens; the missing picture did not hold it back');
  const missing = []; for (const f of files) if ((await h.get(f.slice(ORIGIN.length))).body !== f) missing.push(f);
  assert.deepEqual(missing, [], 'every file it loaded is saved');
});

test('activate clears only this worker\'s older caches', async () => {
  const h = harness();
  for (const n of ['wos-shell-v0', 'wos-shell-v1', 'wos-shell-v1-next', 'trackhunt-v1-20260711d']) h.stores.set(n, new Map());
  const pending = [];
  h.dispatch('activate', { waitUntil: p => pending.push(p) }); await Promise.all(pending);
  assert.deepEqual([...h.stores.keys()].sort(), ['trackhunt-v1-20260711d', 'wos-shell-v1', 'wos-shell-v1-next']);
});

test('a crawling link opens from the saved copy after 3 s, and the fresh copy still lands for next time', async () => {
  const h = harness();
  h.files.set(ORIGIN + '/wizard-os-home/', h.page('aaa'));
  await h.visit('/wizard-os-home/');
  h.files.set(ORIGIN + '/wizard-os-home/', h.page('bbb'));
  h.setDelay(4000);
  const t0 = h.clock(); const res = await h.get('/wizard-os-home/', { mode: 'navigate' });
  assert.match(res.body, /aaa/, 'the saved page answered');
  assert.ok(h.clock() - t0 >= 3000 && h.clock() - t0 < 4000);
  await h.drain();
  h.setDelay(0);
  await h.message({ type: 'wos-shell-warm', urls: [ORIGIN + '/wizard-os-home/'] }); // that page's after-load hand-over
  h.setOnline(false);
  assert.match((await h.get('/wizard-os-home/', { mode: 'navigate' })).body, /bbb/, 'the slow read still refreshed the copy');
});

// Instant home-screen apps (wizard-ux issue 1830, on for everyone). The pinned-app worker owns the shell files on its
// list (base.css, styles.css, skins.js...) and used to read every one with no-store on every open, so a stamped,
// year-immutable file was downloaded again each time (twice on a slim pin page). A stamped file on that list now comes
// from the saved copy; an unstamped one is read from the box as before.
const STAMP = 'aaaaaaaaaaaa', BASE_CSS = '/wizard-os-home/core/base.css?v=' + STAMP;
async function warmed() {
  const h = harness();
  h.files.set(ORIGIN + '/wizard-os-home/', h.page(STAMP));
  h.files.set(ORIGIN + '/wizard-os-home/core/base.css', { body: 'base A', headers: {} });
  // The full shell page's after-load hand-over kept the stamped copy.
  await h.visit('/wizard-os-home/', [BASE_CSS]);
  return h;
}

test('a stamped shell file on the pinned-app list comes from the saved copy, with no box read', async () => {
  const h = await warmed();
  const before = h.fetched().length;
  // A slim pin page asks for each head file twice (before and after window.stop()): both answered on the phone.
  assert.equal((await h.get(BASE_CSS)).body, 'base A');
  assert.equal((await h.get(BASE_CSS)).body, 'base A');
  assert.deepEqual(h.fetched().slice(before), [], 'zero shell file reads to the box');
  // Unstamped or another release's token: the network read as before.
  await h.get('/wizard-os-home/core/base.css');
  assert.deepEqual(h.fetched().slice(before), [ORIGIN + '/wizard-os-home/core/base.css']);
  h.setOnline(false);
  assert.equal((await h.get(BASE_CSS)).body, 'base A', 'offline too');
});

test('the old switch\'s flag is removed once from the shell page, and nothing else is written', async () => {
  const src = readFileSync(new URL('../web/core/offline-session.js', import.meta.url), 'utf8');
  async function page({ pinned = false } = {}) {
    const store = new Map([['/wizard-os-home/pin-instant-open.json', { on: true }]]);
    const ctx = { Response: class { constructor(b) { this.b = b; } }, setTimeout() {}, clearTimeout() {},
      document: { documentElement: { dataset: { tweaks: 'wizard/pin-instant-open' } } }, addEventListener() {},
      MutationObserver: class { observe() {} }, WizHomeScreenPolicy: { mode: pinned },
      caches: { open: async () => ({ put: async (k, v) => store.set(k, v), delete: async k => store.delete(k), match: async k => store.get(k) }) } };
    ctx.globalThis = ctx;
    vm.runInNewContext(src, ctx);
    await new Promise(r => setImmediate(r));
    return store;
  }
  assert.equal((await page()).size, 0, 'the shell page clears it');
  assert.equal((await page({ pinned: true })).size, 1, 'a pinned page leaves it to the shell page');
});
