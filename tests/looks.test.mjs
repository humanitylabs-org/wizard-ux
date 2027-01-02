// Looks (wizard-ux issue 3044, switch wizard/looks): the real web/core/looks.js run in a small DOM. The sandbox and the
// Look CSP, the permission gate, no message text without chats.read, the 5 s / 3-errors fallback to Classic, ?look=classic,
// the switch off changing nothing, the owner's Turn on per folder hash, and the `look` choice in core/look-sync.js.
// Issue 3095: the shell's Settings cog over a Look (no corner door), phone-and-desktop Looks only, the Look's theme, and
// the Look stepping aside for what it opens and coming back once that is closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { render, OUT } from '../tools/build-looks-doc.mjs';
import { recorder, runRecording } from './fixtures/source-slice.mjs';
import { skinPage, colour, contrast } from './fixtures/r8A-skin-paint.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const LOOKS = read('web/core/looks.js');
const CSP = "default-src 'self' data: blob:; connect-src 'none'; frame-src 'none'";
const json = v => JSON.parse(JSON.stringify(v));
// The pre-installed Looks, in web/looks/index.json order after Classic (issue 3096 added Guild Hall, Simple and Starship;
// humanitylabs-org/morning-report#48 set the curated list and added Board, Glass, Video Call, Retro 98 and Paper). Guild
// Hall ships as a gallery Look: not pre-installed, one tap away under More Looks.
// humanitylabs-org/wizard-os#1743 grew the bundle to 20: after the curated ten, Guild Hall is pre-installed again, then
// Mission Control, Catppuccin, Nord, Islands, Code Editor, RPG Party, Terminal, Team Chat and Omarchy.
const BUILT_IN = ['simple', 'pasture', 'office', 'starship', 'board', 'glass', 'video-call', 'retro-98', 'paper', 'guild-hall',
  'mission-control', 'catppuccin', 'nord', 'islands', 'code-editor', 'rpg-party', 'terminal', 'team-chat', 'omarchy'];
const GALLERY = [];
const SHIPPED = [...BUILT_IN, ...GALLERY];

// One shell page: `on` = the switch, `stored` = this device's choice, `own` = the Agent Service's owner Looks.
function shellPage({ on = true, stored = null, search = '', own = [], consent = null, pathname = '/wizard-os-home/', shell = null, index = { looks: ['pasture', 'office'] }, skin = null, extra = {} } = {}) {
  const document = createDocument({ url: 'https://box.test/wizard-os-home/' });
  if (on) document.documentElement.setAttribute('data-tweaks', 'wizard/looks');
  const store = new Map();
  if (stored) store.set('wos.look.v1', JSON.stringify(stored));
  if (consent) store.set('wos.look.consent.v1', JSON.stringify(consent));
  const fetches = [], timers = [], intervals = [], listeners = {}, events = [], settings = [];
  const files = {
    'https://box.test/wizard-os-home/looks/index.json': index,
    'https://box.test/wizard-os-home/looks/pasture/look.json': JSON.parse(read('web/looks/pasture/look.json')),
    'https://box.test/wizard-os-home/looks/office/look.json': JSON.parse(read('web/looks/office/look.json')),
    ...extra,
  };
  const fetch = async url => {
    fetches.push(String(url));
    if (String(url) === '/wizard/v1/looks') return { ok: true, json: async () => ({ looks: own }) };
    const body = files[String(url)];
    return { ok: !!body, status: body ? 200 : 404, json: async () => { if (!body) throw new Error('404'); return body; } };
  };
  const ctx = {
    document, location: { search, pathname, origin: 'https://box.test', href: 'https://box.test/wizard-os-home/' + search },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    fetch, URL, URLSearchParams, console, JSON, Date, Math, Promise,
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null; },
    setInterval: (f, ms) => { intervals.push({ f, ms }); return intervals.length; }, clearInterval: id => { if (intervals[id - 1]) intervals[id - 1].f = null; },
    ...(shell ? { WosSkinHost: { looksShell: shell } } : {}),
    ...(skin ? { WosSkin: skin } : {}),
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    getComputedStyle: () => ({ getPropertyValue: n => ({ '--bg': '#101', '--ink': '#eee', '--violet': '#a7f', '--line': '#333' })[n] || '' }),
    addEventListener: (t, f) => (listeners[t] ||= []).push(f), dispatchEvent: e => { events.push(e); return true; },
    WosSettings: { register: f => { settings.push(f); return () => settings.splice(settings.indexOf(f), 1); }, refresh() {} },
    WizLive: { sessions: [
      { id: 's1', title: 'Drafting', status: 'running', preview: 'SECRET draft', updatedAt: '2026-12-16T10:00:00Z' },
      { id: 's2', title: 'Pick a date', status: 'completed', attention: { state: 'needs_you', ask: 'Which?' }, preview: 'SECRET ask', updatedAt: '2026-12-16T09:00:00Z' },
      { id: 's3', title: 'Old', status: 'completed', archived: true, preview: 'SECRET old', updatedAt: '2026-12-15T09:00:00Z' },
    ], isNew: s => s.id === 's2', dispositionOf: () => null, onChange: () => () => {} },
    WizChatsListModel: { isListWorking: s => s.status === 'running' },
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(LOOKS, ctx);
  const L = ctx.WosLooks;
  const settle = async () => { await L.settle(); for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
  const frame = () => document.querySelector('iframe.wos-look-frame');
  // The Look's window: what the shell posts to it, and a way to send the shell a message from it.
  const look = { got: [], postMessage(m) { look.got.push(json(m)); } };
  const attach = () => { frame().contentWindow = look; };
  const send = async (op, args, id = op) => { for (const f of listeners.message || []) await f({ source: look, data: { api: 'wizard.look/1', id, op, args } }); return look.got.find(m => m.id === id); };
  const runTimers = ms => { for (const t of timers.splice(0)) if (t.f && t.ms <= ms) t.f(); };
  // One beat of every running interval (the Look's watch on what is in front, the cog following the shell's).
  const beat = (n = 1) => { for (let i = 0; i < n; i++) for (const t of intervals) if (t.f) t.f(); };
  return { L, ctx, document, store, fetches, settle, frame, attach, send, runTimers, beat, events, settings, timers };
}

test('a chosen Look mounts one sandboxed frame, allow-scripts only, served with the Look CSP', async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await p.settle();
  const f = p.frame();
  assert.ok(f, 'the Look frame is mounted');
  assert.equal(f.getAttribute('sandbox'), 'allow-scripts');
  assert.ok(!/allow-same-origin/.test(f.getAttribute('sandbox')));
  assert.equal(f.getAttribute('src') || f.src, 'https://box.test/wizard-os-home/looks/pasture/index.html');
  assert.equal(p.document.querySelectorAll('iframe').length, 1);
  const cog = p.document.querySelector('.wos-look-cog');
  assert.ok(cog, 'the shell\'s Settings cog is over the Look');
  assert.equal(cog.getAttribute('aria-label'), 'Settings');
  assert.equal(p.document.querySelector('.wos-look-door'), null, 'no corner door');
  assert.equal(f.getAttribute('allow'), "geolocation 'none'; camera 'none'; microphone 'none'");
});

// static-rule: nginx serves web/looks/ (both shell paths) with the Look CSP, and each built-in page carries it too (serving config, not a feature)
test('the Look CSP is on every built-in Look file the shell serves', () => {
  const conf = read('packaging/look-static.conf');
  assert.ok(conf.includes(`Content-Security-Policy "${CSP}`), 'look-static.conf sends the Look CSP');
  assert.ok(/sandbox allow-scripts" always;/.test(conf), 'a Look page opened directly is still sandboxed');
  const tpl = read('packaging/nginx.conf.template');
  for (const at of ['/wizard-os-home/looks/', '/wizard-ux/looks/']) {
    const i = tpl.indexOf(`location ^~ ${at} {`);
    assert.ok(i > 0 && tpl.slice(i, i + 220).includes('include /etc/wizard-shell/look-static.conf;'), `${at} is served with look-static.conf`);
  }
  assert.ok(read('Dockerfile').includes('packaging/look-static.conf'));
  for (const id of SHIPPED) assert.ok(read(`web/looks/${id}/index.html`).includes(`content="${CSP}"`), `${id} carries the Look CSP`);
});

test('an op the Look did not ask for in look.json answers a permission error', async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await p.settle(); p.attach();
  const r = await p.send('apps.list');
  assert.deepEqual(json(r), { api: 'wizard.look/1', id: 'apps.list', ok: false, error: 'permission', permission: 'apps.list' });
  assert.equal((await p.send('nope.op')).error, 'unknown-op');
  assert.equal((await p.send('options.get')).ok, true, 'options.get needs no permission');
  assert.deepEqual(json((await p.send('options.get', null, 'o2')).result), { sky: 'day', names: true });
  assert.equal(p.L.state.active, 'pasture');
});

test('chats.list never carries message text without chats.read; with it, rows carry `last`', async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await p.settle(); p.attach();
  const rows = (await p.send('chats.list')).result;
  assert.deepEqual(json(rows), [
    { id: 's1', title: 'Drafting', status: 'working', place: 'inbox', unread: false, time: Date.parse('2026-12-16T10:00:00Z') },
    { id: 's2', title: 'Pick a date', status: 'needs-you', place: 'inbox', unread: true, time: Date.parse('2026-12-16T09:00:00Z') },
  ]);
  assert.ok(!JSON.stringify(rows).includes('SECRET'));
  // chats.open only for a chat chats.list could name (s3 is archived): refused before the shell is asked.
  const pp = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await pp.settle(); pp.attach();
  assert.equal((await pp.send('chats.open', { id: 's3' })).error, 'not-found');
  const withRead = p.L.chatRows(p.ctx.WizLive.sessions, p.ctx.WizLive, ['chats.list', 'chats.read']);
  assert.equal(withRead[0].last, 'SECRET draft');
});

test('a chat Auto-archive took (Smart inbox, wizard-ux#3395) is not on the Look\'s list, like an archived one', async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await p.settle(); p.attach();
  p.ctx.WizCore = { ...p.ctx.WizCore, autoArchived: s => s.id === 's2' };
  assert.deepEqual(json((await p.send('chats.list')).result).map(r => r.id), ['s1']);
});

test('no ready within 5 s drops to Classic with a notice naming the Look; the choice is kept', async () => {
  const p = shellPage({ stored: { id: 'office', at: 1, options: {} } });
  await p.settle(); p.attach();
  assert.ok(p.frame());
  p.runTimers(5000);
  assert.equal(p.frame(), null, 'Classic for this load');
  assert.match(p.document.querySelector('.wos-look-notice').textContent, /^Office did not start/);
  assert.equal(p.L.chosen.id, 'office', 'the choice stays');
  await p.settle();
  assert.equal(p.frame(), null, 'not remounted on this load');
});

test('a ready Look stays; three errors in a minute drop it to Classic', async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await p.settle(); p.attach();
  assert.equal((await p.send('ready')).ok, true);
  p.runTimers(5000);
  assert.ok(p.frame(), 'ready in time: it stays');
  await p.send('error', { message: 'a' }, 'e1'); await p.send('error', { message: 'b' }, 'e2');
  assert.ok(p.frame(), 'two errors: still on');
  await p.send('error', { message: 'c' }, 'e3');
  assert.equal(p.frame(), null);
  assert.match(p.document.querySelector('.wos-look-notice').textContent, /^Pasture kept failing/);
});

test('?look=classic always loads Classic', async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, search: '?look=classic' });
  await p.settle();
  assert.equal(p.frame(), null);
});

test('a pinned app session never wears a Look, even when another device picks one (look-sync adopt)', async () => {
  for (const o of [{ search: '?app-session=notes' }, { pathname: '/wizard-os-home/app-session.html' }]) {
    const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, ...o });
    await p.settle();
    assert.equal(p.frame(), null, 'no Look at load');
    p.L.adopt({ id: 'office', at: 2, options: {} });
    await p.settle();
    assert.equal(p.frame(), null, 'no Look after another device picked one');
    assert.equal(p.L.chosen.id, 'office', 'the choice is still kept for the full shell');
    p.L.choose('pasture');
    await p.settle();
    assert.equal(p.frame(), null, 'no Look after a choice either');
  }
});

test('with the switch off nothing mounts, registers in Settings or fetches, even with a stored choice', async () => {
  const p = shellPage({ on: false, stored: { id: 'pasture', at: 1, options: {} } });
  await p.settle();
  assert.equal(p.frame(), null);
  assert.deepEqual(p.fetches, []);
  assert.equal(p.settings.length, 0, 'no Settings section');
  assert.equal(p.document.documentElement.getAttribute('data-look'), null);
});

test('switch on: Settings › Look gets the Looks grid (Classic first); picking one is sent to the other devices', async () => {
  const p = shellPage();
  await p.settle();
  assert.equal(p.settings.length, 1);
  const f = p.settings[0];
  assert.equal(f.id, 'looks'); assert.equal(f.page, 'appearance'); assert.equal(f.available(), true);
  f.html(); await p.L.list();
  const html = f.html();
  assert.deepEqual([...html.matchAll(/data-look-pick="([^"]+)"/g)].map(m => m[1]), ['classic', 'pasture', 'office']);
  assert.match(html, /data-look-pick="classic" aria-pressed="true"/);
  p.L.choose('pasture');
  const ev = p.events.find(e => e.type === 'wos:look-choice');
  assert.deepEqual(json(ev.detail), { id: 'pasture', options: {} });
  assert.equal(JSON.parse(p.store.get('wos.look.v1')).id, 'pasture');
});

test("an owner's Look needs one Turn on per device for its exact folder hash, showing its permissions in plain words", async () => {
  const own = [{ look: 1, id: 'garden', name: 'Garden', author: 'Agent', api: 'wizard.look/1', entry: 'index.html', shells: ['desktop', 'phone'], permissions: ['chats.list', 'chats.read'], hash: 'h1' }];
  const p = shellPage({ stored: { id: 'garden', at: 1, options: {} }, own });
  await p.settle();
  assert.equal(p.frame(), null, 'not before Turn on');
  const html = p.settings[0].html();
  assert.match(html, /data-look-consent-go="garden"/);
  assert.match(html, /Can read your chats/);
  p.L.consent((await p.L.list()).find(l => l.id === 'garden'));
  await p.settle();
  assert.equal(p.frame().getAttribute('src') || p.frame().src, 'https://box.test/wizard/v1/looks/garden/index.html');
  // A changed folder (new hash) asks again.
  const q = shellPage({ stored: { id: 'garden', at: 1, options: {} }, own: [{ ...own[0], hash: 'h2' }], consent: { garden: 'h1' } });
  await q.settle();
  assert.equal(q.frame(), null);
});

test('look.json files of the built-in Looks are valid, listed, and ship a preview and a RECIPE.md', () => {
  const ctx = shellPage({ on: false }).L;
  const index = JSON.parse(read('web/looks/index.json')), idx = index.looks;
  for (const id of [...idx, ...index.gallery]) {
    const m = ctx.manifest(JSON.parse(read(`web/looks/${id}/look.json`)), { id, base: `looks/${id}/` });
    assert.ok(m, `${id}/look.json is a valid Look`);
    for (const f of ['index.html', 'preview.png', 'RECIPE.md']) assert.ok(fs.existsSync(new URL(`../web/looks/${id}/${f}`, import.meta.url)), `${id}/${f}`);
  }
  // Issue 3096: Guild Hall, Simple and Starship are built in, and ask only for what they use (tests/qa-looks.cjs runs each one).
  assert.deepEqual(idx, BUILT_IN);
  assert.deepEqual(index.gallery, GALLERY, 'every shipped Look is pre-installed (wizard-os#1743: Guild Hall too)');
  for (const id of SHIPPED.filter(x => !['pasture', 'office'].includes(x))) {
    const data = JSON.parse(read(`web/looks/${id}/look.json`));
    // Issue 3204: Terminal also reads Home's server and AI readings for its `$ status` line.
    const extra = id === 'terminal' ? ['system.read', 'ai.read'] : [];
    // Issue 3217: every built-in Look shows the alerts and drafts Classic's Inbox shows.
    assert.deepEqual([...ctx.manifest(data, { id, base: '' }).permissions], ['chats.list', 'chats.watch', 'chats.open', 'apps.list', 'apps.open', 'compose.open', ...extra, 'notifications.read', 'drafts.read'], `${id} permissions`);
  }
  assert.equal(ctx.manifest({ look: 1, id: 'x', api: 'wizard.look/1', entry: '../escape.html' }, { base: '' }), null, 'no path out of the folder');
  assert.equal(ctx.manifest({ look: 1, id: 'classic', api: 'wizard.look/1', shells: ['desktop', 'phone'] }, { base: '' }), null, 'Classic is not a Look');
});

test('a Look must run on the phone and the desktop: one shell only (or none named) is no Look', () => {
  const L = shellPage({ on: false }).L, base = { look: 1, id: 'x', api: 'wizard.look/1' };
  assert.ok(L.manifest({ ...base, shells: ['desktop', 'phone'] }, { base: '' }));
  for (const shells of [['phone'], ['desktop'], [], undefined, ['desktop', 'tv']]) assert.equal(L.manifest({ ...base, shells }, { base: '' }), null, JSON.stringify(shells));
  // Every built-in carries the rule and a theme.
  for (const id of SHIPPED) assert.ok(L.manifest(JSON.parse(read(`web/looks/${id}/look.json`)), { id, base: '' }).theme, `${id} has a theme`);
});

test("a Look's theme: three colours or none, and the shell wears them only while the Look is on", async () => {
  const L = shellPage({ on: false }).L, base = { look: 1, id: 'x', api: 'wizard.look/1', shells: ['desktop', 'phone'] };
  assert.deepEqual(json(L.manifest({ ...base, theme: { bg: '#102030', ink: '#fff', accent: 'rgb(1, 2, 3)' } }, { base: '' }).theme), { bg: '#102030', ink: '#fff', accent: 'rgb(1, 2, 3)' });
  for (const theme of [{ bg: '#102030', ink: '#fff' }, { bg: 'red;}html{x', ink: '#fff', accent: '#000' }, { bg: 'url(x)', ink: '#fff', accent: '#000' }, 'dark']) assert.equal(L.manifest({ ...base, theme }, { base: '' }).theme, null, JSON.stringify(theme));
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await p.settle();
  const css = p.document.getElementById('wos-look-theme')?.textContent || '';
  assert.match(css, /^html\[data-look="pasture"\]\{--bg:#13261a !important;--ink:#eef6e4 !important;/);
  assert.match(css, /--violet:#7cc35c !important/);
  p.L.choose('classic'); await p.settle();
  assert.equal(p.document.getElementById('wos-look-theme'), null, 'Classic wears the skin again');
});

// A fake shell adapter (WosSkinHost.looksShell): what is in front (route), whether Settings is open, what the Look
// asked it to open, and the shell's close report (onClosed; WosSkinHost.closed in the real shells).
function fakeShell() {
  const sh = { calls: [], front: { view: 'desk', thread: null, app: null }, open: false, closers: new Set(),
    route: () => ({ ...sh.front }), settingsOpen: () => sh.open, closeSettings() { sh.calls.push('closeSettings'); sh.open = false; },
    settings(page) { sh.calls.push('settings:' + page); sh.open = true; }, apps: () => [{ id: 'notes', name: 'Notes' }], voice: () => 'idle',
    openThread(id) { sh.calls.push('thread:' + id); sh.front = { view: 'thread', thread: id, app: null }; },
    openApp(id) { sh.calls.push('app:' + id); sh.front = { view: 'desk', thread: null, app: id }; return true; },
    newChat() { sh.front = { view: 'thread', thread: '__new__', app: null }; return true; }, draft: () => true, talk() {}, armBack() { sh.calls.push('armBack'); },
    onClosed: fn => { sh.closers.add(fn); return () => sh.closers.delete(fn); } };
  return sh;
}
// The shell reports a close (Back, Esc, ×, Settings closed), then the Look's check after the repaint runs.
const closed = (p, sh, how = 'back') => { for (const fn of [...sh.closers]) fn(how); p.runTimers(1000); };

test('a sheep tap opens exactly that thread with the Look aside; closing the thread brings the Look back', async () => {
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, shell: sh });
  await p.settle(); p.attach();
  assert.equal((await p.send('chats.open', { id: 's1' })).ok, true);
  assert.deepEqual(sh.calls, ['armBack', 'thread:s1']);
  const root = p.document.querySelector('.wos-look');
  assert.equal(root.dataset.away, 'true', 'the Look steps aside for the thread');
  assert.equal(p.document.querySelector('.wos-look-cog').hidden, true, 'the shell\'s own screen is in front');
  p.beat(4);
  closed(p, sh, 'window'); // a close that left the thread in front (an overlay over it)
  assert.equal(root.dataset.away, 'true', 'it stays aside while the thread is open');
  sh.front = { view: 'list', thread: null, app: null }; // Back / Esc / ×
  p.beat(10);
  assert.equal(root.dataset.away, 'true', 'nothing polls: only a close report brings it back');
  closed(p, sh);
  assert.equal(root.dataset.away, undefined, 'the Look is back');
  assert.equal(p.document.querySelector('.wos-look-cog').hidden, false);
  assert.ok(p.frame(), 'still the same Look');
});

// try-wizard issue 450: a Look that draws the chats and the apps itself brings its own chat list and app switcher, so
// what it opens is only that chat or app (the layouts leave theirs out while html[data-look-own] and the Look is aside).
test('a Look that lists and opens chats or apps brings its own: html[data-look-own] names them while it is worn', async () => {
  const L = shellPage({ on: false }).L;
  assert.deepEqual([...L.ownOf({ permissions: ['chats.list', 'chats.watch', 'chats.open', 'apps.list', 'apps.open'] })], ['chats', 'apps']);
  assert.deepEqual([...L.ownOf({ permissions: ['chats.list', 'chats.open', 'compose.open'] })], ['chats']);
  assert.deepEqual([...L.ownOf({ permissions: ['chats.list', 'apps.list'] })], [], 'a list it cannot open from is not a switcher');
  assert.deepEqual([...L.ownOf({ permissions: [] })], []);
  assert.deepEqual([...L.ownOf(null)], []);
  const sh = fakeShell();
  const office = shellPage({ stored: { id: 'office', at: 1, options: {} }, shell: sh });
  await office.settle(); office.attach();
  const html = office.document.documentElement;
  assert.equal(html.dataset.lookOwn, 'chats apps', 'Office draws the chats (workers) and the apps (doors)');
  assert.equal((await office.send('chats.open', { id: 's1' })).ok, true);
  assert.equal(html.dataset.lookAway, 'true', 'aside for the chat: the layouts leave their list and switcher out');
  office.L.choose('classic');
  assert.equal(html.dataset.lookOwn, undefined, "Classic: the shell's own list and switcher again");
  assert.equal(html.dataset.lookAway, undefined);
  const pasture = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await pasture.settle();
  assert.equal(pasture.document.documentElement.dataset.lookOwn, 'chats', "Pasture has no app switcher: Classic's stays");
  const off = shellPage({ on: false, stored: { id: 'office', at: 1, options: {} } });
  await off.settle();
  assert.equal(off.document.documentElement.dataset.lookOwn, undefined, 'switch off: nothing changes');
});

test('the AI apps desktop leaves its chats sidebar or Apps column out only while a Look that brings its own is aside', async () => {
  const { lookOwns } = await import('../web/layouts/ai-apps/desktop-panes.js');
  const root = dataset => ({ dataset });
  assert.equal(lookOwns(root({ lookAway: 'true', lookOwn: 'chats apps' }), 'chats'), true);
  assert.equal(lookOwns(root({ lookAway: 'true', lookOwn: 'chats apps' }), 'apps'), true);
  assert.equal(lookOwns(root({ lookAway: 'true', lookOwn: 'chats' }), 'apps'), false, 'Pasture: the Apps column stays');
  assert.equal(lookOwns(root({ lookOwn: 'chats apps' }), 'chats'), false, 'the Look in front (nothing opened): nothing to leave out');
  assert.equal(lookOwns(root({ lookAway: 'true' }), 'chats'), false, "a Look without its own list: Classic's");
  assert.equal(lookOwns(root({}), 'apps'), false);
});

test('the AI apps desktop: Esc from a tapped chat rests on an empty new chat, and the Look is back', async () => {
  const sh = fakeShell(); sh.front = { view: 'thread', thread: '__new__', app: null }; // its resting view
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, shell: sh });
  await p.settle(); p.attach();
  const root = p.document.querySelector('.wos-look');
  const composer = p.document.createElement('textarea'); p.document.body.append(composer);
  Object.defineProperty(p.document, 'activeElement', { value: composer, configurable: true }); // the empty composer has the keyboard
  await p.send('chats.open', { id: 's2' });
  assert.equal(root.dataset.away, 'true');
  sh.front = { view: 'thread', thread: '__new__', app: null }; // Esc / browser Back / the chat's ×
  closed(p, sh);
  assert.equal(root.dataset.away, undefined, 'never bare Classic: the Look is back');
});

test('a new chat someone is writing in keeps the Look aside: from a thread (Alt+N) and from Settings (Ask my Wizard)', async () => {
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, shell: sh });
  await p.settle(); p.attach();
  const root = p.document.querySelector('.wos-look');
  const composer = p.document.createElement('textarea'); p.document.body.append(composer);
  const focus = el => Object.defineProperty(p.document, 'activeElement', { value: el, configurable: true });
  await p.send('chats.open', { id: 's1' });
  sh.front = { view: 'thread', thread: '__new__', app: null }; composer.value = 'Hello'; focus(composer); // New chat, typing
  closed(p, sh, 'window');
  assert.equal(root.dataset.away, 'true', 'the composer he writes in stays in front');
  composer.value = ''; closed(p, sh);
  assert.equal(root.dataset.away, undefined, 'an empty composer is the resting view: the Look is back');
  // The cog's Settings, then an action in it that closes Settings and opens a draft.
  focus(null);
  p.document.querySelector('.wos-look-cog').dispatchEvent({ type: 'click' });
  sh.open = false; sh.front = { view: 'thread', thread: '__new__', app: null }; composer.value = 'Is my data private?'; focus(composer);
  closed(p, sh, 'settings');
  assert.equal(root.dataset.away, 'true', 'the draft Settings opened stays in front');
  focus(null); sh.front = { view: 'list', thread: null, app: null }; closed(p, sh, 'thread');
  assert.equal(root.dataset.away, undefined);
});

test('an app opened from a Look stays in front until it is closed, then the Look is back', async () => {
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'office', at: 1, options: {} }, shell: sh });
  await p.settle(); p.attach();
  assert.equal((await p.send('apps.open', { id: 'notes' })).ok, true);
  const root = p.document.querySelector('.wos-look');
  closed(p, sh, 'back'); // a step inside the app
  assert.equal(root.dataset.away, 'true');
  sh.front = { view: 'desk', thread: null, app: null }; // the app's window closed
  closed(p, sh, 'window');
  assert.equal(root.dataset.away, undefined);
});

test('Back or Esc with nothing left to step back, or his own × on a window, brings the Look back (the app keeps running)', async () => {
  for (const step of ['back:', 'back:root', 'back:mono', 'window:x', 'window:x+window']) {
    const sh = fakeShell();
    const p = shellPage({ stored: { id: 'office', at: 1, options: {} }, shell: sh });
    await p.settle(); p.attach();
    assert.equal((await p.send('apps.open', { id: 'app-store' })).ok, true);
    const root = p.document.querySelector('.wos-look');
    sh.front = { view: 'desk', thread: null, app: 'app-store', home: false };
    closed(p, sh, 'back:hosted'); // a step inside the store
    assert.equal(root.dataset.away, 'true', 'a step inside the app keeps it in front');
    // Esc / Back at the app's root, or his own × on any window (closeWin's report follows it): Classic leaves the app on its desk
    if (step === 'window:x+window') { for (const fn of [...sh.closers]) { fn('window:x'); fn('window'); } p.runTimers(1000); } else closed(p, sh, step);
    assert.equal(root.dataset.away, undefined, `${step}: the Look is back, never the bare Classic window`);
  }
  // Settings is closed by its own step: a Back the shell had nothing for while Settings is still open changes nothing.
  {
    // The AI apps view's own Back ('back:surface'): nothing changed in front and no step inside the app = its root.
    const sh = fakeShell();
    sh.front = { view: 'desk', thread: null, app: 'app-store', desk: 2, home: false };
    const p = shellPage({ stored: { id: 'office', at: 1, options: {} }, shell: sh });
    await p.settle(); p.attach();
    assert.equal((await p.send('apps.open', { id: 'app-store' })).ok, true);
    const root = p.document.querySelector('.wos-look');
    for (const fn of [...sh.closers]) { fn('back:handled'); fn('back:surface'); } p.runTimers(1000);
    assert.equal(root.dataset.away, 'true', 'a step inside the app keeps it in front');
    closed(p, sh, 'back:surface');
    assert.equal(root.dataset.away, undefined, 'Back with nothing left in the app: the Look is back');
  }
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'office', at: 1, options: {} }, shell: sh });
  await p.settle(); p.attach();
  p.document.querySelector('.wos-look-cog').dispatchEvent({ type: 'click' });
  closed(p, sh, 'back:');
  assert.equal(p.document.querySelector('.wos-look').dataset.away, 'true', 'Settings stays until it closes');
});

test('the phone: Home (the Home tab, or Back to Home) after an app the Look opened brings the Look back', async () => {
  const sh = fakeShell();
  sh.openApp = id => { sh.calls.push('app:' + id); return true; }; // the app's window comes up after the open returns
  const p = shellPage({ stored: { id: 'office', at: 1, options: {} }, shell: sh });
  await p.settle(); p.attach();
  assert.equal((await p.send('apps.open', { id: 'app-store' })).ok, true);
  const root = p.document.querySelector('.wos-look');
  sh.front = { view: 'list', thread: null, app: 'app-store', home: false };
  closed(p, sh, 'back'); // a step inside the store
  assert.equal(root.dataset.away, 'true', 'the store is still in front');
  sh.front = { view: 'list', thread: null, app: null, home: true }; // Android Back / the Home tab
  closed(p, sh, 'home');
  assert.equal(root.dataset.away, undefined, 'never bare Classic Home: the Look is back');
});

test('the cog opens Settings with the Look aside; closing Settings brings it back; picking a Look closes Settings', async () => {
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, shell: sh });
  await p.settle();
  const root = p.document.querySelector('.wos-look'), cog = p.document.querySelector('.wos-look-cog');
  cog.dispatchEvent({ type: 'click' });
  assert.deepEqual(sh.calls, ['armBack', 'settings:appearance']);
  assert.equal(root.dataset.away, 'true');
  closed(p, sh, 'back'); // Back from a Settings page to its list
  assert.equal(root.dataset.away, 'true', 'aside while Settings is open');
  sh.open = false; closed(p, sh, 'settings');
  assert.equal(root.dataset.away, undefined, 'back once Settings is closed');
  // Settings › Look: picking Office closes Settings once it is on screen.
  sh.open = true;
  const f = p.settings[0];
  assert.equal(f.act({}, { closest: sel => sel === '[data-look-pick]' ? { dataset: { lookPick: 'office' } } : null }), true);
  await p.settle(); p.beat(1);
  assert.equal(p.L.state.active, 'office');
  assert.ok(sh.calls.includes('closeSettings'), 'Settings closed after the pick');
  assert.equal(sh.open, false);
});

// On a phone Home sits bottom left over every Look (looks.css .wos-look-dock, wizard-messenger issue 905) and the cog
// stays where Classic keeps its gear, top right of Home (wizard-ux issue 3174: never bottom right); Home asks the Look
// for its main view. A desktop keeps the cog where Classic has it with Home beside it.
test('the phone: Home bottom left, the cog top right where Classic has its gear; Home sends the Look home', async () => {
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, shell: sh });
  await p.settle(); p.attach();
  const home = p.document.querySelector('.wos-look-home'), cog = p.document.querySelector('.wos-look-cog');
  assert.ok(home && !home.hidden, 'the shell draws Home over the Look');
  assert.equal(home.getAttribute('aria-label'), 'Home');
  assert.ok(home.classList.contains('wos-look-dock'), 'Home sits in the bottom menu');
  assert.equal(cog.classList.contains('wos-look-dock'), false, 'the cog is never in the bottom menu on a phone');
  assert.ok(cog.style.top && parseFloat(cog.style.top) <= 24, `the cog is placed at the top ${cog.style.top}`);
  assert.ok(cog.classList.contains('wos-look-cog-plain'), 'drawn in the Look\'s own ink, like Home');
  home.dispatchEvent({ type: 'click' });
  assert.deepEqual(p.L.state.active, 'pasture');
  assert.ok(sh.calls.every(c => !c.startsWith('settings')), 'Home opens nothing of the shell');
  // Aside (Settings open), Home and the cog give way to the shell's own screen.
  cog.dispatchEvent({ type: 'click' });
  assert.equal(home.hidden, true); assert.equal(cog.hidden, true);
  const look = p.frame().contentWindow;
  assert.ok(look.got.some(m => m.event === 'home'), 'the Look got { event: home }');
});

test('a desktop keeps the cog where Classic has it and puts Home right beside it', async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, pathname: '/wizard-os-home/desktop.html' });
  await p.settle();
  const home = p.document.querySelector('.wos-look-home'), cog = p.document.querySelector('.wos-look-cog');
  assert.equal(home.hidden, false, 'Home is over the Look on a desktop too');
  assert.equal(cog.classList.contains('wos-look-dock') || home.classList.contains('wos-look-dock'), false);
  assert.ok(cog.style.top, 'the cog is placed where the desktop keeps it');
  assert.equal(home.style.top, cog.style.top, 'Home is on the cog\'s row');
  assert.equal(Math.abs(parseFloat(home.style.left) - parseFloat(cog.style.left)), parseFloat(cog.style.width) + 8, 'right beside the cog');
});

test("the shell's close report (WosSkinHost.closed) reaches looksShell.onClosed after the repaint, until released", () => {
  const timers = [];
  // The real host part, run in node:vm; every name the test does not hand over is a recorder.
  const ctx = { setTimeout: f => timers.push(f), window: { WizCore: {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} } };
  runRecording(read('web/core/skin-host-host.js'), ctx);
  const given = { skinHostVars: { shell: { route: () => ({}) } }, isDoc: false, layers: () => [] };
  ctx.window.WizCore.skinHostParts.host(new Proxy(given, { get: (t, k) => (k in t ? t[k] : recorder(String(k), ctx.calls)), has: () => true }));
  const host = ctx.window.WosSkinHost, heard = [];
  timers.length = 0; // the host's own boot timers
  host.closed('back');
  assert.equal(timers.length, 0, 'nobody listening: nothing scheduled');
  const off = host.looksShell.onClosed(how => heard.push(how));
  host.closed('window'); host.voice('idle');
  assert.deepEqual(heard, [], 'listeners run after the shell has repainted, not inside its close');
  for (const f of timers.splice(0)) f();
  assert.deepEqual(heard, ['window', 'voice']);
  off(); host.closed('settings'); for (const f of timers.splice(0)) f();
  assert.deepEqual(heard, ['window', 'voice'], 'released');
});

test('docs/LOOKS.md (and the served copy) are generated from the op table', () => {
  const text = render();
  for (const f of OUT) assert.equal(read(f), text, `${f}: run node tools/build-looks-doc.mjs`);
});

test('look-sync keeps the Look choice: parsed, newest wins, and a file without one is unchanged', () => {
  const ctx = { console, JSON, Date, Math, setTimeout, clearTimeout };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('web/core/look-sync.js'), ctx);
  const S = ctx.WosLookSync;
  const doc = json(S.parse({ version: 1, skin: { id: 'nebula', at: 2 }, tweaks: {}, look: { id: 'office', at: 3, options: { lights: 'night', bad: { x: 1 } } } }));
  assert.deepEqual(doc.look, { id: 'office', at: 3, options: { lights: 'night' } });
  assert.equal(json(S.merge(doc, { tweaks: {}, look: { id: 'pasture', at: 5, options: {} } })).look.id, 'pasture');
  assert.equal(json(S.merge(doc, { tweaks: {}, look: { id: 'pasture', at: 1, options: {} } })).look.id, 'office');
  const old = json(S.parse({ version: 1, skin: { id: 'nebula', at: 2 }, tweaks: {} }));
  assert.equal('look' in old, false);
  assert.equal('look' in json(S.merge(old, { tweaks: {} })), false);
});

// Issue 3127: look.json `windows`: the shell's own windows wear the Look's style and sit where it says.
test("a Look's windows block: only the listed keys and values are kept, never CSS or selectors", () => {
  const L = shellPage({ on: false }).L, base = { look: 1, id: 'x', api: 'wizard.look/1', shells: ['desktop', 'phone'] };
  const m = w => json(L.manifest({ ...base, windows: w }, { base: 'https://box.test/looks/x/' }).windows);
  assert.deepEqual(m({ font: 'fonts/a.woff2', fontFallback: 'serif', radius: 99, border: { width: 3, color: '#abc', style: 'double' }, shadow: 'pixel', titlebar: 'tab',
    bubbles: { shape: 'pill', owner: { bg: '#111', ink: '#fff' }, agent: { bg: '#222' } }, background: 'bg.png', place: { desktop: 'side-left', phone: 'center-card' } }),
  { font: 'https://box.test/looks/x/fonts/a.woff2', fontFallback: 'serif', radius: 40, border: { width: 3, color: '#abc', style: 'double' }, shadow: 'pixel', titlebar: 'tab',
    bubbles: { shape: 'pill', owner: { bg: '#111', ink: '#fff' }, agent: null }, background: 'https://box.test/looks/x/bg.png', place: { desktop: 'side-left', phone: 'full' } });
  // Anything else is dropped: raw CSS, other files, paths out of the folder, unknown values.
  assert.equal(m({ font: '../x.woff2', background: 'https://evil.test/a.png', radius: '8px', border: { width: 'x' }, shadow: '0 0 1px red', titlebar: 'neon', bubbles: { shape: 'blob', owner: { bg: 'red;}', ink: '#fff' } }, place: 'everywhere', css: 'body{}' }), null);
  assert.equal(m({ font: 'a.js', background: 'a.html' }), null);
  assert.deepEqual(m({ place: 'sheet' }), { place: { desktop: 'sheet', phone: 'sheet' } });
  assert.equal(L.manifest(base, { base: '' }).windows, null, 'no windows block: colour-only, as before');
  assert.deepEqual(json(L.WINDOWS.map(w => w.key)), ['font', 'fontFallback', 'radius', 'border', 'shadow', 'titlebar', 'bubbles', 'background', 'place']);
  for (const id of SHIPPED) assert.ok(L.manifest(JSON.parse(read(`web/looks/${id}/look.json`)), { id, base: '' }).windows, `${id} has a windows block`);
});

test("the windows style is written into the Look's one theme sheet, scoped to the Look while it is aside", async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await p.settle();
  const css = p.document.getElementById('wos-look-theme')?.textContent || '';
  assert.match(css, /^html\[data-look="pasture"\]\{--bg:#13261a !important;/, 'the colours stay first, one sheet');
  const S = 'html[data-look="pasture"][data-look-away]';
  assert.ok(css.includes(`${S} :is(.ch-head,.wbar,.st-page-head,.aad-ctop){background:var(--violet) !important`), 'banner title bars');
  assert.ok(css.includes(`${S} .msg.u .bub{background:#7cc35c !important;color:#13261a !important`), "the owner's bubbles");
  assert.ok(css.includes(`${S} .msg.a .bub{background:#1f3a28 !important`), "the agent's bubbles");
  assert.ok(css.includes('html[data-look="pasture"][data-look-place] body,' + S + ' .win{border-radius:22px !important;border:2px solid #7cc35c !important;box-shadow:'), 'the window chrome');
  assert.ok(css.includes('background-image:url("https://box.test/wizard-os-home/looks/pasture/window-bg.svg")'), 'the picture from its own folder');
  assert.ok(!/@import|expression|javascript:/.test(css));
  p.L.choose('classic'); await p.settle();
  assert.equal(p.document.getElementById('wos-look-theme'), null, 'Classic: stock windows');
});

// wizard-ux issue 3389: a Look paints the owner's bubble in its own colours, and the voice note's button follows them.
test("the voice note's button and progress line read on the owner's bubble of every shipped Look", async () => {
  const note = '<div class="ch-msgs"><div class="msg u"><div class="bub"><button class="vnote"><span class="vp"><svg></svg><i></i></span><span class="vbar"><b></b></span></button></div></div></div>';
  for (const id of SHIPPED) {
    const p = shellPage({ stored: { id, at: 1, options: {} }, index: { looks: SHIPPED }, extra: { [`https://box.test/wizard-os-home/looks/${id}/look.json`]: JSON.parse(read(`web/looks/${id}/look.json`)) } });
    await p.settle();
    const look = p.document.getElementById('wos-look-theme')?.textContent || '', owner = JSON.parse(read(`web/looks/${id}/look.json`)).windows.bubbles.owner;
    const page = skinPage('nebula', 'desktop', note, { extra: [look], attrs: { 'data-look': id, 'data-look-away': '' } });
    const paint = (sel, prop) => colour(page.value(page.doc.querySelector(sel), prop).replace(/ !important$/, '')), bubble = paint('.msg.u .bub', 'background'), circle = paint('.vnote .vp', 'background');
    assert.deepEqual(bubble, colour(owner.bg), `${id}: the Look's own bubble`);
    assert.ok(contrast(circle, bubble) >= 4.5, `${id}: the circle on the bubble`); assert.ok(contrast(paint('.vnote .vp svg', 'fill'), circle) >= 4.5, `${id}: the triangle on its circle`);
    assert.ok(contrast(paint('.vnote .vbar b', 'background'), bubble) >= 4.5, `${id}: the progress line`);
  }
});

// A phone's status bar (wizard-ux issue 3174): the Look's frame starts below it (looks.css --lk-top), so a window opened
// from a tap grows from the tapped spot in the page's pixels: the Look's anchor plus the frame's top, read as a style
// because the frame's box is 0 x 0 while the Look is aside.
test('a window opened from a tap grows from the tapped spot below the status bar', async () => {
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, shell: sh });
  p.ctx.innerWidth = 390; p.ctx.innerHeight = 844;
  await p.settle(); p.attach();
  const base = p.ctx.getComputedStyle, frame = p.frame();
  p.ctx.getComputedStyle = el => el === frame ? { top: '32px', getPropertyValue: () => '' } : base(el);
  p.document.body.getBoundingClientRect = () => ({ left: 0, top: 0, width: 390, height: 844 });
  assert.equal((await p.send('chats.open', { id: 's1', anchor: { x: 120, y: 300 } })).ok, true);
  assert.equal(p.document.documentElement.style.getPropertyValue('--look-from'), '120px 332px');
});

test('a placed window: the Look stays on screen around it while aside, and closing gives the whole window back', async () => {
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, shell: sh });
  p.ctx.innerWidth = 390; p.ctx.innerHeight = 844; // a phone: Pasture asks for a sheet
  await p.settle(); p.attach();
  const html = p.document.documentElement, root = p.document.querySelector('.wos-look');
  assert.equal(root.parentNode, html, 'the Look sits beside the page, so the page can be drawn as a window over it');
  assert.equal((await p.send('chats.open', { id: 's1', anchor: { x: 120, y: 300 } })).ok, true);
  assert.equal(html.dataset.lookPlace, 'sheet');
  assert.equal(root.dataset.place, 'sheet');
  closed(p, sh, 'back:');
  assert.equal(root.dataset.away, undefined, 'the Look is back');
  assert.equal(html.dataset.lookPlace, undefined, 'and the page is the whole window again');
  // A window too small for a sheet: full, the style still applies.
  p.ctx.innerHeight = 500;
  await p.send('chats.open', { id: 's1' }, 'again');
  assert.equal(html.dataset.lookPlace, undefined);
  assert.equal(root.dataset.away, 'true');
  closed(p, sh, 'back:');
  // While placed the shell lays out for the placed window; the Look ending then (Classic picked from Settings opened
  // out of it) gives the shell the real window back.
  p.ctx.innerHeight = 844;
  await p.send('chats.open', { id: 's1' }, 'third');
  assert.equal(html.dataset.lookPlace, 'sheet');
  assert.notEqual(p.ctx.innerWidth, 390, 'the placed window\'s size, not the screen\'s');
  p.L.choose('classic'); await p.settle();
  assert.equal(html.dataset.lookPlace, undefined);
  assert.equal(p.ctx.innerWidth, 390, 'the real window again');
  assert.equal(p.ctx.innerHeight, 844);
});

test("the Android app's document-scrolling chats keep the window full (a sheet cannot hold there)", async () => {
  const sh = fakeShell();
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, shell: sh });
  p.ctx.innerWidth = 412; p.ctx.innerHeight = 915; p.ctx.navigator = { userAgent: 'Mozilla/5.0 (Linux; Android 15; wv) WizardOS-DocScroll' };
  await p.settle(); p.attach();
  assert.equal((await p.send('chats.open', { id: 's1' })).ok, true);
  assert.equal(p.document.querySelector('.wos-look').dataset.away, 'true');
  assert.equal(p.document.documentElement.dataset.lookPlace, undefined, 'full, not a sheet');
  assert.equal(p.ctx.innerHeight, 915, 'the shell keeps the real window');
});

// humanitylabs-org/morning-report#48: index.json `looks` are pre-installed; a `gallery` Look waits under More Looks until
// the owner wears it, and an owner already wearing one keeps it.
test('a gallery Look is not pre-installed: it waits under More Looks, and wearing it puts it in the grid', async () => {
  const index = { looks: ['pasture'], gallery: ['office'] };
  const p = shellPage({ index });
  await p.L.list();
  const cards = html => [...html.matchAll(/data-look-pick="([^"]+)"/g)].map(m => m[1]);
  let html = p.settings[0].html();
  const [grid, more] = html.split('class="lk-more"');
  assert.deepEqual(cards(grid), ['classic', 'pasture'], 'pre-installed: Classic, then index.json looks');
  assert.match(more, /More Looks/);
  assert.deepEqual(cards(more), ['office'], 'the gallery Look is one tap away');
  p.L.choose('office'); await p.settle();
  assert.ok(p.frame(), 'tapping it wears it');
  html = p.settings[0].html();
  assert.deepEqual(cards(html), ['classic', 'pasture', 'office']);
  assert.ok(!/lk-more/.test(html), 'nothing left under More Looks');
  // An owner who already wore it keeps it after the update.
  const q = shellPage({ index, stored: { id: 'office', at: 1, options: {} } });
  await q.settle();
  assert.equal(q.frame().getAttribute('src') || q.frame().src, 'https://box.test/wizard-os-home/looks/office/index.html');
});

test("theme.get gives a Look the owner's wallpaper and Wizard's scenes as image URLs on this Wizard", async () => {
  const p = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, skin: { current: 'wizard', wallpaper: 'lake' } });
  await p.settle(); p.attach();
  const t = (await p.send('theme.get')).result;
  assert.equal(t.wallpaper, 'https://box.test/wizard-os-home/core/skins/wizard/lake-tall.webp', 'a phone gets the tall picture');
  assert.deepEqual(t.wallpapers.map(u => u.split('/').pop()), ['lake-tall.webp', 'valley-tall.webp', 'moonrise-tall.webp', 'sea-tall.webp', 'clouds-tall.webp', 'glass-tall.webp']);
  for (const w of t.wallpapers) assert.ok(fs.existsSync(new URL(`../web/core/skins/wizard/${w.split('/').pop()}`, import.meta.url)), w);
  const q = shellPage({ stored: { id: 'pasture', at: 1, options: {} }, skin: { current: 'nebula', wallpaper: 'living' } });
  await q.settle(); q.attach();
  assert.equal((await q.send('theme.get')).result.wallpaper, '', 'no picture: no wallpaper URL');
});

/* wizard-ux issue 3206: apps.list says which apps are open, apps.watch pushes only changes, and Wizard's ⌥ keys pressed
 * in a Look reach the shell's own key handling (the frame is an opaque origin, so they never did). */
function keyShell() {
  const sh = fakeShell(), changed = new Set();
  sh.openNow = [];
  sh.apps = () => [{ id: 'notes', name: 'Notes', fullName: 'Notes app', url: '/notes/', system: false, icon: '<span>' }, { id: 'mail', name: 'Mail', secret: 'x' }];
  sh.openApps = () => [...sh.openNow];
  sh.onChanged = fn => { changed.add(fn); return () => changed.delete(fn); };
  sh.change = () => { for (const fn of [...changed]) fn(); };
  sh.changed = changed;
  return sh;
}
function keyPage(sh, { active = true, layout = '' } = {}) {
  // Terminal: the built-in Look this was asked for (chats, apps and compose.open; no voice.start).
  const p = shellPage({ stored: { id: 'terminal', at: 1, options: {} }, shell: sh, pathname: '/wizard-os-home/desktop.html', index: { looks: ['pasture', 'office', 'terminal'] },
    extra: { 'https://box.test/wizard-os-home/looks/terminal/look.json': JSON.parse(read('web/looks/terminal/look.json')) } });
  const played = [];
  p.ctx.KeyboardEvent = class { constructor(type, o) { Object.assign(this, o, { type }); } };
  p.ctx.navigator = { userActivation: { isActive: active } };
  p.ctx.WosSkinHost.layout = layout;
  p.document.body.addEventListener('keydown', e => { played.push('down:' + (e.altKey ? '⌥' : '') + e.code); if (e.code === 'KeyN' && e.altKey) sh.newChat(); });
  p.document.body.addEventListener('keyup', e => played.push('up:' + e.code));
  const key = (code, o = {}) => p.send('key', { type: 'keydown', key: o.key || code.replace(/^Key/, '').toLowerCase(), code, alt: true, ...o }, 'k' + Math.random());
  return { p, played, key };
}

test('apps.list rows carry open (the shell\'s own open windows) and only the listed fields', async () => {
  const sh = keyShell(); sh.openNow = ['mail'];
  const { p } = keyPage(sh);
  await p.settle(); p.attach();
  const rows = json((await p.send('apps.list')).result);
  assert.deepEqual(rows.map(r => Object.keys(r).sort()), [['badge', 'icon', 'id', 'name', 'open'], ['badge', 'icon', 'id', 'name', 'open']], 'nothing beyond id, name, icon, badge, open');
  assert.deepEqual(rows.map(r => [r.id, r.open]), [['notes', false], ['mail', true]]);
  assert.match(p.L.OPS.find(o => o.op === 'apps.watch').perm, /^apps\.list$/, 'apps.watch needs apps.list, no new permission');
});

test('apps.watch pushes the rows only when they change, at most every half second', async () => {
  const sh = keyShell();
  const { p } = keyPage(sh);
  await p.settle(); p.attach();
  assert.equal((await p.send('apps.watch')).ok, true);
  const pushed = () => p.frame().contentWindow.got.filter(m => m.event === 'apps');
  sh.change(); p.runTimers(1000);
  assert.equal(pushed().length, 0, 'a shell change that changed no app row is not sent');
  sh.openNow = ['notes']; sh.change(); sh.change(); sh.change();
  assert.equal(p.timers.filter(t => t.f).length >= 1, true);
  p.runTimers(1000);
  assert.equal(pushed().length, 1, 'three changes in a row: one push');
  assert.deepEqual(pushed()[0].data.map(r => [r.id, r.open]), [['notes', true], ['mail', false]]);
  sh.openNow = []; sh.change(); p.runTimers(1000);
  assert.deepEqual(pushed().at(-1).data.map(r => r.open), [false, false], 'closing it is pushed too');
  p.L.choose('classic');
  assert.equal(sh.changed.size, 0, 'the watch is released with the Look');
});

test('a ⌥ key pressed in a Look reaches the shell; a plain key, no activation or no focus never does', async () => {
  const sh = keyShell();
  const { p, played, key } = keyPage(sh);
  await p.settle(); p.attach();
  const root = p.document.querySelector('.wos-look');
  await key('KeyN');
  assert.deepEqual(played, [], 'the frame does not have the keyboard: nothing');
  p.frame().focus();
  await key('KeyN', { alt: false, key: 'n' });
  assert.deepEqual(played, [], 'a plain letter stays the Look\'s');
  p.ctx.navigator.userActivation.isActive = false;
  await key('KeyN');
  assert.deepEqual(played, [], 'no user activation (a page that only posts): nothing');
  p.ctx.navigator.userActivation.isActive = true;
  await key('KeyN');
  assert.deepEqual(played, ['down:⌥KeyN'], 'played into the shell as pressed in Classic');
  p.runTimers(1000);
  assert.equal(root.dataset.away, 'true', 'the Look steps aside for the composer the key opened');
  sh.front = { view: 'desk', thread: null, app: null };
  closed(p, sh, 'window');
  assert.equal(root.dataset.away, undefined, 'closing it brings the Look back');
  p.frame().focus();
  await p.send('key', { type: 'keyup', key: 'Alt', code: 'AltLeft', alt: false }, 'up1');
  assert.deepEqual(played.at(-1), 'up:AltLeft', '⌥ let go reaches the shell too');
});

test('⌥ held shows the keys of the Look\'s Home and Settings; those keys do what the buttons do', async () => {
  for (const [layout, settings, home] of [['', ['Comma', ','], ['Backquote', '`']], ['ai-apps', ['KeyS', 'S'], ['KeyH', 'H']]]) {
    const sh = keyShell();
    const { p, played, key } = keyPage(sh, { layout });
    await p.settle(); p.attach(); p.frame().focus();
    const root = p.document.querySelector('.wos-look');
    await p.send('key', { type: 'keydown', key: 'Alt', code: 'AltLeft', alt: true }, 'a1');
    p.runTimers(300);
    assert.equal(root.dataset.keys, 'true', `${layout || 'classic'}: keycaps while ⌥ is held`);
    assert.equal(p.document.querySelector('.wos-look-cog').dataset.key, settings[1]);
    assert.equal(p.document.querySelector('.wos-look-home').dataset.key, home[1]);
    await p.send('key', { type: 'keyup', key: 'Alt', code: 'AltLeft', alt: false }, 'a2');
    assert.equal(root.dataset.keys, undefined, 'gone when ⌥ is let go');
    await key(home[0]);
    assert.ok(p.frame().contentWindow.got.some(m => m.event === 'home'), 'the Home key sends the Look home');
    await key(settings[0]);
    assert.ok(sh.calls.includes('settings:appearance') && root.dataset.away === 'true', 'the Settings key opens Settings with the Look aside');
    assert.ok(!played.some(x => x.startsWith('down:⌥' + settings[0]) || x.startsWith('down:⌥' + home[0])), 'those two stay the Look\'s buttons');
  }
});

test('a ⌥ key from a Look keeps Classic\'s own chat list and app switcher while it is in front (⌥K search)', async () => {
  const sh = keyShell();
  const { p, played, key } = keyPage(sh, { layout: 'ai-apps' });
  // ⌥K focuses the search field in Classic's chat list (layouts/ai-apps setSearch), which the Look owns a copy of.
  const search = p.document.createElement('input');
  p.document.body.addEventListener('keydown', e => { if (e.code === 'KeyK' && e.altKey) Object.defineProperty(p.document, 'activeElement', { value: search, configurable: true }); });
  await p.settle(); p.attach(); p.frame().focus();
  const html = p.document.documentElement, root = p.document.querySelector('.wos-look');
  assert.equal(html.dataset.lookOwn, 'chats apps');
  await key('KeyK');
  assert.deepEqual(played, ['down:⌥KeyK']);
  p.runTimers(1000);
  assert.equal(root.dataset.away, 'true', 'the Look steps aside for the search the key focused');
  assert.equal(html.dataset.lookAway, 'true');
  assert.equal(html.dataset.lookOwn, undefined, 'Classic keeps its chat list (and the search in it) while the key\'s search is in front');
  sh.front = { view: 'desk', thread: null, app: null };
  closed(p, sh, 'back:');
  assert.equal(root.dataset.away, undefined, 'the Look comes back');
  assert.equal(html.dataset.lookOwn, 'chats apps', 'and brings its own list and switcher back');
  // A tap in the Look (not a key) still hides Classic's own beside what it opened.
  await p.send('chats.open', { id: 's1' }, 'o1');
  assert.equal(root.dataset.away, 'true');
  assert.equal(html.dataset.lookOwn, 'chats apps', 'a chat the Look opened: its own list only');
});

test('a ⌥ key from a Look that opens a menu (a Back layer, no focus or route change) puts it in front until it closes', async () => {
  const sh = keyShell(); let layers = 0;
  sh.layers = () => layers;
  const { p, key } = keyPage(sh, { layout: 'ai-apps' });
  p.document.body.addEventListener('keydown', e => { if (e.code === 'KeyO' && e.altKey) layers++; }); // ⌥O: the Wizards menu
  await p.settle(); p.attach(); p.frame().focus();
  const root = p.document.querySelector('.wos-look'), html = p.document.documentElement;
  await key('KeyO'); p.runTimers(1000);
  assert.equal(root.dataset.away, 'true', 'the Look steps aside for the menu the key opened');
  assert.equal(html.dataset.lookOwn, undefined, "Classic's own list and switcher stay beside it");
  closed(p, sh, 'window');
  assert.equal(root.dataset.away, 'true', 'still open: the Look stays aside');
  layers--; closed(p, sh, 'layer');
  assert.equal(root.dataset.away, undefined, 'the menu closed: the Look is back');
  assert.equal(html.dataset.lookOwn, 'chats apps');
  // A key that opens nothing leaves the Look in front.
  p.frame().focus(); await key('KeyT'); p.runTimers(1000);
  assert.equal(root.dataset.away, undefined, 'nothing opened: the Look stays');
});

test('a key the Look frame makes up crosses only if it opens or moves, and only with the permission it would use', async () => {
  const sh = keyShell();
  const { p, played, key } = keyPage(sh);
  await p.settle(); p.attach(); p.frame().focus();
  for (const code of ['KeyV', 'KeyC', 'KeyD', 'KeyS', 'KeyE', 'KeyZ', 'KeyX', 'KeyG', 'Enter', 'KeyP']) await key(code);
  assert.deepEqual(played, [], 'keys that speak, send or act on a chat stay in the Look (desktop ⌥S is dictation there)');
  await key('KeyN', { ctrl: true });
  assert.deepEqual(played, [], 'no ⌃ or ⌘ chords');
  await p.send('key', { type: 'keydown', key: 'Alt', code: 'AltRight', alt: true }, 'ar');
  assert.deepEqual(played, ['down:⌥AltLeft'], '⌥ comes as the left one, so ⌥Space is the picker, never voice');
  played.length = 0;
  await key('KeyN');
  assert.deepEqual(played, ['down:⌥KeyN'], 'Terminal holds compose.open: ⌥N crosses');
});

test('a Look without the permission a key would use cannot press it (Office has no compose.open)', async () => {
  const sh = fakeShell(); sh.openApps = () => []; sh.onChanged = () => () => {};
  const p = shellPage({ stored: { id: 'office', at: 1, options: {} }, shell: sh, pathname: '/wizard-os-home/desktop.html' });
  const played = [];
  p.ctx.KeyboardEvent = class { constructor(type, o) { Object.assign(this, o, { type }); } };
  p.ctx.navigator = { userActivation: { isActive: true } };
  p.document.body.addEventListener('keydown', e => played.push(e.code));
  await p.settle(); p.attach(); p.frame().focus();
  const key = code => p.send('key', { type: 'keydown', key: code.replace(/^Key/, '').toLowerCase(), code, alt: true }, 'k-' + code);
  await key('KeyN');
  assert.deepEqual(played, [], 'no ⌥N without compose.open');
  await key('KeyK');
  assert.deepEqual(played, ['KeyK'], 'chats.list: ⌥K crosses');
});
