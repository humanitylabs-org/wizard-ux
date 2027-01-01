// Reply to one linked task inside its chat (wizard-ux issue 3378). Runs the
// real core/chats-tasklinks.js with the real drafts store (core/chat-kit.js). The whole walk in both shells is
// tests/qa-task-replies.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { block, runRecording } from './fixtures/source-slice.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const CHATS = read('web/core/chats.js'), cut = (from, to) => CHATS.slice(CHATS.indexOf(from), CHATS.indexOf(to, CHATS.indexOf(from)));
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', T = 1.8e12;
const iso = ms => new Date(ms).toISOString(), tick = () => new Promise(r => setTimeout(r, 0));
const task = (id, title, status, text, replies = [{ reply: 'm4', at: iso(T) }]) => ({ id, title, completed: false, status, replies, work: { now: { status, text, at: iso(T) }, earlier: [] } });
const turns = [{ u: { text: 'Hi', at: T - 9e5 }, a: { id: 'm2', text: 'Hello', at: T - 8e5 } }, { u: { text: 'Two things', at: T - 5e3 }, a: { id: 'm4', text: 'Line two.', at: T } }];

function box({ agents = {}, tasks = [task(A, 'Welcome line', 'ready_for_review', 'Which line?'), task(B, 'Setup screen', 'working', 'Trying 150%')] } = {}) {
  const store = {}, st = { status: 200, tasks, asked: [], toasts: [], down: false };
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, setInterval: () => 1, AbortController, Date, URL, Intl, crypto: globalThis.crypto, WeakSet, Map,
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { documentElement: { dataset: { tweaks: 'wizard/projects' } }, addEventListener() {} }, addEventListener() {}, dispatchEvent() {}, navigator: {}, location: { href: 'https://box.test/', origin: 'https://box.test' },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    fetch: async url => { st.asked.push(url); if (st.down) throw new Error('offline'); return { ok: st.status === 200, status: st.status, json: async () => ({ tasks: st.tasks }) }; } });
  ctx.window = ctx.globalThis = ctx; ctx.WizCanOpen = id => id === 'tasks';
  vm.runInContext(read('web/core/chat-kit.js'), ctx); vm.runInContext(read('web/core/chats-tasklinks.js'), ctx);
  const KIT = ctx.WosChat, W = { w1: { id: 'w1', thread: 'c1' } }, CH = { w1: { draft: '', files: [], turns } }, ch = id => CH[id];
  const el = { w1: { dataset: {}, querySelector: () => null, getClientRects: () => [1] } }, rec = { sid: '' }, painted = [], toast = (_, t) => st.toasts.push(t);
  // The shell's own draft helpers, as core/chats.js has them, over the real store.
  Object.assign(ctx, { W, CH, ch, KIT, INC: null, PREVIEW: {}, fileUrl: id => '/f/' + id, winAgent: () => '', chanDraftKey: () => '', elOf: id => el[id] || null, toast });
  const { draftKey, loadDraft, saveDraft, setDraft } = vm.runInContext(`(() => { ${cut('  const draftKey = w =>', '\n  function saveDraft(wid)')}\n${cut('  function saveDraft(wid)', '\n')}\n${cut('  function setDraft(', '\n  }\n')}\n}\nreturn { draftKey, loadDraft, saveDraft, setDraft }; })()`, ctx);
  const TL = ctx.WizCore.taskLinks = ctx.WizCore.chatsParts.tasklinks({ H: { recordingFor: () => rec.sid }, CH, ch, chanFace: n => ({ label: n }), clip: (s, n) => String(s).slice(0, n), elOf: id => el[id] || null, esc: KIT.esc, isWorking: () => false, jumpToMessage() {}, KIT, loadDraft, saveDraft, OUTBOX: null,
    LIVE: { agentOf: sid => agents[sid] || '', session: () => null }, renderThreadLive(w) { painted.push(w.id); }, renderThreadNow() {}, toast, W });
  loadDraft(W.w1);
  const tap = (sel, data = {}) => TL.click({ target: { closest: s => s === sel ? { dataset: data } : null } }, W.w1);
  const type = t => { CH.w1.draft = t; saveDraft('w1'); }, text = key => KIT.drafts.get(key).text;
  const show = async () => { TL.links(W.w1, turns); await tick(); await tick(); return TL.links(W.w1, turns); };
  return { painted, TL, KIT, W, CH, st, tap, type, show, store, ctx, rec, text, draftKey, loadDraft, saveDraft, setDraft };
}
const open = (b, id) => b.tap('[data-tlopen]', { tlopen: id });

test('an older Tasks (no links read): no links, and “Reply to task” stays a quoted reply in the chat', async () => {
  const b = box(); b.st.status = 404; const quote = { key: 'tasks:' + A, title: 'Welcome line', message: 'Which line?' };
  assert.equal(b.TL.take('c1', quote), true); await tick(); await tick();
  assert.equal(b.TL.boxKey(b.W.w1), ''); assert.equal(b.TL.reply('c1'), null); assert.equal(b.KIT.drafts.get('direct:c1').reply?.title, 'Welcome line');
  assert.equal(await b.show(), null); assert.deepEqual(b.st.toasts, []);
});

test('the quoted fallback is only for a Tasks that never had links, and never replaces a waiting quote unasked', async () => {
  // It answered once: a later 404 is "no access", and nothing of the task moves to the general chat.
  const b = box(); await b.show(); const quote = { key: 'tasks:' + A, title: 'Welcome line', message: 'Which line?' };
  b.TL.take('c1', quote, true); await tick(); await tick(); b.st.status = 404; b.TL.take('c1', quote, true); await tick(); await tick();
  assert.equal(b.KIT.drafts.get('direct:c1').reply, null); assert.equal(b.TL.boxKey(b.W.w1), `task:${A}:c1`);
  const c = box(); c.st.status = 404; c.KIT.drafts.setReply('direct:c1', { key: 'wisdom:1', title: 'A passage', message: 'x' });
  c.TL.take('c1', quote); await tick(); await tick(); assert.equal(c.KIT.drafts.get('direct:c1').reply.title, 'A passage');
  // While his voice is being recorded for the task, the box stays where the recording goes.
  const d = box(); d.st.status = 404; d.TL.take('c1', quote, true); d.rec.sid = 'c1'; await tick(); await tick();
  assert.equal(d.TL.boxKey(d.W.w1), `task:${A}:c1`);
});

test('the links stand on the reply they came from, by its id, named and with their own status', async () => {
  const b = box(), l = await b.show();
  assert.equal(l.size, 1); const html = l.get(turns[1]);
  assert.match(html, /Welcome line<\/b><span>Ready for review/); assert.match(html, /Setup screen<\/b><span>Working/); assert.ok(html.indexOf(A) < html.indexOf(B));
  // A record with no reply id goes to the first reply from its moment on, never to a title that matches.
  b.st.tasks = [task(A, 'Hello', 'working', 'x', [{ at: iso(T - 85e4) }])]; const c = box({ tasks: b.st.tasks }), m = await c.show(); assert.ok(m.get(turns[0]) && !m.get(turns[1]));
  // A reply older than what is loaded of the chat: on no other reply.
  const d = box({ tasks: [task(A, 'Old', 'working', 'x', [{ reply: 'm0', at: iso(T - 9e6) }])] }); assert.equal(await d.show(), null);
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
    const left = [...b.TL.links(b.W.w1, more).values()].join(''); assert.ok(!left.includes('data-tlopen') && !/Welcome|Which line/.test(left), 'only a way back to his own words'); assert.equal(b.TL.panel(b.W.w1, null).html, ''); assert.equal(b.TL.refuse('c1', b.TL.reply('c1')), true); assert.match(b.st.toasts[0], /no longer available/);
    assert.ok(!b.TL.label(b.TL.reply('c1')).includes('Welcome line')); assert.equal(b.CH.w1.draft, 'Keep 2'); b.TL.clear(b.W.w1); assert.equal(b.TL.refuse('c1', b.TL.reply('c1')), false);
  }
  const b = box(); await b.show(); open(b, A); b.st.down = true; b.TL.links(b.W.w1, turns.slice(0, 1)); await tick(); await tick();
  assert.equal(b.TL.refuse('c1', b.TL.reply('c1')), false); assert.ok(b.TL.links(b.W.w1, turns));
});

test('Reply to task from the Tasks app opens on that task; a plain open is the general chat unless words wait', async () => {
  const b = box(); assert.equal(b.TL.take('c1', { key: 'wisdom:' + A, title: 'x' }), false);
  assert.equal(b.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }), true); b.TL.opened('w1', 'c1'); assert.equal(b.TL.target('c1').id, B);
  b.TL.opened('w1', 'c1'); assert.equal(b.TL.target('c1'), null);
  b.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }); b.TL.opened('w1', 'c1'); b.type('half a thought'); b.TL.opened('w1', 'c1'); assert.equal(b.TL.target('c1').id, B);
});

test('Edit on an unsent message puts the box back where it was written', async () => {
  const b = box(); await b.show(); open(b, B); b.type('half a thought'); const r = { key: 'task:' + A, title: 'Welcome line' };
  const key = b.TL.back('c1', r); assert.equal(key, `task:${A}:c1`); b.KIT.drafts.set(key, 'Keep 2', []); b.TL.show('c1', r);
  assert.equal(b.TL.boxKey(b.W.w1), key); assert.equal(b.CH.w1.draft, 'Keep 2'); assert.equal(b.text(`task:${B}:c1`), 'half a thought');
  assert.equal(b.TL.back('c1', null), ''); assert.equal(b.TL.boxKey(b.W.w1), ''); assert.equal(b.CH.w1.draft, '');
});

test('the main agent, a host profile, a container and a restricted agent: the same links, asked for as that agent', async () => {
  for (const agent of ['', 'philosopher', 'boxed', 'locked']) {
    const b = box({ agents: { c1: agent } }), l = await b.show(); assert.ok(l.get(turns[1])); open(b, A); assert.equal(b.TL.reply('c1').key, 'task:' + A);
    assert.equal(b.st.asked[0], '/tasks/api/tasks/links?chat=c1' + (agent ? '&agent=' + agent : ''));
  }
});

test('a voice take for a task that went meanwhile is refused; one for the chat or a live task is not', async () => {
  const b = box(); await b.show(); open(b, A); const r = b.TL.reply('c1');
  assert.equal(b.TL.refuse('c1', r), false); b.st.tasks = b.st.tasks.slice(1);
  b.TL.links(b.W.w1, turns.slice(0, 1)); await tick(); await tick();
  assert.equal(b.TL.refuse('c1', r), true); assert.equal(b.TL.refuse('c1', null), false); assert.equal(b.TL.refuse('c1', { key: 'task:' + B }), false);
});


test('Reply to task on a chat read before the task was linked waits for the answer instead of calling it gone', async () => {
  const b = box({ tasks: [] }); await b.show(); b.st.tasks = [task(B, 'Setup screen', 'working', 'x')];
  b.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }); assert.equal(b.TL.refuse('c1', b.TL.reply('c1')), false); await tick(); await tick();
  assert.equal(b.TL.refuse('c1', b.TL.reply('c1')), false); assert.ok(b.TL.links(b.W.w1, turns)); assert.equal(b.st.asked.length, 2);
  // Opened again with nothing new in it: read again.
  b.TL.opened('w1', 'c1'); b.TL.links(b.W.w1, turns); assert.equal(b.st.asked.length, 3);
});

/* The one rule: a draft key looked up anywhere is the chat's own; a task's words leave only by its own Send, or by the
 * take pinned to it. Each case below runs the real reader (core/chats-send.js, core/chats-agentrows.js, core/chats.js)
 * with the box on a task that has words and a file, and the chat's own draft behind it. */
const KEY = `task:${A}:c1`, WORDS = 'Keep 2, but name the call.', OWN = 'for the chat';
async function onTask() {
  const b = box(), sent = []; await b.show(); b.type(OWN); open(b, A); b.CH.w1.files = [{ id: 'f1', name: 'a.png' }]; b.type(WORDS);
  const any = over => new Proxy(over, { get: (o, k) => k in o ? o[k] : () => undefined });
  Object.assign(b.ctx.document, { createElement: () => ({ setAttribute() {}, addEventListener() {} }), body: { appendChild() {} } });
  b.ctx.WizLive = null; for (const f of ['chats-send', 'chats-daily', 'chats-agentrows']) vm.runInContext(read(`web/core/${f}.js`), b.ctx);
  const live = { session: () => null, agentOf: () => '', cancelSend: null, chanDaily: { today: async () => ({ sessionId: 'c2' }), read() {}, state: () => null } };
  const OUTBOX = { fail: false, enqueue: async o => { if (OUTBOX.fail) throw new Error('full'); sent.push(o); return { id: 'o1', sessionId: o.sessionId, durable: true }; }, remove: async () => {} };
  const deps = { ch: id => b.CH[id], CH: b.CH, W: b.W, KIT: b.KIT, INC: null, H: {}, hosted: new Map(), keepThreadOpen: () => true, LIVE: live, OUTBOX, PEND: null, pendRef: f => f, chanDraftKey: () => '', winAgent: () => '', elOf: () => null, hasContent: (t, f = []) => !!t.trim() || f.length > 0,
    draftKey: b.draftKey, loadDraft: b.loadDraft, saveDraft: b.saveDraft, setDraft: b.setDraft, toast: (_, t) => b.st.toasts.push(t), dailyOn: () => true, chatVars: {}, leaveAfterSend: () => false, isWorking: () => false, joinWords: (x, y) => [x, y].filter(Boolean).join('\n') };
  deps.openChat = (wid, sid) => { b.saveDraft(wid); b.W[wid].thread = sid; b.loadDraft(b.W[wid]); rows.dailyClaim(b.W[wid], sid); };
  const rows = b.ctx.WizCore.chatsParts.agentrows(any(deps)); rows.bindLate?.({ elOf: () => null, hasContent: deps.hasContent });
  const send = b.ctx.WizCore.chatsParts.send(any({ ...deps, dailyTarget: rows.dailyTarget }));
  const kept = () => { assert.equal(b.text(KEY), WORDS); assert.deepEqual([...b.KIT.drafts.get(KEY).files].map(f => f.id), ['f1']); };
  return Object.assign(b, { send, rows, sent, live, OUTBOX, kept });
}

test('the chat’s own draft key never answers for a task: a take, a tapped pick, a put-back, Stop and Daily leave it alone', async () => {
  const cases = {
    'a take of the chat’s own box': b => { const t = b.send.takeComposer('w1', 'c1'); assert.equal(t.text, OWN); assert.equal(t.reply, null); assert.equal(b.CH.w1.draft, WORDS); b.kept(); t.putBack(); assert.equal(b.text('direct:c1'), OWN); },
    'a tapped pick': async b => { await b.send.sendChat('w1', 'Yes, please'); assert.equal(b.sent[0].text, 'Yes, please'); assert.equal(b.sent[0].files.length, 0); assert.equal(b.sent[0].reply, undefined); assert.equal(b.CH.w1.draft, WORDS); assert.equal(b.text('direct:c1'), OWN); },
    'a pick that could not be saved': async b => { b.OUTBOX.fail = true; await b.send.sendChat('w1', 'Yes, please'); assert.equal(b.text('direct:c1'), 'Yes, please\n' + OWN); },
    'Stop on a message of the chat': async b => { b.live.cancelSend = async () => ({ outcome: 'cancelled', items: [{ id: 'x', kind: 'reply', sessionId: 'c1', text: 'stopped' }] }); b.send.stopPendingSend(b.W.w1, 'c1', ''); await tick(); await tick(); assert.equal(b.text('direct:c1'), 'stopped\n' + OWN); },
    'Daily moving to a new day': async b => { b.W.w1.daily = { id: 'daily', agent: '' }; assert.equal(await b.rows.dailyTarget(b.W.w1), 'c2'); assert.equal(b.W.w1.thread, 'c2'); assert.equal(b.text('direct:c2'), OWN); assert.equal(b.text('direct:c1'), ''); },
    'words put into the chat’s box': b => { b.setDraft('w1', 'from elsewhere', []); assert.equal(b.text('direct:c1'), 'from elsewhere'); assert.equal(b.TL.boxKey(b.W.w1), ''); },
  };
  for (const [name, run] of Object.entries(cases)) { const b = await onTask(); await run(b); assert.equal(b.text(KEY), WORDS, name); b.kept(); }
});

test('a Send for a task carries that task, its words and its file, and leaves the chat’s draft; unsaved, it all goes back', async () => {
  const b = await onTask(), task = b.TL.reply('c1'); b.W.w1.daily = { id: 'daily', agent: '' }; // (also in a Daily chat: it stays in its own chat)
  b.OUTBOX.fail = true; await b.send.sendChat('w1', WORDS, undefined, null, { task }); b.kept(); assert.equal(b.CH.w1.draft, WORDS);
  b.OUTBOX.fail = false; await b.send.sendChat('w1', WORDS, undefined, null, { task });
  assert.equal(b.sent.length, 1); assert.equal(b.sent[0].sessionId, 'c1'); assert.equal(b.sent[0].reply.key, 'task:' + A); assert.equal(b.sent[0].files.length, 1);
  assert.equal(b.text(KEY), ''); assert.equal(b.text('direct:c1'), OWN); assert.equal(b.TL.boxKey(b.W.w1), KEY);
});

test('a take goes to the task the box was on when it started; until then the box stays there; every part of it names the task', async () => {
  const b = await onTask(), pinned = b.TL.pin({ thread: 'c1' }); assert.equal(pinned, KEY); b.rec.sid = 'c1';
  open(b, B); assert.equal(b.TL.leave(b.W.w1), false); assert.equal(b.TL.boxKey(b.W.w1), KEY); assert.match(b.st.toasts.at(-1), /voice note first/);
  assert.equal(b.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }), true); assert.equal(b.TL.boxKey(b.W.w1), KEY);
  b.rec.sid = ''; open(b, B); assert.equal(b.TL.boxKey(b.W.w1), `task:${B}:c1`); // moved while it is transcribed
  const seal = b.send.takeComposer('w1', 'c1', pinned); assert.equal(seal.text, WORDS); assert.equal(seal.reply.key, 'task:' + A); assert.equal(b.text('direct:c1'), OWN);
  seal.putBack(); b.kept(); assert.equal(b.CH.w1.draft, '');
  const again = b.send.takeComposer('w1', 'c1', pinned); await b.send.sendChat('w1', 'said', 'voice', null, { sid: 'c1', seal: again }); await b.send.sendChat('w1', 'the rest', 'voice', null, { sid: 'c1', seal: false, task: again.reply });
  assert.deepEqual(b.sent.map(x => x.reply.key), ['task:' + A, 'task:' + A]); assert.equal(b.sent[0].text, WORDS + '\n\nsaid'); assert.equal(b.sent[1].files.length, 0); assert.equal(b.text('direct:c1'), OWN);
});

test('no access answered while a second read was asked for: a failed second read brings nothing back', async () => {
  const b = box(); await b.show(); let n = 0;
  b.ctx.fetch = async () => { if (n++) throw new Error('offline'); return { ok: false, status: 403 }; };
  b.TL.links(b.W.w1, turns.slice(0, 1)); b.TL.links(b.W.w1, turns); for (let i = 0; i < 6; i++) await tick();
  assert.equal(n, 2); assert.equal(b.TL.links(b.W.w1, turns), null);
});

test('a phone take that ended outside the page (Android) still goes to the task it was started on', async () => {
  const b = await onTask(), sent = [], blob = { size: 5000 };
  const run = pin => runRecording(block(read('web/device.js'), '  async function sendTake(') + '\nthis.go = sendTake;', { WizCore: b.ctx.WizCore, handledTakes: new Set(), DEV: () => ({}), W$: () => ({}), voiceKind: () => true, isDictation: () => false, readRecording: () => blob, releaseNativeCustody() {}, log() {}, toast() {},
    OUTBOX: { load: async () => {}, nativeItem: () => null, enqueue: async o => { sent.push(o); return { id: 'o', durable: true }; } }, window: { __wosReplyTake: () => pin, WosModels: { voiceRoute: () => null }, WizConfig: { owner: () => '' } } }).go({ id: 't1', bytes: 5000 }, 'recovered');
  await run({ wid: 'w1', sid: 'c1', box: KEY }); await run({ wid: 'w1', sid: 'c1' });
  assert.equal(sent[0].sessionId, 'c1'); assert.equal(sent[0].reply.key, 'task:' + A); assert.equal(sent[1].reply, undefined);
});

test('a read that began before “Reply to task” does not speak for that task; a repeat answer still says it is gone', async () => {
  const b = box({ tasks: [] }), answers = []; b.ctx.fetch = () => new Promise(r => answers.push(tasks => r({ ok: true, status: 200, json: async () => ({ tasks }) })));
  const settle = async () => { for (let i = 0; i < 4; i++) await tick(); };
  b.TL.links(b.W.w1, turns); b.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }); answers[0]([]); await settle();
  assert.equal(b.TL.reply('c1').gone, false); answers[1]([task(B, 'Setup screen', 'working', 'x')]); await settle(); assert.equal(b.TL.reply('c1').gone, false);
  const c = box({ tasks: [] }); await c.show(); c.painted.length = 0; c.TL.take('c1', { key: 'tasks:' + B, title: 'Setup screen' }); await settle();
  assert.equal(c.TL.reply('c1').gone, true); assert.ok(c.painted.length, 'the label is drawn again');
});

test('a record that names a reply this chat does not hold, with no time, is on no reply', async () => {
  assert.equal(await box({ tasks: [task(A, 'Old', 'working', 'x', [{ reply: 'm0' }])] }).show(), null);
});

test('words waiting for a task that is gone, or whose reply is not loaded, always have a way back in the chat', async () => {
  const row = (b, l) => [...(l?.values() || [])].join('').match(/<button[^>]*data-tldraft="([^"]+)"[^>]*>.*?<b>(.*?)<\/b>(<em>Draft<\/em>)?/);
  const b = box(); await b.show(); open(b, A); b.type('Keep 2'); b.st.tasks = [task(B, 'Setup screen', 'working', 'x')]; b.TL.opened('w1', 'c1'); await b.show();
  b.TL.leave(b.W.w1); assert.equal(b.CH.w1.draft, ''); let r = row(b, b.TL.links(b.W.w1, turns)); assert.deepEqual([r[1], r[2], !!r[3]], [A, 'This task is no longer available', true]);
  b.tap('[data-tldraft]', { tldraft: A }); assert.equal(b.CH.w1.draft, 'Keep 2'); assert.equal(b.TL.reply('c1').gone, true);
  b.type(''); assert.equal(b.TL.hasDraft('c1'), false); assert.equal(row(b, b.TL.links(b.W.w1, turns)), null, 'emptied: the row goes');
  // Its reply is older than what is loaded: named, since it is still his to read.
  const c = box({ tasks: [task(A, 'Welcome line', 'working', 'x', [{ reply: 'm0', at: iso(T - 9e6) }])] }); c.KIT.drafts.set(KEY, 'Keep 2', []); await c.show(); r = row(c, c.TL.links(c.W.w1, turns)); assert.equal(r[2], 'Welcome line');
  // Before the first answer nothing is claimed.
  const d = box(); d.KIT.drafts.set(`task:${B}:c1`, 'x', []); d.st.tasks = []; assert.equal(d.TL.links(d.W.w1, turns), null); assert.ok(row(d, await d.show())); assert.ok(d.painted.length);
});

test('an Edit the chat’s own draft refuses leaves the box on its task', async () => {
  const b = await onTask(); assert.equal(b.TL.back('c1', null), 'direct:c1'); assert.equal(b.TL.boxKey(b.W.w1), KEY); assert.equal(b.CH.w1.draft, WORDS);
});

test('the task’s id rides with the message and is not shown on its card', async () => {
  const b = box(); await b.show(); open(b, A); const r = b.TL.reply('c1'); assert.match(r.message, /Task id: /); assert.ok(b.KIT.reply.preview(r).includes('Which line?')); assert.doesNotMatch(b.KIT.reply.preview(r), /Task id/);
  assert.equal(b.KIT.reply.preview({ message: 'Task id: ' + A }), '');
});

// Show the reply, with the task's view closing over the messages in the same moment: the landing is the reading place
// before any layout change can put the old one back. A glide moves the place itself as it scrolls.
test('a jump that lands at once is the reading place; for a task it is the reply’s first line with its links', async () => {
  const src = readFileSync(new URL('../web/core/chats-tracker.js', import.meta.url), 'utf8'), body = src.slice(src.indexOf('  async function jumpToMessage'), src.indexOf('  function replyBubble'));
  const jump = async (a, top, calm = false) => {
    const said = [], frames = [], head = { getBoundingClientRect: () => ({ bottom: 60 }) }, msgs = { scrollTop: 500, getBoundingClientRect: () => ({ top: 60 }), scrollTo: o => said.push(['scroll', o.top, o.behavior]), closest: () => ({ querySelector: q => q === '.ch-head' ? head : null }) };
    const links = { matches: q => q === '.ch-tasklinks', getBoundingClientRect: () => ({ top: top - 50 }) };
    const node = { isConnected: true, previousElementSibling: links, getBoundingClientRect: () => ({ top }), closest: () => msgs, scrollIntoView: o => said.push(['view', o.block, o.behavior]) };
    const ctx = vm.createContext({ W: { w1: { id: 'w1', thread: 's1' } }, ch: () => ({ turns: [{ u: { id: 'm1', at: 1 }, a: { id: 'm2', at: 2 } }] }), elOf: () => ({ querySelector: () => node }), PW: { landAt: (id, n) => said.push(['place', n === node]) }, PAGE: 40, CSS: { escape: String },
      scrollBox: () => msgs, threadViewportTop: (nb, base) => base, innerHeight: 800, matchMedia: () => ({ matches: calm }), requestAnimationFrame: f => frames.push(f), toast() {}, renderThread() {} });
    assert.equal(await vm.runInContext(`${body}; jumpToMessage`, ctx)('w1', { message_id: 'm2', at: 2, ...a }), true); frames.shift()(); return said;
  };
  assert.deepEqual(await jump({ top: true }, 400), [['scroll', 500 + 350 - 60 - 8, 'auto'], ['place', true]]);
  assert.deepEqual(await jump({}, 4000), [['view', 'center', 'auto'], ['place', true]], 'a quoted message far away');
  assert.deepEqual(await jump({}, 500), [['view', 'center', 'smooth']], 'a near one glides');
  assert.deepEqual(await jump({}, 500, true), [['view', 'center', 'auto'], ['place', true]]);
});
