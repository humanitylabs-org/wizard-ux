// Orb in every app (wizard-ux issue 2273, on for everyone since 2 Dec 2026): core/app-chats.js keeps which chat
// belongs to which app, lists an app's chats newest first from the same list AI chats uses, and counts its unread
// replies with AI chats' own rule, with no switch set. The orb, panel, swipe and home-screen orb are run in a
// real browser by tests/qa-app-orb-chats.cjs.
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

test('no switch: a chat is tagged with no tweaks set; with no app in front the orb hold stays the shell\'s own', () => {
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

// App chats list (wizard-ux issue 2584, switch wizard/app-chats-list, off by default): on, the chats button and swipe open
// the AI chats list over the app (the host's openList, core/chats.js openHosted appList) instead of the panel; a waiting
// reply opens in that list; the button again closes it. Off: the host's list is never asked for (the panel, as before).
test('switch wizard/app-chats-list: the app\'s chats open as the AI chats list over the app; off, the panel', () => {
  const t = Date.parse('2026-12-01T10:00:00Z');
  for (const on of [false, true]) {
    const { api, root } = load({ sessions: [row('cal-1', t), row('cal-2', t + 1e3)], unread: [] });
    root.dataset.tweaks = on ? 'wizard/other wizard/app-chats-list' : 'wizard/other';
    api.tag('cal-1', 'wizard-calendar'); api.tag('cal-2', 'wizard-calendar');
    const calls = [], shown = { v: false };
    const el = { append() {}, querySelector: () => null };
    api.attach({ wins: () => [{ wid: 'w1', app: 'wizard-calendar', name: 'Calendar', el }], front: () => null,
      openList: (wid, app, sid) => { calls.push(['openList', wid, app, sid]); shown.v = true; return true; },
      listOpen: () => shown.v, closeList: wid => { calls.push(['closeList', wid]); shown.v = false; return true; },
      openThread: (wid, sid) => { calls.push(['openThread', wid, sid]); return true; } });
    if (!on) {
      // (the panel needs a DOM: here only that the list is never asked for)
      try { api.open('w1'); } catch (_) {}
      assert.deepEqual(calls, [], 'off: never the AI chats list');
      continue;
    }
    assert.equal(api.tapButton('w1'), true);
    assert.deepEqual(calls.at(-1), ['openList', 'w1', 'wizard-calendar', null], 'the button opens the list over the app');
    assert.equal(api.isOpen(), false, 'no panel of its own');
    assert.equal(api.tapButton('w1'), true);
    assert.deepEqual(calls.at(-1), ['closeList', 'w1'], 'the button again closes it');
    assert.equal(api.open('w1', { sid: 'cal-2' }), true);
    assert.deepEqual(calls.at(-1), ['openList', 'w1', 'wizard-calendar', 'cal-2'], 'a reply opens with the list under it');
    assert.equal(calls.some(c => c[0] === 'openThread'), false, 'never a bare thread with no list under it');
  }
});

// owner-correction: humanitylabs-org/wizard-ux#2583 · 2026-12-08 · "back unwinds exactly one layer: chat → that app's chats list → (back again) the app"
// A chat opened from an app's chats list comes back to that list: the row and New chat hand the host an onBack that
// lays the list over the app again at once (core/chats.js runs it when Back or the chat's back arrow leaves the chat).
// A chat opened another way (the badge's newest reply) has none: Back from it lands on the app. Browser run on the
// phone shell (boundary off and on) and an app's own home-screen window: tests/qa-app-chats-back.cjs.
test('Back from a chat opened from an app\'s chats list lands on that list, then on the app', async () => {
  const { createDocument } = await import('./fixtures/mini-dom.mjs');
  const doc = createDocument();
  const el = doc.createElement('div'); doc.body.append(el);
  const proto = Object.getPrototypeOf(el); // the small DOM has no replaceChildren
  if (!proto.replaceChildren) proto.replaceChildren = function (...ns) { for (const n of [...this.childNodes]) n.remove(); this.append(...ns); };
  const t = Date.parse('2026-12-08T07:00:00Z');
  const { api } = load({ sessions: [row('cal-1', t)], extra: { document: doc } });
  api.tag('cal-1', 'wizard-movies');
  const opened = [];
  const host = { wins: () => [{ wid: 'w1', app: 'wizard-movies', name: 'Movies', el }], front: () => null,
    openThread: (wid, sid, opts) => { opened.push({ wid, sid, onBack: opts?.onBack }); return true; },
    newChat: (wid, opts) => { opened.push({ wid, sid: '__new__', onBack: opts?.onBack }); return true; } };
  api.attach(host);
  const panel = () => el.querySelector('.wapp-chats-panel');
  assert.equal(api.open('w1'), true);
  assert.equal(panel().querySelector('.wapp-chats-title').textContent, 'Movies chats');
  panel().querySelector('[data-appchats-sid="cal-1"]').click();
  assert.equal(api.isOpen(), false, 'the list closes for the chat');
  assert.equal(panel(), null);
  assert.deepEqual(opened.map(o => [o.wid, o.sid, typeof o.onBack]), [['w1', 'cal-1', 'function']]);
  // Back out of the chat: Movies chats again, shown at once (no slide in), its row still there.
  opened[0].onBack();
  assert.equal(api.isOpen(), true, 'Back from the chat lands on the app\'s chats list');
  assert.equal(api.openWid(), 'w1');
  assert.ok(panel().classList.contains('open'), 'the list is there at once');
  assert.ok(panel().querySelector('[data-appchats-sid="cal-1"]'), 'with the app\'s chats');
  // Back again: the list closes, the app is what is left.
  api.close();
  assert.equal(api.isOpen(), false, 'Back again lands on the app');
  // New chat from the list comes back to the list too.
  api.open('w1');
  panel().querySelector('[data-appchats="new"]').click();
  assert.equal(opened[1].sid, '__new__');
  opened[1].onBack();
  assert.equal(api.isOpen(), true, 'Back from a New chat lands on the list');
  api.close();
  // A chat opened straight away (the badge's reply), not from the list: no way back to a list it never came from.
  api.open('w1', { sid: 'cal-1' });
  assert.equal(opened[2].sid, 'cal-1');
  assert.equal(opened[2].onBack, undefined, 'a chat not opened from the list goes back to the app');
  assert.equal(api.isOpen(), false);
});
