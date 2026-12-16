// Looks (wizard-ux issue 3044, switch wizard/looks): the real web/core/looks.js run in a small DOM. The sandbox and the
// Look CSP, the permission gate, no message text without chats.read, the 5 s / 3-errors fallback to Classic, ?look=classic,
// the switch off changing nothing, the owner's Turn on per folder hash, and the `look` choice in core/look-sync.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';
import { render, OUT } from '../tools/build-looks-doc.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const LOOKS = read('web/core/looks.js');
const CSP = "default-src 'self' data: blob:; connect-src 'none'; frame-src 'none'";
const json = v => JSON.parse(JSON.stringify(v));

// One shell page: `on` = the switch, `stored` = this device's choice, `own` = the Agent Service's owner Looks.
function shellPage({ on = true, stored = null, search = '', own = [], consent = null, pathname = '/wizard-os-home/' } = {}) {
  const document = createDocument({ url: 'https://box.test/wizard-os-home/' });
  if (on) document.documentElement.setAttribute('data-tweaks', 'wizard/looks');
  const store = new Map();
  if (stored) store.set('wos.look.v1', JSON.stringify(stored));
  if (consent) store.set('wos.look.consent.v1', JSON.stringify(consent));
  const fetches = [], timers = [], listeners = {}, events = [], settings = [];
  const files = {
    'https://box.test/wizard-os-home/looks/index.json': { looks: ['pasture', 'office'] },
    'https://box.test/wizard-os-home/looks/pasture/look.json': JSON.parse(read('web/looks/pasture/look.json')),
    'https://box.test/wizard-os-home/looks/office/look.json': JSON.parse(read('web/looks/office/look.json')),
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
  return { L, ctx, document, store, fetches, settle, frame, attach, send, runTimers, events, settings, timers };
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
  assert.ok(p.document.querySelector('.wos-look-door'), 'the way out is over the Look');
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
  for (const id of ['pasture', 'office']) assert.ok(read(`web/looks/${id}/index.html`).includes(`content="${CSP}"`), `${id} carries the Look CSP`);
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
    { id: 's1', title: 'Drafting', status: 'working', unread: false, time: Date.parse('2026-12-16T10:00:00Z') },
    { id: 's2', title: 'Pick a date', status: 'needs-you', unread: true, time: Date.parse('2026-12-16T09:00:00Z') },
  ]);
  assert.ok(!JSON.stringify(rows).includes('SECRET'));
  // chats.open only for a chat chats.list could name (s3 is archived): refused before the shell is asked.
  const pp = shellPage({ stored: { id: 'pasture', at: 1, options: {} } });
  await pp.settle(); pp.attach();
  assert.equal((await pp.send('chats.open', { id: 's3' })).error, 'not-found');
  const withRead = p.L.chatRows(p.ctx.WizLive.sessions, p.ctx.WizLive, ['chats.list', 'chats.read']);
  assert.equal(withRead[0].last, 'SECRET draft');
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
  const own = [{ look: 1, id: 'garden', name: 'Garden', author: 'Agent', api: 'wizard.look/1', entry: 'index.html', permissions: ['chats.list', 'chats.read'], hash: 'h1' }];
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
  const idx = JSON.parse(read('web/looks/index.json')).looks;
  for (const id of idx) {
    const m = ctx.manifest(JSON.parse(read(`web/looks/${id}/look.json`)), { id, base: `looks/${id}/` });
    assert.ok(m, `${id}/look.json is a valid Look`);
    for (const f of ['index.html', 'preview.png', 'RECIPE.md']) assert.ok(fs.existsSync(new URL(`../web/looks/${id}/${f}`, import.meta.url)), `${id}/${f}`);
  }
  assert.equal(ctx.manifest({ look: 1, id: 'x', api: 'wizard.look/1', entry: '../escape.html' }, { base: '' }), null, 'no path out of the folder');
  assert.equal(ctx.manifest({ look: 1, id: 'classic', api: 'wizard.look/1' }, { base: '' }), null, 'Classic is not a Look');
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
