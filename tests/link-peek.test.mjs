// Links wait for a tap (wizard-ux issue 2131; on for everyone): the view a reply links to waits on a card at the
// right edge instead of opening beside the thread by itself. Runs the real web/core/bound-view.js in a vm.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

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

// The card itself (peekCard) on a tiny fake document: the hover preview keeps the browser boundary.
function cardDoc({ boundary } = {}) {
  const made = [];
  const node = tag => { const n = { tag, attrs: {}, children: [], firstChild: null, setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
    hasAttribute(k) { return k in this.attrs; },
    appendChild(c) { this.children.push(c); this.firstChild = this.children[0]; c.parent = this; }, remove() { this.removed = true; } };
    if (tag === 'aside') { n.box = node('div'); n.querySelector = sel => sel === '.lpk-pv' ? n.box : null; }
    made.push(n); return n; };
  const root = { dataset: {} };
  const doc = { documentElement: root, body: node('body'), createElement: node, defaultView: {}, querySelectorAll: () => [] };
  const ctx = { URL, location: { href: 'https://wizard.test/wizard-os-home/', origin: 'https://wizard.test' }, setTimeout,
    MutationObserver: class { constructor() {} observe() {} }, document: doc,
    window: { WizCore: { deeplink: null, esc: v => String(v) }, ...(boundary ? { WizBrowserBoundary: { enabled: true, frameAttributes: (u) => u.startsWith('/wizard-os-home/') ? '' : 'sandbox="allow-scripts"' } } : {}) } };
  vm.runInNewContext(src, ctx);
  const P = ctx.window.WosBoundView.peekCard({ doc });
  return { P, doc, root, made };
}
test('hover preview: same-origin without the boundary; an app page under the boundary never gets the shell origin', () => {
  for (const [boundary, url, want] of [[false, '/reports/x/', 'allow-same-origin allow-scripts'], [true, '/reports/x/', 'allow-scripts'], [true, '/wizard-os-home/views/a.html', 'allow-same-origin allow-scripts']]) {
    const d = cardDoc({ boundary }); d.P.show('c1', { key: 'k', url, app: 'reports', title: 'R', open() {}, dismiss() {} });
    const card = d.doc.body.children[0]; card.onpointerenter();
    const f = card.box.children[1];
    assert.equal(card.box.children[0].tag, 'b');
    assert.equal(f.tag, 'iframe'); assert.equal(f.src, url); assert.equal(f.getAttribute('sandbox'), want, `${boundary} ${url}`);
    assert.match(f.getAttribute('allow'), /geolocation 'none'/);
  }
});

// Reply card at the top (wizard-ux issue 2927; on for everyone): placed from its chat, preview skipped
// when there is too little room.
function topDoc({ msgs, compose, inner = { w: 1440, h: 900 }, cardH = 107, drive = false }) {
  const rect = r => ({ left: r.l, top: r.t, right: r.r, bottom: r.b, width: r.r - r.l, height: r.b - r.t });
  const el = (r, extra = {}) => ({ isConnected: true, getClientRects: () => [1], getBoundingClientRect: () => rect(r), ...extra });
  const comp = el(compose), thread = { querySelectorAll: s => s === '.ch-compose' ? [comp] : [] };
  const ms = {}, m = el(msgs, { parentElement: thread, clientWidth: msgs.r - msgs.l, clientHeight: msgs.b - msgs.t, scrollTop: 0, scrollHeight: msgs.b - msgs.t,
    pad: { l: msgs.pl ?? 56, r: msgs.pr ?? 56 }, style: { setProperty: (k, v, imp) => { ms[k] = [v, imp]; }, removeProperty: k => { delete ms[k]; }, getPropertyValue: k => ms[k]?.[0] || '' } });
  const at = el({ l: 0, t: 0, r: inner.w, b: inner.h }, { querySelectorAll: s => s === '.ch-msgs' ? [m] : [] });
  const props = {}, attrs = {};
  const card = { tag: 'aside', style: { setProperty: (k, v) => { props[k] = v; }, removeProperty: k => { delete props[k]; } }, attrs, children: [],
    toggleAttribute: (k, v) => { if (v) attrs[k] = ''; else delete attrs[k]; }, removeAttribute: k => { delete attrs[k]; }, hasAttribute: k => k in attrs, setAttribute(k, v) { attrs[k] = v; },
    getBoundingClientRect: () => { const right = inner.w - parseFloat(props['--lpk-right'] || 16), top = parseFloat(props['--lpk-top'] || 378); return rect({ l: right - 248, t: top, r: right, b: top + cardH }); },
    remove() {} };
  card.box = { children: [], firstChild: null, appendChild(c) { this.children.push(c); this.firstChild = this.children[0]; } };
  card.querySelector = s => s === '.lpk-pv' ? card.box : null;
  const node = tag => tag === 'aside' ? card : { tag, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } };
  const doc = { documentElement: { dataset: {} }, body: { appendChild() {} }, createElement: node, defaultView: { innerWidth: inner.w, innerHeight: inner.h, getComputedStyle: x => ({ paddingLeft: x.pad.l + 'px', paddingRight: x.pad.r + 'px' }) }, querySelectorAll: () => [] };
  const ctx = { URL, location: { href: 'https://wizard.test/wizard-os-home/', origin: 'https://wizard.test' }, window: { WizCore: { deeplink: null, esc: v => String(v) } } };
  vm.runInNewContext(src, ctx);
  const P = ctx.window.WosBoundView.peekCard({ doc, appName: id => id === 'reports' ? 'Reports' : '' });
  if (drive) return { P, ctx, at, card, props, attrs, ms };
  P.show('c1', { key: 'k', url: '/reports/x/', app: 'reports', title: 'R', at, open() {}, dismiss() {} });
  return { P, card, props, attrs, ms };
}
test('reply card at the top: 12 px under the transcript top, 16 px in from the chat edge; preview under it with a label', () => {
  const { card, props, attrs } = topDoc({ msgs: { l: 460, t: 146, r: 1320, b: 823 }, compose: { l: 460, t: 823, r: 1320, b: 892 } });
  assert.equal(props['--lpk-top'], '158px'); assert.equal(props['--lpk-right'], '136px'); assert.equal(props['--lpk-pvh'], '186px');
  assert.ok(!('data-nopv' in attrs));
  card.onpointerenter();
  assert.deepEqual(card.box.children.map(c => c.tag), ['b', 'iframe']); assert.equal(card.box.children[0].textContent, 'Reports');
});
test('reply card at the top: a short or narrow chat skips the preview and loads nothing; the card stays', () => {
  for (const [msgs, compose, inner] of [[{ l: 440, t: 48, r: 1440, b: 282 }, { l: 556, t: 282, r: 1324, b: 336 }, { w: 1440, h: 360 }],
    [{ l: 440, t: 48, r: 900, b: 822 }, { l: 440, t: 822, r: 900, b: 876 }, { w: 900, h: 900 }]]) {
    const { card, attrs } = topDoc({ msgs, compose, inner });
    assert.ok('data-nopv' in attrs, JSON.stringify(msgs)); card.onfocusin();
    assert.deepEqual(card.box.children, [], 'no preview loaded');
  }
});

// A clear right margin (wizard-ux issue 2946): while the card shows, the transcript's right padding reaches 24 px left
// of the card (and so of the preview under it); hover changes nothing; hide gives the padding back; a chat too narrow
// for a readable column keeps its padding and gets no preview.
test('reply card: the transcript keeps a clear right margin for the card and preview, set before hover, given back on hide', () => {
  const t = topDoc({ msgs: { l: 440, t: 48, r: 1440, b: 822, pl: 116, pr: 116 }, compose: { l: 556, t: 822, r: 1324, b: 876 } });
  // card 1176-1424: content ends at 1176 - 24 = 1152, 288 px in from the transcript's right edge
  assert.deepEqual(t.ms['padding-right'], ['288px', 'important']); assert.ok(!('data-nopv' in t.attrs));
  t.card.onpointerenter(); assert.deepEqual(t.ms['padding-right'], ['288px', 'important'], 'hover keeps the same margin');
  t.P.hide(); assert.equal(t.ms['padding-right'], undefined, 'hide gives the padding back');
  // a column already ending left of the card keeps its own padding
  const w = topDoc({ msgs: { l: 0, t: 48, r: 1440, b: 822, pl: 400, pr: 400 }, compose: { l: 400, t: 822, r: 1040, b: 876 } });
  assert.equal(w.ms['padding-right'], undefined);
  // too narrow for a readable column beside the card: no margin, no preview, the card stays
  const n = topDoc({ msgs: { l: 320, t: 48, r: 760, b: 822, pl: 24, pr: 24 }, compose: { l: 320, t: 822, r: 760, b: 876 }, inner: { w: 760, h: 900 } });
  assert.equal(n.ms['padding-right'], undefined); assert.ok('data-nopv' in n.attrs);
});

// Agent chat parity (AGENTS.md): the card is the same for the main agent's thread and a routed agent's (host-profile,
// container, restricted): the real create() hands each thread to the real peek card, placed from that thread, and Open
// and × behave the same.
test('reply card at the top: main and routed threads (host-profile, container, restricted) get the same card and place', () => {
  for (const agent of ['', 'hp-agent', 'ct-agent', 'rs-agent']) {
    const t = topDoc({ drive: true, msgs: { l: 460, t: 146, r: 1320, b: 823 }, compose: { l: 460, t: 823, r: 1320, b: 892 } });
    const a = () => ({ getAttribute: () => '/reports/weekly/index.html', hasAttribute: () => false, closest: () => null, textContent: 'Weekly report' });
    const msg = { textContent: 'reply /reports/weekly/index.html', querySelectorAll: () => [a()] };
    const q = t.at.querySelectorAll;
    t.at.querySelectorAll = s => s === '.ch-msgs .msg.a' ? [msg] : q(s); t.at.querySelector = () => null;
    const w = { id: 'c1', app: 'chats', thread: agent ? agent + ':s1' : 's1', agent }, opened = [];
    let shown = null; const P = { show: (wid, p) => { shown = p; t.P.show(wid, p); }, hide: wid => t.P.hide(wid) };
    const H = { windows: () => [w], win: () => w, findApp: () => null, APP: {}, appAt: () => null, linkTitle: () => 'index.html', title: () => 'Chat',
      visible: () => true, close() {}, reload() {}, open: obj => opened.push([obj.url, obj.from.agent]), peek: P };
    const B = t.ctx.window.WosBoundView.create(H); B.shown('c1', t.at);
    const k = agent || 'main';
    assert.ok(shown, k); assert.equal(shown.at, t.at, `${k}: the card gets its own thread`); assert.equal(shown.title, 'Weekly report');
    assert.equal(t.props['--lpk-top'], '158px', k); assert.equal(t.props['--lpk-right'], '136px', k); assert.ok(!('data-nopv' in t.attrs), k);
    shown.open(); assert.deepEqual(opened, [['/reports/weekly/index.html', agent]], `${k}: Open opens it for that thread`);
  }
});
