import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('the Importer is a default pin in the Apps column (it left onboarding), when installed', async () => {
  const parts = await import('../web/layouts/ai-apps/parts.js');
  assert.deepEqual(parts.pinsFrom(null, ['importer', 'wizard-calendar']), ['wizard-calendar', 'importer']);
  assert.deepEqual(parts.pinsFrom(null, ['wizard-calendar']), ['wizard-calendar']);
  // Feedback, the onboarding's fourth app, is pinned like the others once its step installs it (Miguel, 15 Dec 2026)
  assert.deepEqual(parts.pinsFrom(null, ['importer', 'feedback', 'messenger']), ['messenger', 'importer', 'feedback']);
  assert.deepEqual(parts.seedPins(['files'], ['messenger', 'calendar', 'importer'], ['files', 'feedback']), { pins: ['files', 'feedback'], seeded: ['messenger', 'calendar', 'importer', 'feedback'] });
});

// once() no longer runs by itself (the chat onboarding opens the Importer in its step 2, tests/qa-chat-onboarding.cjs); its placement rules stay tested here.
// The real part in node:vm with a fake shell: a document event bus, the box's preferences and a window list.
function harness({ sessions, apps = { importer: { id: 'importer', name: 'Importer', url: '/importer/' } }, back = [], migrations = {}, pageOk = true, status = pageOk ? 200 : 503, frame = null, shows = true, prefsDelay = 0 }) {
  const listeners = {}, calls = [], W = {}, ws = [{ wins: [], focus: null }];
  const doc = { addEventListener: (t, f) => { (listeners[t] ||= []).push(f); } };
  const fetch = async (url, o = {}) => {
    calls.push([o.method || 'GET', url]);
    if (url === '/wizard/v1/ui-preferences') { const snap = { ...migrations }; await new Promise(r => setTimeout(r, prefsDelay)); return { ok: true, json: async () => ({ migrations: snap }) }; }
    if (url === '/wizard/v1/ui-preferences/seed') { const seeded = !('importer-beside-once' in migrations); migrations['importer-beside-once'] = true; return { ok: true, json: async () => ({ seeded }) }; }
    return { ok: pageOk, status };
  };
  const win = { WizCore: {}, location: { href: 'http://127.0.0.1:8796/wizard-os-home/desktop.html', origin: 'http://127.0.0.1:8796', hostname: '127.0.0.1', protocol: 'http:' },
    WosSkinHost: { routeOpen: () => false } };
  const unref = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
  const ctx = vm.createContext({ window: win, location: win.location, document: doc, fetch, URL, AbortSignal, setTimeout: unref, clearTimeout, Promise, JSON, Object, Date, addEventListener: () => {}, console });
  vm.runInContext(read('web/core/app-ready.js'), ctx);
  vm.runInContext(read('web/desktop/desktop-importer.js'), ctx);
  const C = { appsLoaded: async () => {}, backendApps: () => back, installs: { list: () => [] }, refreshApps: async () => true };
  const el = { getClientRects: () => (shows ? [1] : []), getBoundingClientRect: () => ({ width: shows ? 500 : 0 }), querySelector: () => frame };
  const api = win.WizCore.desktopParts.importer({ APP: apps, C, closeWin: id => { delete W[id]; ws[0].wins = ws[0].wins.filter(x => x !== id); }, desktopVars: { W, ws, cur: 0 }, focusWin: () => {}, LIVE: { ok: true, sessions },
    newWin: o => { const id = 'w' + Object.keys(W).length; W[id] = { id, ...o }; ws[0].wins.push(id); return W[id]; }, save: () => {}, winEl: () => el, wsOf: id => (ws[0].wins.includes(id) ? 0 : -1) });
  return { api, W, calls, migrations, send: d => api.once(d) };
}
const chat = (id, o = {}) => ({ id, title: id, source: 'wizard-mobile', ...o });

test('box-made chats (Morning Report, Tips, reminders, app and agent chats) and the chat sent into are not history', async () => {
  const h = harness({ sessions: [chat('wizard_1_new', { synthetic: true }), chat('wizard_0_meet'), chat('cron_morning_1', { source: 'cron' }), chat('wizard_tips_x'),
    chat('wizard_schedule_y'), chat('wizard_app_z'), chat('wizard_agent_q'), chat('bg', { background: true })] });
  await h.send({ kind: 'new', sessionId: 'wizard_1_new' });
  assert.equal(Object.values(h.W).filter(w => w.appId === 'importer').length, 1);
  assert.equal(h.migrations['importer-beside-once'], true);
});

test('a box with history never gets it; the marker is read first and claimed only after the pane shows', async () => {
  const old = harness({ sessions: [chat('a'), chat('b'), chat('c')] });
  await old.send({ kind: 'reply', sessionId: 'a' });
  assert.equal(Object.keys(old.W).length, 0); assert.deepEqual(old.calls, []);
  const seen = harness({ sessions: [chat('a')], migrations: { 'importer-beside-once': true } });
  await seen.send({ kind: 'reply', sessionId: 'a' });
  assert.equal(Object.keys(seen.W).length, 0);
  assert.ok(!seen.calls.some(([m]) => m === 'POST'), 'nothing claimed');
});

test('still installing: it opens on its getting-ready page, named, never the shell itself', async () => {
  const apps = {};
  const h = harness({ sessions: [chat('a')], apps, back: [{ id: 'importer', name: 'Importer' }] });
  await h.send({ kind: 'reply', sessionId: 'a' });
  const w = Object.values(h.W).find(x => x.appId === 'importer');
  assert.ok(w, 'opened'); assert.match(w.url, /\/wizard-os-home\/core\/app-getting-ready\.html\?id=importer/); assert.equal(w.title, 'Importer');
  assert.equal(apps.importer, undefined, 'the registry loan ends');
  // the shell (never the sandboxed page) watches: once the box lists its page and it answers, the window follows the app
  apps.importer = { id: 'importer', name: 'Importer', url: '/importer/' };
  await new Promise(r => setTimeout(r, 2600));
  assert.equal(w.url, undefined, 'the window follows the registry again');
  const starting = harness({ sessions: [chat('a')], pageOk: false });
  await starting.send({ kind: 'reply', sessionId: 'a' });
  assert.match(Object.values(starting.W)[0].url, /app-getting-ready\.html\?id=importer&to=%2Fimporter%2F/);
});

test('two devices sending at the same moment: the one whose claim loses closes its pane, so it stays open on one', async () => {
  const migrations = {};
  const a = harness({ sessions: [chat('a')], migrations, prefsDelay: 30 }), b = harness({ sessions: [chat('a')], migrations, prefsDelay: 30 });
  await Promise.all([a.send({ kind: 'reply', sessionId: 'a' }), b.send({ kind: 'reply', sessionId: 'a' })]);
  const open = [a, b].map(h => Object.values(h.W).filter(w => w.appId === 'importer').length);
  assert.deepEqual(open.sort(), [0, 1]);
  assert.equal(migrations['importer-beside-once'], true);
});

// wizard-ux issue 3467: a definite refusal is not "still starting"; the whole flow in a browser: tests/qa-app-getting-ready.cjs
test('an app that refuses this address (403) or is not installed: the getting-ready page is told why, with one button', async () => {
  const shown = async o => {
    const said = [], frame = { getAttribute: () => 'core/app-getting-ready.html', contentWindow: { postMessage: m => said.push(m) } };
    const h = harness({ sessions: [], frame, ...o });
    assert.equal(await h.api.beside('importer', 'Importer'), true, 'its window opens');
    await new Promise(r => setTimeout(r, 2600));
    return said.at(-1);
  };
  const refused = await shown({ pageOk: false, status: 403 });
  assert.equal(refused?.title, 'Connect Tailscale first'); assert.match(refused.text, /sudo tailscale up/); assert.equal(refused.action, 'Try again');
  const starting = await shown({ pageOk: false });
  assert.equal(starting?.title, undefined, 'a page that is still starting keeps getting ready');
  const missing = await shown({ apps: {} });
  assert.equal(missing?.title, 'Importer isn’t installed'); assert.equal(missing.action, 'Install the Importer');
});
