// owner-correction: humanitylabs-org/wizard-ux#3312 · 2026-12-29 · "What is this annoying popup that I can't dismiss"
// "Back after a restart": never a panel over a list, and gone on a tap or Back. The real core/reach.js and core/status.js
// run together here; the browser proof with real touches is tests/qa-restart-back-line.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withWebParts } from './fixtures/web-parts.mjs';
import { runWithChatsModel } from './fixtures/chats-list-model.mjs';

const read = p => withWebParts(readFileSync(new URL('../web/core/' + p, import.meta.url), 'utf8'));

function page({ chat }) {
  const events = {}, timers = new Map(), nodes = new Map(), notes = [];
  let clock = Date.UTC(2026, 11, 29, 9), tid = 0;
  const element = () => { const on = new Set(); return { dataset: {}, style: { setProperty() {}, removeProperty() {} }, handlers: {}, innerHTML: '',
    classList: { contains: c => on.has(c), toggle(c, v) { if (v) on.add(c); else on.delete(c); } }, setAttribute() {}, getClientRects: () => [{ left: 0, right: 10, top: 0, bottom: 10 }],
    contains(n) { return n === this; }, addEventListener(k, f) { this.handlers[k] = f; }, appendChild(e) { nodes.set(e.id, e); }, remove() { notes.splice(notes.indexOf(this), 1); } }; };
  const host = compose => ({ classList: { contains: c => compose && c === 'ch-compose' }, querySelector: () => notes[0] || null, appendChild(e) { e.parentElement = this; notes.push(e); } });
  const hosts = [host(chat)]; // a message box, or the voice dock's layer when no chat is open
  const ctx = { console, Event, AbortController, navigator: { onLine: true }, location: { hostname: 'wizard.example.com' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    document: { hidden: false, body: element(), documentElement: element(), createElement: element, getElementById: id => nodes.get(id), addEventListener() {},
      querySelector: () => null, querySelectorAll: s => (s === '[data-restart-notice]' ? [...notes] : []), elementFromPoint: () => notes[0] || null },
    addEventListener(k, f) { (events[k] ||= []).push(f); }, dispatchEvent(e) { (events[e.type] || []).forEach(f => f(e)); },
    setTimeout(fn, ms = 0) { timers.set(++tid, { fn, at: clock + ms }); return tid; }, clearTimeout: id => timers.delete(id), setInterval() {}, clearInterval() {},
    fetch: () => new Promise(() => {}), Date: class extends Date { static now() { return clock; } }, WizConfig: { agent: () => 'Oscar' },
    WizLive: { ok: true, at: 1, error: '', sessions: [], refresh() {}, onChange() {} } };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.WosOutbox = { paintNotice: () => ctx.WizReach.paintRestart(hosts), onChange() {} };
  vm.createContext(ctx); vm.runInContext(read('reach.js'), ctx); runWithChatsModel(read('status.js'), ctx); ctx.WizCore.status.attach({});
  const advance = ms => { const end = clock + ms; for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (t.at <= end) { timers.delete(id); clock = Math.max(clock, t.at); t.fn(); } clock = end; };
  const health = detail => (events['wos:restart-notice'] || []).forEach(f => f({ detail }));
  health({ what: 'agent-service', reason: '', expect_s: 60, at: 'a' }); advance(6000); health(null);
  return { status: ctx.WizCore.status, reach: ctx.WizReach, advance, line: () => notes[0]?.innerHTML || '', pill: () => nodes.get('wxBanners')?.innerHTML || '',
    tapPill: () => nodes.get('wxBanners').handlers.click({ target: { closest: s => (s === '[data-wxback]' ? {} : null) } }),
    tapLine: () => notes[0].handlers.click({ target: { closest: () => null } }) };
}

test('with no chat open it is the top pill for 8 s, never a panel; a tap or Back ends it for good', () => {
  const p = page({ chat: false });
  assert.match(p.pill(), /Back after a restart/); assert.equal(p.line(), '');
  p.tapPill(); assert.equal(p.pill(), '', 'a tap ends it at once'); assert.equal(p.reach.endBack(), false, 'and no chat shows it later');
  const b = page({ chat: false });
  assert.equal(b.status.state.back, true); assert.equal(b.status.back(), 'restart-back');
  assert.equal(b.pill(), ''); assert.equal(b.status.state.back, false); assert.equal(b.status.back(), '', 'Back is free again');
  const w = page({ chat: false }); w.advance(8100); assert.equal(w.pill(), '', 'it goes by itself');
});

test('in an open chat it stays by the message box, and a tap or Back ends it', () => {
  const p = page({ chat: true });
  assert.match(p.line(), /Back after a restart/); assert.match(p.line(), /aria-label="Dismiss"/); assert.equal(p.pill(), '');
  p.advance(9000); assert.match(p.line(), /Back after a restart/);
  p.tapLine(); assert.equal(p.line(), ''); assert.equal(p.pill(), '');
  const b = page({ chat: true }); assert.equal(b.status.state.back, false, 'Back keeps its own step in a chat');
  assert.equal(b.reach.endBack(), true); assert.equal(b.line(), '');
});
