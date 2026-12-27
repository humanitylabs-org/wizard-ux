// Look API: Classic's Home cards for a Look (wizard-ux issue 3204, inside switch wizard/looks). The real
// web/core/looks.js runs in a small DOM over fake shell readings (core/resources.js WosResources, core/usage.js
// WosUsage, core/notif-bell.js WosBell, core/os-updates.js WosUpdates). Each op is refused without its look.json
// permission, answers only the listed fields (extra fields in the fixtures stay out), never changes anything, and each
// *.watch pushes only when the answer changed, at most once every 2 s. The built-in Terminal Look draws its `$ status`
// line from system.get and ai.usage.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const LOOKS = read('web/core/looks.js');
const json = v => JSON.parse(JSON.stringify(v));
const ALL = ['chats.list', 'system.read', 'ai.read', 'notifications.read'];

// What Home holds now, with fields a Look must never see next to the ones it may.
function readings() {
  return {
    server: { cpu: 12, memory: 41, disk: 63, memoryTotal: 16, diskUsed: 140, diskSize: 222, hostname: 'SECRET-host', ip: '100.64.0.9' },
    serverAt: 1766400000000, serverError: '',
    devices: { devices: [
      { id: 'this', kind: 'this', group: 'agent', name: 'This server', role: 'Wizard runs here', status: 'online', ip: '100.64.0.9', path: '/srv/SECRET' },
      { id: 'mac', kind: 'peer', group: 'agent', name: 'Studio Mac', role: 'Runs work', status: 'offline', dnsName: 'SECRET.tailnet.ts.net' },
      { id: 'phone', kind: 'peer', group: 'human', name: 'Phone', status: 'online' },
    ], network: { peers: [{ name: 'SECRET-peer' }] } },
    ai: { providers: [
      { id: 'claude:1', provider: 'claude', providerName: 'Claude', name: 'Claude', email: 'owner@SECRET.example', status: 'ok', fetchedAt: '2026-12-22T10:39:00Z', token: 'SECRET-token',
        limits: [{ id: 'weekly', label: 'Weekly', remainingPercent: 66, usedPercent: 34, resetsAt: '2026-12-25T00:00:00Z' }] },
      { id: 'tinfoil:1', provider: 'tinfoil', providerName: 'Tinfoil', name: 'Tinfoil', status: 'ok', fetchedAt: '2026-12-22T10:39:00Z', limits: [] },
      { id: 'chatgpt:1', provider: 'chatgpt', providerName: 'ChatGPT', name: 'Work', status: 'unavailable', signedOut: true, limits: [] },
    ] },
    aiAt: 1766400000000,
  };
}

function shellPage({ perms = ALL, shell = null } = {}) {
  const document = createDocument({ url: 'https://box.test/wizard-os-home/' });
  document.documentElement.setAttribute('data-tweaks', 'wizard/looks');
  const store = new Map([['wos.look.v1', JSON.stringify({ id: 'cards', at: 1, options: {} })]]);
  const files = {
    'https://box.test/wizard-os-home/looks/index.json': { looks: ['cards'] },
    'https://box.test/wizard-os-home/looks/cards/look.json': { look: 1, id: 'cards', api: 'wizard.look/1', shells: ['desktop', 'phone'], permissions: perms },
  };
  const fetches = [], timers = [], listeners = {};
  let now = 1766400000000 + 5000;
  const R = { st: readings(), watched: [], updates: 0, weekly: p => p.limits?.find(l => /week/i.test(l.label)) || null,
    get state() { return R.st; }, watch(el) { R.watched.push(el); }, update() { R.updates++; return Promise.resolve(); },
    alerts: () => [{ level: 'warn', text: 'Studio Mac offline' }, { level: 'error', text: 'Backups failed', detail: 'SECRET detail' }] };
  const bell = { list: [
    { id: 'n1', title: 'Flight moved', message: 'SECRET body', time: 200, priority: 4, app: 'mail', link: 'https://SECRET' },
    { id: 'n2', title: 'Disk check', message: 'SECRET', time: 300, priority: 9 },
  ], subs: new Set(), items() { return bell.list; }, watch(fn) { bell.subs.add(fn); return () => bell.subs.delete(fn); } };
  const updates = { loads: 0, load: async () => { updates.loads++; return { mode: 'ask', installed: '0.9.1', latest: '0.9.2', update_available: true, channel: 'latest', token: 'SECRET' }; } };
  const ctx = {
    document, location: { search: '', pathname: '/wizard-os-home/', origin: 'https://box.test', href: 'https://box.test/wizard-os-home/' },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    fetch: async url => { fetches.push(String(url)); if (String(url) === '/wizard/v1/looks') return { ok: true, json: async () => ({ looks: [] }) }; const b = files[String(url)]; return { ok: !!b, json: async () => b }; },
    URL, URLSearchParams, console, JSON, Math, Promise,
    Date: class extends Date { static now() { return now; } },
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null; },
    setInterval: () => 0, clearInterval: () => {},
    addEventListener: (t, f) => (listeners[t] ||= []).push(f), removeEventListener: (t, f) => { listeners[t] = (listeners[t] || []).filter(x => x !== f); }, dispatchEvent: () => true,
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    WosSettings: { register: () => () => {}, refresh() {} },
    WosResources: R, WosBell: bell, WosUpdates: updates,
    WosUsage: { homeAccounts: s => ({ providers: s.providers, counts: [] }) },
    WizLive: { sessions: [
      { id: 's1', title: 'A', status: 'running' }, { id: 's2', title: 'B', status: 'completed', attention: { state: 'needs_you' } },
      { id: 's3', title: 'C', status: 'completed' }, { id: 's4', title: 'D', status: 'completed', deferred: true }, { id: 's5', title: 'E', status: 'completed', archived: true },
    ], isNew: () => false, dispositionOf: () => null, onChange: () => () => {} },
    WizChatsListModel: { isListWorking: s => s.status === 'running' },
    ...(shell ? { WosSkinHost: { looksShell: shell } } : {}),
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx); vm.runInContext(LOOKS, ctx);
  const L = ctx.WosLooks;
  const look = { got: [], postMessage(m) { look.got.push(json(m)); } };
  const settle = async () => { await L.settle(); for (let i = 0; i < 5; i++) await new Promise(setImmediate); document.querySelector('iframe.wos-look-frame').contentWindow = look; };
  let seq = 0;
  const send = async (op, args) => { const id = op + ++seq; for (const f of listeners.message || []) await f({ source: look, data: { api: 'wizard.look/1', id, op, args } }); return look.got.find(m => m.id === id); };
  const fire = t => { for (const f of [...(listeners[t] || [])]) f({ type: t }); };
  const events = kind => look.got.filter(m => m.event === kind);
  const runTimers = () => { for (const t of timers.splice(0)) if (t.ms <= 2000) t.f?.(); };
  return { L, R, bell, updates, send, settle, fire, events, runTimers, fetches, tick: ms => { now += ms; }, frame: () => document.querySelector('iframe.wos-look-frame') };
}

test('every new op is refused without its look.json permission, and the permissions read as plain words', async () => {
  const p = shellPage({ perms: [] });
  await p.settle();
  for (const [op, perm] of [['system.get', 'system.read'], ['system.watch', 'system.read'], ['updates.get', 'system.read'], ['updates.open', 'system.read'],
    ['ai.usage', 'ai.read'], ['ai.watch', 'ai.read'], ['status.counts', 'chats.list'],
    ['notifications.list', 'notifications.read'], ['notifications.watch', 'notifications.read'], ['notifications.open', 'notifications.read']]) {
    const r = await p.send(op, { key: 'n1' });
    assert.equal(r.error, 'permission', op); assert.equal(r.permission, perm, op);
  }
  assert.equal(p.updates.loads, 0, 'nothing was read for a refused op');
  assert.equal(p.R.watched.length, 0);
  assert.deepEqual([...p.L.words(['system.read', 'ai.read', 'notifications.read'])], [
    "See your server's CPU, memory, disk and machine status, and whether an update is waiting",
    'See how much of your AI plans you have used this week',
    'See the titles of the notifications waiting in your Chats',
  ]);
});

test('system.get: Home\'s server reading, flags and machines, field by field (no addresses, paths or peers)', async () => {
  const p = shellPage();
  await p.settle();
  const r = await p.send('system.get');
  assert.equal(r.ok, true);
  assert.deepEqual(r.result, {
    cpu: 12, memory: 41, disk: { usedPct: 63, freeGB: 82, totalGB: 222 },
    warnings: [{ level: 'warn', text: 'Studio Mac offline', open: 'resources' }, { level: 'error', text: 'Backups failed', open: 'resources' }],
    machines: [{ name: 'This server', role: 'Wizard runs here', online: true }, { name: 'Studio Mac', role: 'Runs work', online: false }],
    at: 1766400000000,
  });
  assert.ok(!JSON.stringify(r.result).includes('SECRET') && !JSON.stringify(r.result).includes('100.64'), 'no hostnames, IPs or paths');
  assert.deepEqual(p.R.watched, [p.frame()], "the Look's frame keeps Home's readings fresh while it is on screen");
  assert.equal(p.R.updates, 0, 'a fresh reading is answered as it is');
  p.tick(60000);
  await p.send('system.get');
  assert.equal(p.R.updates, 1, 'a stale reading is read again first');
});

test('ai.usage: each subscription as Home shows it, never a token or the full address', async () => {
  const p = shellPage();
  await p.settle();
  const r = await p.send('ai.usage');
  assert.deepEqual(r.result, [
    { provider: 'claude', service: 'Claude', account_label: 'owner', used_pct: 34, unlimited: false, state: 'ok', resets_at: Date.parse('2026-12-25T00:00:00Z'), at: Date.parse('2026-12-22T10:39:00Z') },
    { provider: 'tinfoil', service: 'Tinfoil', account_label: 'Tinfoil', used_pct: null, unlimited: true, state: 'ok', resets_at: 0, at: Date.parse('2026-12-22T10:39:00Z') },
    { provider: 'chatgpt', service: 'ChatGPT', account_label: 'Work', used_pct: null, unlimited: false, state: 'signed-out', resets_at: 0, at: 0 },
  ]);
  assert.ok(!JSON.stringify(r.result).includes('SECRET'));
  // A failed refresh keeps the old numbers: the Look hears they are a last known reading, as Home shows them.
  await p.send('ai.watch');
  p.R.st = { ...p.R.st, aiError: 'Unavailable' };
  p.fire('wos:resources');
  assert.deepEqual(p.events('ai')[0].data.map(a => a.state), ['stale', 'stale', 'signed-out']);
  assert.equal((await p.send('ai.usage')).result[0].used_pct, 34);
});

test('status.counts, notifications.list and updates.get answer only the listed fields', async () => {
  const p = shellPage();
  await p.settle();
  assert.deepEqual((await p.send('status.counts')).result, { ready: 1, working: 1, needs_you: 1, snoozed: 1, inbox: 3, sent: 0 });
  const n = (await p.send('notifications.list')).result;
  assert.deepEqual(n, [{ key: 'n2', app: '', title: 'Disk check', time: 300, priority: 5 }, { key: 'n1', app: 'mail', title: 'Flight moved', time: 200, priority: 4 }]);
  assert.ok(!JSON.stringify(n).includes('SECRET'), 'never the message, details or link');
  assert.deepEqual((await p.send('updates.get')).result, { available: true, version: '0.9.1', latest: '0.9.2', channel: 'testers' });
});

test('system.watch, ai.watch and notifications.watch push only on change, at most once every 2 s', async () => {
  const p = shellPage();
  await p.settle();
  for (const op of ['system.watch', 'ai.watch', 'notifications.watch']) assert.equal((await p.send(op)).ok, true);
  p.fire('wos:resources');
  assert.equal(p.events('system').length, 0, 'the same reading is no push');
  p.R.st = { ...p.R.st, serverAt: p.R.st.serverAt + 15000 };
  p.fire('wos:resources');
  assert.equal(p.events('system').length, 0, 'a new reading time alone is no change');
  p.R.st = { ...p.R.st, server: { ...p.R.st.server, cpu: 50 } };
  p.fire('wos:resources');
  assert.equal(p.events('system').length, 1); assert.equal(p.events('system')[0].data.cpu, 50);
  p.R.st = { ...p.R.st, server: { ...p.R.st.server, cpu: 70 } };
  p.tick(500); p.fire('wos:resources'); p.fire('wos:resources');
  assert.equal(p.events('system').length, 1, 'held back within 2 s of the last push');
  p.tick(1600); p.runTimers();
  assert.equal(p.events('system').length, 2, 'then sent once'); assert.equal(p.events('system')[1].data.cpu, 70);
  p.R.st = { ...p.R.st, ai: { providers: p.R.st.ai.providers.slice(0, 1) } };
  p.fire('wos:resources');
  assert.equal(p.events('ai').length, 1); assert.equal(p.events('ai')[0].data.length, 1);
  p.bell.list = p.bell.list.slice(1);
  for (const fn of p.bell.subs) fn(p.bell.list);
  assert.deepEqual(p.events('notifications').map(e => e.data.map(x => x.key)), [['n2']]);
  for (const fn of p.bell.subs) fn(p.bell.list);
  assert.equal(p.events('notifications').length, 1, 'no change, no push');
  p.L.choose('classic'); await new Promise(setImmediate);
  assert.equal(p.bell.subs.size, 0, 'the Look gone: its watches are released');
});

test('settings.open, updates.open and notifications.open only open the shell\'s own screens, with the Look aside', async () => {
  const calls = [];
  const shell = { settings: page => calls.push(['settings', page]), openNote: id => { calls.push(['note', id]); return true; }, route: () => ({}), settingsOpen: () => false, onClosed: () => () => {} };
  const p = shellPage({ shell });
  await p.settle();
  assert.equal((await p.send('settings.open', { page: 'updates' })).ok, true);
  assert.equal((await p.send('settings.open', { page: 'look' })).ok, true);
  assert.equal((await p.send('settings.open')).ok, true);
  assert.equal((await p.send('settings.open', { page: 'javascript:alert(1)' })).error, 'bad-args');
  assert.equal((await p.send('updates.open')).ok, true);
  assert.equal((await p.send('notifications.open', { key: 'n1' })).ok, true);
  assert.equal((await p.send('notifications.open', { key: 'nope' })).error, 'not-found');
  assert.deepEqual(calls, [['settings', 'updates'], ['settings', 'appearance'], ['settings', undefined], ['settings', 'updates'], ['note', 'n1']]);
  assert.equal(p.updates.loads, 0, 'opening never installs or reads an update');
});

test('the built-in Terminal Look draws its `$ status` line from system.get and ai.usage', async () => {
  const look = JSON.parse(read('web/looks/terminal/look.json'));
  assert.ok(look.permissions.includes('system.read') && look.permissions.includes('ai.read'));
  const document = createDocument({ url: 'https://box.test/wizard-os-home/looks/terminal/' });
  const html = read('web/looks/terminal/index.html');
  document.body.innerHTML = html.slice(html.indexOf('<main'), html.indexOf('</main>') + 7);
  const proto = Object.getPrototypeOf(document.body);
  if (!proto.replaceChildren) proto.replaceChildren = function (...n) { this.innerHTML = ''; this.append(...n); };
  const p = shellPage();
  await p.settle();
  const sys = (await p.send('system.get')).result, ai = (await p.send('ai.usage')).result;
  const watchers = {};
  const ok = v => Promise.resolve(v);
  const WizardLook = { ready: () => ok(true), sent: { mount: () => ({ keep: r => r, empty() {}, count: 0 }) }, chats: { list: () => ok([]), watch: () => ok(() => {}), open: () => ok(true) }, apps: { list: () => ok([]), watch: () => ok(() => {}), open: () => ok(true) },
    compose: { open: () => ok(true) }, options: { get: () => ok({ phosphor: 'green', status: true }), watch: fn => { watchers.options = fn; } },
    system: { get: () => ok(sys), watch: fn => { watchers.system = fn; return ok(() => {}); } }, ai: { usage: () => ok(ai), watch: fn => { watchers.ai = fn; return ok(() => {}); } } };
  const ctx = { document, window: null, WizardLook, Date, Promise, String, Math, addEventListener() {}, setTimeout, clearTimeout };
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(read('web/looks/terminal/look.js'), ctx);
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
  const line = document.getElementById('sys-line').textContent;
  assert.equal(document.getElementById('sys').hidden, false);
  assert.equal(line, 'cpu 12% · mem 41% · disk 63% (82\u00a0GB free) · claude 34% · tinfoil no limit · chatgpt signed out');
  assert.equal(document.getElementById('sys-warn').textContent, '! Studio Mac offline  ! Backups failed');
  watchers.system({ ...sys, cpu: 95, warnings: [] });
  assert.match(document.getElementById('sys-line').textContent, /^cpu 95%/);
  assert.equal(document.getElementById('sys-warn').hidden, true);
  watchers.options({ phosphor: 'green', status: false });
  assert.equal(document.getElementById('sys').hidden, true, 'the option off hides the line');
});
