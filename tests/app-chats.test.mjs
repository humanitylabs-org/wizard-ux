// Orb in every app (wizard-ux issue 2273, switch wizard/app-chats, off by default): core/app-chats.js keeps which chat
// belongs to which app, lists an app's chats newest first from the same list AI chats uses, and counts its unread
// replies with AI chats' own rule. Switch off: nothing is tagged. The orb, panel, swipe and home-screen orb are run in a
// real browser by tests/qa-app-orb-chats.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/core/app-chats.js', import.meta.url), 'utf8');

function load({ on = true, sessions = [], unread = [] } = {}) {
  const store = new Map(), events = [];
  const root = { dataset: { tweaks: on ? 'wizard/app-header wizard/app-chats' : 'wizard/app-header' } };
  const live = { sessions, visibleUnread: rows => rows.filter(s => unread.includes(s.id)), onChange() {} };
  const win = {
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    document: { documentElement: root, readyState: 'complete', addEventListener() {} },
    addEventListener() {}, dispatchEvent: e => events.push(e.type), Event: class { constructor(type) { this.type = type; } },
    requestAnimationFrame: () => 1, setTimeout: () => 0, MutationObserver: class { observe() {} },
    WizLive: live, innerWidth: 390, innerHeight: 844,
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

test('switch off: nothing is tagged, the orb hold stays the shell\'s own', () => {
  const { api, store } = load({ on: false });
  assert.equal(api.on(), false);
  assert.equal(api.tag('wizard_1_abc', 'wizard-calendar'), false);
  assert.equal(store.size, 0, 'nothing written');
  assert.equal(api.holdHere(), false);
});

test('the long press offers AI chats first, then the other agents', () => {
  const { api } = load();
  api.attach({ wins: () => [], front: () => ({ wid: 'w1', app: 'wizard-calendar', name: 'Calendar' }), agents: () => [{ id: 'ops', label: 'Ops' }] });
  assert.equal(api.holdHere(), true, 'in front of an app the hold is the target picker');
  assert.deepEqual(JSON.parse(JSON.stringify(api.routeTargets().map(t => [t.label, t.agent]))), [['AI chats', ''], ['Ops', 'ops']]);
  api.attach({ wins: () => [], front: () => null });
  assert.equal(api.holdHere(), false, 'not in front of an app: the hold is unchanged');
});
