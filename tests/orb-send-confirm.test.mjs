// wizard-ux issue 3084: a tapped message take's pill above the orb says plain "Sending…" until the outbox's own send
// receipt for that very take, then plain "Sent"; a waiting, failed or slow send gets "Waiting to send" instead, and a
// newer take is never repainted by an older take's late receipt. Runs the real awaitSent() from web/app-routing.js
// against a fake outbox and pill. Browser check: tests/qa-orb-send-confirm.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { between } from './fixtures/source-slice.mjs';

const routing = readFileSync(new URL('../web/app-routing.js', import.meta.url), 'utf8');
const code = between(routing, '  const SEND_SLOW_MS', '  function showRouted(');
// The receipt watcher the phone pill and the desktop toast share (WosOutbox.watchSent in web/outbox.js).
const outbox = readFileSync(new URL('../web/outbox.js', import.meta.url), 'utf8');
const watch = between(outbox, '  const NOT_SENT', '  }; // end watchSentOn') + '  };\n';

function rig() {
  const items = new Map(), sent = new Set(), changes = new Set(), timers = [];
  const painted = [], hides = [], voices = [];
  const voice = { classList: { has: new Set(['tx']), contains(c) { return this.has.has(c); } } };
  const tx = { dataset: {}, parentElement: voice, brief: true };
  const ctx = {
    V: { state: 'think', sendSpin: null }, tx,
    OUTBOX: {
      get: id => items.get(id),
      onSent(fn) { sent.add(fn); return () => sent.delete(fn); },
      onChange(fn) { changes.add(fn); return () => changes.delete(fn); },
    },
    isPill: () => tx.brief,
    txPill(icon, label, cls) { painted.push({ icon, label, cls }); delete tx.dataset.take; tx.brief = true; voice.classList.has.add('tx'); },
    txHide(ms) { hides.push(ms); },
    setVoice(s) { voices.push(s); ctx.V.state = s; },
    setTimeout(fn, ms) { const t = { fn, ms, on: true }; timers.push(t); return t; },
    clearTimeout(t) { if (t) t.on = false; },
  };
  vm.runInNewContext(watch + 'OUTBOX.watchSent = watchSentOn(OUTBOX);\n' + code + '\nthis.awaitSent = awaitSent;', ctx);
  return {
    ctx, items, painted, hides, voices, voice,
    receipt(it) { for (const fn of [...sent]) fn(it, { runId: 'r1' }); },
    change() { for (const fn of [...changes]) fn(); },
    elapse() { for (const t of timers.splice(0)) if (t.on) t.fn(); },
    listeners: () => sent.size + changes.size,
  };
}
const take = (r, state = 'queued', extra = {}) => { r.items.set('take-1', { id: 'take-1', state, ...extra }); return { custodyId: 'take-1' }; };

test('it owns the pill only for a take in custody shown as the brief pill', () => {
  const r = rig();
  assert.equal(r.ctx.awaitSent({}, 'To this thread'), false, 'no take in custody (a typed send)');
  assert.equal(r.ctx.awaitSent({ ...take(r), retrying: true }, 'x'), false, 'a take whose transcription failed says Waiting to send itself');
  r.ctx.tx.brief = false;
  assert.equal(r.ctx.awaitSent(take(r), 'x'), false, 'the full card is not the pill');
  r.ctx.tx.brief = true;
  assert.equal(r.ctx.awaitSent(take(r, 'sent'), 'x'), false, 'already sent');
  assert.equal(r.painted.length, 0);
});

test('Sending… stays until that take\'s receipt, then plain Sent and the orb goes back to rest', () => {
  const r = rig();
  assert.equal(r.ctx.awaitSent(take(r), 'To this thread'), true);
  assert.deepEqual(r.painted.at(-1), { icon: '', label: 'Sending…', cls: 'agent plain' });
  assert.equal(r.ctx.V.sendSpin, 'take-1', 'the orb keeps spinning while it sends');
  assert.equal(r.ctx.V.state, 'idle', 'a new take can start at once');
  r.receipt({ id: 'another-take', state: 'sent' });
  r.change();
  assert.equal(r.painted.length, 1, 'another take\'s receipt or a queued state changes nothing');
  r.items.get('take-1').state = 'sent';
  r.receipt(r.items.get('take-1'));
  assert.deepEqual(r.painted.at(-1), { icon: '', label: 'Sent', cls: 'agent plain sent' });
  assert.equal(r.hides.at(-1), 1200);
  assert.equal(r.ctx.V.sendSpin, null);
  assert.equal(r.voices.at(-1), 'idle');
  assert.equal(r.listeners(), 0, 'it stops listening');
  r.elapse();
  assert.equal(r.painted.length, 2, 'the slow bound is gone once it was sent');
});

test('a waiting or failed send shows Waiting to send, never Sent', () => {
  for (const state of ['waiting', 'failed', 'unconfirmed', 'held']) {
    const r = rig();
    r.ctx.awaitSent(take(r), 'x');
    r.items.get('take-1').state = state; r.change();
    assert.equal(r.painted.at(-1).label, 'Waiting to send', state);
    r.items.get('take-1').state = 'sent'; r.receipt(r.items.get('take-1'));
    assert.ok(!r.painted.some(p => p.label === 'Sent'), `${state}: a later receipt paints no stale Sent`);
  }
});

test('a reply waiting its turn behind a running answer keeps Sending… (healthy), then Sent; a long wait says so', () => {
  const r = rig();
  r.ctx.awaitSent(take(r), 'x');
  Object.assign(r.items.get('take-1'), { state: 'waiting', steerWaitSince: 1, steerWaits: 1 }); r.change();
  assert.equal(r.painted.at(-1).label, 'Sending…', 'no Waiting to send flash for a healthy steer wait');
  r.items.get('take-1').state = 'sent'; r.receipt(r.items.get('take-1'));
  assert.equal(r.painted.at(-1).label, 'Sent');
  const s = rig();
  s.ctx.awaitSent(take(s), 'x');
  Object.assign(s.items.get('take-1'), { state: 'waiting', steerWaitSince: 1, steerWaits: 1 }); s.change();
  s.elapse();
  assert.equal(s.painted.at(-1).label, 'Waiting to send', 'the slow bound still reports a long wait');
  const t = rig();
  t.ctx.awaitSent(take(t), 'x');
  Object.assign(t.items.get('take-1'), { state: 'waiting', steerWaitSince: 1, steerWaits: 3 }); t.change();
  assert.equal(t.painted.at(-1).label, 'Waiting to send', 'a stalled steer says so at once');
});

test('a slow send gives way to Waiting to send, and its late receipt paints nothing', () => {
  const r = rig();
  r.ctx.awaitSent(take(r), 'x');
  r.elapse();
  assert.equal(r.painted.at(-1).label, 'Waiting to send');
  r.receipt({ id: 'take-1', state: 'sent' });
  assert.ok(!r.painted.some(p => p.label === 'Sent'));
});

test('a newer take wins over the older take\'s late receipt', () => {
  const r = rig();
  r.ctx.awaitSent(take(r), 'x');
  r.ctx.V.state = 'listen'; r.voice.classList.has.delete('tx'); // the owner tapped the orb again
  r.receipt({ id: 'take-1', state: 'sent' });
  assert.equal(r.painted.length, 1, 'no Sent over the new take');
  assert.deepEqual(r.voices, ['idle'], 'the new take\'s orb is left alone');
  assert.equal(r.ctx.V.sendSpin, null);
  // A newer take's own Sending… replaces the old wait outright.
  const r2 = rig();
  r2.ctx.awaitSent(take(r2), 'x');
  r2.items.set('take-2', { id: 'take-2', state: 'queued' });
  r2.ctx.awaitSent({ custodyId: 'take-2' }, 'y');
  r2.receipt({ id: 'take-1', state: 'sent' });
  assert.ok(!r2.painted.some(p => p.label === 'Sent'), 'the first take\'s receipt does not end the second take\'s Sending…');
  r2.receipt({ id: 'take-2', state: 'sent' });
  assert.equal(r2.painted.at(-1).label, 'Sent');
});

test('a take the box kept as a background task ends quietly (its own "Got it" says so)', () => {
  const r = rig();
  r.ctx.awaitSent(take(r), 'x');
  r.receipt({ id: 'take-1', state: 'sent', dumped: { title: 'Flights' } });
  assert.equal(r.painted.length, 1);
  assert.equal(r.hides.at(-1), 0);
});

test('a take withdrawn, discarded or completed on the phone shows no Sent (only the receipt does)', () => {
  for (const extra of [{ withdrawn: true }, { compact: true }, { completion: 'local', compact: true }, { localCompleted: true }]) {
    const r = rig();
    r.ctx.awaitSent(take(r), 'x');
    Object.assign(r.items.get('take-1'), { state: 'sent' }, extra); r.change();
    assert.ok(!r.painted.some(p => p.label === 'Sent'), JSON.stringify(extra));
    assert.equal(r.hides.at(-1), 0, 'the pill just goes');
  }
  // A delivered take's own put() may say 'sent' before the receipt hooks run: that alone paints nothing yet.
  const r = rig();
  r.ctx.awaitSent(take(r), 'x');
  Object.assign(r.items.get('take-1'), { state: 'sent', runId: 'r1' }); r.change();
  assert.equal(r.painted.length, 1);
  r.receipt(r.items.get('take-1'));
  assert.equal(r.painted.at(-1).label, 'Sent');
});

// The timer's place under the orb (web/app-voicefiles.js placeTimer): 28.5 px below the orb's centre (the CSS default),
// unless the screen ends sooner; then just high enough to stay whole, 2 px above the edge.
const voicefiles = readFileSync(new URL('../web/app-voicefiles.js', import.meta.url), 'utf8');
const place = between(voicefiles, '  function placeTimer()', '  // The screen');
function placeAt(orbTop, orbH, screenBottom, { slide = 0, visible = screenBottom } = {}) {
  const props = new Map();
  const wrap = { getBoundingClientRect: () => ({ top: orbTop + slide, height: orbH }), style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) } };
  const dock = { getBoundingClientRect: () => ({ bottom: screenBottom + slide, height: 94 }) };
  const ctx = { window: { visualViewport: { offsetTop: 0, height: visible } }, $: sel => ({ '#orbWrap': wrap, '#dock': dock })[sel] || { offsetHeight: 18 }, device: { getBoundingClientRect: () => ({ bottom: screenBottom, height: screenBottom }) } };
  vm.runInNewContext(place + '\nplaceTimer();', ctx);
  return props.get('--orb-timer-y');
}
test('the timer keeps 28.5 px below the orb centre with a bottom inset, and rises only as far as a zero inset needs', () => {
  assert.equal(placeAt(754.5, 72, 852), undefined, '393 px, 34 px inset: the CSS default (28.5 px)');
  assert.equal(placeAt(545.5, 66, 640), undefined, '320 px, 34 px inset');
  assert.equal(placeAt(778.5, 72, 852), '17.5px', '393 px, no inset: bottom edge 2 px above the screen edge');
  assert.equal(placeAt(569.5, 66, 640), '17.5px', '320 px, no inset');
  assert.equal(placeAt(830, 72, 852), '0px', 'never above the orb centre');
});

test('issue 3476: a bar still sliding in measures the same, and a browser bar over the page is not screen', () => {
  assert.equal(placeAt(778.5, 72, 852, { slide: 77 }), '17.5px', 'the hidden navigation on its way in');
  assert.equal(placeAt(754.5, 72, 852, { slide: -40 }), undefined, 'a bar that is still too high');
  assert.equal(placeAt(740.5, 72, 852, { visible: 804 }), '7.5px', '48 px of the page under a browser bar');
  assert.equal(placeAt(778.5, 72, 852, { visible: 552 }), '17.5px', 'a keyboard (over 160 px) never lifts it');
});

test('when another notice took the pill, the receipt paints no Sent but the orb still stops spinning', () => {
  const r = rig();
  r.ctx.awaitSent(take(r), 'x');
  r.ctx.txPill('◌', 'Something else', 'agent'); // e.g. another note repainted the pill
  r.receipt({ id: 'take-1', state: 'sent' });
  assert.equal(r.painted.at(-1).label, 'Something else');
  assert.equal(r.ctx.V.sendSpin, null);
  assert.equal(r.voices.at(-1), 'idle', 'the orb is repainted at rest');
  assert.equal(r.voices.length, 2);
});

// The desktop says the same through its toast (wizard-os#1668: one UI): the real sendToast() from web/desktop/desktop.js.
const desk = readFileSync(new URL('../web/desktop/desktop.js', import.meta.url), 'utf8');
const deskCode = between(desk, '  let sendToastN = 0;', '  // Composer mic:');
function deskRig(items = new Map()) {
  const shown = [], watches = [];
  const t = { dataset: {}, classList: { on: false, contains() { return this.on; }, remove() { this.on = false; } } };
  const ctx = {
    shown, watches, t, items,
    $: () => t,
    toast(icon, text) { delete t.dataset.take; t.classList.on = true; shown.push({ icon, text }); },
    toastT: { clear() {} },
    OUTBOX: { get: id => items.get(id), watchSent(id, done) { watches.push({ id, done }); return () => {}; } },
  };
  vm.runInNewContext(deskCode + '\nthis.sendToast = sendToast;', ctx);
  return ctx;
}
const flush = () => new Promise(r => setTimeout(r, 0));

test('desktop: Sending… until that take\'s receipt, then Sent; a late or failed send keeps the old note', async () => {
  const d = deskRig(new Map([['a', { id: 'a', state: 'sending' }]]));
  d.sendToast('a', 'Recording kept · waiting to send'); await flush();
  assert.deepEqual(d.shown.at(-1), { icon: '', text: 'Sending…' });
  d.watches[0].done('sent');
  assert.deepEqual(d.shown.at(-1), { icon: '', text: 'Sent' });
  const l = deskRig(new Map([['a', { id: 'a', state: 'sending' }]]));
  l.sendToast('a', 'Voice reply · waiting to send'); await flush();
  l.watches[0].done('late');
  assert.deepEqual(l.shown.at(-1), { icon: '✦', text: 'Voice reply · waiting to send' });
});

test('desktop: a newer toast wins over a late receipt; no take or no item keeps the old note', async () => {
  const d = deskRig(new Map([['a', { id: 'a', state: 'sending' }]]));
  d.sendToast(Promise.resolve({ id: 'a' }), 'late note'); await flush();
  d.toast('!', 'Something else');
  d.watches[0].done('sent');
  assert.equal(d.shown.at(-1).text, 'Something else', 'no stale Sent over a newer notice');
  const n = deskRig();
  n.sendToast(null, 'late note');
  assert.deepEqual(n.shown, [{ icon: '✦', text: 'late note' }]);
  n.sendToast(Promise.resolve(null), 'late note'); await flush();
  assert.equal(n.shown.at(-1).text, 'late note', 'a send that made no outbox item');
  assert.ok(!n.shown.some(s => s.text === 'Sent'));
});
