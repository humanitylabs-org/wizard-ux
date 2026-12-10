// wizard-ux issue 1359: the jump-to-Needs-you pill's rules, from the real chats.js source (the Channels block).
// Browser proof (counts, taps, Mark done, phone/desktop, Nebula/Grove): tests/qa-needs-you-jump.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withParts } from './fixtures/chats-parts.mjs'; // chats.js parts moved out verbatim (issue 1665)
import { block as fnBlock, expression, runRecording } from './fixtures/source-slice.mjs';

const src = withParts(fs.readFileSync(new URL('../web/core/chats.js', import.meta.url), 'utf8'));
const start = src.indexOf('  function jumpOpened('), end = src.indexOf('  function chanPrefs()', start);
assert.ok(start > 0 && end > start, 'jump helpers sit in the Channels block');
const block = src.slice(start, end);

function harness({ rows = {}, seen = {} } = {}) {
  const CH = {};
  const ctx = {
    W: {}, CH, ch: id => (CH[id] = CH[id] || {}),
    LIVE: {
      session: id => rows[id] || null,
      isNew: s => !!s.unread,
      seenRecord: s => seen[(s.agent && s.agent !== 'hermes' ? `agent/${s.agent}/` : '') + s.id],
    },
  };
  ctx.getComputedStyle = el => ({ bottom: el.style?.bottom || el.cssBottom });
  vm.createContext(ctx);
  vm.runInContext(block + '\nthis.api = { jumpOpened, jumpPillsHtml, jumpTarget, jumpLabel, jumpLandGap, jumpStack, liftLatest, jumpFeed, jumpBand, jumpMarks };', ctx);
  return ctx;
}

test('two hidden pills', () => {
  const html = harness().api.jumpPillsHtml();
  assert.ok(html.includes('data-chjump="up" hidden') && html.includes('data-chjump="down" hidden'));
});

test('amber comes first, then the nearest marker in that direction', () => {
  const { jumpTarget } = harness().api;
  const up = [{ kind: 'new', y: -40 }, { kind: 'needs', y: -900 }, { kind: 'needs', y: -300 }, { kind: 'new', y: -20 }];
  assert.deepEqual({ ...jumpTarget(up, 'up') }, { kind: 'needs', y: -300 });
  assert.deepEqual({ ...jumpTarget(up.filter(m => m.kind === 'new'), 'up') }, { kind: 'new', y: -20 });
  const down = [{ kind: 'new', y: 1200 }, { kind: 'new', y: 1000 }];
  assert.deepEqual({ ...jumpTarget(down, 'down') }, { kind: 'new', y: 1000 });
  assert.equal(jumpTarget([], 'up'), null);
});

test('the label counts each kind; green only when there are unread replies', () => {
  const { jumpLabel } = harness().api;
  const two = jumpLabel('up', [{ kind: 'needs' }, { kind: 'needs' }]);
  assert.ok(two.includes('↑') && two.includes('2 Needs you') && !two.includes('New'));
  const mixed = jumpLabel('down', [{ kind: 'needs' }, { kind: 'new' }, { kind: 'new' }]);
  assert.ok(mixed.includes('↓') && mixed.includes('1 Needs you') && mixed.includes('2 New') && mixed.includes('ch-chan-dot new'));
});

// Green = replies newer than the thread's read record when it opened, for the main agent and every routed kind.
for (const [agent, kind] of [['hermes', 'main'], ['host-ops', 'host-profile'], ['box', 'container'], ['locked', 'restricted']]) {
  test(`green replies start after the read record (${kind})`, () => {
    const row = { id: 't1', agent, kind, unread: true };
    const key = (agent !== 'hermes' ? `agent/${agent}/` : '') + 't1';
    const f = harness({ rows: { t1: row }, seen: { [key]: { assistantActivityAt: '2026-11-12T10:00:00.000Z', seenAt: 5 } } });
    f.api.jumpOpened('w1', 't1', row); // the window's own row (a routed thread can share its id with a main one)
    assert.equal(f.CH.w1.jumpSince, Date.parse('2026-11-12T10:00:00.000Z'));
    assert.equal(f.CH.w1.jumpFor, 't1');
    // Already read: no green markers on this open.
    const g = harness({ rows: { t1: { ...row, unread: false } } });
    g.api.jumpOpened('w1', 't1', { ...row, unread: false });
    assert.ok(Number.isNaN(g.CH.w1.jumpSince));
    // Unread with no read record yet: every reply counts as new (Codex P2).
    const h = harness({ rows: { t1: row } });
    h.api.jumpOpened('w1', 't1', row);
    assert.equal(h.CH.w1.jumpSince, -Infinity);
  });
}

test('a new chat never marks green', () => {
  const g = harness();
  g.api.jumpOpened('w1', '__new__');
  assert.ok(Number.isNaN(g.CH.w1.jumpSince));
});

test('the pills are wired: markup after ↓ Latest, the tap, the open and every chat-power paint', () => {
  const raw = f => fs.readFileSync(new URL('../web/core/' + f, import.meta.url), 'utf8');
  const lineOf = (text, k) => { const l = text.split('\n').find(x => x.includes(k)); assert.ok(l, k); return l; };
  // the thread markup: the pills right after ↓ Latest, on a thread (never a New chat)
  const pair = expression(src, "${PW ? PW.latestBtn() : ''}") + expression(src, "${s && !isNew && typeof jumpPillsHtml === 'function' ? jumpPillsHtml() : ''}");
  assert.ok(src.includes(pair), 'the pills come straight after ↓ Latest');
  const paint = runRecording('globalThis.html = () => `' + pair + '`;', { PW: { latestBtn: () => '<b data-chlatest></b>' }, jumpPillsHtml: () => '<i data-chjump="up"></i>', s: { id: 't1' }, isNew: false });
  assert.equal(paint.html(), '<b data-chlatest></b><i data-chjump="up"></i>');
  paint.isNew = true; assert.equal(paint.html(), '<b data-chlatest></b>', 'no pills on a New chat');
  // the tap (real chats-bind.js line): a pill in an open thread jumps
  const tap = lineOf(raw('chats-bind.js'), "closest('[data-chjump]')");
  const click = thread => { const c = runRecording(`globalThis.go = e => { ${tap}\n };`, { id: 'w1', w: { thread } }); const r = c.go({ target: { closest: sel => (sel === '[data-chjump]' ? { dataset: { chjump: 'down' } } : null) } }); return [r, c.calls.filter(x => x[0] === 'jumpGo')]; };
  assert.deepEqual(JSON.parse(JSON.stringify(click('t1'))), [true, [['jumpGo', 'w1', 'down']]]);
  { const [r, calls] = click(null); assert.equal(r, undefined); assert.equal(calls.length, 0, 'no thread: not a jump'); }
  // the open (real chats.js line): every thread open tells the pills where reading starts
  const open = runRecording(`globalThis.o = (wid, sid) => { ${lineOf(src, "if (typeof jumpOpened === 'function') jumpOpened(wid, sid,")}\n };`, { chanSeenRow: (w, s) => ({ seen: s }) });
  open.o('w1', 't1'); open.o('w1', '__new__');
  assert.deepEqual(JSON.parse(JSON.stringify(open.calls.filter(c => c[0] === 'jumpOpened'))), [['jumpOpened', 'w1', 't1', { seen: 't1' }], ['jumpOpened', 'w1', '__new__', null]]);
  // chat power gets paintJump from Chats, and its every Latest paint repaints the pills
  const handed = {};
  runRecording(lineOf(src, 'chanOpen, paintJump, chanSpaceOf,').trim(), { window: { WosChatPower: o => { Object.assign(handed, { paintJump: o.paintJump }); return {}; } }, paintJump: function paintJump() {} });
  assert.equal(handed.paintJump?.name, 'paintJump');
  const power = fs.readFileSync(new URL('../web/core/chat-power.js', import.meta.url), 'utf8');
  const latest = runRecording(fnBlock(power, '  function paintLatest(el, nb) {') + '\nglobalThis.paint = paintLatest;', { bottomGap: () => 0, onScreen: () => true });
  const el = { querySelector: () => null }, nb = {};
  latest.paint(el, nb);
  const jumps = latest.calls.filter(c => c[0] === 'A.paintJump');
  assert.equal(jumps.length, 1); assert.equal(jumps[0][1], el); assert.equal(jumps[0][2], nb);
});

// Issue 1380: the target lands just under the ↑ pill while markers are left above it (else 8 px under the header).
const box = (top, h = 32, extra = {}) => ({ getBoundingClientRect: () => ({ top, bottom: top + h, height: h, left: 0, right: 100 }), ...extra });
test('landing gap: under the ↑ pill only while markers stay above the target', () => {
  const { jumpLandGap } = harness().api;
  const up = box(70, 32, { hidden: false }), nb = { parentElement: { querySelector: () => up }, querySelectorAll: () => [] };
  const t = { n: {}, y: -300 }, other = { n: {}, y: -900 };
  assert.equal(jumpLandGap(nb, { up: [t], down: [] }, t), 8, 'nothing left above: just under the header');
  assert.equal(jumpLandGap(nb, { up: [t, other], down: [] }, t), 8 + 32 + 8, 'one left above: under the pill');
  assert.equal(jumpLandGap(nb, { up: [t, { n: {}, y: -100 }], down: [] }, t), 8, 'a nearer marker below the target is no reason');
  // An amber line on screen now is above the target once the thread scrolls down to it.
  const line = box(200), down = { n: {}, y: 1400 };
  const nb2 = { parentElement: { querySelector: () => ({ hidden: true }) }, querySelectorAll: () => [line] };
  assert.equal(jumpLandGap(nb2, { up: [], down: [down] }, down), 8 + 32 + 8, 'a hidden pill falls back to its 32 px height');
});

// A fake button whose box follows its inline bottom (the pill) or --ch-latest-lift (↓ Latest), like the real layout.
const rect = (top, left, right, h = 32) => ({ top, bottom: top + h, height: h, left, right, width: right - left });
const btn = (top, left, right) => ({ getBoundingClientRect: () => rect(top, left, right, 34) });
const thread = acts => ({ querySelectorAll: q => (q === '.ch-tacts > button' ? acts : []), querySelector: () => null });
const pill = (top, left, right, acts = []) => { const p = { hidden: false, style: { bottom: '' }, cssBottom: '78px', closest: () => thread(acts) };
  p.getBoundingClientRect = () => rect(top - ((parseFloat(p.style.bottom) || 78) - 78), left, right); return p; };

test('the ↓ pill goes above ↓ Latest when they would overlap, and back when they do not', () => {
  const { jumpStack } = harness().api;
  const latest = { getBoundingClientRect: () => rect(790, 300, 390) };
  const a = pill(790, 250, 340); jumpStack(a, latest);
  assert.equal(a.style.bottom, `${78 + 822 - 790 + 8}px`, 'stacked 8 px above Latest');
  const b = pill(790, 20, 200); jumpStack(b, latest);
  assert.equal(b.style.bottom, '', 'side by side with room: left where the skin puts it');
  const c = pill(790, 250, 340); c.style.bottom = '118px'; jumpStack(c, null);
  assert.equal(c.style.bottom, '', 'Latest hidden: back to its own place');
});

// AI review of #1382: on a wide AI apps column the ↓ pill sat on Mark done (pill 686-842 x 790-822, Mark done 784-914 x 772-806).
test('the ↓ pill never sits on the thread\'s Mark done · Snooze · Archive row (issue 1380 kick-back)', () => {
  const { jumpStack } = harness().api;
  const acts = [btn(772, 784, 914), btn(772, 922, 1030), btn(772, 1038, 1150)];
  const a = pill(790, 686, 842, acts); jumpStack(a, null);
  const r = a.getBoundingClientRect();
  assert.ok(acts.every(o => r.bottom <= o.getBoundingClientRect().top - 4), `pill clear above the row (${r.top}-${r.bottom})`);
  assert.equal(a.style.bottom, `${78 + 822 - 772 + 8}px`, '8 px above the row');
  // Latest on the row too: the pill clears both, whichever it meets first.
  const latest = { getBoundingClientRect: () => rect(740, 700, 790) };
  const b = pill(790, 686, 842, acts); jumpStack(b, latest);
  const q = b.getBoundingClientRect();
  assert.ok(q.bottom <= 740 - 8, `pill above Latest and the row (${q.top}-${q.bottom})`);
  const c = pill(790, 100, 250, acts); jumpStack(c, null);
  assert.equal(c.style.bottom, '', 'beside the row with room: stays put');
});

test('↓ Latest rises above the action row only when it would cover a button (issue 1380 kick-back)', () => {
  const { liftLatest } = harness().api;
  const make = (top, left, right, acts, hidden = false) => { const props = {};
    const l = { hidden, style: { getPropertyValue: k => props[k] || '', setProperty: (k, v) => { props[k] = v; }, removeProperty: k => { delete props[k]; } } };
    l.getBoundingClientRect = () => rect(top - (parseFloat(props['--ch-latest-lift']) || 0), left, right);
    return { el: { querySelector: () => l, querySelectorAll: q => (q === '.ch-tacts > button' ? acts : []) }, l, props }; };
  // Narrow column, review numbers: Latest 952-1039 x 776-808 on Mark done 891-978 / Snooze 986-1094 x 772-806.
  const acts = [btn(772, 891, 978), btn(772, 986, 1094)];
  const n = make(776, 952, 1039, acts); liftLatest(n.el);
  assert.equal(n.props['--ch-latest-lift'], `${808 - 772 + 8}px`);
  const r = n.l.getBoundingClientRect(); assert.ok(r.bottom <= 772 - 8, 'Latest clear above the row');
  // Repaint: the old lift is dropped before measuring, so it never adds up.
  liftLatest(n.el); assert.equal(n.props['--ch-latest-lift'], `${808 - 772 + 8}px`);
  const w = make(776, 400, 490, acts); liftLatest(w.el);
  assert.equal(w.props['--ch-latest-lift'], undefined, 'clear of the row: no lift');
  const h = make(776, 952, 1039, acts, true); h.props['--ch-latest-lift'] = '44px'; liftLatest(h.el);
  assert.equal(h.props['--ch-latest-lift'], undefined, 'hidden: lift cleared');
});

// The real watcher from chats.js, with its closure names stubbed: a change made on another device (sort, pin order,
// a new channel such as Alerts) schedules one repaint of the lists on screen; an unchanged list schedules none.
function watcher() {
  const at = src.indexOf('  let chanListSig'), end = src.indexOf('  /* How far the owner has read a feed', at);
  assert.ok(at > 0 && end > at, 'chats.js watches the store list');
  let fn = null, paints = 0, st = null;
  const ctx = { LIVE: { onChange: f => { fn = f; } }, chanStore: () => st, chanReadPaint: () => { paints++; }, chanReadPaintT: 0,
    clearTimeout: () => {}, setTimeout: f => { f(); return 1; } };
  vm.createContext(ctx);
  vm.runInContext(src.slice(at, end), ctx);
  return { tick: s => { st = s; fn(); return paints; } };
}
const ch1 = (id, extra = {}) => ({ id, agent: 'hermes', name: id, order: 0, createdAt: '', archived: false, pinned: false, count: 0, ...extra });
test('the channel lists repaint when the box\'s channels change, from this or another device (issue 1380)', () => {
  const w = watcher(), a = [ch1('launch'), ch1('voice')];
  assert.equal(w.tick(null), 0, 'store not answering yet: nothing to repaint');
  assert.equal(w.tick({ rev: 1, sort: 'az', channels: [ch1('alerts', { pinned: true, pinOrder: 0, kind: 'alerts' }), ...a] }), 1, 'first answer brings Alerts');
  assert.equal(w.tick({ rev: 2, sort: 'az', channels: [ch1('alerts', { pinned: true, pinOrder: 0, kind: 'alerts' }), ...a] }), 1, 'same list: no repaint');
  assert.equal(w.tick({ rev: 3, sort: 'za', channels: [ch1('alerts', { pinned: true, pinOrder: 0, kind: 'alerts' }), ...a] }), 2, 'another device chose Z-A');
  const pinned = [ch1('alerts', { pinned: true, pinOrder: 1, kind: 'alerts' }), ch1('launch', { pinned: true, pinOrder: 0 }), a[1]];
  assert.equal(w.tick({ rev: 4, sort: 'za', channels: pinned }), 3, 'another device pinned Launch');
  assert.equal(w.tick({ rev: 5, sort: 'za', channels: pinned.map(c => c.id === 'launch' ? { ...c, pinOrder: 1 } : c.id === 'alerts' ? { ...c, pinOrder: 0 } : c) }), 4, 'another device reordered the pins');
});

// Issue 1440: a channel's feed (its .ch-scroll list) uses the same pills; it counts marked posts, never messages.
test('feed: posts marked needs / new above or below the scroller count once each; on screen they drop out', () => {
  const { jumpFeed, jumpBand, jumpMarks } = harness().api;
  const post = (top, mark) => ({ dataset: { chmark: mark, morphKey: 'post:' + top }, getBoundingClientRect: () => ({ top, bottom: top + 80, height: 80 }) });
  const posts = [post(-400, 'needs'), post(-200, 'new'), post(-100, 'new'), post(300, 'needs'), post(900, 'new'), post(1200, 'needs')];
  const sc = { classList: { contains: c => c === 'ch-scroll' }, getBoundingClientRect: () => ({ top: 100, bottom: 800 }),
    querySelectorAll: q => (q === '.ch-post[data-chmark]' ? posts : []) };
  assert.equal(jumpFeed(sc), true); assert.equal(jumpFeed({ classList: { contains: () => false } }), false);
  const band = jumpBand(sc); assert.equal(band.sc, sc); assert.equal(band.top, 100); assert.equal(band.bottom, 800);
  const m = jumpMarks('w1', sc, band);
  assert.deepEqual([...m.up.map(x => x.kind)], ['needs', 'new', 'new'], 'above the band (the post at 300 is on screen: not counted)');
  assert.deepEqual([...m.down.map(x => x.kind)], ['new', 'needs'], 'below the band');
});

// Issue 2248: the ↓ pill and ↓ Latest sit just above the message box whatever its height. The box's top edge (from the
// thread's bottom) is --ch-over-compose, re-measured whenever the box resizes. Browser proof: tests/qa-jump-pill-composer.cjs.
test('the ↓ pill follows the message box as the draft grows and shrinks', () => {
  const f = harness(), observed = [];
  let boxTop = 833; // a one-line box in a thread whose bottom edge is at 900
  const props = new Map(), style = { setProperty: (k, v) => props.set(k, v), getPropertyValue: k => props.get(k) || '', removeProperty: k => props.delete(k) };
  const form = { isConnected: true, getBoundingClientRect: () => ({ top: boxTop, height: 900 - boxTop }) };
  const thread = { style, getBoundingClientRect: () => ({ bottom: 900, height: 800 }), querySelector: q => (q === ':scope > .ch-compose' ? form : null) };
  const el = { dataset: {}, querySelector: q => (q === '.ch-thread' ? thread : null), querySelectorAll: () => [] };
  f.ResizeObserver = class { constructor(cb) { this.cb = cb; observed.push(this); } observe(n) { this.n = n; } disconnect() { this.off = true; } };
  vm.runInContext('this.api.overCompose = overCompose; this.api.paintJump = paintJump;', f);
  f.api.paintJump(el, null);
  assert.equal(props.get('--ch-over-compose'), '79px');
  assert.equal(observed.length, 1); assert.equal(observed[0].n, form);
  boxTop = 737; observed[0].cb(); // five lines: the box grew by 96 px
  assert.equal(props.get('--ch-over-compose'), '175px');
  boxTop = 833; observed[0].cb(); // sent or cleared: back down
  assert.equal(props.get('--ch-over-compose'), '79px');
  f.api.paintJump(el, null); assert.equal(observed.length, 1, 'one observer per message box');
  form.isConnected = false; observed[0].cb(); assert.equal(observed[0].off, true, 'a replaced box is let go');
});

// Issue 2617: an amber marker is its whole message (the line and the reply under it, or the reply holding its card).
// While any part of it is on screen it is being read and counts in neither pill; above only once all of it is above.
test('a Needs you reply being read is not counted; it is above only once line and bubble both are', () => {
  const f = harness(); f.threadOnScreen = () => true;
  const box = (top, h) => ({ top, bottom: top + h, height: h });
  const at = (lineTop, msgH, card = false) => {
    const m = { matches: q => q === '.msg', getBoundingClientRect: () => box(lineTop + 40, msgH) }; m.closest = q => (q === '.msg' ? m : null);
    const line = card ? { closest: q => (q === '.msg' ? m : null), getBoundingClientRect: () => box(lineTop + 40, 60) }
      : { closest: () => null, nextElementSibling: m, getBoundingClientRect: () => box(lineTop, 40) };
    return line;
  };
  const marks = lines => {
    const nb = { classList: { contains: () => false }, querySelectorAll: q => (q === '[data-needs-line]' ? lines : []) };
    const m = f.api.jumpMarks('w1', nb, { top: 100, bottom: 800 });
    return { up: m.up.map(x => x.kind).join(','), down: m.down.map(x => x.kind).join(',') };
  };
  assert.deepEqual(marks([at(-300, 2000)]), { up: '', down: '' }, 'line above the header, its long bubble on screen: being read');
  assert.deepEqual(marks([at(-300, 2000, true)]), { up: '', down: '' }, 'a reply card inside its reply counts as that reply');
  // a hidden summary card (wizard/reply-card-swap, telegram issue 80) counts as its open reply
  const open = (top, h) => { const m = { matches: q => q === '.msg', getBoundingClientRect: () => box(top, h) }; m.closest = q => (q === '.msg' ? m : null);
    return { hidden: true, matches: q => q === '.ch-rcard-swap', closest: q => (q === '.msg' ? m : null), getBoundingClientRect: () => box(0, 0) }; };
  assert.deepEqual(marks([open(-300, 2000)]), { up: '', down: '' }, 'hidden card, its open reply on screen');
  assert.deepEqual(marks([open(-2600, 2000)]), { up: 'needs', down: '' }, 'hidden card, its open reply above');
  assert.deepEqual(marks([at(-2600, 2000)]), { up: 'needs', down: '' }, 'the whole message above: ↑ Needs you again');
  assert.deepEqual(marks([at(900, 2000)]), { up: '', down: 'needs' }, 'all of it below: ↓ Needs you');
  assert.deepEqual(marks([at(-5000, 2000), at(-300, 2000)]), { up: 'needs', down: '' }, 'an earlier one above still counts, the one being read does not');
  const target = f.api.jumpMarks('w1', { classList: { contains: () => false }, querySelectorAll: q => (q === '[data-needs-line]' ? [at(-5000, 2000), at(-300, 2000)] : []) }, { top: 100, bottom: 800 }).up[0];
  assert.equal(target.y, -5000, 'the tap lands on the earlier line, not the one being read');
});

// Issue 2711: replying means caught up. Reply A unread, then the owner's message, then reply B: only B is New; with no
// reply after the owner's message, none is. The floor is the row's lastUserAt and the newest owner bubble shown.
test('green replies start after the owner\u2019s own latest message', () => {
  const T = Date.parse('2026-12-09T17:00:00.000Z'), A = T - 3e5, OWN = T, B = T + 3e5;
  const row = { id: 't1', agent: 'hermes', unread: true };
  const f = harness({ rows: { t1: row }, seen: { t1: { assistantActivityAt: new Date(A - 6e5).toISOString(), seenAt: 5 } } });
  f.threadOnScreen = () => false; f.W.w1 = { id: 'w1', thread: 't1' };
  const node = (key, top, cls) => ({ dataset: { morphKey: key }, className: cls, getBoundingClientRect: () => ({ top, bottom: top + 80, height: 80 }), previousElementSibling: null, querySelector: () => null });
  const marks = list => { const nb = { classList: { contains: () => false }, querySelectorAll: q => q === '.msg.a[data-morph-key^="a"]' ? list.filter(n => n.className === 'a') : q === '[data-morph-key^="u"]' ? list.filter(n => n.className === 'u') : [] };
    return f.api.jumpMarks('w1', nb, { top: 100, bottom: 800 }).up.map(x => x.n.dataset.morphKey); };
  // the row has not caught up with the owner's message (another device): the bubble in the thread is the floor
  f.api.jumpOpened('w1', 't1', row);
  assert.deepEqual([...marks([node('a' + A, -900, 'a'), node('u' + OWN, -600, 'u'), node('a' + B, -300, 'a')])], ['a' + B], 'only B');
  assert.deepEqual([...marks([node('a' + A, -900, 'a'), node('uw' + OWN, -600, 'u')])], [], 'answered: no New');
  assert.deepEqual([...marks([node('a' + A, -900, 'a'), node('a' + B, -300, 'a')])], ['a' + A, 'a' + B], 'no owner message after A: both still count');
  // the row knows the owner's message (sent by voice or from a notification): the floor is set when the thread opens
  const known = { ...row, lastUserAt: new Date(OWN).toISOString() };
  f.api.jumpOpened('w1', 't1', known);
  assert.equal(f.CH.w1.jumpSince, OWN);
  assert.deepEqual([...marks([node('a' + A, -900, 'a'), node('a' + B, -300, 'a')])], ['a' + B]);
});
