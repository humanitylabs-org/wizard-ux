// wizard-ux issue 2150: a new chat sent from a quick link (or the header's Catch me up) showed only the owner's bubble
// with Sending…/Sent under it until the box had started the run and its transcript was read: the live Working row is
// drawn under a transcript turn, which a brand-new thread does not have yet, and the "Sending" dots line hides once the
// row is Working. Now a thread whose only content is its own sends draws the live work row under the bubble from the
// first frame. Runs the real chats-threadpaint.js thread tail and the real chat-work.js row in a vm; the tap timing
// (pressed look, Working within 300 ms) runs in the browser in tests/qa-new-chat-chips.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const paint = fs.readFileSync(new URL('../web/core/chats-threadpaint.js', import.meta.url), 'utf8');
const work = fs.readFileSync(new URL('../web/core/chat-work.js', import.meta.url), 'utf8');
const cut = (from, to, src = paint) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a > -1 && b > a, `${from} … ${to}`); return src.slice(a, b); };
const fn = cut('  const PEND_ON =', '  function renderThread(');
const flag = cut('      const pendWork =', '\n');
const endSending = "'Sending'}</summary></details>` : '')";
const tail = cut('        + approvalHtml(c, s)', endSending) + endSending;

function thread({ pend, s = null, working = false, held = false, isNew = false, shown = [], withWork = true }) {
  const ctx = vm.createContext({ window: {}, Date, Math, Number, approvalHtml: () => '', STI: { held: '' },
    pendingHtml: p => `<div class="msg u pending ${p.state}"><div class="bub">${p.text}</div></div>` });
  if (withWork) { vm.runInContext(work, ctx); const WK = ctx.window.WosWork;
    ctx.PW = { workHtml: (c, tn, live, helperStatus) => WK.html(tn, { live, helperStatus, md: String, esc: String, clip: t => t, key: 'k', now: tn.u.at + 1200 }) }; }
  // tapWait: no reply-button taps waiting here (their pending line, issue 2149).
  Object.assign(ctx, { c: { media: [] }, pend, s, working, held, isNew, shown, tapWait: '' }); if (!withWork) ctx.PW = undefined; // late-bound, not bound yet
  vm.runInContext(fn, ctx);
  return vm.runInContext(`${flag}; '' ${tail}`, ctx);
}
const row = html => [...html.matchAll(/<details class="steps[^"]*live[^"]*"[^>]*><summary>(.*?)<\/summary>/g)].map(m => m[1].split(/<[^>]*>/).join('').trim());
const sending = { id: 'a', state: 'sending', text: 'catch me up', createdAt: 1e12 };

test('a new chat still on its way to the box shows Working under the bubble, not Sending, not nothing', () => {
  for (const state of ['preparing', 'queued', 'sending', 'sent']) {
    const html = thread({ pend: [{ ...sending, state }], isNew: true });
    assert.match(html, /catch me up/); assert.deepEqual(row(html), ['Working · 1s'], state);
  }
});
test('once its row is Working (sent, before the transcript) it keeps the Working row', () => {
  const html = thread({ pend: [{ ...sending, state: 'sent' }], s: { status: 'running' }, working: true });
  assert.deepEqual(row(html), ['Working · 1s']);
  assert.deepEqual(row(thread({ pend: [{ ...sending, state: 'sent' }], s: { status: 'running' }, working: true, withWork: false })), ['Working'], 'fallback without WosWork');
});
test('the transcript takes over: with turns on screen the row is turnHtml\'s, never a second one here', () => {
  assert.deepEqual(row(thread({ pend: [{ ...sending, state: 'sent' }], s: { status: 'running' }, working: true, shown: [{}] })), []);
});
test('no Working where nothing is working: offline wait, a failed send, a restart hold, a finished row', () => {
  assert.deepEqual(row(thread({ pend: [{ ...sending, state: 'waiting' }], isNew: true })), ['Waiting for Wizard · will retry']);
  assert.deepEqual(row(thread({ pend: [{ ...sending, state: 'failed' }], s: { status: 'running' }, working: true })), []);
  assert.deepEqual(row(thread({ pend: [{ ...sending, state: 'sent' }], s: { status: 'running' }, working: true, held: true })), []);
  assert.deepEqual(row(thread({ pend: [{ ...sending, state: 'sent' }], s: { status: 'completed' } })), []);
});
test('a reply into an existing thread that is not Working keeps the old Sending line', () => {
  assert.deepEqual(row(thread({ pend: [sending], s: { status: 'completed' } })), ['Sending']);
});
test('the timer starts at the active send, not at an older failed one in the same empty thread', () => {
  const html = thread({ pend: [{ ...sending, id: 'old', state: 'failed', createdAt: 1e12 - 3600e3 }, sending], s: { status: 'running' }, working: true });
  assert.deepEqual(row(html), ['Working · 1s']);
});
test('main and routed threads (host-profile, container, restricted) paint the same row: shell paint, no agent branch', () => {
  for (const agent of ['', 'host-profile', 'container', 'restricted']) {
    assert.deepEqual(row(thread({ pend: [{ ...sending, state: 'sent', agent }], s: { status: 'running', agent }, working: true })), ['Working · 1s'], agent || 'main');
    assert.deepEqual(row(thread({ pend: [{ ...sending, agent }], isNew: true })), ['Working · 1s'], agent || 'main');
  }
});
