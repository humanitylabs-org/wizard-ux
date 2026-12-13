// owner-correction: humanitylabs-org/wizard-ux#2350 · 2026-12-02 · "Recents should show all of the recent apps that are open so the user can close them and manage which apps are open on their phone."
// wizard-ux issue 2350: the phone apps menu's Recent lists recently used and open apps, and × closes an open one. The
// real Apps menu (web/app-appspanel.js, tests/fixtures/apps-panel.mjs) and the real phone sections (web/app-sections.js
// with core/phone-bar.js) run together in one node:vm context, so a desk coming to the front goes through the same
// sectionsArrange every phone desk move (goDesk) takes: a link in a chat, a Home tile, a Ready card, voice, Back, a bar slot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { harness } from './fixtures/apps-panel.mjs';

const sectionsSrc = readFileSync(new URL('../web/app-sections.js', import.meta.url), 'utf8');
const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
const MORE = ['tasks', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'u1', 'u2', 'u3', 'u4'];

// One phone: Home, the Chats desk, the Messenger slot's desk; `apps`: one more app desk each, opened in this order.
function phone({ recent = [], favs = null, hidden = null } = {}) {
  const extra = [...MORE.map(id => ({ id, name: 'App ' + id, url: `/${id}/`, kind: 'wizard' })), { id: 'agent:ann', kind: 'chats', agent: 'ann', name: 'Ann Agent', desc: 'Chats with Ann Agent' }];
  const h = harness({ recent, favs, hidden, extra, front: '' });
  const { appVars, ctx } = h, clone = v => JSON.parse(JSON.stringify(v));
  ctx.document.documentElement.dataset = { shell: 'phone', tweaks: '' };
  ctx.document.getElementById = () => null; ctx.document.querySelectorAll = () => [];
  appVars.desks = [{ id: 'home', home: true, wins: [] }, { id: 'dc', wins: ['c'], focus: 'c' }, { id: 'dg', wins: ['g'], focus: 'g' }];
  appVars.W = { c: { id: 'c', app: 'chats' }, g: { id: 'g', app: 'frame', appId: 'messenger' } }; appVars.idx = 0;
  vm.runInContext(barSrc, ctx); vm.runInContext(sectionsSrc, ctx);
  ctx.window.WizCore.phoneBar = { ...ctx.window.WizCore.phoneBar, point() {} }; // (the menu's pointer draws on a real page)
  const store = { get: (k, d) => h.store.has(k) ? clone(h.store.get(k)) : d, set: (k, v) => h.store.set(k, clone(v)) };
  const closeWin = id => { h.closed.push([id, true]); for (const d of appVars.desks) d.wins = d.wins.filter(x => x !== id); delete appVars.W[id]; appVars.desks = appVars.desks.filter(d => d.home || d.wins.length); };
  const APP = Object.fromEntries(['notes', 'music', 'calendar', 'podcasts', 'maps', 'messenger', ...MORE].map(id => [id, { id, url: `/${id}/`, kind: 'wizard' }]));
  APP.wizard = { id: 'wizard', name: 'Chats', kind: 'chats' };
  const S = ctx.window.WizCore.appParts.sections({ $: s => s === '#dock' ? h.dock : null, APP, APPS: Object.values(APP), appVars, CHATS_APP: { id: 'wizard', name: 'Chats' }, closeSheets() {}, closeWin, esc: s => String(s),
    goDesk: n => go(n), HOME: 0, launcher: null, LIVE: {}, mainChats: w => !!w && w.app === 'chats' && !w.agent, openApp: a => open(a.id), openSheet() {}, renderDots() {}, renderLauncher() {}, save() {}, store, syncDesks() {}, toast() {}, vib() {}, winApp: w => ({ name: w.appId || 'Chats' }) });
  // goDesk as app-desks.js does it: the sections arrange the strip for the desk about to show, then it is in front.
  const go = n => { const to = appVars.desks[n]; const k = S.sectionsArrange(to); appVars.idx = k >= 0 ? k : n; };
  let seq = 0;
  // Opens `appId` as the shell does (openWin: a desk of its own beside the one in front), then shows it (goDesk).
  const open = (appId, w = {}) => { const id = 'w' + ++seq; appVars.W[id] = { id, app: 'frame', appId, ...w }; appVars.desks.splice(appVars.idx + 1, 0, { id: 'd' + seq, wins: [id], focus: id }); go(appVars.idx + 1); return id; };
  const show = appId => go(appVars.desks.findIndex(d => d.wins.some(w => appVars.W[w]?.appId === appId)));
  const openIds = () => [...new Set(appVars.desks.flatMap(d => d.wins.map(w => appVars.W[w]?.appId)).filter(Boolean))];
  const recentRows = () => { h.A.close(); h.A.openFor('apps', 'tap'); const r = h.rows(), i = r.indexOf('h:Recent'); return i < 0 ? [] : r.slice(i + 1); };
  return { ...h, go, open, show, openIds, recentRows, history: () => store.get('recent', []), hiddenNow: () => JSON.parse(h.local.get('wos.apps.recentHidden.v1') || '[]') };
}

test('every app that comes to the front goes to the top of Recent: a chat link, a Home tile, a Ready card, a bar slot, an agent', () => {
  const p = phone({ recent: ['music', 'calendar'] });
  // A link in a chat (app-linkdesk.js openInApps: openApp, with the way back kept as linkBack).
  p.open('tasks', { linkBack: { desk: 'dc', win: 'c' } });
  assert.equal(p.history()[0], 'tasks', 'a chat link: Tasks on top');
  assert.deepEqual(p.recentRows().at(-1), 'x:tasks', 'the newest row is drawn last, right above the thumb (issue 2878)');
  // A Home tile and a Ready card both open through openApp: a desk of its own, shown.
  p.go(0); p.open('notes'); assert.equal(p.history()[0], 'notes', 'a Home tile: Notes on top');
  p.go(0); p.open('podcasts'); assert.equal(p.history()[0], 'podcasts', 'a Ready card: Podcasts on top');
  // Back / the bar: an app already open comes to the front again.
  p.go(0); p.show('notes'); assert.equal(p.history()[0], 'notes', 'shown again (Back, a swipe, the Apps tile)');
  // The Messenger slot tapped from Home.
  p.go(0); p.ctx.window.WizCore.phoneSections.go('slot'); assert.equal(p.history()[0], 'messenger', 'a bar slot: Messenger on top');
  // An agent's chats are the tile agent:<id>; Home and the main Chats list are no app.
  p.go(0); const id = 'wa'; p.appVars.W[id] = { id, app: 'chats', agent: 'ann' }; p.appVars.desks.push({ id: 'da', wins: [id], focus: id }); p.go(p.appVars.desks.length - 1);
  assert.equal(p.history()[0], 'agent:ann');
  const before = p.history(); p.go(0); p.go(1); assert.deepEqual(p.history(), before, 'Home and Chats change nothing');
});

test('Recent lists every open app, newest nearest the thumb, a pinned one too (with its × and no second pin); never Messenger while it shows in its slot', () => {
  const p = phone({ recent: ['maps'], favs: ['tasks'] });
  p.open('calendar'); p.open('tasks');
  const rows = p.recentRows();
  assert.deepEqual(rows, ['x:maps', 'x:calendar', 'x:tasks'], 'open apps by use, the newest last (issue 2878); Messenger is in its slot, so no row for it (issue 2463)');
  assert.deepEqual(p.rows().slice(0, 2), ['h:Pinned', 'tasks'], 'Tasks is under Pinned as well');
  const html = p.panel.querySelector('[data-apbody]').innerHTML;
  assert.match(html, /data-apx="tasks" aria-label="Close App tasks"/, 'an open app\'s × says Close');
  assert.doesNotMatch(html, /data-appin="tasks"/, 'no pin on a pinned row');
  assert.match(html, /data-apx="maps" aria-label="Remove Maps from Recent"/, 'a closed app\'s × still takes it off Recent');
});

test('× on an open app closes it (its window and desk are gone) and removes the row; opening it again lists it again', () => {
  const p = phone({ recent: [] });
  p.open('tasks'); p.go(0); p.open('calendar');
  assert.deepEqual(p.recentRows(), ['x:tasks', 'x:calendar']);
  p.click({ apx: 'tasks' });
  assert.ok(!p.openIds().includes('tasks'), 'Tasks is closed: no window of it on any desk, so Back can never land on it');
  assert.deepEqual(p.closed.map(c => c[1]), [true], 'the shell\'s own window close, once');
  assert.deepEqual(p.rows().slice(p.rows().indexOf('h:Recent') + 1), ['x:calendar'], 'its row went with the same tap (the menu stays up)');
  assert.ok(p.A.isOpen());
  p.go(0); p.open('tasks');
  assert.deepEqual(p.recentRows(), ['x:calendar', 'x:tasks'], 'opened again: on Recent, not hidden for good');
  assert.ok(!p.hiddenNow().includes('tasks'));
});

test('6 pinned and 6 taken off, then 4 other apps used: Recent shows those 4, the newest last (right above the thumb)', () => {
  const pinned = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], hidden = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
  const p = phone({ recent: [...hidden, ...pinned], favs: pinned, hidden });
  for (const id of ['u1', 'u2', 'u3', 'u4']) { p.go(0); p.open(id); }
  assert.ok(p.openIds().filter(id => id.startsWith('u')).length < 4, 'only the last two apps stay loaded (the others closed)');
  assert.deepEqual(p.recentRows(), ['x:u1', 'x:u2', 'x:u3', 'x:u4']);
  // Many more pinned and taken-off apps than the old 8: the history is long enough and filtered before it is cut.
  const q = phone({ recent: [...MORE.slice(0, 13), 'notes', 'music'], favs: MORE.slice(0, 7), hidden: MORE.slice(7, 13) });
  assert.deepEqual(q.recentRows(), ['x:music', 'x:notes']);
});

test('an app taken off Recent and switched to through a bar slot is back on Recent and off appRecentHidden', () => {
  const p = phone({ recent: [] });
  p.open('notes'); p.go(0);
  p.local.set('wos.apps.recentHidden.v1', JSON.stringify(['notes', 'maps']));
  assert.ok(p.openIds().includes('notes') && p.recentRows().includes('x:notes'), 'open, so listed (and closable) even while taken off');
  p.ctx.window.WizCore.phoneSections.go('apps'); // the Apps tile from Home: its app comes to the front
  assert.deepEqual(p.hiddenNow(), ['maps']);
  assert.deepEqual(p.puts.at(-1), { op: 'remove', key: 'appRecentHidden', item: 'notes' }, 'on every device');
  assert.equal(p.recentRows()[0], 'x:notes');
  // The Messenger slot holding a taken-off app: the same.
  p.ctx.window.WizCore.phoneSections.pin('calendar'); p.go(0); p.local.set('wos.apps.recentHidden.v1', JSON.stringify(['calendar']));
  p.ctx.window.WizCore.phoneSections.go('slot');
  assert.deepEqual(p.hiddenNow(), []);
});

test('× on an app with two windows closes both and keeps it off Recent, even when one of them comes to the front meanwhile', () => {
  const p = phone({ recent: [] });
  const a = p.open('tasks', { url: '/tasks/a' }); p.go(0); const b = p.open('tasks', { url: '/tasks/b' });
  assert.equal(p.recentRows()[0], 'x:tasks');
  p.closed.length = 0; p.click({ apx: 'tasks' });
  assert.deepEqual(p.closed.map(c => c[0]).sort(), [a, b], 'both Tasks windows closed');
  assert.ok(!p.openIds().includes('tasks'));
  assert.ok(!p.history().includes('tasks') && p.hiddenNow().includes('tasks'));
  assert.ok(!p.rows().includes('x:tasks'), 'its row is gone');
});

test('issue 2878: every remembered app is on Recent, no limit of four; the newest drawn last on the phone, recent() newest first', () => {
  const used = ['tasks', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'h1', 'h2', 'notes', 'music', 'maps'];
  const p = phone({ recent: used, favs: ['p6'], hidden: ['h2'] });
  const want = used.filter(id => id !== 'p6' && id !== 'h2');
  assert.deepEqual(p.A.recent(), want, 'newest first, pinned and taken-off apps left out');
  assert.deepEqual(p.recentRows(), [...want].reverse().map(id => 'x:' + id), 'all ten drawn, the newest right above the thumb');
  assert.deepEqual(p.A.stepList(), used.filter(id => id !== 'h2'), 'the bar swipe steps through the same history as before');
});
