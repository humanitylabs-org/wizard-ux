// Alerts and drafts in every Look (wizard-ux issue 3217): a Look shows everything Classic's Inbox shows. The real
// web/core/looks.js answers drafts.list / drafts.open (permission drafts.read) from the shell's drafts store
// (core/chat-kit.js WosChat.drafts): the Drafts section's unsent new chats and the drafts in a chat on the owner's list,
// never the words without chats.read; the real web/looks/look-api.js WizardLook.inbox.mount draws the alerts and drafts
// as tappable rows that open them; and every built-in Look asks for both permissions and mounts them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createDocument } from './fixtures/mini-dom.mjs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const json = v => JSON.parse(JSON.stringify(v));

function looksApi() {
  const ctx = { console, JSON, Math, Promise, Date, URL, setTimeout, clearTimeout, addEventListener: () => {}, removeEventListener: () => {} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx); vm.runInContext(read('web/core/looks.js'), ctx);
  return { L: ctx.WosLooks, ctx };
}
// The drafts store as chat-kit keeps it: the live new chat, a saved new chat, a reply waiting on an alert, a chat's
// draft, a draft in an archived chat, an empty slot and a channel's box.
const STORE = {
  new: { text: 'SECRET words for a new chat', files: [], at: 500 },
  'new:abcd1234': { text: '', files: [{ id: 'f1', name: 'plan.pdf' }], at: 400 },
  'new:rply0001': { text: '', files: [], at: 450, reply: { key: 'notifications:n1', title: 'Flight moved', message: 'SECRET' } },
  'direct:s1': { text: 'SECRET half a reply', files: [], at: 300 },
  'direct:s9': { text: 'in an archived chat', files: [], at: 600 },
  'new:empty000': { text: '   ', files: [], at: 700 },
  'chan:general': { text: 'a channel post', files: [], at: 800 },
};
const D = { all: () => json(STORE), get: k => ({ text: STORE[k]?.text || '', files: STORE[k]?.files || [], reply: STORE[k]?.reply || null }) };
const SESSIONS = [{ id: 's1', title: 'Weekend plans' }, { id: 's9', title: 'Old', archived: true }];

function ctxFor(L, perms, shell, log = []) {
  return { look: { id: 'x', permissions: perms }, sources: () => ({ drafts: D }), live: () => ({ sessions: SESSIONS }), shell: () => shell,
    away: (...a) => log.push(['away', ...a]), opened: () => log.push(['opened']), back: () => log.push(['back']) };
}

test('drafts.list: the drafts Classic\'s Inbox shows, newest first, without their words unless chats.read', async () => {
  const { L } = looksApi();
  const r = await L.handle('drafts.list', null, ctxFor(L, ['drafts.read']));
  assert.equal(r.ok, true);
  assert.deepEqual(json(r.result), [
    { id: 'new', chat_id: '', title: 'New chat', time: 500 },
    { id: 'new:rply0001', chat_id: '', title: 'New chat', time: 450 },
    { id: 'new:abcd1234', chat_id: '', title: 'New chat', time: 400 },
    { id: 'direct:s1', chat_id: 's1', title: 'Weekend plans', time: 300 },
  ]);
  assert.ok(!/SECRET/.test(JSON.stringify(r.result)), 'no draft words without chats.read');
  const withText = await L.handle('drafts.list', null, ctxFor(L, ['drafts.read', 'chats.read']));
  assert.equal(withText.result[0].text, 'SECRET words for a new chat');
  assert.equal(withText.result[3].text, 'SECRET half a reply');
  assert.equal((await L.handle('drafts.list', null, ctxFor(L, ['chats.list']))).error, 'permission');
  assert.equal((await L.handle('drafts.watch', null, ctxFor(L, ['notifications.read']))).error, 'permission');
  assert.equal(L.PERMS['drafts.read'], 'See that you have unsent drafts and which chat each is in (not what they say)');
});

test('drafts.open opens a chat\'s draft in its chat and a new chat\'s draft as Classic\'s Drafts row, the Look aside', async () => {
  const { L } = looksApi();
  const calls = [], log = [];
  const shell = { openThread: id => calls.push(['thread', id]), openDraft: k => { calls.push(['draft', k]); return true; } };
  assert.equal((await L.handle('drafts.open', { id: 'direct:s1' }, ctxFor(L, ['drafts.read'], shell, log))).ok, true);
  assert.equal((await L.handle('drafts.open', { id: 'new:abcd1234' }, ctxFor(L, ['drafts.read'], shell, log))).ok, true);
  assert.deepEqual(calls, [['thread', 's1'], ['draft', 'new:abcd1234']]);
  assert.deepEqual(log, [['away', 'thread', 's1'], ['opened'], ['away', 'compose', ''], ['opened']]);
  assert.equal((await L.handle('drafts.open', { id: 'direct:s9' }, ctxFor(L, ['drafts.read'], shell))).error, 'not-found', 'an archived chat\'s draft is not on the list');
  assert.equal((await L.handle('drafts.open', { id: 'chan:general' }, ctxFor(L, ['drafts.read'], shell))).error, 'not-found');
  assert.equal((await L.handle('drafts.open', {}, ctxFor(L, ['drafts.read'], shell))).error, 'bad-args');
  const failing = { openThread: () => {}, openDraft: () => false }, log2 = [];
  assert.equal((await L.handle('drafts.open', { id: 'new' }, ctxFor(L, ['drafts.read'], failing, log2))).error, 'failed');
  assert.deepEqual(log2, [['away', 'compose', ''], ['back']], 'a draft that could not open brings the Look back');
});

// The Look side: look-api.js in a page whose parent answers like the shell.
function lookPage(answers) {
  const document = createDocument({ url: 'https://box.test/wizard-os-home/looks/x/' });
  const proto = Object.getPrototypeOf(document.body);
  if (!proto.replaceChildren) proto.replaceChildren = function (...n) { this.innerHTML = ''; this.append(...n); };
  document.body.innerHTML = '<section id="wl-inbox" hidden></section>';
  const sent = [], listeners = {};
  const host = { postMessage(m) {
    sent.push(json(m));
    if (m.op === 'key' || m.op === 'error') return;
    const a = answers[m.op];
    setImmediate(() => { for (const f of listeners.message || []) f({ source: host, data: { api: 'wizard.look/1', id: m.id, ...(a === undefined ? { ok: false, error: 'unknown-op' } : { ok: true, result: a }) } }); });
  } };
  const ctx = { document, console, JSON, Math, Promise, Date, Object, setTimeout, clearTimeout, parent: host,
    addEventListener: (t, f) => (listeners[t] ||= []).push(f), removeEventListener: () => {} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx); vm.runInContext(read('web/looks/look-api.js'), ctx);
  const push = (event, data) => { for (const f of listeners.message || []) f({ source: host, data: { api: 'wizard.look/1', event, data } }); };
  return { W: ctx.WizardLook, document, sent, push };
}
const tick = () => new Promise(r => setTimeout(r, 5));

test('WizardLook.inbox.mount draws Alerts and Drafts rows, keeps them live, and a tap opens each', async () => {
  const now = Date.now();
  const p = lookPage({ 'notifications.list': [{ key: 'n1', app: 'mail', title: 'Flight moved', time: now - 5 * 6e4, priority: 4 }], 'notifications.watch': true,
    'drafts.list': [{ id: 'direct:s1', chat_id: 's1', title: 'Weekend plans', time: now }], 'drafts.watch': true, 'notifications.open': true, 'drafts.open': true });
  const el = p.document.getElementById('wl-inbox');
  await p.W.inbox.mount(el, { cls: { row: 'ln' } }); await tick();
  assert.equal(el.hidden, false);
  const heads = el.querySelectorAll('.wl-h');
  assert.deepEqual([...heads].map(h => h.textContent), ['Alerts (1)', 'Drafts (1)']);
  const alert = el.querySelector('button[data-alert]'), draft = el.querySelector('button[data-draft]');
  assert.equal(alert.dataset.alert, 'n1'); assert.ok(alert.className.includes('ln'));
  assert.equal(alert.querySelector('.wl-t').textContent, 'Flight moved'); assert.equal(alert.querySelector('.wl-m').textContent, 'mail · 5m');
  assert.equal(alert.getAttribute('aria-label'), 'Flight moved: alert from mail');
  assert.equal(draft.getAttribute('aria-label'), 'Weekend plans: unsent draft');
  for (const op of ['notifications.watch', 'drafts.watch']) assert.ok(p.sent.some(m => m.op === op), op);
  alert.click(); draft.click();
  await tick();
  assert.deepEqual(p.sent.filter(m => /\.open$/.test(m.op)).map(m => [m.op, m.args]), [['notifications.open', { key: 'n1' }], ['drafts.open', { id: 'direct:s1' }]]);
  // An alert handled elsewhere, a draft sent: the rows go, and with both empty the whole part hides.
  p.push('notifications', []); p.push('drafts', []);
  assert.equal(el.hidden, true);
  assert.equal(el.querySelectorAll('button').length, 0);
});

test('WizardLook.inbox.mount on a Wizard without drafts.list still shows the alerts', async () => {
  const p = lookPage({ 'notifications.list': [{ key: 'n2', app: '', title: 'Disk check', time: 0, priority: 3 }], 'notifications.watch': true });
  const el = p.document.getElementById('wl-inbox');
  await p.W.inbox.mount(el); await tick();
  assert.deepEqual([...el.querySelectorAll('button')].map(b => b.querySelector('.wl-m').textContent), ['Wizard']);
  assert.equal(el.querySelectorAll('[data-inbox="drafts"]').length, 0);
});

test('WizardLook.inbox.mount: more rows than max are one tap away, never hidden behind the count', async () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ key: 'n' + i, app: 'mail', title: 'Alert ' + i, time: 0, priority: 3 }));
  const p = lookPage({ 'notifications.list': many, 'notifications.watch': true });
  const el = p.document.getElementById('wl-inbox');
  await p.W.inbox.mount(el); await tick();
  assert.equal(el.querySelector('.wl-h').textContent, 'Alerts (25)');
  assert.equal(el.querySelectorAll('button[data-alert]').length, 20);
  const more = el.querySelector('button[data-more]');
  assert.equal(more.textContent, 'Show all 25');
  more.click();
  assert.equal(el.querySelectorAll('button[data-alert]').length, 25);
  assert.equal(el.querySelectorAll('button[data-more]').length, 0);
});

// static-rule: Look standard 4 (whole experience) needs both permissions in every built-in Look's manifest (data, not source text)
test('every built-in Look asks for notifications.read and drafts.read, so it can show alerts and drafts', () => {
  const dir = new URL('../web/looks/', import.meta.url).pathname;
  const ids = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).looks;
  assert.ok(ids.length >= 19, ids.join());
  for (const id of ids) {
    const perms = JSON.parse(fs.readFileSync(path.join(dir, id, 'look.json'), 'utf8')).permissions;
    assert.ok(perms.includes('notifications.read'), `${id}: look.json lacks notifications.read`);
    assert.ok(perms.includes('drafts.read'), `${id}: look.json lacks drafts.read`);
  }
});
