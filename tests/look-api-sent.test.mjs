// Sent behind one button in every Look (wizard-ux issue 3271). The real web/core/looks.js says where Classic's lists put
// each chat (chats.list `place`, status.counts inbox / sent), asking the shell's own rule (WizCore.chatPlaceWord over
// WizCore.inboxIds); then every built-in Look's real look.js runs on the real look-api.js in a small DOM: one Inbox chat,
// one Working chat and three Sent ones, and the main screen draws the first two, the Sent button says 3 and its list
// holds the three. The same on the real pages: tests/qa-looks-alerts-drafts.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const json = v => JSON.parse(JSON.stringify(v));

function looksApi(extra = {}) {
  const ctx = { console, JSON, Math, Promise, Date, URL, setTimeout, clearTimeout, addEventListener: () => {}, removeEventListener: () => {}, ...extra };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx); vm.runInContext(read('web/core/looks.js'), ctx);
  return ctx.WosLooks;
}
const at = min => new Date(1766800000000 - min * 6e4).toISOString();
const M = { isListWorking: s => s.status === 'running' };
const LIVE = { sessions: [
  { id: 'in1', title: 'Which day?', status: 'completed', attention: { state: 'needs_you' }, updatedAt: at(1) },
  { id: 'wk1', title: 'Drafting', status: 'running', updatedAt: at(2) },
  { id: 'se1', title: 'Booked', status: 'completed', updatedAt: at(3) },
  { id: 'se2', title: 'Filed', status: 'completed', updatedAt: at(4) },
  { id: 'ar1', title: 'Old', status: 'completed', archived: true, updatedAt: at(5) },
] };
// The shell's rule, answered here as Chats answers it: the ids Inbox shows, and the word for one chat.
const chats = ids => ({ inboxIds: () => new Set(ids), chatPlaceWord: (s, set) => s.archived ? 'Archived' : set.has(s.id) ? 'Inbox' : 'Sent' });
const ctxOf = live => ({ look: { id: 'x', permissions: ['chats.list'] }, live: () => live });

test('chats.list says where Classic puts each chat, and status.counts counts them', async () => {
  const L = looksApi({ WizChatsListModel: M, WizCore: chats(['in1']) });
  const rows = json((await L.handle('chats.list', null, ctxOf(LIVE))).result);
  assert.deepEqual(rows.map(r => [r.id, r.status, r.place]), [['in1', 'needs-you', 'inbox'], ['wk1', 'working', 'sent'], ['se1', 'ready', 'sent'], ['se2', 'ready', 'sent']]);
  assert.deepEqual(json((await L.handle('status.counts', null, ctxOf(LIVE))).result), { ready: 2, working: 1, needs_you: 1, snoozed: 0, inbox: 1, sent: 2 });
});

test('without Chats on the page, or when its rule fails, every chat is Inbox: none is tucked away', async () => {
  for (const WizCore of [undefined, {}, { inboxIds: () => { throw new Error('not yet'); }, chatPlaceWord: () => 'Sent' }]) {
    const L = looksApi({ WizChatsListModel: M, ...(WizCore ? { WizCore } : {}) });
    assert.deepEqual([...new Set((await L.handle('chats.list', null, ctxOf(LIVE))).result.map(r => r.place))], ['inbox']);
  }
});

test('an old Inbox chat is still on the list when over 200 newer ones are in Sent', async () => {
  const many = { sessions: [...Array.from({ length: 230 }, (_, i) => ({ id: 's' + i, title: 'S' + i, status: 'completed', updatedAt: at(i) })), { id: 'old', title: 'Old ask', status: 'completed', updatedAt: at(9000) }] };
  const L = looksApi({ WizChatsListModel: M, WizCore: chats(['old']) });
  const rows = (await L.handle('chats.list', null, ctxOf(many))).result;
  assert.equal(rows.length, 200);
  assert.equal(rows.at(-1).id, 'old', 'kept, and still newest first');
});

// ---- the built-in Looks ----
const now = Date.now(), R = (id, title, status, place, min) => ({ id, title, status, place, unread: false, time: now - min * 6e4 });
const ROWS = [R('in1', 'Which day?', 'needs-you', 'inbox', 1), R('wk1', 'Drafting', 'working', 'sent', 2), R('se1', 'Booked', 'ready', 'sent', 3), R('se2', 'Filed', 'ready', 'sent', 4), R('se3', 'Paid', 'needs-you', 'sent', 5)];
const wait = async () => { for (let i = 0; i < 12; i++) await new Promise(setImmediate); };

function lookPage(id, rows) {
  const html = read(`web/looks/${id}/index.html`);
  const document = createDocument({ url: `https://box.test/wizard-os-home/looks/${id}/index.html` });
  // (what the small DOM lacks and the Looks use: a canvas, layout boxes, SVG by namespace, firstChild, prepend and replaceChildren)
  const E = Object.getPrototypeOf(document.body);
  const pen = new Proxy({}, { get: () => () => pen, set: () => true });
  E.replaceChildren ||= function (...ns) { for (const n of [...this.childNodes]) this.removeChild(n); this.append(...ns); };
  E.prepend ||= function (...ns) { for (const n of ns.reverse()) this.insertBefore(n, this.firstChild || null); };
  E.scrollIntoView ||= function () {}; E.getClientRects ||= () => [1]; E.getContext ||= () => pen;
  if (!('firstChild' in document.body)) Object.defineProperty(E, 'firstChild', { get() { return this.childNodes[0] || null; } });
  E.showModal = function () { this.open = true; };
  E.close = function () { this.open = false; this.dispatchEvent({ type: 'close' }); };
  document.createElementNS ||= (_ns, tag) => document.createElement(tag);
  document.body.innerHTML = html.slice(html.indexOf('>', html.indexOf('<body')) + 1, html.indexOf('<script'));
  const calls = [], listeners = {};
  const answers = { 'chats.list': rows, 'apps.list': [], 'notifications.list': [], 'drafts.list': [], 'options.get': {}, 'theme.get': {} };
  const say = data => { for (const f of listeners.message || []) f({ source: host, data: { api: 'wizard.look/1', ...data } }); };
  const host = { postMessage(m) { calls.push(json(m)); setImmediate(() => say({ id: m.id, ok: true, result: json(answers[m.op] ?? null) })); } };
  const ctx = { document, console, Date, Intl, parent: host, innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1, setImmediate,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: (t, f) => (listeners[t] ||= []).push(f), removeEventListener() {} };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(read('web/looks/look-api.js'), ctx); vm.runInContext(read(`web/looks/${id}/look.js`), ctx);
  const ids = (sel, key) => [...document.querySelectorAll(sel)].map(b => b.dataset[key]).sort();
  return { document, calls, say, main: () => ids('button[data-id]', 'id'), listed: () => ids('button[data-sent]', 'sent'), button: document.getElementById('wl-sent') };
}

for (const id of JSON.parse(read('web/looks/index.json')).looks) {
  test(`${id}: the main screen draws Inbox and Working only; Sent is one button with its count and its list`, async () => {
    const p = lookPage(id, ROWS); await wait();
    assert.deepEqual(p.calls.filter(c => c.op === 'error'), []);
    assert.deepEqual(p.main(), ['in1', 'wk1']);
    assert.deepEqual(p.listed(), [], 'no Sent row in the page before the tap');
    assert.equal(p.button.querySelector('.wl-sent-n').textContent, '3');
    assert.equal(p.button.getAttribute('aria-label').toLowerCase(), 'sent: 3 chats');
    p.button.click();
    assert.deepEqual(p.listed(), ['se1', 'se2', 'se3']);
    p.document.querySelector('button[data-sent="se2"]').click();
    assert.equal(p.calls.filter(c => c.op === 'chats.open').at(-1).args.id, 'se2');
    // A chat moves while the list is open: one leaves Sent for Inbox, both follow.
    p.say({ event: 'chats', data: ROWS.map(r => r.id === 'se1' ? { ...r, place: 'inbox' } : r) });
    assert.deepEqual(p.listed(), ['se2', 'se3']); assert.deepEqual(p.main(), ['in1', 'se1', 'wk1']);
    // Back with the Look in front, and Home, close the list.
    for (const event of ['back', 'home']) { p.say({ event, data: null }); assert.deepEqual(p.listed(), [], event); p.button.click(); assert.equal(p.listed().length, 2); }
  });
}

test('only Sent chats left: the Look says nothing needs him, never that he has no chats', async () => {
  const p = lookPage('simple', ROWS.filter(r => r.id.startsWith('se'))); await wait();
  const line = p.document.getElementById('empty');
  assert.equal(line.hidden, false); assert.equal(line.textContent, 'Nothing needs you. Finished chats are in Sent.');
  p.say({ event: 'chats', data: [] });
  assert.equal(line.textContent, 'No chats yet. Write below to start one.');
});

test('an older Wizard that sends no place keeps every chat on the main screen', async () => {
  const p = lookPage('simple', ROWS.map(({ place, ...r }) => r)); await wait();
  assert.equal(p.main().length, 5); assert.equal(p.button.querySelector('.wl-sent-n').textContent, '0');
});
