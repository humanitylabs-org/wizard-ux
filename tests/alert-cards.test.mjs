// Alerts as equal cards (wizard-ux issue 2214, on for everyone since James's yes, 9 Dec 2026). Miguel, 1 Dec 2026: "One
// looks like the main one, the other four look like afterthoughts, but it's just really awkward to navigate between them".
// Runs the real code from web/core/chats-drafts.js (the deck, its buttons, Done / Later moving to the next card),
// web/core/chats-inboxrows.js (the group row) and web/core/unified-inbox.js (Have <agent> handle all).
// Browser proof: tests/qa-alert-cards.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withWebParts } from './fixtures/web-parts.mjs';
import { between, block, runRecording } from './fixtures/source-slice.mjs';
import { createDocument } from './fixtures/mini-dom.mjs';

const read = f => withWebParts(fs.readFileSync(new URL('../web/' + f, import.meta.url), 'utf8'));
const drafts = read('core/chats-drafts.js'), rows = read('core/chats-inboxrows.js');
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// five waiting from the agent, newest first by time (o1 newest), and one Later (read) one
const FIVE = [
  { id: 'o1', title: 'Monthly WhereIsMiguel redesign', message: 'The redesign is live.', time: 50 },
  { id: 'o2', title: 'App health guard', message: 'Calendar restarted twice.', time: 40 },
  { id: 'o3', title: 'Watch twin chat headers', message: 'On the desktop.', time: 30 },
  { id: 'o4', title: 'Watch twin chat headers', message: 'On the phone.', time: 20 },
  { id: 'o5', title: 'Watch twin chat headers', message: 'In AI apps.', time: 10 },
];
const LATER = { id: 'o0', title: 'Snoozed earlier', message: 'Read.', time: 60, read: true };
const base = () => ({ WizCore: { alertCards: { flip: (root, change) => change() } } });
const ACT = { done: { icon: '<svg></svg>', label: 'Archive', hint: 'Archive' }, snooze: { icon: '<svg></svg>', label: 'Snooze', hint: 'Snooze' }, resolve: { icon: '', label: 'Resolve this', hint: 'Resolve' } };
const scope = (items, extra = {}) => ({ ...base(), esc, clip: (t, n) => String(t).slice(0, n), ago: () => '3h', noteAt: i => i.time * 1000, noteTitle: i => i.title, notePlain: String,
  noteSrcName: () => 'Oscar', noteSiblings: cur => items.filter(i => i.id !== cur.id), noteRouteQuiet: () => '<div class="ch-notif-route is-quiet">From Oscar · shows in Chats</div>',
  ACT, NACT: {}, window: { WizConfig: { agent: () => 'Oscar' } }, ...extra });
const deckCode = [between(drafts, '  const NOTE_OPEN = ', '\n'), between(drafts, '  const NOTE_ASK = ', '\n'),
  block(drafts, '  function noteQuietBtn(NV, a) {'), block(drafts, '  function noteTactsHtml(NV) {'), block(drafts, '  function noteDeck(cur) {'),
  block(drafts, '  function noteCardsHead(NV) {'), block(drafts, '  function noteCardsHtml(NV, body, acts) {')].join('\n');
const nv = (cur, acts = ['resolve', 'snooze', 'done']) => ({ id: cur.id, item: cur, acts, reply: { title: cur.title } });
function open(items, cur) {
  const x = runRecording(`${deckCode}\nthis.f = { noteTactsHtml, noteCardsHead, noteCardsHtml };`, scope(items)).f, NV = nv(cur);
  const doc = createDocument(); doc.body.innerHTML = x.noteCardsHtml(NV, `<div class="bub">${cur.message}</div>`, x.noteTactsHtml(NV));
  const cards = [...doc.querySelectorAll('.ch-acard')].map(c => ({ id: c.getAttribute('data-acard'), n: c.querySelector('.ch-acard-n')?.textContent, open: c.className.includes('is-open'),
    rows: [...c.querySelectorAll('.ch-acard-row')].map(r => [...r.querySelectorAll('button')].map(b => b.textContent)) }));
  return { doc, cards, head: { ...x.noteCardsHead(NV) }, ids: cards.map(c => c.id).join(','), open: cards.filter(c => c.open).map(c => c.id).join(',') };
}

test('issue 2214: a 5-item group opens as 5 equal numbered cards, newest first, the newest open, with the bulk buttons', () => {
  const d = open([...FIVE, LATER], FIVE[0]);
  assert.equal(d.ids, 'o1,o2,o3,o4,o5', '5 cards newest first (the Later one is not in the deck of waiting ones)');
  assert.equal(d.open, 'o1', 'exactly one open: the newest');
  assert.deepEqual(d.cards.map(c => c.n), ['1', '2', '3', '4', '5']);
  assert.deepEqual(d.head, { title: '5 alerts from Oscar', sub: 'Newest first · tap one to read it' });
  assert.deepEqual([...d.doc.querySelectorAll('.ch-acards-bulk button')].map(b => b.textContent), ['Have Oscar handle all 5', 'Done with all']);
  assert.ok(d.doc.querySelector('.ch-acards + .ch-notif-route.is-quiet'), 'routing is the quiet line under the deck');
  // the open card holds its words and its buttons, in words, two rows, the same order everywhere
  assert.equal(d.doc.querySelector('.ch-acard.is-open .ch-acard-body .bub')?.textContent, 'The redesign is live.');
  assert.deepEqual(d.cards[0].rows, [['Have Oscar handle it'], ['Later', 'Done']]);
  assert.ok(d.cards.slice(1).every(c => !c.rows.length), 'the closed cards are one line each');
});

test('issue 2214: opening card 3 keeps the order and opens card 3 in place', () => {
  const d = open(FIVE, FIVE[2]);
  assert.equal(d.ids, 'o1,o2,o3,o4,o5'); assert.equal(d.open, 'o3');
  assert.equal(d.cards[2].n, '3');
});

test('issue 2214: a single alert is the same card alone, "1 alert · 3h ago", same buttons, no bulk row', () => {
  const mail = { id: 'm1', title: 'Mail keeps crashing', message: 'Restarting.', time: 5, app: 'wizard-mail', appName: 'Mail' };
  const x = runRecording(`${deckCode}\nthis.f = { noteTactsHtml, noteCardsHead, noteCardsHtml };`, scope([mail], { noteSrcName: () => 'Mail' })).f, NV = nv(mail, ['app', 'resolve', 'snooze', 'done']);
  const doc = createDocument(); doc.body.innerHTML = x.noteCardsHtml(NV, '<div class="bub">Restarting.</div>', x.noteTactsHtml(NV));
  assert.equal(doc.querySelectorAll('.ch-acard').length, 1); assert.ok(doc.querySelector('.ch-acard.is-open'));
  assert.deepEqual({ ...x.noteCardsHead(NV) }, { title: 'Mail', sub: '1 alert · 3h ago' });
  assert.equal(doc.querySelector('.ch-acards-bulk'), null);
  assert.deepEqual([...doc.querySelectorAll('.ch-acard-row')].map(r => [...r.querySelectorAll('button')].map(b => b.textContent)), [['Have Oscar handle it', 'Open Mail'], ['Later', 'Done']]);
});

test('issue 2993: on the phone the rendered buttons stack with 16px clear and the pair at the left; desktop keeps the 2925 row', async () => {
  const { cascade, parseCss } = await import('./fixtures/mini-css.mjs');
  const mail = { id: 'm1', title: 'Mail keeps crashing', message: 'Restarting.', time: 5, app: 'wizard-mail', appName: 'Mail' };
  const x = runRecording(`${deckCode}\nthis.f = { noteTactsHtml, noteCardsHtml };`, scope([mail], { noteSrcName: () => 'Mail' })).f, NV = nv(mail, ['app', 'resolve', 'snooze', 'done']);
  const sheet = [parseCss(read('core/alert-cards.css'))];
  const look = shell => {
    const doc = createDocument(); doc.documentElement.setAttribute('data-shell', shell);
    doc.body.innerHTML = x.noteCardsHtml(NV, '<div class="bub">Restarting.</div>', x.noteTactsHtml(NV));
    const v = (n, k) => cascade(n, sheet)[k]?.value ?? '', acts = doc.querySelector('.ch-acard-acts'), [r1, r2] = doc.querySelectorAll('.ch-acard-row'), pri = doc.querySelector('.ch-acard-b.is-pri');
    return { dir: v(acts, 'flex-direction'), dir1: v(r1, 'flex-direction'), gap: v(acts, 'gap'), rowGap: v(r1, 'gap'), pairLeft: v(r2, 'margin-left'), pad: v(pri, 'padding'), hatGap: v(pri, 'gap'), laterPad: v(r2.querySelector('button'), 'padding') };
  };
  const phone = look('phone'), desk = look('desktop');
  assert.deepEqual(phone, { dir: 'column', dir1: 'column', gap: '16px 8px', rowGap: '16px 8px', pairLeft: '0', pad: '12px 17px 12px 14px', hatGap: '5px', laterPad: '6px 11px' });
  assert.deepEqual(desk, { dir: '', dir1: '', gap: '16px 8px', rowGap: '16px 8px', pairLeft: 'auto', pad: '6px 11px', hatGap: '6px', laterPad: '6px 11px' });
});

test('issue 2993: a tap that lands between the button rows does nothing, a tap on a button still acts', () => {
  const bindSwipe = runRecording(`${block(drafts, '  function bindSwipe(root, done) {')}\nthis.b = bindSwipe;`, { SEL: '.ch-acard[data-acard]' }).b;
  const on = {}, root = { addEventListener: (t, f, cap) => { if (cap) (on[t] = on[t] || []).push(f); } };
  bindSwipe(root, () => {});
  const later = { getBoundingClientRect: () => ({ left: 58, right: 145, top: 330, bottom: 366 }), closest: q => (q === '.ch-acard-acts button' ? later : q === '.ch-acard-acts' ? {} : null) };
  const gap = { closest: q => (q === '.ch-acard-acts' ? {} : null) };
  const tap = (downOn, x, y, clicked = later) => {
    for (const f of on.pointerdown) f({ pointerType: 'touch', target: downOn, clientX: x, clientY: y });
    const e = { target: clicked, stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {} };
    for (const f of on.click) f(e);
    return e.stopped ? 'dropped' : 'acts';
  };
  assert.equal(tap(gap, 100, 322), 'dropped', 'finger in the gap, touch adjustment clicked Later');
  assert.equal(tap(later, 100, 340), 'acts', 'finger on Later');
  const keyboard = { target: later, stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {} };
  for (const f of on.click) f(keyboard);
  assert.equal(keyboard.stopped, false, 'Enter on a focused button (no finger) still acts');
});

// notifAct: Done / Later on one card of several moves to the next card (below, else above) on the phone too
function acting(items, curId, phone = true) {
  const w = { id: 'chat', thread: '__new__' }, state = { draft: '', trail: ['x'] }, calls = [], toasts = [], flips = [];
  const draft = { text: '', files: [], reply: { key: 'notifications:' + curId } }, cur = items.find(i => i.id === curId);
  const ctx = { ...scope(items), WizCore: { alertCards: { flip: (root, change, leaving) => { flips.push(leaving); change(); } } },
    window: { WosSkinHost: { inboxAct: (...a) => calls.push(a) }, WizConfig: { agent: () => 'Oscar' } }, W: { chat: w }, CH: { chat: state }, H: { changed() {} },
    PHONE: () => phone, keepThreadOpen: () => true, owner: x => x, notifOf: () => ({ id: cur.id, item: cur, acts: ['resolve', 'snooze', 'done'] }), ch: () => state, vib() {}, renderChats() {},
    toast: (...x) => toasts.push(x), elOf: () => 'root', KIT: { drafts: { get: () => draft, clear: () => { draft.reply = null; }, setReply: (_k, r) => { draft.reply = r; } } }, chatsBack: () => { w.thread = null; } };
  vm.createContext(ctx);
  vm.runInContext(`${block(drafts, '  function noteDeck(cur) {')}\n${block(drafts, '  function notifAct(wid, a) {')}`, ctx);
  return { ctx, w, calls, toasts, flips };
}
for (const phone of [true, false]) test(`issue 2214 (${phone ? 'phone' : 'desktop'}): Done on card 3 leaves 4, opens the next one, the thread stays open; Done on the last goes back`, () => {
  let f = acting(FIVE, 'o3', phone); f.ctx.notifAct('chat', 'done');
  assert.deepEqual(f.calls, [['done', 'o3'], ['open', 'o4']], 'card 3 done, then the one below opens');
  assert.deepEqual(f.flips, ['o3'], 'card 3 slides out (FLIP)'); assert.equal(f.w.thread, '__new__', 'thread still open');
  assert.equal(f.toasts[0][1], 'Done · 4 left');
  f = acting(FIVE.slice(0, 2), 'o2', phone); f.ctx.notifAct('chat', 'snooze');
  assert.deepEqual(f.calls, [['snooze', 'o2'], ['open', 'o1']], 'Later on the bottom card opens the one above'); assert.equal(f.toasts[0][1], 'Later · 1 left');
  f = acting([FIVE[0], LATER], 'o1', phone); f.ctx.notifAct('chat', 'done');
  assert.deepEqual(f.calls, [['done', 'o1']]); assert.equal(f.w.thread, null, 'the last waiting one: back to the list');
});

// The Inbox row of a group
function row(it, solo = false) {
  const ctx = { ...base(), esc, ibSoloNames: () => solo, clip: (t, n) => String(t).slice(0, n), ago: () => '2h', noteAt: i => i.time * 1000, notePlain: t => String(t || ''), noteSrcName: () => 'Oscar', noteIcon: () => '',
    ibRow: x => x, ibSig: () => '', ibMark: () => '', IB_BELL: '', AGS: () => null, window: { WizChatsListModel: { notificationRow: () => ({ rank: 3 }) } } };
  ctx.WizCore.alertCards.chips = runRecording(`${block(drafts, '  function chips(titles) {')}\nthis.c = chips;`, {}).c;
  return runRecording(`${between(rows, '  const ibNoteTitle = ', '\n')}\n${block(rows, '  function ibNoteRow(it) {')}\nthis.r = ibNoteRow;`, ctx).r(it);
}
const GROUP = { ...FIVE[0], group: 'notifications', items: FIVE };
test('issue 2214: a group row reads "5 alerts from Oscar", newest title as its line, the others as chips (repeats once, ×3), as a pile', () => {
  const r = row(GROUP);
  assert.equal(r.title, '5 alerts from Oscar'); assert.ok(!r.title.includes(' · '), 'a group row title never contains " · "');
  const doc = createDocument(); doc.body.innerHTML = r.line;
  assert.ok(doc.body.textContent.startsWith('Monthly WhereIsMiguel redesign'), 'newest title as its line: ' + doc.body.textContent);
  // issue 2221: the chips ride on that line (two lines), no separate block under it
  assert.deepEqual([...doc.querySelectorAll('.ch-acard-chip')].map(c => c.textContent), ['App health guard', 'Watch twin chat headers ×3']);
  assert.equal(r.extra || '', '');
  assert.match(r.wrap, /ch-acard-pile is-deep/);
  const one = row(FIVE[1]); assert.equal(one.title, 'App health guard'); assert.equal(one.extra ?? '', ''); assert.ok(!one.wrap.includes('pile'), 'a single alert keeps its plain row');
});
test('issue 2221: a 2-alert group says each thing once: no count badge, no source before its line, no chip', () => {
  const two = [{ id: 'm1', title: 'Morning report finalized', message: 'Ready.', time: 50 }, { id: 'm2', title: 'Morning report ready', message: 'Ready.', time: 40 }];
  const r = row({ ...two[0], group: 'morning-report', items: two });
  assert.equal(r.title, '2 alerts from Oscar');
  assert.equal(r.from, '', 'the title names the source: nothing before the line');
  assert.doesNotMatch(r.mark, /ch-al-n/, 'the title has the number: no count badge');
  const doc = createDocument(); doc.body.innerHTML = r.line;
  assert.equal(doc.body.textContent, 'Morning report finalized'); assert.equal(doc.querySelectorAll('.ch-acard-chip').length, 0, 'no chip for 2');
  assert.doesNotMatch(r.wrap, /is-deep/);
  // 3+ with the same title as the newest: no chip repeats the line
  const same = [0, 1, 2].map(i => ({ id: 's' + i, title: 'Disk almost full', message: 'x', time: 50 - i }));
  doc.body.innerHTML = row({ ...same[0], group: 'g', items: same }).line;
  assert.equal(doc.querySelectorAll('.ch-acard-chip').length, 0, 'never a chip that repeats the line');
});
test('issue 2221: a single alert names its source on its own sender line, so it is as tall as the rows around it', () => {
  // Slim rows (issue 2225): every row is two lines, the sender line with the time, then the title; no in-line source.
  for (const solo of [true, false]) {
    const r = row(FIVE[1], solo);
    assert.match(r.from, /Oscar/, 'the source on the sender line'); assert.equal(r.inLine, undefined); assert.doesNotMatch(r.wrap, /ch-al-inline/);
  }
});
test('issue 2221: an alert row\'s app sigil carries its colour, so it paints (never a blank circle)', () => {
  const notes = read('core/chats-notes.js');
  const mk = html => runRecording(`${block(notes, '  function noteIcon(it) {')}\nthis.f = noteIcon;`, { window: { WizSigil: { html: () => html, of: () => ({ color: '#4fa3ff' }) }, WizCore: {} } }).f;
  assert.equal(mk('<i class="sgi sg-mail" aria-hidden="true"></i>')({ app: 'wizard-mail' }), '<i style="--c:#4fa3ff" class="sgi sg-mail" aria-hidden="true"></i>');
  assert.equal(mk('<i class="sgi sgl" aria-hidden="true" style="--sg:x">M</i>')({ app: 'x' }), '<i class="sgi sgl" aria-hidden="true" style="--c:#4fa3ff;--sg:x">M</i>');
});
test('issue 2221: the group row has no box, inset or floating edge under it', () => {
  const css = read('core/alert-cards.css');
  assert.doesNotMatch(css, /ch-acard-pile::(before|after)|ch-acard-pile\.is-deep::after/, 'no peek pseudo-element');
  assert.doesNotMatch(css, /ch-acard-pile > \.ch-row \{[^}]*(box-shadow|border-radius|background)/, 'no box on the row');
  assert.doesNotMatch(css, /\.ch-acard-pile[^{]*\{[^}]*margin-bottom/, 'no gap under it');
});

test('issue 2214: Have Oscar handle all sends one chat for every id, and every one is done once it is sent', async () => {
  const { default: setup } = await import(new URL('../web/core/unified-inbox.js', import.meta.url));
  const calls = [], on = {}; let act;
  const api = { listen() {}, toast: t => calls.push(['toast', t]), slot: { mount() {} }, on: (k, fn) => { on[k] = fn; },
    inbox: { watch() {}, threads: h => { act = h.act; }, reply: (id, words) => { calls.push(['reply', id, words]); return true; }, done: id => calls.push(['done', id]), set() {} } };
  globalThis.document = createDocument();
  try { setup(api); } finally { delete globalThis.document; }
  act('resolve-all', 'o1 o2 o3');
  assert.equal(calls[0][0], 'reply'); assert.equal(calls[0][1], 'o1'); assert.match(calls[0][2], /^Resolve these 3 notifications/);
  on.sent({ reply: 'notifications:o1' });
  assert.deepEqual(calls.filter(c => c[0] === 'done').map(c => c[1]), ['o1', 'o2', 'o3']);
  on.sent({ reply: 'notifications:o9' });
  assert.deepEqual(calls.filter(c => c[0] === 'done').map(c => c[1]), ['o1', 'o2', 'o3', 'o9'], 'a plain Resolve still finishes only its own');
});

test('issue 2214: the single header says "3h ago", but never "now ago" or "Tue 1 ago"', () => {
  for (const [label, want] of [['3h', '1 alert · 3h ago'], ['now', '1 alert · now'], ['Tue 1', '1 alert · Tue 1']]) {
    const x = runRecording(`${deckCode}\nthis.f = noteCardsHead;`, scope([FIVE[0]], { ago: () => label })).f;
    assert.equal(x(nv(FIVE[0])).sub, want);
  }
});

test('issue 2214: the classic Ready list row (chats-notes.js noteRow) is the same pile', () => {
  const notes = read('core/chats-notes.js');
  const ctx = { ...base(), esc, clip: (t, n) => String(t).slice(0, n), ago: () => '2h', window: { WizChatsListModel: { notificationRow: () => ({ rank: 3 }) } }, noteIcon: () => '' };
  ctx.WizCore.alertCards.chips = runRecording(`${block(drafts, '  function chips(titles) {')}\nthis.c = chips;`, {}).c;
  const f = runRecording([between(notes, '  const noteSrcName = ', '\n'), between(notes, '  const noteAt = ', '\n'), between(notes, '  const notePlain = ', '\n'), between(notes, '  const noteTitle = ', '\n'),
    between(notes, '  const NOTE_BELL = ', '\n'), block(notes, '  function noteInd(it) {'), block(notes, '  function noteRow(it) {'), 'this.r = noteRow;'].join('\n'), ctx).r;
  const doc = createDocument(); doc.body.innerHTML = f(GROUP);
  assert.equal(doc.querySelector('.tp b')?.textContent, '5 alerts from Wizard');
  assert.ok(doc.querySelector('.ch-row-wrap').className.includes('ch-acard-pile'));
  assert.deepEqual([...doc.querySelectorAll('.ch-acard-chip')].map(c => c.textContent), ['App health guard', 'Watch twin chat headers ×3']);
  // issue 2221: the newest title also on the line a compact list shows (phone hides .pv), and no count badge
  assert.equal(doc.querySelector('.ch-chan-line')?.textContent, 'Monthly WhereIsMiguel redesign'); assert.equal(doc.querySelector('.ch-al-n'), null);
});

// Agent parity: alerts are the main agent's. A window pinned to a routed agent (host-profile, container, restricted)
// never opens an alert thread (notifOf refuses it), so it never draws the deck; the main agent's window does.
for (const kind of ['main', 'host-profile', 'container', 'restricted']) test(`issue 2214 parity (${kind}): the alert deck opens only in the main agent's window`, () => {
  const agent = kind === 'main' ? '' : `parity-${kind}`;
  const ctx = { ...base(), KIT: { drafts: { get: () => ({ reply: { key: 'notifications:o1' } }) } }, winAgent: w => w.agent,
    window: { WosSkinHost: { inboxThreads: () => true }, WosBell: { item: id => FIVE.find(i => i.id === id) }, WizCanOpen: () => false } };
  const notifOf = runRecording(`${between(drafts, '  const NOTIF_KEY = ', '\n')}\n${block(drafts, '  function notifOf(w) {')}\nthis.f = notifOf;`, ctx).f;
  const n = notifOf({ thread: '__new__', agent });
  if (kind === 'main') { assert.equal(n?.id, 'o1'); assert.equal(open(FIVE, n.item).ids, 'o1,o2,o3,o4,o5'); }
  else assert.equal(n, null, `${kind}: no alert thread, so no deck`);
});

test('issue 2925: the main button carries the Wizard hat, same label, same order (on for everyone)', () => {
  const x = runRecording(`${deckCode}\nthis.f = { noteTactsHtml };`, scope(FIVE)).f;
  const html = x.noteTactsHtml(nv(FIVE[0], ['app', 'resolve', 'snooze', 'done']));
  assert.match(html, /class="ch-acard-b is-pri" data-chact="resolve"[^>]*><i class="sgi sg-hat" aria-hidden="true"><\/i><span>Have Oscar handle it<\/span>/, 'the hat, same label');
  assert.doesNotMatch(html, /data-chact="resolve"[^>]*><svg/, 'no sparkles on the main button');
  const order = html => [...html.matchAll(/data-chact="(\w+)"/g)].map(m => m[1]).join(',');
  assert.equal(order(html), 'resolve,app,snooze,done', 'same buttons in the same order (focus order kept)');
});
