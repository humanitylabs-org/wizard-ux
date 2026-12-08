// owner-correction: humanitylabs-org/wizard-ux#2179 · 2026-11-30 · "I feel like threads are being silently archived or hidden from me."
// Archive never hides a chat that waits on the owner by accident (wizard-ux issue 2179):
//  - ⌥E in a text field, empty or not, never archives (the AI apps key handler with the real typing() test);
//  - Archive of a chat with an open ask (needs_you, check, a pending approval) asks "This is waiting on you. Archive
//    anyway?" first, from every surface; a finished chat archives at once; Mark done's own archive never asks;
//  - every archive names its source (owner-key, owner-tap, row, swipe, mark-done) in the X-Wizard-Archive-Source header;
//  - Sent says archived chats are under Archived, with the way there.
// Browser proof: tests/qa-archive-open-ask.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withLiveParts } from './fixtures/live-parts.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const between = (src, start, end) => { const a = src.indexOf(start), b = src.indexOf(end, a + start.length); assert.ok(a >= 0 && b > a, start); return src.slice(a, b); };

/* ---- ⌥E and the focused field ---- */
function aiKeys(active) {
  const clicks = [];
  const esc = read('web/layouts/ai-apps/desktop-esc.js'), keys = read('web/layouts/ai-apps/desktop-keys.js');
  const ctx = {
    doc: { activeElement: active, querySelector: () => null },
    aadVars: { docked: true }, allOpenNow: () => false, settingsOpen: () => false, snoozeOpen: () => false,
    KEY_LIKE: /^(Key[A-Z]|Digit\d|Arrow|Bracket|Space)/, MODE_KEYS: {}, appFront: () => false, one: () => false,
    chatBtn: name => ({ click: () => clicks.push([name, globalThis.WizCore?.actSource || ctx.WizCore?.actSource || '']) }),
    routeBtn: () => null, frontNote: () => false, WizCore: {},
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(between(esc, '  const typing = ', '\n') + '\nthis.typing = typing;', ctx);
  vm.runInContext('var down; var api = {listen(){}, keys:{on(h){down=h.down;}}}; let leftOption = false;\n' + between(keys, '  api.keys.on({ down: e => {', '\n  const vtRows = '), ctx);
  return { clicks, down: (code, extra = {}) => ctx.down({ code, key: code, altKey: true, shiftKey: false, ctrlKey: false, metaKey: false, repeat: false, ...extra }) };
}

test('⌥E with an empty focused message box does not archive (the field keeps it: é on a Mac)', () => {
  for (const active of [{ tagName: 'TEXTAREA', value: '' }, { tagName: 'TEXTAREA', value: 'hi' }, { tagName: 'INPUT', type: 'text', value: '' }, { tagName: 'INPUT', type: 'search', value: '' }, { tagName: 'DIV', isContentEditable: true }]) {
    const k = aiKeys(active);
    assert.equal(k.down('KeyE'), false, `${active.tagName}${active.type ? ':' + active.type : ''} keeps ⌥E`);
    assert.deepEqual(k.clicks, [], 'nothing archived from a text field');
    const z = aiKeys(active); z.down('KeyZ'); z.down('KeyX');
    assert.deepEqual(z.clicks, [], '⌥Z / ⌥X never act from a text field either');
  }
});

test('⌥E with no text field focused archives the open chat, once per press, named owner-key', () => {
  for (const active of [null, { tagName: 'BODY' }, { tagName: 'BUTTON' }, { tagName: 'INPUT', type: 'checkbox' }]) {
    const k = aiKeys(active);
    assert.equal(k.down('KeyE'), true);
    assert.deepEqual(k.clicks, [['done', 'owner-key']], 'the press names itself while it clicks');
    assert.equal(k.down('KeyE', { repeat: true }), true); assert.equal(k.clicks.length, 1, 'a held key archives once');
  }
});

/* ---- the open-ask guard in threadAct ---- */
function El(tag) {
  const n = { tagName: tag.toUpperCase(), className: '', attrs: {}, children: [], listeners: {}, open: false, dataset: {}, textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
    showModal() { this.open = true; }, close() { if (!this.open) return; this.open = false; for (const f of this.listeners.close || []) f(); },
    remove() { this.removed = true; }, focus() { n.focused = true; } };
  let html = '';
  Object.defineProperty(n, 'innerHTML', { get: () => html, set(v) { html = v; } });
  const btn = key => ({ dataset: { archask: key }, focus() { n.focusedBtn = key; }, closest: () => btn(key) });
  n.querySelector = sel => /archask="no"/.test(sel) ? btn('no') : /archask="yes"/.test(sel) ? btn('yes') : /osu-sheet-p/.test(sel) ? { set textContent(v) { n.textContent = v; } } : null;
  n.tap = key => { for (const f of n.listeners.click || []) f({ target: btn(key) }); };
  return n;
}
function rowacts(sessions) {
  const calls = [], sheets = [];
  const document = { createElement: t => { const d = El(t); sheets.push(d); return d; }, body: { appendChild() {} } };
  const window = { WizCore: {}, WizConfig: { has: () => false } };
  const ctx = { window, document, setTimeout, console };
  vm.createContext(ctx);
  vm.runInContext(read('web/core/chats-rowacts.js'), ctx);
  const LIVE = {
    archive: (sid, o) => { calls.push(['archive', sid, o?.source || '']); return Promise.resolve(true); },
    restore: (sid, o) => { calls.push(['restore', sid, o?.source || '']); return Promise.resolve(true); },
    archiveHolds: () => false,
  };
  const ATT = { needs_you: 1, check: 1, done: 1, fyi: 1 };
  const part = window.WizCore.chatsParts.rowacts({
    ACT: { done: {}, file: {}, restore: {}, snooze: {}, unread: {} }, actRestore: () => true, actUndo: () => false,
    attOf: s => s.attention && ATT[s.attention.state] && !s.handled ? s.attention : null, BOOM: () => null, ch: () => ({}), CH: {},
    closeRowSheet() {}, followUpActive: () => false, H: {}, keepThreadOpen: () => true, leaveFinishedThread: () => calls.push(['leave']), LIVE,
    markDone() {}, notifAct() {}, openChannelSheet() {}, openRowSheet() {}, owner: w => w, paintListsNow() {}, rowOf: (_, sid) => sessions[sid] || null,
    sentSends() {}, sentSheet() {}, threadBack() {}, toast: (...a) => calls.push(['toast', a[1]]), vib() {}, W: { w1: { id: 'w1', thread: 'open' } }, workingNow: () => false,
  });
  part.bindLate({ renderChats() {} });
  return { calls, sheets, threadAct: part.threadAct, window };
}
const tick = () => new Promise(r => setTimeout(r, 0));
const S = {
  ask: { id: 'ask', title: 'Catch-up 30 Nov', status: 'completed', attention: { state: 'needs_you', ask: 'Approve the plan?' } },
  check: { id: 'check', title: 'Orb double paste bug', status: 'completed', attention: { state: 'check', ask: 'Does it look right?' } },
  approval: { id: 'approval', title: 'Send the invoice', status: 'waiting_for_approval', attention: null },
  done: { id: 'done', title: 'Lunch spots', status: 'completed', attention: { state: 'done', ask: 'Booked.' } },
  fyi: { id: 'fyi', title: 'Old notes', status: 'completed', attention: { state: 'fyi', ask: 'Nothing needed.' } },
  handled: { id: 'handled', title: 'Marked done', status: 'completed', attention: { state: 'needs_you', ask: 'x' }, handled: true },
};

test('archiving a chat with an open ask asks first, and only Archive anyway archives it', async () => {
  for (const sid of ['ask', 'check', 'approval']) {
    for (const [a, source] of [['done', 'owner-tap'], ['done', 'row'], ['done', 'swipe'], ['done', 'owner-key'], ['file', 'row']]) {
      const r = rowacts(S); await r.threadAct('w1', sid, a, { source }); await tick();
      assert.deepEqual(r.calls.filter(c => c[0] === 'archive'), [], `${sid} ${a} ${source}: nothing archived before the answer`);
      assert.equal(r.sheets.length, 1, `${sid}: one sheet`); const d = r.sheets[0];
      assert.match(d.innerHTML, /This is waiting on you\. Archive anyway\?/);
      assert.equal(d.textContent, S[sid].title, 'the sheet names the chat (as text, never HTML)');
      assert.equal(d.focusedBtn, 'no', 'Cancel has the focus: a stray Enter archives nothing');
      assert.ok(r.window.WizCore.archiveAsk.sheet(), 'Esc / Back see it in the registry');
      d.tap('yes'); await tick(); await tick();
      assert.equal(r.calls.filter(c => c[0] === 'archive').length, 1, `${sid} ${a}: Archive anyway archives`);
      if (a === 'done') assert.deepEqual(r.calls.find(c => c[0] === 'archive'), ['archive', sid, source], 'the source rides along');
    }
    const c = rowacts(S); await c.threadAct('w1', sid, 'done', { source: 'owner-tap' }); c.sheets[0].tap('no'); await tick();
    assert.deepEqual(c.calls, [], `${sid}: Cancel archives nothing and leaves the chat`);
    assert.equal(c.window.WizCore.archiveAsk.sheet(), null, 'closed');
    const e = rowacts(S); await e.threadAct('w1', sid, 'done'); e.window.WizCore.archiveAsk.close(); await tick();
    assert.deepEqual(e.calls, [], `${sid}: Esc / Back archive nothing`);
  }
});

test('the same ask for every agent kind: main, host-profile, container and restricted rows', async () => {
  for (const [agent, kind] of [['', 'main'], ['host-ops', 'host'], ['box', 'container'], ['locked', 'restricted']]) {
    const rows = { ask: { ...S.ask, agent, runtime: kind }, done: { ...S.done, agent, runtime: kind } };
    const r = rowacts(rows); await r.threadAct('w1', 'ask', 'done', { source: 'row' }); await tick();
    assert.equal(r.sheets.length, 1, `${kind}: a waiting chat asks`); assert.deepEqual(r.calls, [], `${kind}: nothing archived yet`);
    r.sheets[0].tap('yes'); await tick(); await tick();
    assert.deepEqual(r.calls.filter(c => c[0] === 'archive'), [['archive', 'ask', 'row']], `${kind}: Archive anyway`);
    const f = rowacts(rows); await f.threadAct('w1', 'done', 'done', { source: 'owner-tap' }); await tick();
    assert.equal(f.sheets.length, 0, `${kind}: a finished chat never asks`);
    assert.deepEqual(f.calls.filter(c => c[0] === 'archive'), [['archive', 'done', 'owner-tap']]);
  }
});

test('a finished chat archives in one tap with no prompt; Mark done never asks; restore names its source', async () => {
  for (const sid of ['done', 'fyi', 'handled']) {
    const r = rowacts(S); await r.threadAct('w1', sid, 'done', { source: 'owner-tap' }); await tick();
    assert.equal(r.sheets.length, 0, `${sid}: no prompt`);
    assert.deepEqual(r.calls.filter(c => c[0] === 'archive'), [['archive', sid, 'owner-tap']]);
  }
  const m = rowacts(S); await m.threadAct('w1', 'ask', 'done', { undo: () => {}, source: 'mark-done' }); await tick();
  assert.equal(m.sheets.length, 0, 'Mark done clears the ask itself, so its archive never asks');
  assert.deepEqual(m.calls.filter(c => c[0] === 'archive'), [['archive', 'ask', 'mark-done']]);
  const o = rowacts(S); await o.threadAct('w1', 'done', 'restore', { source: 'row' }); await tick();
  assert.deepEqual(o.calls.filter(c => c[0] === 'restore'), [['restore', 'done', 'row']]);
  const n = rowacts(S); await n.threadAct('w1', 'done', 'done'); await tick();
  assert.deepEqual(n.calls.filter(c => c[0] === 'archive'), [['archive', 'done', '']], 'no source given: none sent');
});

test('the archive PATCH names its source in the X-Wizard-Archive-Source header, never in the body', async () => {
  // The real LIVE.archive and LIVE.restore, cut out of live.js, against a req that records what it sends.
  const src = withLiveParts(read('web/live.js'));
  const archive = between(src, '    archive(id, { file = false } = {}) {', '    // Stop exactly the watcher').trim().replace(/,$/, '');
  const restore = between(src, '    restore(id, { source = \'\' } = {}) {', '\n    },\n') + '\n    }';
  const sent = [];
  const ctx = { Promise, JSON, Date, setTimeout, readRestored: () => ({}), writeRestored() {}, aq: () => '', J: { 'Content-Type': 'application/json' }, hasNew: () => false, titleScope: s => s.id, holdStart() {}, holdEnd() {},
    req: async (url, o) => { sent.push({ url, method: o.method, headers: o.headers, body: JSON.parse(o.body) }); return {}; } };
  vm.createContext(ctx);
  vm.runInContext(`this.LIVE = { session(id) { return { id, title: 'T' } }, seenOf() {}, markSeen() {}, emit() {}, refresh() {}, async _act(id, patch, write) { await write(this.session(id)); return true; }, ${archive}, ${restore} };`, ctx);
  for (const source of ['owner-key', 'owner-tap', 'row', 'swipe', 'mark-done']) {
    sent.length = 0; assert.equal(await ctx.LIVE.archive('t1', { source }), true);
    assert.equal(sent.length, 1); assert.equal(sent[0].method, 'PATCH');
    assert.equal(sent[0].headers['X-Wizard-Archive-Source'], source, source);
    assert.deepEqual(sent[0].body, { archived: true }, 'an older Agent Service passes body fields to Hermes, which refuses them');
  }
  sent.length = 0; await ctx.LIVE.archive('t1');
  assert.deepEqual(sent[0].headers, { 'Content-Type': 'application/json' }, 'no source: no header');
  sent.length = 0; await ctx.LIVE.restore('t1', { source: 'undo' });
  assert.equal(sent[0].headers['X-Wizard-Archive-Source'], 'undo'); assert.deepEqual(sent[0].body, { archived: false });
});

test('Sent says archived chats are under Archived, with the way there, also when it is empty', () => {
  // The real Sent part (core/chats-sent.js) drawing its list, and its click on the line's button.
  const went = [];
  const window = { WizCore: { chatsSwitcher: { on: () => true } }, WizChatsListModel: { sentThreads: () => [], isListWorking: () => false } };
  const ctx = { window, document: { documentElement: { dataset: { tweaks: '', shell: 'desktop' } } }, localStorage: { getItem: () => null, setItem() {} }, console };
  vm.createContext(ctx);
  vm.runInContext(read('web/core/chats-sent.js'), ctx);
  const C = {}, W = { w1: { id: 'w1', thread: null } };
  const part = window.WizCore.chatsParts.sent({ ch: id => (C[id] ||= {}), CH: C, chatVars: {}, esc: String, owner: id => id, W, winAgent: () => '', LIVE: { sentLog: { state: () => st } }, openChannel: (w, id) => { went.push(id); return true; }, rerenderList() {}, setFocus() {}, toast() {}, H: { win: id => W[id] } });
  let st = { ok: true, rows: [] };
  for (const rows of [[], [{ id: 'x', thread: 't', at: 1, tags: [] }]]) {
    st = { ok: true, rows };
    const html = part.sentBody(W.w1);
    assert.match(html, /<p class="ch-st-arch"[^>]*>Archived chats aren’t listed here\. <button type="button" class="ch-st-arch-b" data-chtgarch>Open Archived<\/button><\/p>$/, `Sent ends with it (${rows.length} rows)`);
  }
  const btn = { closest: sel => (sel === '[data-chtgarch]' ? btn : null) };
  assert.equal(part.sentClick({ target: btn }, 'w1', W.w1), true);
  assert.deepEqual(went, ['__archived__'], 'its button opens the Archived list');
});

test('Back in a pinned single-app session closes the ask first (Chats closeOverlay)', () => {
  // The real closeOverlay line of core/chats-bind.js, with the ask open, then closed.
  const bind = read('web/core/chats-bind.js'), line = between(bind, '  const closeOverlay = ', '\n');
  let open = true; const closed = [];
  const ctx = { window: { WizCore: { archiveAsk: { sheet: () => (open ? {} : null), close: () => { open = false; closed.push('ask'); } } } },
    closeSwipe: () => false, closeSpacePicker: () => false, closeFilterSheet: () => false, KIT: { viewer: { close: () => false } }, closeRowSheet: () => false, PW: null };
  vm.createContext(ctx); vm.runInContext(line + '\nthis.closeOverlay = closeOverlay;', ctx);
  assert.equal(ctx.closeOverlay(), 'archive-ask'); assert.deepEqual(closed, ['ask']);
  assert.equal(ctx.closeOverlay(), '', 'then nothing is left to close');
});
