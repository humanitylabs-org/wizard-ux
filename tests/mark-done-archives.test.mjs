// wizard-ux issue 2166 (on for everyone; the switch wizard/mark-done-archives is gone): Mark done finishes the job in
// one tap. The real markDone (web/core/chats-done.js): the only open ask posts the owner's done event and archives the thread
// through Archive's own path, whose Undo withdraws the event; with another ask waiting it shows that one and stays; an
// approval ask also sends one owner message (a reply-button tap) through the thread's own send path. Main and routed
// threads (host profile, container, restricted) behave the same, each event naming its own agent. No switch is left:
// the catalog no longer offers it and a saved choice for it is cleared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../web/core/chats-done.js', import.meta.url), 'utf8');
const LAMP = 'Pick a colour for the desk lamp', SOFA = 'Choose the sofa fabric', SHIP = 'Phone update for everyone is ready. Reply ship to send it';

function harness({ agent = '', attention, missing = false, fails = false }) {
  const log = { events: [], handled: [], sends: [], acts: [], toasts: [], released: [] };
  const s = { id: 'qa-thread', status: 'completed', archived: false, attention, lastAssistantAt: '2026-11-30T09:00:00.000Z' };
  const LIVE = {
    session: () => s, handled: () => false, isNew: () => false,
    markHandled: row => { log.handled.push(row.id); return Promise.resolve(true); },
    markDoneEvent: (row, ev, next, also) => { log.events.push({ ev, next, also, agent: LIVE.ownerOf(row) }); return Promise.resolve({ ok: !missing && !fails, missing }); },
    doneRelease: (row, ids) => { log.released.push(...ids); return Promise.resolve(true); },
    ownerOf: () => agent,
  };
  const c = { needsFor: 'qa-thread', needsAt: 1796026809504 };
  const ctx = { console, Date, Math, JSON, String, Number, Promise, isFinite, requestAnimationFrame: () => 0,
    document: { documentElement: { dataset: { tweaks: '' } } } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(source, ctx);
  const needs = row => row.attention && ['needs_you', 'check'].includes(row.attention.state) ? row.attention : null;
  const parts = ctx.WizCore.chatsParts.done({ attOf: needs, ch: () => c, CH: {}, CHAN_PREFS_KEY: 'k', chanSeenPaint() {}, chanStore: () => null, chanStorePrefs: () => ({}),
    elOf: () => null, esc: String, isWorking: () => false, LIVE, owner: id => id, paintListsNow() {}, renderThreadNow() {}, rowOf: () => s, scrollBox: () => null,
    threadOnScreen: () => false, threadViewportTop: () => 0, toast: (i, t) => log.toasts.push(t), vib() {}, W: { win: { id: 'win', thread: 'qa-thread' } } });
  parts.bindLate({ threadAct: (wid, sid, a, opts) => { log.acts.push({ wid, sid, a }); opts?.undo?.(); return Promise.resolve(); },
    sendChat: (wid, text, how, audio, opts) => { log.sends.push({ wid, text, opts }); return Promise.resolve({}); } });
  return { parts, log, s };
}

const KINDS = [['main', ''], ['host-profile', 'host'], ['container', 'box'], ['restricted', 'locked']];
for (const [kind, agent] of KINDS) {
  test(`the only open ask: the event, then Archive's own path; its Undo withdraws the event / ${kind}`, async () => {
    const { parts, log } = harness({ agent, attention: { state: 'needs_you', ask: LAMP } });
    assert.equal(parts.markDone('win', 'qa-thread', true), true);
    await new Promise(r => setTimeout(r, 0));
    assert.equal(log.events.length, 1);
    const { ev, next, agent: who } = log.events[0];
    assert.equal(who, agent, 'the event names this thread\'s own agent');
    assert.equal(ev.ask, LAMP); assert.equal(ev.message, '1796026809504'); assert.equal(ev.approval, undefined); assert.equal(next, null);
    assert.deepEqual(log.acts.map(a => a.a), ['done'], 'archived through Archive (threadAct done)');
    assert.deepEqual(log.released, [ev.id], 'Undo takes the done mark back');
    assert.deepEqual(log.sends, [], 'no run starts'); assert.deepEqual(log.handled, [], 'no synced handled mark (it cannot be undone)');
  });
  test(`two open asks: the other one takes its place and the thread stays / ${kind}`, async () => {
    const items = [{ id: 'lamp-colour', title: 'Desk lamp colour', ask: LAMP }, { id: 'sofa-fabric', title: 'Sofa fabric', ask: SOFA }];
    const { parts, log } = harness({ agent, attention: { state: 'needs_you', ask: LAMP, items } });
    assert.equal(parts.markDone('win', 'qa-thread', true), true);
    assert.equal(log.events[0].ev.item, 'lamp-colour');
    assert.equal(log.events[0].next.ask, SOFA);
    assert.deepEqual(log.events[0].next.items.map(i => i.id), ['sofa-fabric']);
    assert.deepEqual(log.acts, [], 'not archived'); assert.deepEqual(log.sends, []);
  });
  test(`an approval also starts the agent's turn through the thread's send path / ${kind}`, async () => {
    const { parts, log } = harness({ agent, attention: { state: 'needs_you', ask: SHIP } });
    assert.equal(parts.markDone('win', 'qa-thread', true), true);
    assert.equal(log.events[0].ev.approval, true);
    assert.equal(log.sends.length, 1);
    const { text, opts } = log.sends[0];
    assert.match(text, /^Tapped Mark done · Phone update for everyone is ready/);
    const taps = JSON.parse(text.match(/\[WIZARD_TAPS_V1\](.*)\[\/WIZARD_TAPS_V1\]/)[1]).taps;
    assert.deepEqual(taps, [{ thread: 'qa-thread', message: '1796026809504', group: SHIP.slice(0, 60), button: 'mark-done', label: 'Mark done' }]);
    assert.equal(opts.sid, 'qa-thread'); assert.equal(opts.away, true); assert.equal(opts.agent, agent || undefined);
    assert.deepEqual(log.acts.map(a => a.a), ['done']);
  });
}

test('which asks are approvals', () => {
  const approval = ask => { const h = harness({ attention: { state: 'needs_you', ask } }); h.parts.markDone('win', 'qa-thread', true); return !!h.log.events[0]?.ev.approval; };
  for (const ask of [SHIP, 'Fix plan is ready. Reply build to implement it', 'Reply go and I\'ll start it', 'Reply file to file the bug', 'Approve the invoice so I can pay it'])
    assert.equal(approval(ask), true, ask);
  for (const ask of [LAMP, 'Two desk layouts to choose from. Pick A or B', 'Scan the QR code on your phone', 'Reply A or B', 'Reply cancel to abort the deployment', 'Reply stop to halt the sync', 'Reply drop to drop the draft'])
    assert.equal(approval(ask), false, ask);
});

test('no switch: with no tweaks at all Mark done still finishes it, and the catalog no longer offers the switch', () => {
  const { parts, log } = harness({ attention: { state: 'needs_you', ask: LAMP } });
  assert.equal(parts.markDone('win', 'qa-thread', true), true);
  assert.equal(log.events.length, 1); assert.deepEqual(log.acts.map(a => a.a), ['done']);
  const cat = JSON.parse(readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  for (const k of ['tweaks', 'defaults', 'promotedDefaults', 'lookOnlyOff']) assert.ok(!(cat[k] || []).includes('wizard/mark-done-archives'), k);
});

test('an older Agent Service without the route: the handled mark keeps it cleared', async () => {
  const { parts, log } = harness({ missing: true, attention: { state: 'needs_you', ask: LAMP } });
  assert.equal(parts.markDone('win', 'qa-thread', true), true);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(log.handled, ['qa-thread']);
  assert.deepEqual(log.acts.map(a => a.a), ['done'], 'still archived');
});

test('the write fails (5xx, offline): the handled mark keeps it cleared and the owner is told', async () => {
  const { parts, log } = harness({ fails: true, attention: { state: 'needs_you', ask: LAMP } });
  assert.equal(parts.markDone('win', 'qa-thread', true), true);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(log.handled, ['qa-thread']);
  assert.ok(log.toasts.some(t => /Couldn’t tell the agent/.test(t)), log.toasts.join(' | '));
});

test('a long ask (the list keeps 140 characters) still finds its own item', () => {
  const full = 'The launch plan is ready and the venue holds the 14th for us until Friday noon, so please pick the date that works best for everyone on the list';
  const items = [{ id: 'venue', title: 'Venue date', ask: full }, { id: 'sofa-fabric', title: 'Sofa fabric', ask: SOFA }];
  const { parts, log } = harness({ attention: { state: 'needs_you', ask: full.slice(0, 140), items } });
  parts.markDone('win', 'qa-thread', true);
  assert.equal(log.events[0].ev.item, 'venue');
  assert.equal(log.events[0].next.ask, SOFA);
});

// wizard-ux issue 3224: the Needs you line leaves out an item that is the shown ask reworded, so its Mark done clears that
// item too: one tap never brings the same sentence back as a new Needs you.
const EMAIL = 'Send the updated email so Buddy can sign up';
const COPIES = [{ id: 'buddy-email', title: 'Send the updated email', ask: EMAIL }, { id: 'buddy-cf', title: 'Request a personal Cloudflare', ask: 'Send the updated email.' }];
for (const [kind, agent] of KINDS) {
  test(`issue 3224: the ask and its reworded copy are one Mark done, and Undo takes both back / ${kind}`, () => {
    const { parts, log } = harness({ agent, attention: { state: 'needs_you', ask: EMAIL, items: COPIES } });
    parts.markDone('win', 'qa-thread', true);
    const { ev, also, next } = log.events[0];
    assert.equal(ev.item, 'buddy-email'); assert.equal(next, null, 'nothing else waits');
    assert.deepEqual(also.map(e => [e.item, e.ask, e.message]), [['buddy-cf', 'Send the updated email.', ev.message]], 'the copy has its own event');
    assert.deepEqual(log.acts.map(a => a.a), ['done'], 'archived');
    assert.deepEqual(log.released, [ev.id, also[0].id]); assert.notEqual(ev.id, also[0].id);
    assert.match(also[0].id, /^[A-Za-z0-9_-]{6,64}$/, 'an id the Agent Service keeps');
  });
}

// The real live.js code of two devices against one box that applies events as the Agent Service does (owner-done.mjs project).
const live = readFileSync(new URL('../web/live.js', import.meta.url), 'utf8');
function box(attention) {
  const events = [];
  return { events, down: new Set(),
    row() { const of = i => i.ask || i.title, left = attention.items.filter(i => !events.some(e => e.item === i.id || e.ask === of(i)));
      return left.length ? { ...attention, ask: of(left[0]), items: left } : null; },
    async fetch(_, init) { const b = JSON.parse(init.body); if (this.down.has(b.item)) return { ok: false, status: 503 };
      if (b.undo) { const k = events.findIndex(e => e.id === b.undo); if (k >= 0) events.splice(k, 1); } else events.push(b); return { ok: true, status: 200 }; } };
}
function device(b) {
  const s = { id: 'qa-thread', attention: b.row() };
  const ctx = { titleScope: r => r.id, handledRev: () => 'r1', J: {}, fetch: (u, i) => b.fetch(u, i) };
  vm.createContext(ctx);
  const LIVE = vm.runInContext(`${live.slice(live.indexOf('  const DONE_HOLD = '), live.indexOf('  const STOPPING = new Map()'))}
    ({ emit() {}, apply: doneApply, ${live.slice(live.indexOf('    async markDoneEvent('), live.indexOf('    async markUnread('))} })`, ctx);
  return { s, LIVE, refresh() { s.attention = b.row(); LIVE.apply(s); return s.attention; } };
}
const TRIO = { state: 'needs_you', ask: EMAIL, items: [...COPIES, { id: 'sofa-fabric', title: 'Sofa fabric', ask: SOFA }] };
const NEXT = { state: 'needs_you', ask: SOFA, items: [TRIO.items[2]] };
const mark = d => d.LIVE.markDoneEvent(d.s, { id: 'done-a', ask: EMAIL, item: 'buddy-email' }, NEXT, [{ id: 'done-a-1', ask: COPIES[1].ask, item: 'buddy-cf' }]);
const plain = v => JSON.parse(JSON.stringify(v));

test('issue 3224: a stale second device sees only the other ask after its refresh; Undo there and here brings both back', async () => {
  const b = box(TRIO), phone = device(b), desk = device(b);
  assert.deepEqual(plain(await mark(phone)), { ok: true, missing: false });
  assert.equal(desk.s.attention.ask, EMAIL, 'stale until it reads the box');
  assert.equal(desk.refresh().ask, SOFA); assert.deepEqual(desk.s.attention.items.map(i => i.id), ['sofa-fabric']);
  assert.equal(phone.refresh().ask, SOFA);
  assert.equal(await phone.LIVE.doneRelease(phone.s, ['done-a', 'done-a-1']), true);
  assert.equal(phone.s.attention.ask, EMAIL);
  for (const d of [phone, desk]) assert.deepEqual(d.refresh().items.map(i => i.id), ['buddy-email', 'buddy-cf', 'sofa-fabric']);
});

test('issue 3224: two devices tap at the same moment (one the email, one the sofa): both stand', async () => {
  const b = box(TRIO), phone = device(b), desk = device(b);
  await Promise.all([mark(phone), desk.LIVE.markDoneEvent(desk.s, { id: 'done-b', ask: SOFA, item: 'sofa-fabric' })]);
  assert.equal(phone.refresh(), null); assert.equal(desk.refresh(), null);
});

test('issue 3224: a copy whose event the box did not take stays off this device, and the write counts as failed', async () => {
  const b = box(TRIO), phone = device(b); b.down.add('buddy-cf');
  assert.deepEqual(plain(await mark(phone)), { ok: false, missing: false });
  assert.equal(phone.refresh().ask, SOFA, 'the box still lists the copy first'); assert.deepEqual(plain(phone.s.attention.items.map(i => i.id)), ['sofa-fabric']);
});
