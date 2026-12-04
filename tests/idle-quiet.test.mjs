// wizard-ux issue 2331: an idle phone shell kept redrawing as if something changed. Every 15 s an unchanged list poll
// repainted the shell, which woke the still-at-rest orb for 1.6 s at full rate, and ~16 timer callbacks ran each second.
// These run the real code (node:vm) and check the invisible fixes: same-mode setMode and same-value DOM writes no longer
// wake the orb (a real change still does), reads that bring nothing new emit nothing, and the shared 1 s tick merges the
// short timers into one callback a second while visible (only the jobs that ran hidden before keep running hidden).
// The whole shell in a browser: tests/qa-idle-quiet.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function orbSetup() {
  let now = 0, rafFn = null, timers = [], tid = 0, rafs = 0;
  const observers = [];
  const host = { style: { setProperty() {} }, dataset: {}, querySelector: () => null };
  const attrs = { class: 'device' };
  const device = { getAttribute: k => attrs[k] ?? null, attrs };
  const gl = new Proxy({ isContextLost: () => false, getShaderParameter: () => true, getProgramParameter: () => true, getUniformLocation: (_, k) => k }, { get: (o, k) => k in o ? o[k] : () => ({}) });
  const canvas = { id: 'orb', hidden: false, clientWidth: 64, clientHeight: 64, width: 64, height: 64, parentElement: host, parentNode: host,
    addEventListener() {}, getContext: () => gl, closest: () => device };
  const fallback = { hidden: true, getAttribute: () => 'orb-still.png', src: 'orb-still.png', writes: 0 };
  let src = fallback.src; Object.defineProperty(fallback, 'src', { get: () => src, set: v => { fallback.writes++; src = v; } });
  const documentElement = { dataset: {}, getAttribute: () => null };
  const document = { hidden: false, documentElement, baseURI: 'file:///x/', addEventListener() {}, getElementById: id => id === 'orb' ? canvas : fallback };
  class MutationObserver { constructor(fn) { this.fn = fn; observers.push(this); } observe(target, opts) { (this.targets ||= []).push([target, opts]); } }
  const window = { addEventListener() {}, devicePixelRatio: 1 };
  vm.runInNewContext(read('web/orb.js'), { window, document, URL, Float32Array, Math, JSON, MutationObserver,
    performance: { now: () => now },
    requestAnimationFrame: fn => { rafs++; rafFn = fn; return 1; }, cancelAnimationFrame() { rafFn = null; },
    setTimeout: (fn, ms) => { timers.push({ id: ++tid, at: now + ms, fn }); return tid; },
    clearTimeout: id => { timers = timers.filter(t => t.id !== id); },
    getComputedStyle: () => ({}), console: { warn() {}, log() {} } });
  const Orb = window.Orb;
  Orb.setRestingMotion(false); // the phone app: a still resting orb (app-boot.js)
  function run(ms) {
    const end = now + ms;
    for (let guard = 0; guard < 100000; guard++) {
      if (rafFn) { now += 8; const f = rafFn; rafFn = null; f(now); continue; } // a 120 Hz screen
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift(); now = Math.max(now, t.at); t.fn();
    }
    now = Math.max(now, end);
  }
  const fire = (target, name, oldValue) => { for (const o of observers) if (o.targets.some(([t]) => t === target)) o.fn([{ type: 'attributes', target, attributeName: name, oldValue }]); };
  return { Orb, run, fire, device, documentElement, fallback, observers, rafs: () => rafs };
}

test('orb: at rest it stays still; Orb.setMode with the mode it already shows draws nothing and rewrites no picture', () => {
  const o = orbSetup();
  o.Orb.setMode('idle'); o.run(3000);
  const frames = o.Orb.frames, writes = o.fallback.writes;
  for (let i = 0; i < 5; i++) { o.Orb.setMode('idle'); o.run(2000); }
  assert.equal(o.Orb.frames, frames, 'no frames for an unchanged mode');
  assert.equal(o.fallback.writes, writes, 'the picture src is not rewritten');
});

test('orb: a real mode change (listen, think, typing) still runs at full rate, then settles still again', () => {
  const o = orbSetup();
  o.Orb.setMode('idle'); o.run(3000);
  for (const m of ['listen', 'think', 'typing']) {
    const f0 = o.Orb.frames; o.Orb.setMode(m); o.run(1000);
    assert.ok(o.Orb.frames - f0 >= 100, `${m}: about 120 frames in 1 s on a 120 Hz screen (${o.Orb.frames - f0})`);
  }
  o.Orb.setMode('idle'); o.run(3000);
  const rest = o.Orb.frames; o.run(10000);
  assert.equal(o.Orb.frames, rest, 'still again at rest');
});

test('orb: a DOM write of the value already there (classList.remove of an absent class) does not wake it; a real change does', () => {
  const o = orbSetup();
  o.Orb.setMode('idle'); o.run(3000);
  const observed = o.observers.flatMap(x => x.targets).filter(([t]) => t === o.device || t === o.documentElement);
  assert.ok(observed.length >= 2 && observed.every(([, opts]) => opts.attributeOldValue === true), 'observers ask for the old value');
  let f0 = o.Orb.frames;
  for (let i = 0; i < 4; i++) { o.fire(o.device, 'class', 'device'); o.run(15000); } // four unchanged list polls
  assert.equal(o.Orb.frames, f0, 'same class value: no frames');
  o.device.attrs.class = 'device orb-lift'; o.fire(o.device, 'class', 'device'); o.run(1000);
  assert.ok(o.Orb.frames - f0 > 50, 'a real class change still wakes the orb');
});

function tickSetup() {
  let now = 0, timers = [], tid = 0, fired = 0;
  const listeners = {};
  const document = { hidden: false, addEventListener: (t, f) => { (listeners[t] ||= []).push(f); } };
  const window = {};
  vm.runInNewContext(read('web/core/idle-tick.js'), { window, document, Date: { now: () => now }, Math, Number, Object, Set, console,
    setTimeout: (fn, ms) => { timers.push({ id: ++tid, at: now + ms, fn }); return tid; },
    clearTimeout: id => { timers = timers.filter(t => t.id !== id); } });
  function run(ms) {
    const end = now + ms;
    for (;;) { timers.sort((a, b) => a.at - b.at); const t = timers[0]; if (!t || t.at > end) break; timers.shift(); now = t.at; fired++; t.fn(); }
    now = end;
  }
  const visibility = hidden => { document.hidden = hidden; for (const f of listeners.visibilitychange || []) f(); };
  return { tick: window.WizCore.tick, run, visibility, fired: () => fired, pending: () => timers.length };
}

test('shared tick: the shell\'s short timers run in one callback a second while visible', () => {
  const t = tickSetup(), runs = {};
  const job = (k, ms, o) => t.tick.every(ms, () => { runs[k] = (runs[k] || 0) + 1; }, o);
  job('vault', 1000); job('fresh', 1000); job('update', 1000); job('status', 1200); job('versions', 3000, { hidden: true });
  job('clock', 5000); job('cancelled', 5000, { hidden: true }); job('thread', 4000); job('held', 10000, { hidden: true });
  t.run(30000);
  assert.ok(t.fired() <= 31, `one timer callback a second at most (${t.fired()} in 30 s)`);
  assert.equal(runs.vault, 30); assert.equal(runs.status, 30);
  assert.equal(runs.versions, 10); assert.equal(runs.clock, 6); assert.equal(runs.thread, 7); assert.equal(runs.held, 3);
});

test('shared tick: hidden, only jobs that ran hidden before keep running, at their own pace; back on screen, due jobs run at once', () => {
  const t = tickSetup(), runs = {};
  const job = (k, ms, o) => t.tick.every(ms, () => { runs[k] = (runs[k] || 0) + 1; }, o);
  job('vault', 1000); job('versions', 3000, { hidden: true }); job('cancelled', 5000, { hidden: true });
  t.run(2000); const before = { ...runs }, f0 = t.fired();
  t.visibility(true); t.run(30000);
  assert.equal(runs.vault, before.vault, 'a visible-only job sleeps while hidden');
  const hiddenRuns = runs.versions - (before.versions || 0);
  assert.ok(hiddenRuns >= 9 && hiddenRuns <= 10, `a hidden job keeps its own pace, never faster (${hiddenRuns} runs of a 3 s job in 30 s)`);
  assert.ok(t.fired() - f0 <= 20, `hidden: no 1 s tick, only the hidden jobs' own beats (${t.fired() - f0})`);
  t.visibility(false);
  assert.equal(runs.vault, before.vault + 1, 'back on screen: the due job runs at once');
  const t2 = tickSetup(); t2.tick.every(1000, () => {}); t2.visibility(true);
  assert.equal(t2.pending(), 0, 'hidden with no hidden job: no timer at all');
});

test('live data: an agent-inbox, alerts or Sent poll that reads what is already held emits nothing; a real change emits once', async () => {
  const window = { WizCore: {} };
  vm.runInNewContext(read('web/live-channels.js'), { window, globalThis: window, console, JSON, Date, Math, Number, Set, Map, Promise, Array, Object, String, RegExp });
  const parts = window.WizCore.liveParts.channels({});
  let body = { records: [{ id: 'inbox_' + 'a'.repeat(24), thread_id: 't1', state: 'running', title: 'Plan', updated_at: 1, created_at: 1 }], stay: [] };
  let sent = { rows: [], next: null };
  const req = async url => ({ json: async () => JSON.parse(JSON.stringify(url.includes('/sent') ? sent : body)) });
  let emits = 0, ticks = 0; const emit = () => { emits++; ticks++; };
  const inbox = parts.agentInbox({ req, emit, ticks: () => ticks });
  await inbox.read();
  assert.equal(emits, 1, 'the first read paints');
  for (let i = 0; i < 4; i++) await inbox.read();
  assert.equal(emits, 1, 'four unchanged polls: no repaint');
  body = { ...body, records: [{ ...body.records[0], title: 'Plan v2', updated_at: 2 }] };
  await inbox.read();
  assert.equal(emits, 2, 'a changed record repaints');
  const log = parts.sentLog({ req, emit, ticks: () => ticks });
  await log.read(); const e0 = emits;
  for (let i = 0; i < 3; i++) await log.read();
  assert.equal(emits, e0, 'Sent: unchanged polls do not repaint');
});
