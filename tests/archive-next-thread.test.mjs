// James, 7 Nov 2026: on DESKTOP (Classic and AI apps) Archive on the open thread → next in this list;
// on the PHONE Archive returns to the chats list. Nothing else changes navigation. A thread opened from a link in another
// thread steps back to that thread instead, on both (James, 26 Nov 2026, issue 1902).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { withParts } from './fixtures/chats-parts.mjs'; // chats.js parts moved out verbatim (issue 1665)
const src = process.env.QA_REF ? execFileSync('git', ['show', process.env.QA_REF + ':web/core/chats.js'], { encoding: 'utf8' }) : withParts(readFileSync(new URL('../web/core/chats.js', import.meta.url), 'utf8'));
const slice = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };
function fixture({ ids = ['a', 'b', 'c'], open = 'b', keep = true, phone = !keep, after = 'stay', layout = null, pending = false, success = true, trail = [], drawn = true, beside = null } = {}) {
  const w = { id: 'qa', thread: open }, c = { trail, archiveOrder: ids }, toasts = [], calls = [], saved = [], fronts = [];
  const rows = new Map([...ids, 'outside-space', 'summary'].map(id => [id, { id, title: id }]));
  const section = {}, other = {};
  // drawn: the list's rows are on screen beside the chat (a narrow window shows the list or the chat: issue 2626)
  const box = () => drawn ? [{}] : [];
  const dom = [...ids.map(id => ({ dataset: { chopen: id }, closest: () => section, getClientRects: box })), { dataset: { chopen: 'outside-space' }, closest: () => other, getClientRects: box }];
  let resolve;
  const promise = pending ? new Promise(r => { resolve = r; }) : Promise.resolve(success);
  const no = () => {};
  const ctx = vm.createContext({
    W: { qa: w }, CH: { qa: c }, ch: () => c, H: { keepThreadOpen: keep, threadShown: no }, INC: null, PW: null,
    window: { WizCore: {}, WizConfig: { chatAfterAction: () => after }, WosSkinHost: { chatArchiveOrder: () => layout, chatListBeside: () => typeof beside === 'function' ? beside() : beside, chatListFront: () => fronts.push(w.thread), action: () => false } },
    PHONE: () => phone, rowOf: (_, id) => rows.get(id), owner: x => x, vib: no, ACT: { done: {}, file: {}, restore: {}, snooze: {}, unread: {} },
    followUpActive: s => !!s.followUp?.active, toast: (...x) => toasts.push(x), renderChats: no,
    LIVE: { archive: (id, opts) => { calls.push({ id, opts, painted: w.thread }); rows.get(id).archived = true; return promise.then(ok => { if (!ok) rows.get(id).archived = false; return ok; }); }, restore: id => { calls.push({ restore: id }); return Promise.resolve(true); }, markSeen: no, session: id => rows.get(id) },
    BOOM: () => ({ open: x => calls.push({ snooze: x.sessionId }), nextFor: no }),
    elOf: id => id.endsWith('::list') ? null : ({ querySelectorAll: () => dom }),
    saveDraft: () => saved.push(w.thread), closeRowSheet: no, closeSwipe: no, clearTimeout: no,
    save: no, loadDraft: no, listPlace: () => null, applyLayout: no, deskOf: x => x, closeHosted: () => false,
  });
  // The phone "After actions" setting (#1068) is read through the live keepThreadOpen() helper.
  if (src.includes('  const keepThreadOpen =')) vm.runInContext(slice('  const keepThreadOpen =', "  window.addEventListener('wos:boomerang-set'"), ctx);
  if (src.includes('  function archiveListOrder(')) vm.runInContext(slice('  function archiveListOrder(', '  async function threadAct('), ctx);
  vm.runInContext(slice('  async function threadAct(', '  /* Threads and alerts share') + slice('  function openChat(', '  /* Unified Chats:') + slice('  function chatsBack(', '  const PHONE = ()'), ctx);
  return { w, c, rows, toasts, calls, saved, fronts, act: (id = open, a = 'done') => ctx.threadAct('qa', id, a), back: () => ctx.threadBack(w), finish: ok => resolve(ok) };
}
// keep = desktop host; after = the phone "After actions" setting. Desktop Archive advances under both settings.
for (const after of ['stay', 'list']) {
  const label = `desktop, after=${after}`;
  test(`middle → row below, Back → list (${label})`, async () => {
    const f = fixture({ after }); await f.act(); assert.equal(f.w.thread, 'c');
    assert.equal(f.calls[0].painted, 'c', 'paint precedes archive request');
    assert.deepEqual(f.saved, ['b']); assert.equal(f.toasts[0][1], 'Archived');
    f.back(); assert.equal(f.w.thread, null);
  });
  test(`last → row above; only → list (${label})`, async () => {
    const last = fixture({ open: 'c', after }); await last.act(); assert.equal(last.w.thread, 'b');
    const one = fixture({ ids: ['b'], after }); await one.act(); assert.equal(one.w.thread, null); assert.equal(one.c.trail.length, 0);
  });
  test(`non-open Archive, Restore, Snooze and File retain their previous navigation (${label})`, async () => {
    const non = fixture({ after }); await non.act('a'); assert.equal(non.w.thread, 'b');
    for (const action of ['restore', 'snooze', 'file']) {
      const f = fixture({ after }); await f.act('b', action); assert.equal(f.w.thread, 'b', action);
    }
  });
  // Phone (James, 7 Nov 2026): Archive on the open thread returns to the chats list, never the next chat.
  test(`phone Archive on the open thread returns to the list, never the next chat (after=${after})`, async () => {
    const f = fixture({ keep: false, after }); f.c.trail = []; await f.act();
    assert.equal(f.w.thread, null, 'chats list, not the next row'); assert.equal(f.calls[0].id, 'b');
    const non = fixture({ keep: false, after }); await non.act('a'); assert.equal(non.w.thread, 'b', 'non-open Archive changes nothing');
  });
  test(`Archive on a thread opened from a link in another thread steps back to it (after=${after})`, async () => {
    for (const keep of [true, false]) {
      const f = fixture({ keep, after, trail: ['summary'] }); await f.act();
      assert.equal(f.w.thread, 'summary', `${keep ? 'desktop' : 'phone'}: back to the linking thread`); assert.equal(f.calls[0].id, 'b', 'and it is archived');
      f.back(); assert.equal(f.w.thread, null, 'Back from there goes to the list');
    }
  });
}
test('held request paints immediately; late refusal restores row + toast, not navigation', async () => {
  const f = fixture({ keep: true, pending: true }); const work = f.act();
  assert.equal(f.w.thread, 'c'); assert.equal(f.rows.get('b').archived, true);
  // Backend is still unresolved here; no timers or polls are needed to observe the change.
  f.finish(false); await work;
  assert.equal(f.w.thread, 'c'); assert.equal(f.rows.get('b').archived, false);
  assert.equal(f.toasts.at(-1)[1], 'Couldn’t archive · thread restored');
});
test('visible section / filter / Space Focus bounds the candidate order', async () => {
  const f = fixture({ ids: ['b'], keep: true }); await f.act();
  assert.equal(f.w.thread, null, 'outside-space DOM row is never selected');
});
test('layout order wins over canonical order; filtered missing row does not open an unrelated thread', async () => {
  const f = fixture({ layout: ['c', 'b', 'a'], keep: true }); await f.act(); assert.equal(f.w.thread, 'a');
  const hidden = fixture({ layout: ['a', 'c'], keep: true }); await hidden.act(); assert.equal(hidden.w.thread, null);
});
test('repeated advance skips already archived rows; still-watching toast is unchanged', async () => {
  const f = fixture({ open: 'a', keep: true }); f.rows.get('a').followUp = { active: true };
  await f.act('a'); assert.equal(f.w.thread, 'b'); assert.equal(f.toasts[0][1], 'Archived · still watching');
  await f.act('b'); assert.equal(f.w.thread, 'c');
  await f.act('c'); assert.equal(f.w.thread, null);
});
// James, 9 Dec 2026 (issue 2626): the rule follows what is on screen, not the shell. A desktop window too narrow for the
// list beside the chat shows one pane: Archive there lands on the list like the phone; side by side it still advances.
for (const after of ['stay', 'list']) test(`desktop, one pane: Archive on the open chat lands on the list (after=${after})`, async () => {
  const classic = fixture({ after, drawn: false }); await classic.act();
  assert.equal(classic.w.thread, null, 'Classic: no list row drawn, so the list, not the next chat');
  assert.equal(classic.calls[0].id, 'b'); assert.equal(classic.c.trail.length, 0);
  const layout = fixture({ after, beside: false }); await layout.act();
  assert.equal(layout.w.thread, null, "a layout that draws its own list says it shows one pane");
  assert.deepEqual(layout.fronts, [null], 'and brings its list to the front once the chat has closed');
  const wide = fixture({ after, beside: true, drawn: false }); await wide.act();
  assert.equal(wide.w.thread, 'c', "the layout's answer wins: list beside the chat, the next chat opens");
  assert.deepEqual(wide.fronts, []);
  const linked = fixture({ after, drawn: false, trail: ['summary'] }); await linked.act();
  assert.equal(linked.w.thread, 'summary', 'a link trail still steps back to the linking thread');
});
test('desktop: resizing across the breakpoint changes the next Archive', async () => {
  let wide = true; const f = fixture({ ids: ['a', 'b', 'c', 'd'], beside: () => wide });
  await f.act(); assert.equal(f.w.thread, 'c', 'list beside the chat: the next chat');
  wide = false; await f.act('c'); assert.equal(f.w.thread, null, 'narrowed to one pane: the list');
  assert.deepEqual(f.fronts, [null]);
});
