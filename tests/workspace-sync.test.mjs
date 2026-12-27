// Workspace sync (core/workspace-sync.js): per-desk three-way merge and reconcile onto a device's own desks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withShellParts } from './fixtures/shell-parts.mjs';
import { between, block, runRecording } from './fixtures/source-slice.mjs';
import { partScope, runPartRecording } from './fixtures/r5A-parts.mjs';

const features = withShellParts(fs.readFileSync(new URL('../web/core/features.js', import.meta.url), 'utf8'));
const src = withShellParts(fs.readFileSync(new URL('../web/core/workspace-sync.js', import.meta.url), 'utf8'));
function load() {
  const sb = { console, JSON, Map, Set, Math, Date, setTimeout() {}, clearTimeout() {}, addEventListener() {}, navigator: { userAgent: 'iPhone' }, localStorage: { getItem: () => null, setItem() {} } };
  vm.runInNewContext(features, { window: sb });
  sb.window = sb; vm.runInNewContext(src, sb); return sb.WosWorkspaceSync;
}
const S = load();
const chats = id => ({ id, app: 'chats' }), app = (id, appId) => ({ id, app: 'frame', appId });
const D = (id, ...wins) => ({ id, wins });
const plain = x => JSON.parse(JSON.stringify(x));

test('an edit here and a different edit on another device both survive', () => {
  const base = { desks: [D('a', chats('w1')), D('b', app('w2', 'files'))] };
  const local = { desks: [D('a', chats('w1')), D('b', app('w2', 'files')), D('c', app('w3', 'wisdom'))] }; // opened here
  const remote = { desks: [D('a', chats('w1'))] };                                                        // b closed there
  assert.deepEqual(plain(S.merge(base, local, remote)).desks.map(d => d.id), ['a', 'c']);
});

test('closing a desk here closes it on the box; a desk changed elsewhere meanwhile is kept', () => {
  const base = { desks: [D('a', chats('w1')), D('b', app('w2', 'files'))] };
  assert.deepEqual(plain(S.merge(base, { desks: [D('a', chats('w1'))] }, base)).desks.map(d => d.id), ['a']);
  const remote = { desks: [D('a', chats('w1')), D('b', app('w2', 'files'), app('w4', 'notifications'))] };
  assert.deepEqual(plain(S.merge(base, { desks: [D('a', chats('w1'))] }, remote)).desks.map(d => d.id), ['a', 'b']);
});

test('a desk closed on one device stays closed when the other device only changed what it shows', () => {
  const base = { desks: [D('a', chats('w1')), D('b', { ...app('w2', 'money'), url: '/money/' })] };
  // Elsewhere: b closed. Here: b's app moved to another page (not yet sent). Before: b came back, needing a second close.
  const local = { desks: [D('a', chats('w1')), D('b', { ...app('w2', 'money'), url: '/money/#/budget' })] };
  assert.deepEqual(plain(S.merge(base, local, { desks: [D('a', chats('w1'))] })).desks.map(d => d.id), ['a']);
  // Mirror: closed here while the other device changed the page inside it.
  const remote = { desks: [D('a', chats('w1')), D('b', { ...app('w2', 'money'), url: '/money/#/budget' })] };
  assert.deepEqual(plain(S.merge(base, { desks: [D('a', chats('w1'))] }, remote)).desks.map(d => d.id), ['a']);
  // A window opened on that desk here since the close is new work, so it is kept (on its own).
  const added = { desks: [D('a', chats('w1')), D('b', app('w2', 'money'), app('w5', 'files'))] };
  assert.deepEqual(plain(S.merge(base, added, { desks: [D('a', chats('w1'))] })).desks.map(d => [d.id, d.wins.map(w => w.id)]), [['a', ['w1']], ['b', ['w5']]]);
});

test('a window closed on one device stays closed when the other device edited its desk', () => {
  const base = { desks: [D('a', chats('w1'), app('w2', 'cinequeue'))] };
  const remote = { desks: [D('a', chats('w1'))] };                                          // Movies closed there
  const local = { desks: [D('a', { ...chats('w1'), thread: 't1' }, app('w2', 'cinequeue'))] }; // chat opened a thread here
  const out = plain(S.merge(base, local, remote));
  assert.deepEqual(out.desks, [D('a', { ...chats('w1'), thread: 't1' })]);
  // And a window the other device opened on the same desk meanwhile is kept.
  const remote2 = { desks: [D('a', chats('w1'), app('w2', 'cinequeue'), app('w3', 'files'))] };
  assert.deepEqual(plain(S.merge(base, local, remote2)).desks[0].wins.map(w => w.id), ['w1', 'w2', 'w3']);
});

test('a window moved to another desk elsewhere while edited here keeps the move and the edit', () => {
  const base = { desks: [D('a', chats('w1'), app('w2', 'money')), D('b', app('w3', 'files'))] };
  const remote = { desks: [D('a', chats('w1')), D('b', app('w3', 'files'), app('w2', 'money'))] }; // w2 moved to b there
  const local = { desks: [D('a', chats('w1'), { ...app('w2', 'money'), url: '/money/#/budget' }), D('b', app('w3', 'files'))] }; // w2 page changed here
  const out = plain(S.merge(base, local, remote));
  assert.deepEqual(out.desks.map(d => [d.id, d.wins.map(w => w.id)]), [['a', ['w1']], ['b', ['w3', 'w2']]]);
  assert.equal(out.desks[1].wins[1].url, '/money/#/budget');
});

test('a window moved to another desk here is not duplicated', () => {
  const base = { desks: [D('a', chats('w1'), app('w2', 'files')), D('b', app('w3', 'wisdom'))] };
  const local = { desks: [D('a', chats('w1')), D('b', app('w3', 'wisdom'), app('w2', 'files'))] };
  const out = plain(S.merge(base, local, base));
  assert.deepEqual(out.desks.map(d => [d.id, d.wins.map(w => w.id)]), [['a', ['w1']], ['b', ['w3', 'w2']]]);
});

test('bound views, review peeks and New chat drafts never travel', () => {
  const n = plain(S.norm({ desks: [D('a', { id: 'w1', app: 'chats', thread: '__new__' }, { id: 'w2', app: 'frame', appId: 'x', bound: 's1' }, { id: 'w3', app: 'frame', appId: 'y', from: { sid: 's' } }, { id: 'w4', app: 'usuals' })] }));
  assert.deepEqual(n.desks[0].wins, [{ id: 'w1', app: 'chats' }]);
  assert.deepEqual(plain(S.norm({ desks: [D('retired', { id: 'old-review', app: 'review' }, { id: 'old-maps', app: 'maps' }, app('old-system', 'system'), { id: 'old-command', app: 'feature', featureId: 'command' })] })).desks, []);
});

test('reconcile keeps local window objects and layout, adds new desks, closes removed ones, caps per device', () => {
  const W = { w1: { id: 'w1', app: 'chats', thread: 't-here' }, w9: { id: 'w9', app: 'usuals' }, w5: { id: 'w5', app: 'frame', appId: 'files' } };
  const local = [{ id: 'a', wins: ['w1', 'w9'], focus: 'w9', full: true }, { id: 'z', wins: ['w5'], focus: 'w5' }];
  const state = { desks: [D('a', { id: 'w1', app: 'chats', thread: 't-there' }), D('n', app('n1', 'a'), app('n2', 'b'), app('n3', 'c'))] };
  const r = S.reconcile(local, W, state, { fresh: id => ({ id, wins: [], focus: null }), max: 2 });
  assert.deepEqual(plain(r.desks.map(d => [d.id, d.wins])), [['a', ['w1', 'w9']], ['n', ['n1', 'n2']]]);
  assert.equal(W.w1.thread, 't-here', 'an app open here keeps its own page');
  assert.equal(r.desks[0].full, true, 'layout stays per device');
  assert.deepEqual(plain(r.desks[1].more), [{ id: 'n3', app: 'frame', appId: 'c' }], 'over-cap windows stay in the shared copy');
  assert.deepEqual(plain(r.removed), ['w5'], 'desk z was closed on another device');
  const retired = S.reconcile([], {}, { desks: [D('retired', { id: 'old-review', app: 'review' }, app('old-system', 'system'))] }, { fresh: id => ({ id, wins: [] }) });
  assert.deepEqual(plain(retired.desks), [], 'old box checkpoints cannot revive removed views');
});

// Client sync loop against a fake box: per-shell checkpoints and offline edits that survive a reload.
function client(store, box, shell, desks, options = {}) {
  const events = new Map();
  const listen = (type, fn) => { if (!events.has(type)) events.set(type, new Set()); events.get(type).add(fn); };
  const unlisten = (type, fn) => events.get(type)?.delete(fn);
  const sb = { console, JSON, Map, Set, Math, Date: options.clock?.Date || Date, Blob, Promise, Error, AbortController, Event: class {}, document: { hidden: false, addEventListener: listen, removeEventListener: unlisten },
    navigator: { userAgent: options.ua || 'iPhone' }, addEventListener: listen, removeEventListener: unlisten, dispatchEvent() {}, // Without a clock a save (push) goes out at once, however long it would wait; other long waits never end.
    setTimeout: options.clock?.setTimeout || ((f, ms) => (ms > 1000 && f.name !== 'push' ? 0 : setTimeout(f, 0))), clearTimeout: options.clock?.clearTimeout || clearTimeout,
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) },
    fetch: async (url, o = {}) => box.handle(url, o) };
  vm.runInNewContext(features, { window: sb });
  sb.window = sb; vm.runInNewContext(src, sb);
  const st = { desks };
  const api = sb.WosWorkspaceSync.create({ shell, read: () => st, apply: (s) => { if (s) st.desks = s.desks.map(d => ({ id: d.id, wins: d.wins })); } });
  return { api, st, document: sb.document, event: type => { for (const fn of events.get(type) || []) fn(); } };
}
function fakeBox() {
  const box = { rev: 0, state: { desks: [] }, online: true, puts: 0,
    async handle(url, o) {
      if (!box.online) throw new Error('offline');
      const body = o.body ? JSON.parse(o.body) : null;
      if (o.method === 'PUT') { box.puts++; if (body.baseRev !== box.rev) return res(409, box.snap()); box.rev++; box.state = JSON.parse(JSON.stringify(body.state)); return res(200, box.snap()); }
      if (/wait=[1-9]/.test(url)) await new Promise(r => setTimeout(r, 20)); // a long-poll waits; never spin
      return res(200, box.snap());
    },
    snap() { return { rev: box.rev, state: box.state, closed: [], device: '', at: '' }; } };
  const res = (status, j) => ({ status, json: async () => JSON.parse(JSON.stringify(j)) });
  return box;
}
test('two clients keep automatic desk placement guarded during cold and resumed reads', async () => {
  const box = fakeBox(), handle = box.handle;
  let release;
  box.handle = (url, o) => o.method === 'GET' && !/wait=[1-9]/.test(url)
    ? new Promise(resolve => { release = () => resolve(handle(url, o)); }) : handle(url, o);
  const phone = client(new Map(), box, 'phone', []);
  const desktop = client(new Map(), { handle }, 'desktop', []);
  try {
    assert.equal(phone.api.ok, null); assert.equal(phone.api.absent, false);
    await tick(10);
    assert.equal(phone.api.absent, false, 'pending GET is not an absent API');
    release(); await tick(30);
    phone.event('focus'); await tick(10);
    assert.equal(phone.api.ok, null); assert.equal(phone.api.absent, false, 'wake still protects shared order');
  } finally { phone.api.stop(); desktop.api.stop(); release?.(); }
});

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
async function settle(cond, n = 100) { for (let i = 0; i < n && !cond(); i++) await tick(); }

test('phone and desktop on one origin keep separate checkpoints', async () => {
  const store = new Map(), box = fakeBox();
  const desk = client(store, box, 'desktop', [D('a', chats('w1'))]);
  await settle(() => box.rev >= 1); desk.api.stop();
  const keys = [...store.keys()].filter(k => k.startsWith('wos.wsync.v2.'));
  assert.deepEqual(keys, ['wos.wsync.v2.desktop']);
  // The phone joins later from the same browser: it starts from its own (empty) checkpoint and never pushes stale
  // desktop-era edits over the box.
  const phone = client(store, box, 'phone', [D('p', chats('w9'))]);
  await settle(() => phone.st.desks.some(d => d.id === 'a')); phone.api.stop();
  assert.deepEqual(plain(box.state.desks.map(d => d.id)), ['a']);
  assert.ok(store.has('wos.wsync.v2.phone'));
});

test('an edit made offline survives a reload and is pushed when the box answers', async () => {
  const store = new Map(), box = fakeBox();
  const one = client(store, box, 'phone', [D('a', chats('w1'))]);
  await settle(() => box.rev >= 1); await tick(100); one.api.stop();
  box.online = false;
  // Offline: open a desk, then the page reloads before it reconnects.
  const saved = [D('a', chats('w1')), D('b', app('w2', 'files'))];
  // Meanwhile another device changed something else on the box.
  box.state = { desks: [D('a', chats('w1')), D('c', app('w3', 'wisdom'))] }; box.rev = 2;
  box.online = true;
  const two = client(store, box, 'phone', saved);
  await settle(() => box.state.desks.some(d => d.id === 'b')); await tick(100); two.api.stop();
  assert.deepEqual(plain(box.state.desks.map(d => d.id)).sort(), ['a', 'b', 'c']);
  assert.deepEqual(plain(two.st.desks.map(d => d.id)).sort(), ['a', 'b', 'c']);
});


test('two phones share open apps after the second phone resumes from its hidden wait', async () => {
  const box = fakeBox(), a = client(new Map(), box, 'phone', [D('chats', chats('chat'))]), b = client(new Map(), box, 'phone', []);
  try {
    await settle(() => b.st.desks.some(d => d.id === 'chats'));
    b.document.hidden = true;
    // A response received while hidden enters the 15s wait (held indefinitely by this test's clock).
    await tick(60);
    a.st.desks.push(D('notes', app('note', 'notes'))); a.api.changed();
    await settle(() => box.state.desks.some(d => d.id === 'notes'));
    assert.equal(b.st.desks.some(d => d.id === 'notes'), false);
    b.document.hidden = false; b.event('visibilitychange');
    await tick(80);
    assert.equal(b.st.desks.some(d => d.id === 'notes'), true, 'resume must not wait for the hidden-page timer');
  } finally { a.api.stop(); b.api.stop(); }
});

test('two phones share open apps even when a restored box reuses the checkpoint revision', async () => {
  const box = fakeBox(); box.rev = 12; box.state = { desks: [D('notes', app('note', 'notes'))] };
  const stale = { desks: [D('old', app('old-win', 'files'))] };
  const store = new Map([['wos.wsync.v2.phone', JSON.stringify({ rev: 12, base: stale, last: stale })]]);
  const phone = client(store, box, 'phone', stale.desks);
  try {
    await tick(80);
    assert.deepEqual(plain(phone.st), box.state, 'same revision is not proof of the same saved state');
    assert.equal(box.puts, 0, 'an unchanged stale checkpoint must not overwrite the restored box');
  } finally { phone.api.stop(); }
});

test('resume aborts a suspended poll and online interrupts retry backoff without adding readers', async () => {
  const box = fakeBox(), handle = box.handle;
  let active = 0, peak = 0, aborted = 0;
  box.handle = (url, o) => {
    if (/wait=[1-9]/.test(url) && o.method !== 'PUT') {
      active++; peak = Math.max(peak, active);
      return new Promise((resolve, reject) => o.signal.addEventListener('abort', () => { active--; aborted++; reject(new Error('aborted')); }, { once: true }));
    }
    return handle(url, o);
  };
  const phone = client(new Map(), box, 'phone', []);
  try {
    await settle(() => active === 1);
    box.rev++; box.state = { desks: [D('notes', app('note', 'notes'))] };
    phone.event('resume'); phone.event('focus'); phone.event('pageshow');
    await tick(80);
    assert.equal(phone.st.desks[0]?.id, 'notes'); assert.equal(aborted, 1); assert.equal(peak, 1);
    box.online = false; phone.event('online'); await tick(60);
    assert.equal(phone.api.ok, false);
    box.online = true; box.rev++; box.state = { desks: [D('files', app('file', 'files'))] };
    phone.event('online'); await tick(80);
    assert.equal(phone.st.desks[0]?.id, 'files', 'online cancels the failure backoff');
  } finally { phone.api.stop(); }
  assert.equal(active, 0);
});

test('a delayed GET cannot roll back the baseline of a completed local PUT', async () => {
  const box = fakeBox(), handle = box.handle;
  let release;
  box.handle = (url, o) => {
    if (/wait=[1-9]/.test(url) && o.method !== 'PUT') {
      const snapshot = plain(box.snap());
      return new Promise((resolve, reject) => {
        release = () => resolve({ status: 200, json: async () => snapshot });
        o.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    }
    return handle(url, o);
  };
  const phone = client(new Map(), box, 'phone', []);
  try {
    await settle(() => !!release);
    phone.st.desks.push(D('notes', app('note', 'notes'))); phone.api.changed();
    await settle(() => box.rev === 1);
    const afterPut = phone.api.rev; release(); await tick(60);
    assert.equal(phone.api.rev, afterPut);
    assert.equal(phone.st.desks[0]?.id, 'notes');
  } finally { phone.api.stop(); }
});

test('Android phone names include the model or a stable per-device short name', () => {
  const box = fakeBox();
  for (const model of ['Pixel 10 Pro XL', 'SM-S938B']) {
    const p = client(new Map(), box, 'phone', [], { ua: `Mozilla/5.0 (Linux; Android 16; ${model} Build/BP2A; wv)` });
    assert.equal(p.api.name, model); p.api.stop();
  }
  const store = new Map(), ua = 'Mozilla/5.0 (Linux; Android 10; K)';
  const one = client(store, box, 'phone', [], { ua }); const name = one.api.name; one.api.stop();
  const two = client(store, box, 'phone', [], { ua });
  assert.match(name, /^Android [a-z0-9]{6}$/); assert.equal(two.api.name, name); two.api.stop();
});

// James, 6 Nov 2026: "things keep popping open, particularly the Topics app". A fresh phone-shell browser (a new
// device, a cleared WebView, a test browser) seeded the launcher's starter apps (autoOpen: Topics, Mizel) and its first
// join pushed them to the box as "desks this device has that the box lacks", so they opened on his phone.
test('starter apps a fresh device opened by itself never reach the box or the other devices', async () => {
  const box = fakeBox(); box.rev = 7;
  box.state = { desks: [D('chats', chats('c1')), D('msgr', app('m1', 'messenger'))] };
  const fresh = [D('starter-chats', chats('c9')), D('t', { ...app('t1', 'topics'), seed: true }), D('z', { ...app('z1', 'mizel'), seed: true })];
  const phone = client(new Map(), box, 'phone', fresh);
  try {
    await tick(120);
    const apps = box.state.desks.flatMap(d => d.wins.map(w => w.appId || w.app));
    assert.ok(!apps.includes('topics') && !apps.includes('mizel'), 'auto-opened apps stay off the shared workspaces: ' + apps);
    assert.deepEqual(plain(box.state.desks.map(d => d.id)), ['chats', 'msgr'], 'the owner\'s open apps are untouched');
  } finally { phone.api.stop(); }
  // Once the owner opens it himself (the shell drops `seed`), it is one of his open apps and syncs like any other.
  assert.deepEqual(plain(S.norm({ desks: [D('t', { ...app('t1', 'topics'), seed: true })] })).desks, []);
  assert.deepEqual(plain(S.norm({ desks: [D('t', app('t1', 'topics'))] })).desks, [D('t', app('t1', 'topics'))]);
});

// Runs the real phone seed part (app-seed.js) on a new, an existing and an already-joined device, the real placeApp
// (app-search.js) adopting a starter app, and the real join step of the phone's workspace apply (app-boot.js).
// late: the launcher settles only after boot, and its 'wizard:apps' arrives then (the shell's late layout pass).
async function seedBoot({ strip = null, joined = false, late = false } = {}) {
  const storeMap = new Map(joined ? [['wsync.v2.phone', { base: { desks: [] } }]] : []); let n = 0;
  const appVars = strip ? JSON.parse(JSON.stringify(strip)) : { W: undefined, desks: undefined };
  const launcher = { settled: !late, get: k => (k === 'autoOpen' ? ['topics'] : []) }, on = {};
  const scope = partScope({ WizLauncher: launcher, WosFeatures: { pruneWindows() {} }, setTimeout: () => 0, addEventListener: (t, f) => (on[t] ||= []).push(f) });
  scope.WizCore.migrateChatsFocus = (W, desks) => desks;
  await runPartRecording('app-seed.js', 'appParts', 'seed', { APP: { topics: { id: 'topics' } }, appVars, MAXW: 4, newId: () => 'n' + ++n,
    blank: o => ({ id: o.id || 'd' + ++n, wins: [], focus: null, full: false, ...o }), store: { get: (k, d) => (storeMap.has(k) ? storeMap.get(k) : d), set: (k, v) => storeMap.set(k, v) },
    save() {}, syncDesks() {}, renderDesk() {}, winEl: () => null }, scope);
  launcher.settled = true; for (const f of on['wizard:apps'] || []) f(); // the app list lands (late layout pass)
  return Object.values(appVars.W).filter(w => w.app === 'frame').map(w => ({ appId: w.appId, seed: !!w.seed }));
}
test('the phone shell seeds starter apps only into a layout it just created, marked device-only', async () => {
  assert.deepEqual(await seedBoot(), [{ appId: 'topics', seed: true }], 'a new device: the starter app, marked seed');
  const existing = { W: { c1: { id: 'c1', app: 'chats', thread: null }, m1: { id: 'm1', app: 'frame', appId: 'messenger' } }, desks: [{ id: 'home', home: true, wins: [] }, { id: 'd1', wins: ['c1'] }, { id: 'd2', wins: ['m1'] }] };
  assert.deepEqual(await seedBoot({ strip: existing }), [{ appId: 'messenger', seed: false }], 'no seeding into an existing layout');
  assert.deepEqual(await seedBoot({ joined: true }), [], 'no seeding on a device that already joined the workspaces');
  assert.deepEqual(await seedBoot({ late: true }), [{ appId: 'topics', seed: true }], 'a new device whose launcher settles late: seeded then, still marked');
  assert.deepEqual(await seedBoot({ strip: existing, late: true }), [{ appId: 'messenger', seed: false }], 'the late pass never seeds into an existing layout');
  // an explicit open adopts a starter app
  const search = fs.readFileSync(new URL('../web/app-search.js', import.meta.url), 'utf8');
  const place = (W, deskOf) => { const appVars = { W, desks: [{}, {}], idx: 1 };
    const c = runRecording(block(search, '  function placeApp(mine, obj, opts = {}, refresh) {') + '\nglobalThis.placeApp = placeApp;', { appVars, deskOf, openWin: o => ({ ...o, id: 'new' }) });
    return { w: c.placeApp(w => w.appId === 'topics', { app: 'frame', appId: 'topics' }), appVars }; };
  { const { w, appVars } = place({ t1: { id: 't1', app: 'frame', appId: 'topics', seed: true } }, () => 1);
    assert.equal(w, appVars.W.t1); assert.equal('seed' in appVars.W.t1, false, 'opened by the owner: one of his open apps now'); }
  { const { w } = place({}, () => -1); assert.equal(w.id, 'new', 'not open yet: opened as usual'); assert.equal(w.seed, undefined); }
  // joining the owner's workspaces drops this device's starter apps
  const boot = fs.readFileSync(new URL('../web/app-boot.js', import.meta.url), 'utf8');
  const join = between(boot, '      if (o.join && state.desks.length) appVars.desks = appVars.desks.filter(d => {', '      const r = window.WosWorkspaceSync.reconcile(');
  const joinRun = (o, state) => { const appVars = { W: { t1: { id: 't1', seed: true }, c1: { id: 'c1', app: 'chats' }, t2: { id: 't2', seed: true } },
    desks: [{ id: 'home', home: true, wins: [] }, { id: 's', wins: ['t1'], focus: 't1' }, { id: 'm', wins: ['c1', 't2'], focus: 't2' }] };
    runRecording(join, { appVars, o, state }); return plain({ desks: appVars.desks.map(d => [d.id, d.wins, d.focus ?? null]), W: Object.keys(appVars.W) }); };
  assert.deepEqual(joinRun({ join: true }, { desks: [D('x', chats('w1'))] }), { desks: [['home', [], null], ['m', ['c1'], 'c1']], W: ['c1'] });
  assert.deepEqual(joinRun({}, { desks: [D('x', chats('w1'))] }).W, ['t1', 'c1', 't2'], 'an ordinary apply keeps them');
  assert.deepEqual(joinRun({ join: true }, { desks: [] }).W, ['t1', 'c1', 't2'], 'nothing shared yet: nothing dropped');
});

test('upgrade: starter windows from the previous shell (no seed mark) on a not-yet-joined device are marked before the first join', async () => {
  const src = withShellParts(fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8'));
  const at = src.indexOf('  function markLegacyStarters(');
  const body = src.slice(at, src.indexOf('\n  }\n', at) + 4);
  const mark = new Function(body + '\nreturn markLegacyStarters;')();
  const legacy = () => ({ t1: { id: 't1', app: 'frame', appId: 'topics' }, z1: { id: 'z1', app: 'frame', appId: 'mizel' },
    m1: { id: 'm1', app: 'frame', appId: 'messenger' }, c9: { id: 'c9', app: 'chats', thread: null } });
  const stale = legacy();
  assert.equal(mark(stale, ['topics', 'mizel'], false), 2);
  assert.equal(stale.t1.seed, true); assert.equal(stale.z1.seed, true);
  assert.equal(stale.m1.seed, undefined, 'an app the owner opened stays his'); assert.equal(stale.c9.seed, undefined);
  const joined = legacy();
  assert.equal(mark(joined, ['topics', 'mizel'], true), 0, 'a joined device already synced these as before: untouched');
  assert.equal(joined.t1.seed, undefined);
  // The stale upgraded phone's first join: the marked legacy starters never reach the box.
  const box = fakeBox(); box.rev = 7;
  box.state = { desks: [D('chats', chats('c1')), D('msgr', app('m1', 'messenger'))] };
  const desks = [D('starter-chats', chats('c9')), D('t', { ...app('t1', 'topics'), ...stale.t1 }), D('z', { ...app('z1', 'mizel'), ...stale.z1 })];
  const phone = client(new Map(), box, 'phone', desks);
  try {
    await tick(120);
    const apps = box.state.desks.flatMap(d => d.wins.map(w => w.appId || w.app));
    assert.ok(!apps.includes('topics') && !apps.includes('mizel'), 'legacy starter apps stay off the shared workspaces: ' + apps);
  } finally { phone.api.stop(); }
});

// wizard-os issue 1876: opening a chat and going back were two saves; an inbox cleared in a minute tripped the write guard.
function manualClock() {
  let t = 1e12, n = 0; const timers = new Map();
  const c = { Date: class extends Date { static now() { return t; } },
    setTimeout(f, ms = 0) { timers.set(++n, { at: t + ms, f }); return n; }, clearTimeout: id => { timers.delete(id); },
    now: () => t,
    async run(ms) {
      const end = t + ms;
      for (;;) {
        for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r));
        const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]); t = Math.max(t, next[1].at); next[1].f();
      }
      t = end;
    } };
  return c;
}
// A box on the manual clock that logs every save per device; its long-poll answers when the desks change.
function clockedBox(clock) {
  const box = fakeBox(), handle = box.handle, waiting = new Set(); box.log = [];
  box.for = who => ({ async handle(url, o) {
    if (o.method === 'PUT') { box.log.push({ who, at: clock.now(), keepalive: o.keepalive }); const r = await handle(url, o); for (const w of [...waiting]) w(); return r; }
    if (/wait=[1-9]/.test(url) && Number(/since=(-?\d+)/.exec(url)[1]) >= box.rev) await new Promise(r => { const done = () => { waiting.delete(done); r(); }; waiting.add(done); clock.setTimeout(done, 25000); });
    return handle(url.replace(/wait=\d+/, 'wait=0'), o);
  } });
  box.most = who => { const at = box.log.filter(x => x.who === who).map(x => x.at); return Math.max(0, ...at.map(a => at.filter(b => b >= a && b < a + 60000).length)); };
  return box;
}
const chatDesk = id => [{ id: 'd-' + id, wins: [{ id: 'w-' + id, app: 'chats' }] }];

test('a chat opened or left every second and a half stays under the write guard limit and the last one reaches the box', async () => {
  const clock = manualClock(), box = clockedBox(clock), a = client(new Map(), box.for('a'), 'phone', chatDesk('a'), { clock });
  try {
    await clock.run(10000); const joined = box.log.length, t0 = clock.now();
    for (let i = 0; i < 80; i++) { const w = a.st.desks[0].wins[0]; if (i % 2) delete w.thread; else w.thread = 'chat-' + i; a.api.changed(); if (i === 0) { await clock.run(600); assert.equal(box.log.length, joined + 1, 'the first change is saved after half a second'); } await clock.run(1500); }
    a.st.desks[0].wins[0].thread = 'the-last'; a.api.changed();
    assert.ok(box.most('a') <= 13, `at most 13 saves in a minute (${box.most('a')})`);
    assert.ok(box.log.filter(x => x.at >= t0).length >= 15, 'saves keep going out while changes keep coming');
    await clock.run(5500);
    assert.equal(box.state.desks[0].wins[0].thread, 'the-last');
    const n = box.log.length; await clock.run(60000); assert.equal(box.log.length, n, 'nothing more to save');
  } finally { a.api.stop(); }
});

test('two devices changing chats at the same time: each stays under the limit, both changes survive', async () => {
  const clock = manualClock(), box = clockedBox(clock);
  const a = client(new Map(), box.for('a'), 'phone', chatDesk('a'), { clock }); await clock.run(3000);
  const b = client(new Map(), box.for('b'), 'desktop', [{ id: 'd-b', wins: [{ id: 'w-b', app: 'frame', appId: 'notes' }] }], { clock }); await clock.run(10000);
  const win = (c, id) => c.st.desks.flatMap(d => d.wins).find(w => w.id === id);
  try {
    for (let i = 0; i < 60; i++) { win(a, 'w-a').thread = 'chat-' + i; a.api.changed(); win(b, 'w-b').url = '/notes/' + i; b.api.changed(); await clock.run(1500); }
    await clock.run(60000);
    for (const who of ['a', 'b']) assert.ok(box.most(who) <= 13, `${who}: at most 13 saves in a minute (${box.most(who)})`);
    for (const c of [{ st: box.state }, a, b]) assert.deepEqual([win(c, 'w-a').thread, win(c, 'w-b').url], ['chat-59', '/notes/59']);
  } finally { a.api.stop(); b.api.stop(); }
});

test('a change waiting for its save goes out at once when the app goes to the background or closes', async () => {
  for (const how of ['hidden', 'pagehide']) {
    const clock = manualClock(), box = clockedBox(clock), a = client(new Map(), box.for('a'), 'phone', chatDesk('a'), { clock });
    try {
      await clock.run(10000);
      const w = () => a.st.desks[0].wins[0];
      w().thread = 'one'; a.api.changed(); await clock.run(600); assert.equal(box.state.desks[0].wins[0].thread, 'one');
      w().thread = 'two'; a.api.changed(); await clock.run(600); assert.equal(box.state.desks[0].wins[0].thread, 'one', 'waits for the next save');
      if (how === 'hidden') { a.document.hidden = true; a.event('visibilitychange'); } else a.event('pagehide');
      await clock.run(0);
      assert.equal(box.state.desks[0].wins[0].thread, 'two', how);
      assert.equal(box.log.at(-1).keepalive, true, `${how}: the save outlives the page`);
    } finally { a.api.stop(); }
  }
});

test('an app opened while a save waits, after another device changed something, is not lost', async () => {
  const clock = manualClock(), box = clockedBox(clock);
  const a = client(new Map(), box.for('a'), 'phone', chatDesk('a'), { clock }); await clock.run(3000);
  const b = client(new Map(), box.for('b'), 'desktop', [{ id: 'd-b', wins: [{ id: 'w-b', app: 'frame', appId: 'notes' }] }], { clock }); await clock.run(20000);
  const win = (c, id) => c.st.desks.flatMap(d => d.wins).find(w => w.id === id);
  try {
    win(a, 'w-a').thread = 'one'; a.api.changed(); await clock.run(1000);              // saved; the next save waits
    win(a, 'w-a').thread = 'two'; a.api.changed(); await clock.run(200);
    win(b, 'w-b').url = '/notes/there'; b.api.changed(); await clock.run(1000);         // arrives on a while it waits
    assert.equal(win(a, 'w-b').url, '/notes/there', 'the other device\'s change is here');
    a.st.desks.push({ id: 'd-new', wins: [{ id: 'w-new', app: 'frame', appId: 'calendar' }] }); a.api.changed();
    await clock.run(30000);
    for (const c of [{ st: box.state }, a, b]) {
      assert.ok(win(c, 'w-new'), 'the app opened meanwhile is on the box and both devices');
      assert.deepEqual([win(c, 'w-a').thread, win(c, 'w-b').url], ['two', '/notes/there']);
    }
  } finally { a.api.stop(); b.api.stop(); }
});
