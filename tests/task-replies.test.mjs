// Reply to one linked task inside its chat (wizard-ux issue 3378, switch wizard/task-replies, off by default). Runs the
// real core/chats-tasklinks.js with the real drafts store (core/chat-kit.js). The whole walk in both shells is
// tests/qa-task-replies.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', T = 1.8e12;
const iso = ms => new Date(ms).toISOString(), tick = () => new Promise(r => setTimeout(r, 0));
const task = (id, title, status, text, replies = [{ reply: 'm4', at: iso(T) }]) => ({ id, title, completed: false, status, replies, work: { now: { status, text, at: iso(T) }, earlier: [] } });
const turns = [{ u: { text: 'Hi', at: T - 9e5 }, a: { id: 'm2', text: 'Hello', at: T - 8e5 } }, { u: { text: 'Two things', at: T - 5e3 }, a: { id: 'm4', text: 'Line two.', at: T } }];

function box({ on = true, agents = {}, tasks = [task(A, 'Welcome line', 'ready_for_review', 'Which line?'), task(B, 'Setup screen', 'working', 'Trying 150%')] } = {}) {
  const store = {}, st = { status: 200, tasks, asked: [], toasts: [], down: false };
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, setInterval: () => 1, AbortController, Date, URL, Intl, crypto: globalThis.crypto, WeakSet, Map,
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { documentElement: { dataset: { tweaks: on ? 'wizard/projects wizard/task-replies' : 'wizard/projects' } }, addEventListener() {} }, addEventListener() {}, dispatchEvent() {}, navigator: {}, location: { href: 'https://box.test/', origin: 'https://box.test' },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    fetch: async url => { st.asked.push(url); if (st.down) throw new Error('offline'); return { ok: st.status === 200, status: st.status, json: async () => ({ tasks: st.tasks }) }; } });
  ctx.window = ctx.globalThis = ctx; ctx.WizCanOpen = id => id === 'tasks';
  vm.runInContext(read('web/core/chat-kit.js'), ctx); vm.runInContext(read('web/core/chats-tasklinks.js'), ctx);
  const KIT = ctx.WosChat, W = { w1: { id: 'w1', thread: 'c1' } }, CH = { w1: { draft: '', files: [], turns } }, ch = id => CH[id];
  let TL; // the shell's own three draft helpers (core/chats.js), over the real store
  const key = w => TL.box(w.thread), loadDraft = w => { const d = KIT.drafts.get(key(w)); Object.assign(ch(w.id), { draftFor: key(w), draft: d.text, files: d.files }); };
  const saveDraft = id => { const c = ch(id); if (c.draftFor === key(W[id])) KIT.drafts.set(c.draftFor, c.draft, c.files); };
  TL = ctx.WizCore.chatsParts.tasklinks({ CH, ch, chanFace: n => ({ label: n }), clip: (s, n) => String(s).slice(0, n), elOf: () => null, esc: KIT.esc, isWorking: () => false, jumpToMessage() {}, KIT, loadDraft, saveDraft, OUTBOX: null,
    LIVE: { agentOf: sid => agents[sid] || '', session: () => null }, renderThreadLive() {}, renderThreadNow() {}, toast: (_, t) => st.toasts.push(t), W });
  loadDraft(W.w1);
  const tap = (sel, data = {}) => TL.click({ target: { closest: s => s === sel ? { dataset: data } : null } }, W.w1);
  const type = t => { CH.w1.draft = t; saveDraft('w1'); };
  const show = async () => { TL.links(W.w1, turns); await tick(); await tick(); return TL.links(W.w1, turns); };
  return { TL, KIT, W, CH, st, tap, type, show, store };
}
const open = (b, id) => b.tap('[data-tlopen]', { tlopen: id });

test('switch off: nothing is asked, drawn, handed over or targeted', async () => {
  const b = box({ on: false });
  assert.equal(await b.show(), null); assert.equal(b.st.asked.length, 0); assert.equal(open(b, A), false);
  assert.equal(b.TL.take('c1', { key: 'tasks:' + A, title: 'Welcome line' }), false); assert.equal(b.TL.box('c1'), 'direct:c1'); assert.equal(b.TL.reply('c1'), null); assert.equal(b.TL.panel(b.W.w1, null).html, '');
});

test('the links stand on the reply they came from, by its id, named and with their own status', async () => {
  const b = box(), l = await b.show();
  assert.equal(l.size, 1); const html = l.get(turns[1]);
  assert.match(html, /Welcome line<\/b><span>Ready for review/); assert.match(html, /Setup screen<\/b><span>Working/); assert.ok(html.indexOf(A) < html.indexOf(B));
  // A record with no reply id goes to the first reply from its moment on, never to a title that matches.
  b.st.tasks = [task(A, 'Hello', 'working', 'x', [{ at: iso(T - 85e4) }])]; const c = box({ tasks: b.st.tasks }), m = await c.show(); assert.ok(m.get(turns[0]) && !m.get(turns[1]));
});

test('one box, a draft of its own for each task and for the chat; × gives the chat back unsent', async () => {
  const b = box(); await b.show(); b.type('for the chat');
  open(b, A); assert.equal(b.CH.w1.draft, ''); b.type('Keep 2, but name the call.'); b.CH.w1.files = [{ id: 'f1', name: 'a.png' }]; b.type(b.CH.w1.draft);
  open(b, B); assert.equal(b.CH.w1.draft, ''); assert.equal(b.CH.w1.files.length, 0); b.type('Also try 200%');
  open(b, A); assert.equal(b.CH.w1.draft, 'Keep 2, but name the call.'); assert.equal(b.CH.w1.files.length, 1);
  assert.equal(b.TL.clear(b.W.w1), true); assert.equal(b.CH.w1.draft, 'for the chat'); assert.equal(b.CH.w1.files.length, 0);
  assert.equal(b.KIT.drafts.get(`task:${A}:c1`).text, 'Keep 2, but name the call.'); assert.equal(b.KIT.drafts.get(`task:${B}:c1`).text, 'Also try 200%'); assert.ok(b.TL.hasDraft('c1') && !b.TL.hasDraft('c2'));
});

test('a photo still uploading stays with the task it was added to', async () => {
  const b = box(); await b.show(); open(b, A); const tray = b.CH.w1.files = [{ key: 'k', name: 'a.png', uploading: true }];
  open(b, B); assert.equal(b.CH.w1.files.length, 0); assert.equal(b.CH.w1.chanTrays.get(`task:${A}:c1`), tray);
  open(b, A); assert.equal(b.CH.w1.files, tray, 'still on its way: the same tray, which the upload finishes into'); open(b, B);
  Object.assign(tray[0], { id: 'f1', uploading: false }); b.KIT.drafts.set(`task:${A}:c1`, '', tray); // (chats-attach.js saves a parked tray)
  b.type('x'); open(b, A); assert.equal(b.CH.w1.files.length, 1); assert.equal(b.CH.w1.files[0].id, 'f1');
});

test('the message names the exact task and reads back as a reply card', async () => {
  const b = box(); await b.show(); open(b, A); const r = b.TL.reply('c1'); assert.equal(r.key, 'task:' + A);
  const out = b.KIT.reply.attach('Keep 2.', r); assert.ok(out.startsWith('Keep 2.')); assert.ok(out.includes('Task id: ' + A) && !out.includes(B));
  const back = b.KIT.reply.split(out); assert.equal(back.text, 'Keep 2.'); assert.equal(back.reply.title, 'Welcome line');
});

test('a task that is gone, or no longer his to read, shows nothing and takes nothing; offline keeps what was read', async () => {
  for (const lose of [b => { b.st.tasks = []; }, b => { b.st.status = 403; }]) {
    const b = box(); await b.show(); open(b, A); b.type('Keep 2'); lose(b);
    const more = [...turns, { u: { text: 'x', at: T + 1 }, a: { id: 'm6', text: 'y', at: T + 2 } }]; b.TL.links(b.W.w1, more); await tick(); await tick();
    assert.equal(b.TL.links(b.W.w1, more), null); assert.equal(b.TL.panel(b.W.w1, null).html, ''); assert.equal(b.TL.refuse('c1'), true); assert.match(b.st.toasts[0], /no longer available/);
    assert.ok(!b.TL.label(b.TL.reply('c1')).includes('Welcome line')); assert.equal(b.CH.w1.draft, 'Keep 2'); b.TL.clear(b.W.w1); assert.equal(b.TL.refuse('c1'), false);
  }
  const b = box(); await b.show(); open(b, A); b.st.down = true; b.TL.links(b.W.w1, turns.slice(0, 1)); await tick(); await tick();
  assert.equal(b.TL.refuse('c1'), false); assert.ok(b.TL.links(b.W.w1, turns));
});

test('Reply to task from the Tasks app opens on that task; a plain open is the general chat unless words wait', async () => {
  const b = box(); assert.equal(b.TL.take('c1', { key: 'wisdom:' + A, title: 'x' }), false);
  assert.equal(b.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }), true); b.TL.opened('w1', 'c1'); assert.equal(b.TL.target('c1').id, B);
  b.TL.opened('w1', 'c1'); assert.equal(b.TL.target('c1'), null);
  b.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }); b.TL.opened('w1', 'c1'); b.type('half a thought'); b.TL.opened('w1', 'c1'); assert.equal(b.TL.target('c1').id, B);
});

test('Edit on an unsent message puts the box back where it was written', async () => {
  const b = box(); await b.show(); b.TL.back('c1', { key: 'task:' + A, title: 'Welcome line' }); assert.equal(b.TL.box('c1'), `task:${A}:c1`);
  b.TL.back('c1', null); assert.equal(b.TL.box('c1'), 'direct:c1');
});

test('the main agent, a host profile, a container and a restricted agent: the same links, asked for as that agent', async () => {
  for (const agent of ['', 'philosopher', 'boxed', 'locked']) {
    const b = box({ agents: { c1: agent } }), l = await b.show(); assert.ok(l.get(turns[1])); open(b, A); assert.equal(b.TL.reply('c1').key, 'task:' + A);
    assert.equal(b.st.asked[0], '/tasks/api/tasks/links?chat=c1' + (agent ? '&agent=' + agent : ''));
  }
});

test('a reply to a task never steers the run going on, however it is saved; other replies still do', () => {
  const src = read('web/outbox.js').split('\n'), line = t => { const l = src.find(x => x.includes(t)); assert.ok(l, t); return l; };
  // Made (typed, or an orb take staged before it is transcribed, which a reload sends as it was made), and enqueued.
  const made = o => vm.runInNewContext(`${line('const forTask =')}\n(o => (${/steerRunId: (o\.meetingEventId[^,]*),/.exec(line("steerRunId: o.meetingEventId"))[1]}))(o)`, { o });
  const sent = it => { vm.runInNewContext(`${line('const forTask =')}\n${line("(forTask(it.reply) ||")}`, { it, window: {} }); return it.steerRunId; };
  for (const run of [made, sent]) {
    const base = { kind: 'reply', steerRunId: 'r1' };
    assert.equal(run({ ...base, reply: { key: 'task:' + A } }), ''); assert.equal(run({ ...base, reply: { key: 'tasks:' + A } }), 'r1'); assert.equal(run({ ...base }), 'r1');
  }
});

test('a voice take for a task that went meanwhile is refused; one for the chat or a live task is not', async () => {
  const b = box(); await b.show(); open(b, A); const r = b.TL.reply('c1');
  assert.equal(b.TL.refuse('c1', r), false); b.st.tasks = b.st.tasks.slice(1);
  b.TL.links(b.W.w1, turns.slice(0, 1)); await tick(); await tick();
  assert.equal(b.TL.refuse('c1', r), true); assert.equal(b.TL.refuse('c1', null), false); assert.equal(b.TL.refuse('c1', { key: 'task:' + B }), false);
});

test('Stop puts a message back in the box it was written in, whatever the box is on now', async () => {
  const b = box(); await b.show(); open(b, A);
  assert.equal(b.TL.boxFor('c1', null), 'direct:c1'); assert.equal(b.TL.boxFor('c1', { key: 'task:' + B }), `task:${B}:c1`); assert.equal(b.TL.boxFor('__new__', null), ''); assert.equal(box({ on: false }).TL.boxFor('c1', null), '');
});

test('Reply to task on a chat read before the task was linked waits for the answer instead of calling it gone', async () => {
  const b = box({ tasks: [] }); await b.show(); b.st.tasks = [task(B, 'Setup screen', 'working', 'x')];
  b.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }); assert.equal(b.TL.refuse('c1'), false); await tick(); await tick();
  assert.equal(b.TL.refuse('c1'), false); assert.ok(b.TL.links(b.W.w1, turns)); assert.equal(b.st.asked.length, 2);
  // Opened again with nothing new in it: read again.
  b.TL.opened('w1', 'c1'); b.TL.links(b.W.w1, turns); assert.equal(b.st.asked.length, 3);
});
