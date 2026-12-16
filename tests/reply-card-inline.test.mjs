// The card inside the reply (wizard-ux issue 3036; switch wizard/reply-card-inline, off by default): runs the real
// web/core/bound-view.js peekCard on tests/fixtures/mini-dom.mjs. With the switch on the card is drawn in the latest
// reply between its text and its time/Copy/Share row, in one row, with no transcript margin; the preview goes above
// it, below it, or nowhere by the room inside the transcript; one card at a time. With it off the card is today's.
// The thread's live repaint (web/core/dom-morph.js `stay`) keeps the card where it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDocument } from './fixtures/mini-dom.mjs';

const src = readFileSync(new URL('../web/core/bound-view.js', import.meta.url), 'utf8');
const ID = 'wizard/reply-card-inline';

function chat({ on = true, msgs = { top: 100, bottom: 800 }, cardTop = 600, replies = 2 } = {}) {
  const doc = createDocument();
  if (on) doc.documentElement.setAttribute('data-tweaks', 'wizard/unified-inbox ' + ID);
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

test('switch on: the card sits in the latest reply, after its text and above its time/Copy row, with no transcript margin', () => {
  const t = chat(); t.show();
  const card = t.doc.querySelector('.wos-link-peek');
  assert.equal(card.parentElement, t.last(), 'inside the latest reply');
  assert.ok(card.previousElementSibling.classList.contains('bub'), 'after the reply text');
  assert.ok(card.nextElementSibling.classList.contains('mmeta'), 'before the time/Copy/Share row');
  assert.ok(card.hasAttribute('data-inline'));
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

test('switch on: the preview goes above the card, below it with too little room above, nowhere when neither fits', () => {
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

test('switch on: one card at a time, and a newer reply with another link gets its own card', () => {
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

test('switch off: the card is today\'s (on the page, not in the reply, "From this reply", margin kept); flipping the switch redraws it', () => {
  const t = chat({ on: false }); t.show();
  const card = t.doc.querySelector('.wos-link-peek');
  assert.equal(card.parentElement, t.doc.body); assert.ok(!card.hasAttribute('data-inline'));
  assert.equal(card.querySelector('.lpk-t small').textContent, 'From this reply');
  assert.deepEqual(card.querySelector('.lpk-row').children.map(c => c.getAttribute('data-lpk') || c.className), ['lpk-ic', 'lpk-t', 'dismiss']);
  t.doc.documentElement.setAttribute('data-tweaks', ID); t.observers.forEach(f => f());
  const now = t.doc.querySelector('.wos-link-peek');
  assert.equal(t.doc.querySelectorAll('.wos-link-peek').length, 1); assert.equal(now.parentElement, t.last(), 'on: moved into the reply');
  assert.equal(t.box.style.getPropertyValue('padding-right'), '', 'and the margin is given back');
});

test('which reply this is ignores the card inside it (a bound view is not reloaded by the card)', () => {
  const t = chat(); const H = { findApp: () => null, APP: {}, appAt: () => null, linkTitle: () => 'index.html' };
  const before = t.ctx.window.WosBoundView.target(t.at, H); t.show();
  const after = t.ctx.window.WosBoundView.target(t.at, H);
  assert.ok(before && t.last().querySelector('.wos-link-peek'));
  assert.deepEqual([after.key, after.rk], [before.key, before.rk]);
});

// Agent chat parity (AGENTS.md): the real create() hands the main agent's thread and each routed agent's thread
// (host-profile, container, restricted; synthetic records) to the real card, which sits in that thread's own latest
// reply with no margin; Open opens the link for that thread's agent and × keeps it gone for that reply.
test('switch on: main and routed threads (host-profile, container, restricted) get the same card in their own reply', () => {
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
