// Keep chats on this device (wizard-ux issue 3132, switch wizard/keep-chats-offline, off by default). Runs the real
// keeper block of web/live.js (it sits beside the thread cache) in a vm with a fake list, thread cache and storage:
//   switch off, or switch on with the setting off: no reads, no writes, nothing kept beyond today's cache;
//   setting on: Recent reads the newest 50 chats, newest first, and stamps "Saved"; All reads every chat;
//   saves on mobile data by default, Data Saver or Wi-Fi only pause it (issue 3186); the 200 MB cap (messages plus pictures) drops the oldest chats first;
//   offline a kept picture that fails to load is replaced by its saved copy; turning it off drops what was kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const liveText = fs.readFileSync(new URL('../web/live.js', import.meta.url), 'utf8');
const block = liveText.slice(liveText.indexOf('  /* ---- Keep chats on this device'), liveText.indexOf('  /* The channel store (above)'));
assert.ok(block.length > 2000, 'the keeper block is in live.js');
// the chat's own attachment parser (WosChat.helm), as the shell loads it
const kitCtx = { URL, Intl, Date, navigator: {}, location: { origin: 'https://box.test', href: 'https://box.test/' }, document: { addEventListener() {}, querySelector() { return null; } }, addEventListener() {} };
kitCtx.window = kitCtx; vm.createContext(kitCtx); vm.runInContext(fs.readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8'), kitCtx);

function boot({ tweaks = '', keep = null, n = 60, type, image = 0, routed = null, fetchOk = true, saveData = false, agentSessions = {} } = {}) {
  const store = new Map(keep ? [['wos.keep-chats.v1', JSON.stringify(keep)]] : []), writes = [], reads = [];
  const t0 = Date.parse('2026-12-18T12:00:00Z');
  const sessions = Array.from({ length: n }, (_, i) => ({ id: 'c' + i, activityAt: new Date(t0 - i * 3600e3).toISOString(), messageCount: 2, lastAssistantAt: 'a' + i, lastUserAt: 'u' + i }));
  const TC = new Map(), INFLIGHT = new Map();
  const rowsOf = i => [{ role: 'assistant', content: 'Answer ' + i + (image ? `<helm_attachments>${JSON.stringify({ items: [{ id: i.toString(16).padStart(32, '0'), name: 'p.png', mime: 'image/png', bytes: image }] })}</helm_attachments>` : '') }];
  // routed: { id: agent } (host-profile, container, restricted) and '!private' for the private main agent's chats
  // agentSessions: { agent: [rows] }, an other agent's own list (its rows carry that agent).
  const L = { sessions, agentSessions, ok: true, cached: false, session: id => sessions.find(s => s.id === id) || Object.values(agentSessions).flat().find(s => s.id === id),
    agentOf: id => (routed?.[id] && routed[id] !== '!private' ? routed[id] : Object.keys(agentSessions).find(a => agentSessions[a].some(s => s.id === id)) || ''), isPrivate: id => routed?.[id] === '!private' || /private/.test(L.agentOf(id)) };
  // Cache Storage, document listeners and the data-tweaks observer, as fakes the test can drive
  const media = new Map(), deleted = [], listeners = new Map(), observers = [], winListeners = new Map();
  const cache = { keys: async () => [...media.keys()].map(url => ({ url: 'https://box.test' + url })), match: async p => media.get(p), put: async (p, r) => { media.set(p, r); }, delete: async r => media.delete(new URL(r.url).pathname) };
  const ctx = {
    caches: { open: async () => cache, delete: async n => { deleted.push(n); media.clear(); return true; } },
    fetch: async () => fetchOk ? { ok: true, status: 200, blob: async () => 'picture' } : { ok: false, status: 502 },
    L, TC, INFLIGHT, TC_MAX: 40, TC_OPENED: 16, AG: () => ({ get: id => ({ id, privacy: /private/.test(id) ? 'private' : 'standard' }), isPrivate: a => a?.privacy === 'private' }), tcReady: Promise.resolve(), tcOpen: async () => null,
    revOf: s => s ? [s.messageCount, s.lastAssistantAt, s.lastUserAt].join('|') : '',
    // the real bgRead stores through tcPut, which evicts with keepEvict while the setting is on
    bgRead: async id => { reads.push(id); const v = { id, rows: rowsOf(+id.slice(1)), rev: ctx.revOf(L.session(id)), at: Date.now() }; TC.set(id, v); const K = ctx.keepPrefs(); for (const k of K ? ctx.keepEvict(K) : []) TC.delete(k); return v.rows; },
    document: { documentElement: { dataset: { tweaks } }, currentScript: null,
      addEventListener: (t, f) => listeners.set(t, f), removeEventListener: (t, f) => { if (listeners.get(t) === f) listeners.delete(t); } },
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => { writes.push(k); store.set(k, String(v)); } },
    navigator: { onLine: true, connection: type || saveData ? { type, saveData } : undefined },
    window: { dispatchEvent() {}, WosChat: kitCtx.WosChat }, Event: class { constructor(t) { this.type = t; } },
    addEventListener: (t, f) => winListeners.set(t, f), removeEventListener() {}, MutationObserver: class { constructor(f) { observers.push(f); } observe() {} }, setTimeout: (f, ms) => setTimeout(f, Math.min(ms || 0, 5)),
    location: { href: 'https://box.test/wizard-os-home/index.html', origin: 'https://box.test', pathname: '/wizard-os-home/index.html' }, URL: class extends URL { static createObjectURL(b) { return 'blob:kept-' + b; } }, Date, JSON, Promise, Map, Set, WeakMap, Number, String, Array, Math, Object,
  };
  vm.createContext(ctx);
  // the thread cache's own rule for what may be stored, from live.js as it is
  const keepableLine = liveText.match(/^  const keepable = id => .*;$/m)[0];
  const recentFn = liveText.slice(liveText.indexOf('  function tcRecent()'), liveText.indexOf('  // The agents list was read or changed'));
  vm.runInContext(keepableLine + '\n' + recentFn + block + '\n;this.keepPrefs = keepPrefs; this.keepEvict = keepEvict; this.keepShell = keepShell; this.keepShellFiles = keepShellFiles;', ctx);
  return { ctx, L, TC, store, writes, reads, media, deleted, listeners, observers, winListeners };
}

test('switch off: no reads, no writes, the setting cannot be written', async () => {
  for (const keep of [null, { on: true, scope: 'all' }]) {
    const b = boot({ keep });
    assert.equal(b.L.keepChats.on(), false);
    assert.equal(b.L.keepChats.switchOn(), false);
    await b.L.keepChats.run();
    b.L.keepChats.set({ on: true });
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(b.reads, [], 'no background reads');
    assert.deepEqual(b.writes, [], 'no storage written');
  }
});

test('switch on, setting off: same as today', async () => {
  const b = boot({ tweaks: 'wizard/x wizard/keep-chats-offline' });
  assert.equal(b.L.keepChats.switchOn(), true);
  assert.equal(b.L.keepChats.on(), false);
  await b.L.keepChats.run();
  assert.deepEqual(b.reads, []);
  assert.deepEqual(b.writes, []);
  assert.equal(b.L.keepChats.status().on, false);
});

test('Recent keeps the newest 50, newest first, and says Saved; All keeps every chat', async () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline' });
  b.L.keepChats.set({ on: true });
  await new Promise(r => setTimeout(r, 30));
  await b.L.keepChats.run();
  assert.deepEqual(b.reads, Array.from({ length: 50 }, (_, i) => 'c' + i), 'newest 50, newest first');
  const s = b.L.keepChats.status();
  assert.equal(s.on, true); assert.equal(s.scope, 'recent'); assert.ok(s.savedAt > 0, 'Saved stamped'); assert.ok(s.bytes > 0, 'storage counted');
  assert.equal(b.TC.has('c49'), true); assert.equal(b.TC.has('c55'), false);
  // nothing changed: a second run reads nothing
  b.reads.length = 0; await b.L.keepChats.run(); assert.deepEqual(b.reads, []);
  // a new message in one chat: only that chat is read again
  b.L.session('c3').messageCount = 3; await b.L.keepChats.run(); assert.deepEqual(b.reads, ['c3']);
  b.reads.length = 0; b.L.keepChats.set({ scope: 'all' });
  await new Promise(r => setTimeout(r, 30)); await b.L.keepChats.run();
  assert.equal(b.TC.size, 60, 'All keeps every chat');
});

test('mobile data saves by default, an older Wi-Fi-only setting included (issue 3186)', async () => {
  for (const keep of [{ on: true, scope: 'recent' }, { on: true, scope: 'recent', mobile: false }]) {
    const b = boot({ tweaks: 'wizard/keep-chats-offline', keep, type: 'cellular' });
    assert.equal(b.L.keepChats.status().wifiOnly, false);
    await b.L.keepChats.run();
    assert.equal(b.reads.length, 50);
    assert.ok(JSON.parse(b.store.get('wos.keep-chats.v1')).savedAt > 0, 'Saved on mobile data');
  }
  // a fresh setting turned on in Settings: on, and saving on mobile data with no other toggle
  const f = boot({ tweaks: 'wizard/keep-chats-offline', type: 'cellular' });
  f.L.keepChats.set({ on: true });
  await new Promise(r => setTimeout(r, 30)); await f.L.keepChats.run();
  assert.equal(f.reads.length, 50);
  assert.equal(JSON.parse(f.store.get('wos.keep-chats.v1')).wifiOnly, false);
});

test('Wi-Fi only waits on mobile data; Data Saver pauses saving on any link', async () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'recent', wifiOnly: true }, type: 'cellular' });
  await b.L.keepChats.run();
  assert.deepEqual(b.reads, []);
  b.L.keepChats.set({ wifiOnly: false });
  await new Promise(r => setTimeout(r, 30)); await b.L.keepChats.run();
  assert.equal(b.reads.length, 50);
  const w = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'recent', wifiOnly: true }, type: 'wifi' });
  await w.L.keepChats.run();
  assert.equal(w.reads.length, 50, 'Wi-Fi only still saves on Wi-Fi');
  for (const type of ['cellular', 'wifi']) {
    const d = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'recent' }, type, saveData: true });
    await d.L.keepChats.run();
    assert.deepEqual(d.reads, [], 'Data Saver pauses saving on ' + type);
  }
});

test('the cap drops the oldest chats first, pictures counted', async () => {
  // 60 chats, each with a 9 MB picture: about 22 fit under 200 MB, and those are the newest
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'all' }, image: 9e6 });
  await b.L.keepChats.run();
  const kept = [...b.TC.keys()].map(k => +k.slice(1)).sort((x, y) => x - y);
  assert.ok(kept.length >= 20 && kept.length <= 23, `kept ${kept.length}`);
  assert.deepEqual(kept, Array.from({ length: kept.length }, (_, i) => i), 'the newest stay, the oldest went');
  assert.ok(b.L.keepChats.status().bytes <= 200e6, 'under the cap');
  assert.equal(b.L.keepChats.status().full, true, 'Settings says it is full');
  // the next list read reads nothing past the cap
  const n = b.reads.length; await b.L.keepChats.run();
  assert.equal(b.reads.length, n, 'chats past the cap are not read again');
});

test('chats read before the setting was on (the preload) count toward the cap too', async () => {
  // the tester's case: 13 MB pictures, the 16 newest already read by the preload with the setting off; 15 fit in 200 MB
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'all' }, image: 13e6 });
  for (let i = 0; i < 16; i++) {
    const rows = [{ role: 'assistant', content: 'Answer ' + i + `<helm_attachments>${JSON.stringify({ items: [{ id: i.toString(16).padStart(32, '0'), name: 'p.png', mime: 'image/png', bytes: 13e6 }] })}</helm_attachments>` }];
    b.TC.set('c' + i, { id: 'c' + i, rows, rev: b.ctx.revOf(b.L.session('c' + i)), at: Date.now() - i });
  }
  await b.L.keepChats.run();
  const kept = [...b.TC.keys()].map(k => +k.slice(1)).sort((x, y) => x - y);
  assert.deepEqual(kept, Array.from({ length: 15 }, (_, i) => i), 'the 15 newest stay');
  assert.ok(b.L.keepChats.status().bytes <= 200e6, `under the cap (${b.L.keepChats.status().bytes})`);
  assert.equal(b.reads.length, 0, 'nothing past the cap is read');
});

const settle = () => new Promise(r => setTimeout(r, 30));
test('turning the setting off goes back to the 40 newest reads and drops the kept pictures', async () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'all' }, image: 1000 });
  await b.L.keepChats.run();
  assert.equal(b.TC.size, 60);
  assert.equal(b.media.size, 60, 'every kept chat\'s picture is saved');
  b.L.keepChats.set({ on: false }); await settle();
  assert.equal(b.TC.size, 40);
  assert.deepEqual(b.deleted, ['wos-chat-keep-v1']);
  assert.equal(b.L.keepChats.on(), false);
  assert.equal(b.listeners.has('error'), false, 'no media stand-ins once off');
});

test('the switch turned off while the setting is on: what was kept goes', async () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'all' }, image: 1000 });
  await b.L.keepChats.run();
  b.ctx.document.documentElement.dataset.tweaks = 'wizard/other';
  for (const f of b.observers) f(); await settle();
  assert.equal(b.TC.size, 40); assert.deepEqual(b.deleted, ['wos-chat-keep-v1']);
  assert.equal(b.listeners.has('error'), false);
});

test('offline, a kept picture that fails to load is replaced by its saved copy; others are left alone', async () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'recent' }, image: 1000 });
  await b.L.keepChats.run();
  const onError = b.listeners.get('error'); assert.ok(onError, 'listens for media errors while on');
  const el = (url, tagName = 'IMG') => ({ tagName, src: url, dataset: {}, getAttribute: () => url });
  const shown = e => e.src;
  const kept = el('/wizard/attachments/' + (0).toString(16).padStart(32, '0'));
  await onError({ target: kept });
  assert.equal(shown(kept), 'blob:kept-picture'); assert.equal(kept.dataset.keptCopy, '1');
  const missing = el('/wizard/attachments/' + 'f'.repeat(32)), other = el('/wizard-os-home/icon.png');
  await onError({ target: missing }); await onError({ target: other });
  assert.equal(shown(missing), '/wizard/attachments/' + 'f'.repeat(32), 'no saved copy: left alone');
  assert.equal(shown(other), '/wizard-os-home/icon.png', 'not a chat attachment: left alone');
});

test('a picture that fails to download: Settings says so and never Saved', async () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'recent' }, image: 1000, fetchOk: false });
  await b.L.keepChats.run();
  const s = b.L.keepChats.status();
  assert.equal(s.savedAt, 0); assert.match(s.error, /50 pictures couldn’t be saved/);
});

// wizard-ux issue 3185: standard-privacy agents' chats (Philosopher, any route) are kept like main ones; a private
// agent's chats and the private main agent's are never kept.
test('standard agents\' chats (host-profile, container, restricted) are kept like main chats; private ones never are', async () => {
  const routed = { c1: 'host-profile', c2: 'container', c3: 'restricted', c4: '!private', c5: 'private-agent' };
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'all' }, n: 8, routed });
  await b.L.keepChats.run();
  assert.deepEqual(b.reads, ['c0', 'c1', 'c2', 'c3', 'c6', 'c7'], 'the main and standard agents\' chats are read, newest first');
  for (const id of ['c4', 'c5']) assert.equal(b.TC.has(id), false, id + ' (private) is not saved');
  for (const id of ['c0', 'c1', 'c2', 'c3']) assert.equal(b.TC.has(id), true, id + ' is saved');
});

test('an agent\'s own list counts too: its chats are kept, a private agent\'s are not', async () => {
  const at = i => new Date(Date.parse('2026-12-18T12:00:00Z') - i * 1800e3).toISOString();
  const row = (id, i) => ({ id, activityAt: at(i), messageCount: 2, lastAssistantAt: 'a' + id, lastUserAt: 'u' + id });
  const b = boot({ tweaks: 'wizard/keep-chats-offline', keep: { on: true, scope: 'all' }, n: 2, agentSessions: { philosopher: [row('p0', 1)], 'private-agent': [row('v0', 2)] } });
  await b.L.keepChats.run();
  assert.deepEqual(b.reads, ['c0', 'p0', 'c1']);
  assert.equal(b.TC.has('p0'), true); assert.equal(b.TC.has('v0'), false);
});

test('switch on, setting off: no media listener at boot', () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline' });
  assert.equal(b.listeners.has('error'), false);
});

// The shell's own offline copy (the tester's fresh-phone fail): Saved only once the worker holds the page AND every
// script, style, folder data file and tweak module the page loaded, named by the page itself, not only the 250 resource
// timing entries; pictures go in a second hand-over that can't hold the page back.
test('shell hand-over names every file the page needs, and Saved waits until the worker holds all of them', async () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline' }); // setting off at boot, so the shell check starts here
  const O = 'https://box.test/wizard-os-home/';
  const scripts = Array.from({ length: 300 }, (_, i) => ({ src: O + 'core/s' + i + '.js' })).concat({ src: '' }, { src: 'https://cdn.test/x.js' });
  const entries = [O + 'core/s1.js', O + 'tweaks/wizard/keep-chats-offline/tweak.js', O + 'layouts/ai-apps/desktop.js', O + 'build.json', O + 'brand/mark.png',
    O + 'sw.js', 'https://box.test/wizard/hermes/api/sessions', O + 'store-install/_updates'].map(name => ({ name })).concat({ name: O + 'core/gone.js', responseStatus: 404 });
  Object.assign(b.ctx.document, { scripts, querySelector: () => null, querySelectorAll: () => [{ href: O + 'styles.css' }], readyState: 'complete' });
  b.ctx.performance = { getEntriesByType: () => entries };
  b.ctx.window.WosExperience = { readFiles: () => [O + 'tweaks/catalog.json', O + 'core/core-features.json'] };
  const { need, more } = b.ctx.keepShellFiles();
  assert.equal(need.length, 300 + 5, 'every script, the style, the tweak module, the desktop module, the catalog and core features');
  for (const f of ['styles.css', 'tweaks/wizard/keep-chats-offline/tweak.js', 'layouts/ai-apps/desktop.js', 'tweaks/catalog.json', 'core/s299.js']) assert.ok(need.includes(O + f), f);
  for (const f of [O + 'build.json', O + 'sw.js', O + 'core/gone.js', 'https://cdn.test/x.js', O + 'store-install/_updates']) assert.equal(need.includes(f) || more.includes(f), false, f + ' is not handed over');
  assert.deepEqual([...more], [O + 'brand/mark.png']);
  // the worker: holds the page at once, the files only after the second hand-over
  const held = new Set([O + 'index.html']), posted = [];
  const worker = { postMessage: m => { posted.push(m.urls); if (posted.length > 2) for (const u of m.urls) held.add(u); } };
  b.ctx.caches = { open: async () => ({ match: async u => held.has(u) }) };
  b.ctx.navigator.serviceWorker = { getRegistration: async () => ({ active: worker }), ready: Promise.resolve({ active: worker }) };
  const t0 = Date.now(); let resolved = false;
  const saved = b.ctx.keepShell().then(v => { resolved = true; return v; });
  await new Promise(r => setTimeout(r, 30));
  assert.equal(resolved, false, 'the page alone is not Saved');
  assert.deepEqual([...posted[0]], [O + 'index.html', ...need], 'the page and every file it needs, in one hand-over');
  assert.equal(await saved, true);
  assert.ok(posted.length >= 3 && Date.now() - t0 >= 30, 'Saved only after the worker held every file');
});

test('a hand-over goes whole however many files there are: the worker keeps the page only with that full list saved (issue 3364)', async () => {
  const b = boot({ tweaks: 'wizard/keep-chats-offline' });
  const O = 'https://box.test/wizard-os-home/';
  Object.assign(b.ctx.document, { scripts: Array.from({ length: 900 }, (_, i) => ({ src: O + 's' + i + '.js' })), querySelector: () => null, querySelectorAll: () => [], readyState: 'complete' });
  b.ctx.performance = { getEntriesByType: () => [] };
  const held = new Set(), posted = [];
  const worker = { postMessage: m => { posted.push([...m.urls]); for (const u of m.urls) held.add(u); } };
  b.ctx.caches = { open: async () => ({ match: async u => held.has(u) }) };
  b.ctx.navigator.serviceWorker = { getRegistration: async () => ({ active: worker }), ready: Promise.resolve({ active: worker }) };
  assert.equal(await b.ctx.keepShell(), true);
  assert.deepEqual(posted.map(p => p.length), [901]);
  assert.equal(posted[0][0], O + 'index.html', 'the page with all its files');
  // An update check reads the same files without their release stamp: never listed twice.
  b.ctx.document.querySelector = () => ({ content: 'aaaaaaaaaaaa' });
  b.ctx.document.scripts = [{ src: O + 'app.js?v=aaaaaaaaaaaa' }];
  b.ctx.performance = { getEntriesByType: () => [{ name: O + 'app.js' }, { name: O + 'plain.js' }] };
  assert.deepEqual([...b.ctx.keepShellFiles().need], [O + 'app.js?v=aaaaaaaaaaaa', O + 'plain.js']);
});

test('the switch turned off while Wizard was closed: what was kept goes once the switch list has loaded', async () => {
  const run = async state => {
    const b = boot({ keep: { on: true, scope: 'all' } }); // setting on, switch not on at boot
    b.ctx.window.WosExperience = { whenReady: async () => {}, state };
    const onLoad = b.winListeners.get('load'); assert.ok(onLoad, 'waits for the page');
    await onLoad(); await new Promise(r => setTimeout(r, 20));
    return b.deleted;
  };
  assert.deepEqual(await run({ error: '', tweaks: [{ id: 'wizard/keep-chats-offline', on: false }, { id: 'a/b', on: true }] }), ['wos-chat-keep-v1'], 'switch off: cleared');
  assert.deepEqual(await run({ error: '', tweaks: [{ id: 'a/b', on: true }] }), ['wos-chat-keep-v1'], 'switch gone from the list: cleared');
  assert.deepEqual(await run({ error: '', tweaks: [{ id: 'wizard/keep-chats-offline', on: true }] }), [], 'switch on but not loaded: kept');
  assert.deepEqual(await run({ error: 'offline', tweaks: [] }), [], 'the list could not load: kept');
  // switch off and setting never on: nothing waits for the page at all
  assert.equal(boot().winListeners.has('load'), false);
  assert.equal(boot({ keep: { on: false } }).winListeners.has('load'), false);
});
