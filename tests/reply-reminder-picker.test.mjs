// Set a reminder opens a date and time picker (wizard-ux issue 3230, switch wizard/reminder-picker).
// Runs the real chat-kit.js + action-cards.js (the tap and the row) and the real scheduled-reminders.js picker on
// mini-dom (tests/fixtures/s2-boom-picker.mjs). Browser: tests/qa-reply-reminder-picker.cjs.
import { modelContext } from './fixtures/chats-list-model.mjs';
import { boomerang, openRemind } from './fixtures/s2-boom-picker.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const GROUP = (group, ...b) => `[WIZARD_BUTTONS_V1]${JSON.stringify({ group, buttons: b.map(([id, label]) => ({ id, label })) })}[/WIZARD_BUTTONS_V1]`;
const REPLY = `How would you like to follow up on the draft?\n${GROUP('Review the draft', ['task', 'Add a task'], ['remind', 'Set a reminder'])}`;
const TWO = `Two things.\n${GROUP('Desk', ['grid', 'Grid'], ['list', 'List'])}\n${GROUP('Review the draft', ['task', 'Add a task'], ['remind', 'Set a reminder'])}`;
const rowsOf = content => [{ role: 'user', timestamp: 1, content: 'I finished the draft' }, { id: 41, role: 'assistant', timestamp: 2, content }];
const storage = (m = new Map()) => ({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) });

function world({ on = true, store = storage(), reply = REPLY, agent = '' } = {}) {
  const rows = rowsOf(reply), groups = [...reply.matchAll(/"group":"([^"]+)"/g)].map(m => m[1]);
  const docEl = { dataset: { tweaks: on ? 'wizard/reminder-picker' : '' } }, opened = [];
  const ctx = { URL, Intl, Date, JSON, Promise, Map, Set, navigator: {}, setTimeout, clearTimeout, CSS: { escape: s => String(s) },
    location: { origin: 'https://box.example', href: 'https://box.example/wizard-os-home/' },
    document: { documentElement: docEl, activeElement: null, visibilityState: 'visible', addEventListener() {}, querySelector() { return null; }, querySelectorAll: () => [] },
    addEventListener() {}, localStorage: store, WosBoomerang: { remind: o => { opened.push(o); return true; } } };
  ctx.window = ctx; modelContext(ctx); vm.createContext(ctx);
  vm.runInContext(read('web/core/chat-kit.js'), ctx); vm.runInContext(read('web/core/action-cards.js'), ctx);
  const sent = [], toasts = [], c = { sid: 's1', agent, send: async t => { sent.push(t); return { id: 'ob' }; }, repaint() {}, toast: (i, t) => toasts.push(t) };
  // The reply's rows on screen, as core/chats-bind.js hands a tap to replyTap.
  const el = { querySelectorAll: q => q === '.ch-rb[data-rb-group]' ? boxes : [] };
  const boxes = groups.map(group => ({ dataset: { rbMsg: '41', rbGroup: group }, classList: { contains: k => k === 'ch-rb' }, closest: q => q === '.msg' ? el : null }));
  const tap = (id, label, group = 'Review the draft') => ctx.WosActionCards.replyTap({ dataset: { rb: id }, textContent: label, disabled: false, getAttribute: () => 'false', closest: q => q === '.ch-rb' ? boxes.find(b => b.dataset.rbGroup === group) : null }, c);
  const draw = () => { const [tn] = ctx.WosChat.parseRows(rows); return ctx.WosActionCards.replyHtml(tn.a.btext, tn.a.buttons, s => `<p>${s}</p>`, ctx.WosActionCards.replyPicks([tn], 's1')); };
  return { opened, sent, toasts, tap, draw, docEl };
}
const flush = () => new Promise(r => setTimeout(r, 0));

test('switch on: Set a reminder opens the picker with the ask as its text and sends nothing; set once, the row shows the time', async () => {
  const store = storage(), w = world({ store });
  assert.equal(w.tap('remind', 'Set a reminder'), true);
  await flush();
  assert.equal(w.sent.length, 0, 'opening sends no chat reply');
  assert.equal(w.opened.length, 1, 'the picker opened');
  assert.equal(w.opened[0].sessionId, 's1'); assert.equal(w.opened[0].text, 'Review the draft', 'the reminder text from the original action');
  assert.equal(w.opened[0].agent, '', 'main: the window\'s own route');
  // Cancel = the picker closes without onSet: the row is exactly as before
  const before = w.draw();
  assert.doesNotMatch(before, /Reminder set|ch-rb picked|aria-pressed="true"/, 'the original choices unchanged');
  w.opened[0].onSet({ id: 'job-1', due_at: '2099-01-02T22:30:00.000Z', timezone: 'America/Los_Angeles', label: 'Fri, Jan 2, 14:30' });
  const after = w.draw();
  assert.match(after, /<div class="ch-rb picked"/, 'the ask counts as answered');
  assert.match(after, /aria-pressed="true">✓ Set a reminder<\/button>/);
  assert.match(after, /<p class="ch-rb-line ch-rb-remind" role="status">Reminder set · Fri, Jan 2, 14:30<\/p>/, 'shows the scheduled time');
  assert.deepEqual(w.toasts, ['Reminder set · Fri, Jan 2, 14:30']);
  // a second tap makes no second reminder
  w.tap('remind', '✓ Set a reminder'); await flush();
  assert.equal(w.opened.length, 1, 'no second picker'); assert.equal(w.sent.length, 0);
  assert.match(w.toasts.at(-1), /^Reminder already set · /);
  // kept on this device: a reload draws it again; with the switch off, the row is as before
  assert.match(world({ store }).draw(), /Reminder set · Fri, Jan 2, 14:30/, 'kept after a reload');
  assert.equal(world({ store, on: false }).draw(), before, 'switch off: the row as before');
  // other reply buttons unchanged: Add a task is sent as an answer
  w.tap('task', 'Add a task'); await flush();
  assert.equal(w.sent.length, 1); assert.match(w.sent[0], /^Tapped Add a task · Review the draft\n\[WIZARD_TAPS_V1\]/);
});

test('a routed window hands its own agent to the picker (main and a routed agent can share one thread id)', async () => {
  for (const agent of ['host', 'container', 'restricted', '']) {
    const w = world({ agent }); w.tap('remind', 'Set a reminder'); await flush();
    assert.equal(w.opened[0].agent, agent, agent || 'main');
  }
});

test('a reminder on the last open ask sends the reply\'s waiting answers (without the reminder); the counts include it', async () => {
  const w = world({ reply: TWO });
  w.tap('grid', 'Grid', 'Desk'); await flush();
  assert.equal(w.sent.length, 0, 'the other ask is open: the pick waits');
  assert.match(w.draw(), /1 of 2 answered/);
  w.tap('remind', 'Set a reminder'); await flush();
  assert.equal(w.sent.length, 0, 'opening the picker sends nothing');
  w.opened[0].onSet({ id: 'job-1', label: 'Fri, Jan 2, 14:30' }); await flush();
  assert.equal(w.sent.length, 1, 'all asks answered: the waiting answer goes');
  assert.match(w.sent[0], /^Tapped Grid · Desk\n\[WIZARD_TAPS_V1\]/); assert.doesNotMatch(w.sent[0], /reminder/i, 'the reminder is not in it');
  // a reminder first, then the other ask: that answer goes at once, as for any last open ask
  const v = world({ reply: TWO }); v.tap('remind', 'Set a reminder'); await flush(); v.opened[0].onSet({ id: 'job-2', label: 'Fri, Jan 2, 14:30' });
  assert.equal(v.sent.length, 0);
  assert.doesNotMatch(v.draw(), /answered/, 'no waiting note: nothing waits');
});

test('switch off: Set a reminder is sent to the agent as before and no picker opens', async () => {
  const w = world({ on: false });
  w.tap('remind', 'Set a reminder'); await flush();
  assert.equal(w.opened.length, 0, 'no picker');
  assert.equal(w.sent.length, 1); assert.match(w.sent[0], /^Tapped Set a reminder · Review the draft\n/);
});

test('the picker: quick times and the same date, time and time zone controls; Set reminder posts ONE remind job for this thread, never a Snooze', async () => {
  const posts = [], defers = [];
  const fetch = async (url, init = {}) => { if (init.method === 'POST') { const b = JSON.parse(init.body); posts.push({ url, b }); return { ok: true, status: 201, json: async () => ({ id: 'job-' + posts.length, ...b }) }; } return { ok: true, status: 200, json: async () => ({ schedules: [] }) }; };
  // [agentOf's answer, the window's route handed in, the job's agent]
  for (const [pinned, route, agent] of [['', undefined, ''], ['host', undefined, 'host'], ['host', '', ''], ['', 'container', 'container']]) {
    posts.length = 0;
    const b = boomerang({ fetch, WizLive: { defer: async id => { defers.push(id); return true; }, session: id => ({ id }), agentOf: () => pinned } }), set = [];
    const { form, text } = openRemind(b, { sessionId: 's1', agent: route, text: 'Review the draft', onSet: r => set.push(r) });
    for (const w of ['Set a reminder', 'Review the draft', 'Later today', 'Tomorrow', 'Date', 'Time', 'Time zone', 'Cancel', 'Set reminder']) assert.ok(text.includes(w), w);
    assert.doesNotMatch(text, /Someday|Other date|come back|Add a note/, 'a reminder, not a snooze');
    assert.ok(form.querySelector('[data-boom-calendar]') && form.querySelector('[name="timezone"]'), 'the Snooze calendar and time zone controls');
    // a past time is refused
    form.querySelector('[name="timezone"]').value = 'Asia/Bangkok'; form.querySelector('[name="date"]').value = '2020-01-02'; form.querySelector('[name="time"]').value = '09:00';
    await form.onsubmit({ preventDefault() {} });
    assert.equal(posts.length, 0, 'nothing scheduled for a past time'); assert.match(form.querySelector('.boom-error').textContent, /future/);
    form.querySelector('[name="date"]').value = '2099-01-02';
    await form.onsubmit({ preventDefault() {} });
    assert.equal(posts.length, 1, 'exactly one reminder');
    assert.equal(posts[0].url, '/wizard/v1/schedules');
    assert.deepEqual({ ...posts[0].b, when: { ...posts[0].b.when } }, { name: 'Reminder · Review the draft', kind: 'remind', when: { once: '2099-01-02T02:00:00.000Z' }, timezone: 'Asia/Bangkok', thread: 's1', prompt: 'Review the draft', ...(agent ? { agent } : {}) });
    assert.equal(set.length, 1); assert.equal(set[0].id, 'job-1'); assert.match(set[0].label, /2 Jan|Jan 2/); assert.match(set[0].label, /09:00/);
    assert.equal(b.doc.querySelector('.boom-sheet'), null, 'closed');
    assert.deepEqual(b.events.filter(e => /snooze|boomerang-set/.test(e)), [], 'no Snooze events');
  }
  assert.deepEqual(defers, [], 'the chat is never snoozed');
  // a slow save keeps its reply group busy: a dismissed picker's save and a new picker never make two
  const slow = [], never = new Promise(() => {}), b2 = boomerang({ fetch: (url, init = {}) => init.method === 'POST' ? (slow.push(url), never) : fetch(url, init) });
  const { form } = openRemind(b2, { sessionId: 's1', key: 'k1', text: 'Review the draft' });
  form.querySelector('[name="date"]').value = '2099-01-02'; form.querySelector('[name="time"]').value = '09:00';
  void form.onsubmit({ preventDefault() {} }); await flush();
  b2.B.close();
  assert.equal(b2.B.remind({ sessionId: 's1', key: 'k1', text: 'Review the draft' }), false, 'no second picker while it saves');
  assert.equal(slow.length, 1);
  assert.equal(b2.B.remind({ sessionId: 's1', key: 'k2', text: 'Another ask' }), true, 'another ask still opens');
  // no text: nothing opens
  const b = boomerang({ fetch }); assert.equal(b.B.remind({ sessionId: 's1', text: '  ' }), false);
});
