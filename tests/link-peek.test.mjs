// Links wait for a tap (wizard-ux issue 2131; on for everyone): the view a reply links to waits on a card inside the
// reply instead of opening beside the thread by itself (wizard-ux issue 3036 moved it there; James approved, on for
// everyone, the switch wizard/reply-card-inline removed). Runs the real web/core/bound-view.js in a vm.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';

const src = readFileSync(new URL('../web/core/bound-view.js', import.meta.url), 'utf8');
function setup({ holder, peek = true, href = '/reports/weekly/index.html', words = 'Weekly report', appAt = () => null } = {}) {
  const opened = [], cards = [], hidden = [], asked = [];
  const ctx = { URL, location: { href: 'https://wizard.test/wizard-os-home/', origin: 'https://wizard.test' }, window: {},
    document: { documentElement: { dataset: { tweaks: 'wizard/unified-inbox' } } } };
  ctx.window.WizCore = { deeplink: null };
  ctx.window.WosSkinHost = holder && { routeOpen: (k, d, go) => { asked.push([k, { ...d }]); return holder(k, d, go); } };
  vm.runInNewContext(src, ctx);
  let link = { href, words };
  const a = () => ({ getAttribute: () => link.href, hasAttribute: () => false, closest: () => null, textContent: link.words });
  let n = 1;
  const msg = () => ({ textContent: 'reply ' + n + ' ' + link.href, querySelectorAll: () => [a()] });
  const el = { querySelectorAll: s => s === '.ch-msgs .msg.a' ? Array.from({ length: n }, msg) : [], querySelector: () => null };
  const w = { id: 'c1', app: 'chats', thread: 's1' };
  const H = { windows: () => [w], win: () => w, findApp: () => null, APP: {}, appAt, linkTitle: () => 'index.html', title: () => 'Chat',
    visible: () => true, close() {}, reload() {}, open: obj => opened.push(obj.url),
    ...(peek ? { peek: { show: (wid, p) => cards.push({ wid, ...p }), hide: wid => hidden.push(wid) } } : {}) };
  const B = ctx.window.WosBoundView.create(H);
  return { B, el, w, opened, cards, hidden, asked, next(h, words2) { n++; link = { href: h, words: words2 }; } };
}

test('phone (no peek hook from its shell): the view still opens beside the thread by itself', () => {
  const t = setup({ peek: false }); t.B.shown('c1', t.el);
  assert.deepEqual(t.opened, ['/reports/weekly/index.html']);
});

test('desktop: nothing opens by itself; a card names the link by its own words', () => {
  const t = setup(); t.B.shown('c1', t.el); t.B.shown('c1', t.el);
  assert.deepEqual(t.opened, [], 'no view beside the thread');
  assert.equal(t.cards.length, 2); const c = t.cards[0];
  assert.equal(c.wid, 'c1'); assert.equal(c.title, 'Weekly report'); assert.equal(c.url, '/reports/weekly/index.html'); assert.equal(c.key, t.cards[1].key, 'a repaint keeps the same card');
});

test('a bare URL as the link words: the card uses the page name instead', () => {
  const t = setup({ words: 'https://wizard.test/reports/weekly/index.html' }); t.B.shown('c1', t.el);
  assert.equal(t.cards[0].title, 'index.html');
});

test('Open (stock desktop, Classic): the same view beside the thread as before; the card goes and stays gone', () => {
  const t = setup(); t.B.shown('c1', t.el); t.cards[0].open();
  assert.deepEqual(t.opened, ['/reports/weekly/index.html']); assert.ok(t.hidden.includes('c1'));
  t.cards.length = 0; t.opened.length = 0;
  t.w.thread = 's1'; t.B.shown('c1', null); t.B.shown('c1', t.el);
  assert.equal(t.cards.length, 0, 'opened once: no card again for that reply');
});

test('Open (AI apps: no view beside the thread): opens it the way a tap does, the right panel', () => {
  const held = (k, d, go) => (k === 'beside' ? true : k === 'link' ? (held.links = (held.links || 0) + 1, true) : false);
  const t = setup({ holder: held }); t.B.shown('c1', t.el);
  assert.deepEqual(t.asked, [], 'showing the card asks nothing and opens nothing');
  t.cards[0].open();
  assert.deepEqual(t.asked.map(x => x[0]), ['beside', 'link']);
  assert.deepEqual(t.asked[1][1], { url: '/reports/weekly/index.html', title: 'index.html', app: '' });
  assert.deepEqual(t.opened, []);
  // an app's own link names that app
  const t2 = setup({ holder: held, appAt: rel => rel.startsWith('/reports/') ? { id: 'reports', name: 'Reports' } : null }); t2.B.shown('c1', t2.el); t2.cards[0].open();
  assert.equal(t2.asked[1][1].app, 'reports');
});

test('×: hidden for that reply, also after the thread is left and opened again; a newer reply with another link shows a new card', () => {
  const t = setup(); t.B.shown('c1', t.el); t.cards[0].dismiss();
  assert.ok(t.hidden.includes('c1')); t.cards.length = 0;
  t.B.shown('c1', null); t.B.shown('c1', t.el); assert.equal(t.cards.length, 0, '× holds');
  t.next('/reports/budget/index.html', 'Budget'); t.B.shown('c1', t.el);
  assert.equal(t.cards.length, 1); assert.equal(t.cards[0].title, 'Budget'); assert.deepEqual(t.opened, []);
});

test('the card hides when its thread has no link any more or is closed', () => {
  const t = setup(); t.B.shown('c1', t.el); t.hidden.length = 0;
  t.B.shown('c1', null); assert.deepEqual(t.hidden, ['c1']);
});

// The card itself (peekCard) inside the latest reply (wizard-ux issue 3036; on for everyone): runs the real
// web/core/bound-view.js peekCard on tests/fixtures/mini-dom.mjs. The card sits in the latest reply between its text
// and its time/Copy/Share row, in one row, with no transcript margin; the preview goes above it, below it, or
// nowhere by the room inside the transcript; one card at a time. The thread's live repaint (web/core/dom-morph.js
// `stay`) keeps the card where it is.
function chat({ msgs = { top: 100, bottom: 800 }, cardTop = 600, replies = 2 } = {}) {
  const doc = createDocument();
  const rects = new Map(), observers = [];
  const win = { innerWidth: 1440, innerHeight: 900, addEventListener() {}, getComputedStyle: () => ({ paddingLeft: '56px', paddingRight: '56px' }),
    MutationObserver: class { constructor(f) { observers.push(f); } observe() {} } };
  doc.defaultView = win;
  const at = doc.createElement('div'); doc.body.appendChild(at);
  const reply = (n, link) => `<div class="msg a"><div class="bub"><p>Reply ${n}${link ? ` <a href="${link}">Weekly report</a>` : ''}</p></div><div class="mmeta"><time>17:3${n}</time><button>Copy</button></div></div>`;
  at.innerHTML = `<div class="ch-thread"><div class="ch-msgs"><div class="msg u"><div class="bub">Make it</div></div>${Array.from({ length: replies }, (_, i) => reply(i + 1, i === replies - 1 ? '/reports/weekly/index.html' : '')).join('')}</div><div class="ch-compose"><textarea></textarea></div></div>`;
  const box = at.querySelector('.ch-msgs'), comp = at.querySelector('.ch-compose');
  const proto = Object.getPrototypeOf(box);
  proto.getClientRects = function () { return this.isConnected ? [1] : []; };
  proto.getBoundingClientRect = function () {
    if (this.classList.contains('wos-link-peek')) return { top: cardTop, bottom: cardTop + 56, left: 482, right: 862, width: 380, height: 56 };
    const r = rects.get(this) || { top: 0, bottom: 0, left: 0, right: 0 }; return { ...r, width: r.right - r.left, height: r.bottom - r.top };
  };
  Object.assign(box, { clientWidth: 860, clientHeight: msgs.bottom - msgs.top, scrollTop: 0, scrollHeight: 2000 });
  rects.set(box, { ...msgs, left: 460, right: 1320 }); rects.set(comp, { top: msgs.bottom, bottom: msgs.bottom + 60, left: 460, right: 1320 });
  const ctx = { URL, location: { href: 'https://wizard.test/wizard-os-home/', origin: 'https://wizard.test' }, document: doc, window: { WizCore: { deeplink: null, esc: v => String(v) } } };
  vm.runInNewContext(src, ctx);
  const P = ctx.window.WosBoundView.peekCard({ doc });
  const calls = [];
  const show = (key = 'k1', title = 'Weekly report') => P.show('c1', { key, url: '/reports/weekly/index.html', app: '', title, at, open: () => calls.push('open'), dismiss: () => calls.push('dismiss') });
  const last = () => [...box.querySelectorAll('.msg.a')].at(-1);
  return { doc, at, box, P, show, last, calls, ctx, observers, reply };
}

test('the card sits in the latest reply, after its text and above its time/Copy row, with no transcript margin', () => {
  const t = chat(); t.show();
  const card = t.doc.querySelector('.wos-link-peek');
  assert.equal(card.parentElement, t.last(), 'inside the latest reply');
  assert.ok(card.previousElementSibling.classList.contains('bub'), 'after the reply text');
  assert.ok(card.nextElementSibling.classList.contains('mmeta'), 'before the time/Copy/Share row');
  assert.equal(t.box.style.getPropertyValue('padding-right'), '', 'the transcript gets no margin');
  // one row: sigil, words, "Opens beside this chat", Open, ×
  const row = card.querySelector('.lpk-row');
  assert.deepEqual(row.children.map(c => c.getAttribute('data-lpk') || c.className), ['lpk-ic', 'lpk-t', 'open', 'dismiss']);
  assert.equal(card.querySelector('.lpk-t b').textContent, 'Weekly report');
  assert.equal(card.querySelector('.lpk-t small').textContent, 'Opens beside this chat');
  // Open and × run the same open()/dismiss() the card had before
  card.onclick({ target: card.querySelector('[data-lpk="open"]'), stopPropagation() {} });
  card.onclick({ target: card.querySelector('[data-lpk="dismiss"]'), stopPropagation() {} });
  assert.deepEqual(t.calls, ['open', 'dismiss']);
  t.P.hide('c1'); assert.equal(t.doc.querySelector('.wos-link-peek'), null, 'hide takes it out of the reply');
});

test('the preview goes above the card, below it with too little room above, nowhere when neither fits', () => {
  for (const [msgs, cardTop, want] of [[{ top: 100, bottom: 800 }, 600, 'up'], [{ top: 100, bottom: 800 }, 200, 'down'], [{ top: 100, bottom: 330 }, 150, '']]) {
    const t = chat({ msgs, cardTop }); t.show();
    const card = t.doc.querySelector('.wos-link-peek');
    assert.equal(card.getAttribute('data-pv') || '', want, JSON.stringify([msgs, cardTop]));
    assert.equal(card.hasAttribute('data-nopv'), !want);
    if (want) assert.equal(card.style.getPropertyValue('--lpk-pvh'), '186px');
    card.onpointerenter();
    const pv = card.querySelector('.lpk-pv');
    assert.equal(pv.querySelectorAll('iframe').length, want ? 1 : 0, 'the preview loads only when it has room');
    if (want) assert.equal(card.style.getPropertyValue('--lpk-scale'), String(Math.round(382 / 1080 * 1e4) / 1e4), 'scaled to the card width');
  }
});

test('one card at a time, and a newer reply with another link gets its own card', () => {
  const t = chat(); t.show('k1');
  t.box.insertAdjacentHTML('beforeend', t.reply(3, '/reports/budget/index.html'));
  t.show('k2', 'Budget');
  const cards = t.doc.querySelectorAll('.wos-link-peek');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].parentElement, t.last()); assert.equal(cards[0].querySelector('.lpk-t b').textContent, 'Budget');
  // the same link in a repaint: the same card node, moved to the newest reply when it is not there
  const same = cards[0]; t.box.insertAdjacentHTML('beforeend', t.reply(4, '/reports/budget/index.html')); t.show('k2', 'Budget');
  assert.equal(t.doc.querySelector('.wos-link-peek'), same); assert.equal(same.parentElement, t.last());
});

test('which reply this is ignores the card inside it (a bound view is not reloaded by the card)', () => {
  const t = chat(); const H = { findApp: () => null, APP: {}, appAt: () => null, linkTitle: () => 'index.html' };
  const before = t.ctx.window.WosBoundView.target(t.at, H); t.show();
  const after = t.ctx.window.WosBoundView.target(t.at, H);
  assert.ok(before && t.last().querySelector('.wos-link-peek'));
  assert.deepEqual([after.key, after.rk], [before.key, before.rk]);
});

// hover preview keeps the browser boundary, inside a real reply.
test('hover preview: same-origin without the boundary; an app page under the boundary never gets the shell origin', () => {
  for (const [boundary, url, want] of [[false, '/reports/x/', 'allow-same-origin allow-scripts'], [true, '/reports/x/', 'allow-scripts'], [true, '/wizard-os-home/views/a.html', 'allow-same-origin allow-scripts']]) {
    const t = chat();
    t.ctx.window.WizBrowserBoundary = boundary ? { enabled: true, frameAttributes: u => u.startsWith('/wizard-os-home/') ? '' : 'sandbox="allow-scripts"' } : undefined;
    t.P.show('c1', { key: 'k', url, app: 'reports', title: 'R', at: t.at, open() {}, dismiss() {} });
    const card = t.doc.querySelector('.wos-link-peek'); card.onpointerenter();
    const f = card.querySelector('.lpk-pv iframe');
    assert.equal(f.getAttribute('sandbox'), want, `${boundary} ${url}`);
    assert.match(f.getAttribute('allow'), /geolocation 'none'/);
  }
});

// Agent chat parity (AGENTS.md): the real create() hands the main agent's thread and each routed agent's thread
// (host-profile, container, restricted; synthetic records) to the real card, which sits in that thread's own latest
// reply with no margin; Open opens the link for that thread's agent and × keeps it gone for that reply.
test('main and routed threads (host-profile, container, restricted) get the same card in their own reply', () => {
  for (const agent of ['', 'hp-agent', 'ct-agent', 'rs-agent']) {
    const t = chat(), k = agent || 'main';
    const w = { id: 'c1', app: 'chats', thread: agent ? agent + ':s1' : 's1', agent }, opened = [];
    const H = { windows: () => [w], win: () => w, findApp: () => null, APP: {}, appAt: () => null, linkTitle: () => 'index.html', title: () => 'Chat',
      visible: () => true, close() {}, reload() {}, open: obj => opened.push([obj.url, obj.from.agent]), peek: t.P };
    const B = t.ctx.window.WosBoundView.create(H); B.shown('c1', t.at);
    const card = t.doc.querySelector('.wos-link-peek');
    assert.ok(card, k); assert.equal(card.parentElement, t.last(), `${k}: in that thread's latest reply`);
    assert.ok(card.nextElementSibling.classList.contains('mmeta'), k);
    assert.equal(t.box.style.getPropertyValue('padding-right'), '', `${k}: no margin`);
    assert.equal(card.querySelector('.lpk-t b').textContent, 'Weekly report', k);
    B.shown('c1', t.at); assert.equal(t.doc.querySelectorAll('.wos-link-peek').length, 1, `${k}: a repaint keeps one card`);
    card.onclick({ target: card.querySelector('[data-lpk="open"]'), stopPropagation() {} });
    assert.deepEqual(opened, [['/reports/weekly/index.html', agent]], `${k}: Open opens it for that thread`);
    assert.equal(t.doc.querySelector('.wos-link-peek'), null, `${k}: Open takes the card away`);
    B.shown('c1', t.at); assert.equal(t.doc.querySelector('.wos-link-peek'), null, `${k}: and it stays gone for that reply`);
  }
});
