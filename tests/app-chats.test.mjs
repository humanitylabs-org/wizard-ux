// Orb in every app (wizard-ux issue 2273, on for everyone since 2 Dec 2026): core/app-chats.js keeps which chat
// belongs to which app, lists an app's chats newest first from the same list AI chats uses, and counts its unread
// replies with AI chats' own rule. An app's chats open as the AI chats list itself over the app (wizard-ux issue
// 2584, on for everyone). The orb, swipe and home-screen orb are run in a real browser by tests/qa-app-orb-chats.cjs;
// the list itself by tests/qa-app-chats-list.cjs and tests/qa-app-chats-back.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/core/app-chats.js', import.meta.url), 'utf8');

function load({ sessions = [], unread = [], extra = {} } = {}) {
  const store = new Map(), events = [];
  const root = { dataset: { tweaks: '' } };
  const live = { sessions, visibleUnread: rows => rows.filter(s => unread.includes(s.id)), onChange() {} };
  const win = {
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    document: { documentElement: root, readyState: 'complete', addEventListener() {} },
    addEventListener() {}, dispatchEvent: e => events.push(e.type), Event: class { constructor(type) { this.type = type; } },
    requestAnimationFrame: () => 1, setTimeout: () => 0, MutationObserver: class { observe() {} },
    WizLive: live, innerWidth: 390, innerHeight: 844, ...extra,
  };
  win.window = win;
  vm.runInNewContext(src, win);
  return { api: win.WosAppChats, store, root, live, events };
}
const row = (id, at) => ({ id, title: id, updatedAt: new Date(at).toISOString() });

test('a chat is tagged to its app and listed in that app only, newest first', () => {
  const t = Date.parse('2026-12-01T10:00:00Z');
  const { api } = load({ sessions: [row('cal-old', t), row('other', t + 5e3), row('cal-new', t + 9e3), row('notes-1', t + 1e3)], unread: ['cal-old'] });
  assert.equal(api.tag('cal-old', 'wizard-calendar'), true);
  assert.equal(api.tag('cal-new', 'wizard-calendar'), true);
  assert.equal(api.tag('notes-1', 'wizard-notes'), true);
  assert.equal(api.appOf('cal-new'), 'wizard-calendar');
  assert.equal(api.appOf('other'), '', 'an untagged chat belongs to no app (AI chats only)');
  assert.deepEqual(api.sessions('wizard-calendar').map(s => s.id), ['cal-new', 'cal-old'], 'newest first');
  assert.deepEqual(api.sessions('wizard-notes').map(s => s.id), ['notes-1']);
  assert.deepEqual(api.unread('wizard-calendar').map(s => s.id), ['cal-old'], 'unread uses AI chats\' own rule');
  assert.deepEqual(api.unread('wizard-notes'), []);
});

test('bad ids and the new-chat placeholder are never tagged; a hidden chat stays out of the list', () => {
  const { api } = load({ sessions: [{ ...row('h', Date.now()), hidden: true }] });
  assert.equal(api.tag('__new__', 'wizard-calendar'), false);
  assert.equal(api.tag('a b', 'wizard-calendar'), false);
  assert.equal(api.tag('ok-id', 'bad app/id'), false);
  assert.equal(api.tag('h', 'wizard-calendar'), true);
  assert.deepEqual(api.sessions('wizard-calendar'), []);
});

test('a chat is tagged with no tweaks set; with no app in front the orb hold stays the shell\'s own', () => {
  const { api, store } = load();
  assert.equal('on' in api, false, 'no on/off left');
  assert.equal(api.tag('wizard_1_abc', 'wizard-calendar'), true);
  assert.equal(store.size, 1);
  assert.equal(api.holdHere(), false, 'no host attached: no app in front');
  api.attach({ front: () => null, wins: () => [] });
  assert.equal(api.holdHere(), false, 'nothing in front');
  api.attach({ front: () => ({ wid: 'w1', app: 'wizard-calendar', name: 'Calendar' }), wins: () => [] });
  assert.equal(api.holdHere(), true, 'an app in front: the hold picks where the take goes');
});

test('the long press offers AI chats first, then the other agents', () => {
  const { api } = load();
  api.attach({ wins: () => [], front: () => ({ wid: 'w1', app: 'wizard-calendar', name: 'Calendar' }), agents: () => [{ id: 'ops', label: 'Ops' }] });
  assert.equal(api.holdHere(), true, 'in front of an app the hold is the target picker');
  assert.deepEqual(JSON.parse(JSON.stringify(api.routeTargets().map(t => [t.label, t.agent]))), [['AI chats', ''], ['Ops', 'ops']]);
  api.attach({ wins: () => [], front: () => null });
  assert.equal(api.holdHere(), false, 'not in front of an app: the hold is unchanged');
});


// wizard-podcasts#42: a take from an app's own orb (an app opened from its home-screen icon) can be paused, resumed,
// cancelled (nothing sent, the recording thrown away) and sent while paused, as the main orb's recording bar allows.
test('the app orb take pauses, resumes, cancels without sending, and sends while paused', async () => {
  const calls = [], sent = [];
  let n = 0;
  const WizAppCapture = {
    start: async owner => { const id = 'rec-' + (++n); calls.push('start:' + owner); return {
      pause: async () => calls.push('pause:' + id), resume: async () => calls.push('resume:' + id),
      cancel: async () => calls.push('cancel:' + id), stop: async () => { calls.push('stop:' + id); return { id, blob: { size: 10 } }; } }; },
    ack: async (owner, id) => calls.push('ack:' + id),
  };
  const WosOutbox = { enqueue: async it => { sent.push(it); return { sessionId: 'wizard_sess_' + sent.length, durable: true }; } };
  const { api, store } = load({ extra: { WizAppCapture, WosOutbox } });
  const toasts = [], opened = [];
  const ctx = { app: 'wizard-podcasts', name: 'Podcasts', wid: 'single-app', paint() {}, toast: (i, t) => toasts.push(t), openThread: sid => opened.push(sid), newChat: () => calls.push('typed') };
  assert.equal(api.orbState(), 'idle');
  assert.equal(await api.orbTap(ctx), 'started');
  assert.equal(api.orbState(), 'listen');
  assert.equal(await api.orbPause(ctx), 'paused', 'Pause holds the take');
  assert.equal(await api.orbPause(ctx), 'listen', 'a second tap carries on');
  assert.equal(await api.orbCancel(ctx), 'cancelled');
  assert.equal(api.orbState(), 'idle', 'cancel ends the take');
  assert.deepEqual(sent, [], 'cancel sends nothing');
  assert.equal(store.size, 0, 'no chat is tagged to the app');
  assert.ok(toasts.some(t => /cancelled/i.test(t)), 'it says so');
  assert.deepEqual(calls, ['start:wizard-app-orb', 'pause:rec-1', 'resume:rec-1', 'cancel:rec-1'], 'the recording itself is discarded, never stopped');
  // A new take, paused, then the orb: it sends what was recorded.
  assert.equal(await api.orbTap(ctx), 'started');
  assert.equal(await api.orbPause(ctx), 'paused');
  assert.equal(await api.orbTap(ctx), 'sent', 'the orb sends a paused take');
  assert.equal(sent.length, 1);
  assert.equal(api.appOf('wizard_sess_1'), 'wizard-podcasts');
  assert.deepEqual(opened, ['wizard_sess_1']);
  assert.equal(api.orbState(), 'idle');
  assert.equal(await api.orbPause(ctx), 'idle', 'Pause with no take does nothing');
  assert.equal(await api.orbCancel(ctx), 'idle', 'Cancel with no take does nothing');
});

// App chats list (wizard-ux issue 2584, on for everyone): the chats button and swipe open the AI chats list itself
// over the app (the host's openList, core/chats.js openHosted appList); a waiting reply opens in that list; the
// button again closes it.
test('the app\'s chats open as the AI chats list over the app', () => {
  const t = Date.parse('2026-12-01T10:00:00Z');
  const { api } = load({ sessions: [row('cal-1', t), row('cal-2', t + 1e3)], unread: [] });
  api.tag('cal-1', 'wizard-calendar'); api.tag('cal-2', 'wizard-calendar');
  const calls = [], shown = { v: false };
  const el = { append() {}, querySelector: () => null };
  api.attach({ wins: () => [{ wid: 'w1', app: 'wizard-calendar', name: 'Calendar', el }], front: () => null,
    openList: (wid, app, sid) => { calls.push(['openList', wid, app, sid]); shown.v = true; return true; },
    listOpen: () => shown.v, closeList: wid => { calls.push(['closeList', wid]); shown.v = false; return true; },
    openThread: (wid, sid) => { calls.push(['openThread', wid, sid]); return true; } });
  assert.equal(api.tapButton('w1'), true);
  assert.deepEqual(calls.at(-1), ['openList', 'w1', 'wizard-calendar', null], 'the button opens the list over the app');
  assert.equal(api.tapButton('w1'), true);
  assert.deepEqual(calls.at(-1), ['closeList', 'w1'], 'the button again closes it');
  assert.equal(api.open('w1', { sid: 'cal-2' }), true);
  assert.deepEqual(calls.at(-1), ['openList', 'w1', 'wizard-calendar', 'cal-2'], 'a reply opens with the list under it');
  assert.equal(calls.some(c => c[0] === 'openThread'), false, 'never a bare thread with no list under it');
});

// owner-correction: humanitylabs-org/wizard-ux#2583 · 2026-12-08 · "back unwinds exactly one layer: chat → that app's chats list → (back again) the app"
// core/chats.js chatsBack, run for real here: a thread open inside an app's chats list (appList, wizard-ux issue
// 2584) keeps that list's hosted layer on the first Back and only clears the thread, landing on the list; a second
// Back closes the list itself, landing on the app. Browser proof: tests/qa-app-chats-back.cjs.
test('real chatsBack: Back from a chat inside an app\'s chats list lands on that list, then on the app', () => {
  const core = fs.readFileSync(new URL('../web/core/chats.js', import.meta.url), 'utf8');
  function cut(from, to) { const a = core.indexOf(from), b = core.indexOf(to, a); if (!(a >= 0 && b > a)) throw new Error('chatsBack moved in web/core/chats.js: ' + from); return core.slice(a, b); }
  const w = { id: 'w1', thread: 'cal-1' };
  const c = { appList: 'wizard-calendar' };
  const closes = [];
  const ctx = {
    INC: null, ch: () => c, isHosted: () => true, closeHosted: id => { closes.push(id); c.appList = ''; return { onBack: null }; },
    saveDraft() {}, save() {}, renderChats() {}, applyLayout() {}, deskOf: () => 0,
  };
  vm.createContext(ctx);
  vm.runInContext(cut('  function chatsBack(', '  /* One step back'), ctx);
  ctx.chatsBack(w);
  assert.equal(w.thread, null, 'the first Back leaves the thread, not the list');
  assert.deepEqual(closes, [], 'the app\'s chats list stays over the app');
  ctx.chatsBack(w);
  assert.deepEqual(closes, ['w1'], 'the second Back closes the list itself, landing on the app');
});
