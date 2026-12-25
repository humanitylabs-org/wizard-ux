// Peek at a held Chats row (wizard-ux issue 3181, James, on for everyone): the real rowMenu and peek code from
// core/chats-rowacts.js run in node:vm with small stubs. The browser run is tests/qa-chat-row-peek.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../web/core/chats-rowacts.js', import.meta.url), 'utf8');
const NOTES = { n1: { id: 'n1', app: 'messenger', title: 'Anna', message: 'Are we still on for **dinner**?' } };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function scene({ cached = null, read = Promise.resolve(null), session = { id: 't1', title: 'Weather <tomorrow>', preview: 'Sunny, 18 °C', lastAssistantAt: '2026-12-20T10:00:00Z', lastUserAt: '2026-12-20T09:59:00Z' } } = {}) {
  const calls = [], sheet = { html: '', cls: new Set(['ch-sheet']), listeners: {} };
  const card = { attrs: { 'aria-busy': 'true' }, msgs: { innerHTML: '' }, removeAttribute(k) { delete this.attrs[k]; }, querySelector: () => card.msgs, addEventListener(k, fn) { sheet.listeners[k] = fn; } };
  sheet.classList = { add: c => sheet.cls.add(c) };
  sheet.insertAdjacentHTML = (where, h) => { sheet.html = where === 'afterbegin' ? h + sheet.html : sheet.html + h; card.msgs.innerHTML = /<div class="ch-peek-msgs" inert>([\s\S]*)<\/div><\/div>$/.exec(h)?.[1] || ''; };
  sheet.querySelector = sel => sel === '.ch-peek' || /^\.ch-peek\[data-chpeek="(t1|task-thread)"\]$/.test(sel) ? card : null;
  const chatVars = { rowSheet: null };
  const ctx = { window: { WizCore: { chatsParts: {} }, WosBell: { item: id => NOTES[id] || null } }, globalThis: {}, Date, Map, Array, String, Promise };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  const ra = ctx.window.WizCore.chatsParts.rowacts({
    ACT: {}, ch: () => ({}), CH: {}, W: {}, chatVars, esc,
    H: { root: () => ({ querySelector: () => null }) }, // the fill looks only inside its own sheet or node
    LIVE: { session: id => (id === 't1' ? session : null), cachedMessages: () => cached, peekMessages: id => { calls.push(['read', id]); return read; } },
    track: { querySelector: sel => (sel === '[data-chats="w1"] > .ch-sheet' ? sheet : null) },
    toTurns: rows => rows.map(r => ({ r })),
    turnHtml: (c, tn, last, working, hs, rc, tt) => { assert.equal(Array.isArray(c.texts) && Array.isArray(c.media), true); assert.equal(tt, false, 'no quote buttons or message ids'); assert.equal(last, false, 'no live picks'); return `<div class="msg ${tn.r.role === 'user' ? 'u' : 'a'}">${esc(tn.r.content)}</div>`; },
    openRowSheet: (wid, sid, nid) => { calls.push(['row', wid, sid, nid || '']); chatVars.rowSheet = nid ? { wid, sid, nid } : { wid, sid, row: session }; },
    openRecSheet: (wid, rid, row) => { calls.push(['rec', wid, rid]); chatVars.rowSheet = { wid, rec: rid, trigger: row }; },
    openChannelSheet: (...a) => calls.push(['chan', ...a]), sentSheet: (...a) => calls.push(['sent', ...a]), sentSends: (...a) => calls.push(['sends', ...a]),
  });
  const row = (data = { chopen: 't1' }) => ({ dataset: data, querySelector: sel => (sel === ':scope > .ch-ib-av' ? { outerHTML: '<span class="ch-ib-av">W</span>' } : null) });
  return { ra, row, sheet, card, calls, chatVars };
}

test('a hold on a thread row puts the peek card above its actions, from the list at once, then fills it from the read', async () => {
  let land; const s = scene({ read: new Promise(r => { land = r; }) });
  s.ra.rowMenu('w1', s.row());
  assert.ok(s.sheet.cls.has('ch-peeking'));
  assert.match(s.sheet.html, /^<div class="ch-peek" data-chpeek="t1" role="button" tabindex="0" aria-label="Open Weather &lt;tomorrow&gt;" aria-busy="true">/);
  assert.match(s.sheet.html, /<div class="ch-peek-h"><span class="ch-ib-av">W<\/span><b>Weather &lt;tomorrow&gt;<\/b><\/div>/, 'the row\'s avatar and the title, escaped');
  assert.match(s.card.msgs.innerHTML, /^<div class="msg a">Sunny, 18 °C<\/div>$/, 'the list\'s latest message paints on the hold frame');
  assert.equal(s.chatVars.rowSheet.peek, true);
  assert.deepEqual(s.calls.map(c => c[0]), ['row', 'read'], 'a background read starts; nothing marks the thread seen');
  // Only a press that starts on the card may open the thread (never the hold's lift).
  s.sheet.listeners.pointerdown({ isTrusted: true }); assert.equal(s.chatVars.rowSheet.peekPress, true);
  land([{ role: 'user', content: 'A' }, { role: 'assistant', content: 'B' }, { role: 'user', content: 'Tell me the weather' }, { role: 'assistant', content: 'Sunny' }]);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(s.card.msgs.innerHTML, '<div class="msg u">Tell me the weather</div><div class="msg a">Sunny</div>', 'the newest two turns');
  assert.equal('aria-busy' in s.card.attrs, false);
});

test('a thread copy this device already trusts paints whole at once; the owner\'s newer message shows as his', () => {
  const s = scene({ cached: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }] });
  s.ra.rowMenu('w1', s.row());
  assert.doesNotMatch(s.sheet.html, /aria-busy/);
  assert.match(s.card.msgs.innerHTML, /<div class="msg u">Hi<\/div><div class="msg a">Hello<\/div>/);
  const t = scene({ session: { id: 't1', title: 'T', preview: 'my words', lastUserAt: '2026-12-20T11:00:00Z', lastAssistantAt: '2026-12-20T10:00:00Z' } });
  t.ra.rowMenu('w1', t.row());
  assert.match(t.card.msgs.innerHTML, /^<div class="msg u">my words<\/div>$/);
});

test('a message the renderer cannot draw still gives the card, with the list\'s own line, and says so', async () => {
  const bad = { role: 'assistant', get content() { throw Error('broken message'); } }, quiet = console.error; console.error = () => {};
  try {
    const s = scene({ cached: [bad], read: Promise.resolve([bad]) });
    s.ra.rowMenu('w1', s.row()); await new Promise(r => setTimeout(r, 0));
    assert.ok(s.sheet.cls.has('ch-peeking')); assert.match(s.card.msgs.innerHTML, /Sunny, 18 °C/);
    assert.equal(s.chatVars.peekWhy, 'render-error');
  } finally { console.error = quiet; }
  const ok = scene(); ok.ra.rowMenu('w1', ok.row()); assert.equal(ok.chatVars.peekWhy, 'shown');
});

test('the swipe tray, channel lines and Sent single sends keep their plain menus', () => {
  const s = scene();
  s.ra.rowMenu('w1', s.row(), false);
  assert.equal(s.sheet.html, '', 'the swipe tray (rowMenu(…, false)) never peeks');
  s.ra.rowMenu('w1', s.row({ chchan: 'c1' }));
  s.ra.rowMenu('w1', s.row({ chsent: 'sent1' }));
  s.ra.rowMenu('w1', s.row({ chibrecrow: 'inbox_1', chrunopen: 'task-thread' }), false);
  assert.equal(s.sheet.html, '');
  assert.deepEqual(s.calls.map(c => c[0]), ['row', 'chan', 'sent', 'rec']);
  // A Sent thread row opens its thread's sheet with the peek, plus its sends.
  s.ra.rowMenu('w1', s.row({ chopen: 't1', chsentthread: 'g1' }));
  assert.match(s.sheet.html, /data-chpeek="t1"/);
  assert.deepEqual(s.calls.slice(-3).map(c => c[0]), ['row', 'read', 'sends']);
});

// Kick-back (James, 21 Dec 2026: "Not working for me, no preview"): an alert row (an app's note, e.g. a Messenger
// message) and a waiting task's row open something readable, so a hold peeks at them too.
// owner-correction: humanitylabs-org/wizard-ux#3181 · 2026-12-21 · "Not working for me, no preview"
test('a hold on an alert row shows its note in the card, read from the device, nothing marked read', () => {
  const s = scene();
  s.ra.rowMenu('w1', s.row({ chnotif: 'n1' }));
  assert.deepEqual(s.calls.map(c => c[0]), ['row'], 'its own alert sheet; no thread read, no write');
  assert.ok(s.sheet.cls.has('ch-peeking'));
  assert.match(s.sheet.html, /^<div class="ch-peek" data-chpeek="n1" data-chpeeknote role="button" tabindex="0" aria-label="Open Anna">/);
  assert.doesNotMatch(s.sheet.html, /aria-busy/, 'the note is whole at once');
  assert.match(s.card.msgs.innerHTML, /^<div class="msg a">Are we still on for \*\*dinner\*\*\?<\/div>$/, 'the message, by the thread renderer');
  assert.equal(s.chatVars.rowSheet.peek, true);
  const t = scene(); t.ra.rowMenu('w1', t.row({ chnotif: 'gone' }));
  assert.equal(t.sheet.html, '', 'an alert this device no longer has keeps the plain menu');
});

test('a hold on a waiting task\'s row peeks at its task\'s thread', async () => {
  let land; const s = scene({ read: new Promise(r => { land = r; }) });
  s.ra.rowMenu('w1', { ...s.row({ chibrecrow: 'inbox_1', chrunopen: 'task-thread' }), getAttribute: k => (k === 'aria-description' ? 'Stalled: the site asked for a login.' : null) });
  assert.deepEqual(s.calls.map(c => c.slice(0, 3)), [['rec', 'w1', 'inbox_1'], ['read', 'task-thread']]);
  assert.match(s.sheet.html, /data-chpeek="task-thread"/);
  assert.match(s.card.msgs.innerHTML, /Stalled: the site asked for a login\./, 'the row\'s own line paints at once');
  land([{ role: 'assistant', content: 'I stopped at the login.' }]); await new Promise(r => setTimeout(r, 0));
  assert.equal(s.card.msgs.innerHTML, '<div class="msg a">I stopped at the login.</div>');
});

test('a layout\'s own row menu gets the same card in its node (layouts api sessions.peek)', async () => {
  let land; const s = scene({ read: new Promise(r => { land = r; }) });
  const msgs = { innerHTML: '' }, node = { innerHTML: '', card: { attrs: { 'aria-busy': 'true' }, removeAttribute(k) { delete this.attrs[k]; }, querySelector: () => msgs } };
  node.querySelector = sel => (/^\.ch-peek\[data-chpeek="t1"\]$/.test(sel) ? node.card : null);
  assert.equal(s.ra.peekInto(node, 'nope'), false);
  assert.equal(s.ra.peekInto(node, 'notif:gone'), false);
  assert.equal(s.ra.peekInto(node, 'notif:n1'), true, 'a layout\'s note row peeks at its note');
  assert.match(node.innerHTML, /data-chpeek="n1" data-chpeeknote[^>]*aria-label="Open Anna"/);
  assert.equal(s.ra.peekInto(node, 't1'), true);
  assert.match(node.innerHTML, /^<div class="ch-peek" data-chpeek="t1"[^>]* aria-busy="true">/);
  land([{ role: 'assistant', content: 'Fresh' }]); await new Promise(r => setTimeout(r, 0));
  assert.equal(msgs.innerHTML, '<div class="msg a">Fresh</div>');
  assert.equal('aria-busy' in node.card.attrs, false);
});
