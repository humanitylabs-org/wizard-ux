// wizard-os issue 1614 (switch wizard/working-clock, off by default): the live work row under a running turn keeps a
// clock that counts every second, a streamed-character count, and a "may be stuck" warning only after 3 minutes with no
// new output. Off, the row is exactly what it was. Runs the real core/chat-work.js (and chat-power.js's workHtml, for
// main and routed agent kinds) in a vm with a small fake document.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const work = readFileSync(new URL('../web/core/chat-work.js', import.meta.url), 'utf8');
const kit = readFileSync(new URL('../web/core/chat-kit.js', import.meta.url), 'utf8');
const power = readFileSync(new URL('../web/core/chat-power.js', import.meta.url), 'utf8');
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const clip = (s, n) => String(s).slice(0, n);
const T0 = Date.UTC(2026, 11, 14, 4, 0, 0);

// A page with the switch on or off: data-tweaks on <html>, the shell's shared 1 s tick (jobs kept for the test to run),
// and the live rows the tick finds (fake elements kept in `rows`).
function page(on) {
  const jobs = [], rows = [];
  const document = { documentElement: { dataset: { tweaks: on ? 'wizard/other wizard/working-clock' : 'wizard/other' } }, querySelectorAll: sel => (sel === 'details.wk.live[data-wk-clock]' ? rows : []) };
  const ctx = { console, Date, document, WizCore: { tick: { every: (ms, fn) => { jobs.push({ ms, fn }); return () => {}; } } } };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(work, ctx);
  return { W: ctx.WosWork, jobs, rows, ctx };
}
// The row as the browser would hold it after a paint: data-* attributes and the label span.
function mount(html) {
  const attr = n => { const m = html.match(new RegExp(` ${n}="([^"]*)"`)); return m ? m[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&') : undefined; };
  const label = { textContent: html.match(/<span class="wk-l">([^<]*)<\/span>/)[1] };
  const cls = new Set(html.match(/<details class="([^"]*)"/)[1].split(' '));
  return { dataset: { wkClock: attr('data-wk-clock'), wkBase: attr('data-wk-base') }, querySelector: s => (s === '.wk-l' ? label : null), classList: { toggle: (c, v) => (v ? cls.add(c) : cls.delete(c)), contains: c => cls.has(c) }, label };
}
const opts = { live: true, open: false, key: 'turn', md: esc, esc, clip, clock: {} };
const turn = { u: { at: T0 }, notes: [], work: [{ at: T0 + 2000, calls: [{ id: 'a', label: 'Read a file' }] }, { at: T0 + 3000, role: 'tool', callId: 'a' }] };

test('off: the live row is unchanged (no clock, no count, no stall state, no timer job)', () => {
  const off = page(false);
  const html = off.W.html(turn, { ...opts, now: T0 + 400000, clock: { lastOutput: T0 + 3000, chars: 1240 } });
  assert.match(html, /<span class="wk-l">Read a file · 6m 40s<\/span>/);
  assert.doesNotMatch(html, /data-wk-clock|stalled|Working…|Writing…|characters|stuck/);
  assert.equal(off.jobs.length, 0, 'no ticking job while the switch is off');
  // No document at all (a page or test without one) reads as off too.
  const bare = { window: {} }; vm.runInNewContext(work, bare);
  assert.equal(bare.window.WosWork.html(turn, { ...opts, now: T0 + 400000 }), html);
});

test('on: Working… with a counting clock, then Writing… with the streamed character count', () => {
  const on = page(true);
  const quiet = on.W.html(turn, { ...opts, now: T0 + 65000 });
  assert.match(quiet, /<span class="wk-l">Working… 1m 05s · Read a file<\/span>/);
  assert.match(quiet, / data-wk-clock="\d+,\d+,0"/);
  assert.equal(on.jobs.length, 1); assert.equal(on.jobs[0].ms, 1000);
  const streaming = on.W.html(turn, { ...opts, now: T0 + 252000, clock: { lastOutput: T0 + 250000, chars: 1240 } });
  assert.match(streaming, /<span class="wk-l">Writing… 4m 12s · 1,240 characters · Read a file<\/span>/);
  assert.doesNotMatch(streaming, /stalled/);
  on.W.html(turn, { ...opts, now: T0 + 1000 });
  assert.equal(on.jobs.length, 1, 'one shared tick job, however many paints');
  const fresh = on.W.html({ u: { at: T0 }, notes: [], work: [] }, { ...opts, now: T0 + 3000 });
  assert.match(fresh, /<span class="wk-l">Working… 3s<\/span>/, 'a turn with no step yet says Working… alone');
});

test('on: the tick keeps the clock counting with no new event, and warns only after 3 minutes of no output', () => {
  const on = page(true);
  const el = mount(on.W.html(turn, { ...opts, now: T0 + 10000, clock: { lastOutput: T0 + 9000, chars: 12 } }));
  on.rows.push(el);
  const realNow = Date.now;
  try {
    on.ctx.Date.now = () => T0 + 41000; on.jobs[0].fn();
    assert.equal(el.label.textContent, 'Writing… 41s · 12 characters · Read a file');
    assert.equal(el.classList.contains('stalled'), false);
    on.ctx.Date.now = () => T0 + 9000 + 179000; on.jobs[0].fn();
    assert.equal(el.classList.contains('stalled'), false, '2m 59s of quiet is still working');
    on.ctx.Date.now = () => T0 + 9000 + 185000; on.jobs[0].fn();
    assert.equal(el.label.textContent, 'No new output for 3m 05s · may be stuck');
    assert.equal(el.classList.contains('stalled'), true);
  } finally { on.ctx.Date.now = realNow; }
  // New output (a newer stream event) clears the warning at the next paint.
  const again = on.W.html(turn, { ...opts, now: T0 + 200000, clock: { lastOutput: T0 + 199000, chars: 30 } });
  assert.doesNotMatch(again, /stalled|stuck/);
  assert.match(again, /Writing… 3m 20s · 30 characters/);
  // A transcript step newer than the stream counts as output too.
  const stepped = on.W.html({ ...turn, work: [...turn.work, { at: T0 + 300000, calls: [{ id: 'b', label: 'Wrote a file' }] }] }, { ...opts, now: T0 + 301000, clock: { lastOutput: T0 + 9000 } });
  assert.doesNotMatch(stepped, /stalled/); assert.match(stepped, /Working… 5m 01s · Wrote a file/);
});

test('on: Stop, a helper, another chat and an open question keep their own words', () => {
  const on = page(true);
  assert.match(on.W.html(turn, { ...opts, now: T0 + 500000, stopping: true }), /<span class="wk-l">Stopping…<\/span>/);
  assert.match(on.W.html(turn, { ...opts, now: T0 + 500000, otherChat: true }), /<span class="wk-l">Waiting for another chat to finish/);
  assert.match(on.W.html(turn, { ...opts, now: T0 + 500000, helperStatus: { phase: 'running', pending: 1, since: T0 / 1000 } }), /<span class="wk-l">Waiting on 1 helper/);
  const asks = { ...turn, work: [{ at: T0 + 2000, calls: [{ id: 'q', label: 'Asked you', question: { text: 'Which one?', state: 'waiting' } }] }] };
  const q = on.W.html(asks, { ...opts, now: T0 + 500000 });
  assert.match(q, /<span class="wk-l">Waiting on you · /); assert.doesNotMatch(q, /data-wk-clock|stuck/);
  assert.doesNotMatch(on.W.html(turn, { ...opts, live: false }), /data-wk-clock|Working…/, 'a finished turn keeps Worked for …');
  // Incognito's row has no start time and repaints on every delta: it keeps its old label, never a clock from 0s.
  const inc = on.W.html({ work: [] }, { ...opts, now: T0 + 500000, clock: { lastOutput: T0 + 400000, chars: 50 } });
  assert.match(inc, /<span class="wk-l">Working<\/span>/); assert.doesNotMatch(inc, /data-wk-clock|Working…|stuck/);
  // A caller that hands over no run stream (incognito-chat.js passes no clock) never gets one, even with a start time.
  const { clock: _c, ...plain } = opts;
  const noClock = on.W.html(turn, { ...plain, now: T0 + 500000 });
  assert.match(noClock, /<span class="wk-l">Read a file · 8m 20s<\/span>/); assert.doesNotMatch(noClock, /data-wk-clock|Working…|stuck|stalled/);
});

// chat-power's workHtml hands the open stream's newest event and characters to the row, the same for the main agent and
// every routed agent kind (agent parity): the window's agent never changes what the clock shows.
for (const kind of ['main', 'host-profile', 'container', 'restricted']) {
  test(`on: the thread's open stream feeds the clock for a ${kind} thread`, () => {
    const ctx = { console, URL, Intl, Date, setTimeout, clearTimeout, location: { origin: 'https://fixture.invalid', href: 'https://fixture.invalid/', hostname: 'fixture.invalid' }, navigator: {},
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      document: { documentElement: { dataset: { tweaks: 'wizard/working-clock' } }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {} }) },
      addEventListener() {}, WizCore: { esc: String, clip: s => s, tick: { every: () => () => {} } }, WizConfig: { agent: () => 'Fixture' }, WizLive: {}, WosModels: { currentRoute: () => ({}) } };
    ctx.window = ctx; vm.createContext(ctx); vm.runInContext(work, ctx); vm.runInContext(kit, ctx); vm.runInContext(power, ctx);
    const w = { id: 'win', app: 'chats', thread: `thread-${kind}`, ...(kind === 'main' ? {} : { agent: `agent-${kind}`, agentKind: kind }) };
    const state = { stream: { sid: w.thread, rid: 'run-1', text: 'x'.repeat(1240), at: Date.now() - 1000, chars: 1240, landed: false } };
    const api = ctx.WosChatPower({ ch: () => state, toast() {}, H: { win: () => w }, CH: { win: state }, renderChats() {} });
    const html = api.workHtml(state, { u: { at: Date.now() - 65000 }, notes: [], work: [] }, true, null);
    assert.match(html, /Writing… 1m 0[45]s · 1,240 characters/);
    assert.doesNotMatch(html, /stuck/);
    state.stream.landed = true; // the transcript took the answer: the stream no longer counts
    assert.match(api.workHtml(state, { u: { at: Date.now() - 65000 }, notes: [], work: [] }, true, null), /<span class="wk-l">Working… 1m 0[45]s<\/span>/);
  });
}

// The run stream (web/live-streams.js) says when the run last put out something: a frame's own box time when it has
// one, so opening (or reopening) a thread replays old frames without making a stuck run look busy again; an untimed
// frame counts only once the opening replay is over.
test('the run stream dates output by the frame, never by the replay that opens it', () => {
  const streams = readFileSync(new URL('../web/live-streams.js', import.meta.url), 'utf8');
  let now = T0;
  const sources = [], seen = [];
  class ES { constructor(u) { this.url = u; this.l = {}; sources.push(this); } addEventListener(n, f) { (this.l[n] ||= []).push(f); } close() {} }
  class FakeDate extends Date { static now() { return now; } }
  const window = { EventSource: ES, dispatchEvent() {}, addEventListener() {}, document: { addEventListener() {}, removeEventListener() {} } };
  const ctx = { window, Date: FakeDate, document: { readyState: 'complete', hidden: false }, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } }, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: fn => { fn(); return null; }, cancelAnimationFrame() {} };
  vm.runInNewContext(streams, ctx);
  const L = {};
  window.WizCore.liveParts.streams({ AG: {}, iso: x => x, L, otherAgent: () => false, PEND: new Map(), PEND_MAX: 1, RELEASED: new Set(), req: async () => ({ json: async () => ({}) }), syncPending() {}, unPend() {} });
  assert.ok(L.openRunStream('s1', null, 'run1', r => seen.push({ outputAt: r.outputAt, text: r.text })));
  const fire = (type, d) => { for (const f of sources[0].l[type] || []) f({ type, data: JSON.stringify({ session_id: 's1', run_id: 'run1', ...d }) }); };
  // Opening: Hermes replays the run so far; its frames carry their own times (minutes ago).
  fire('message.delta', { delta: 'Old words. ', timestamp: (T0 - 300000) / 1000, seq: 1 });
  fire('tool.started', { tool: 'terminal', timestamp: (T0 - 240000) / 1000, seq: 2 });
  assert.equal(seen.at(-1).outputAt, T0 - 240000, 'the replay keeps its own (old) time');
  // An untimed replay frame right after opening never counts as new output.
  fire('message.delta', { delta: 'More. ', seq: 3 });
  assert.equal(seen.at(-1).outputAt, T0 - 240000);
  // Later live frames: a timed one uses its time (never ahead of this device's clock), an untimed one counts as now.
  now = T0 + 5000; fire('message.delta', { delta: 'New. ', timestamp: (T0 + 4000) / 1000, seq: 4 });
  assert.equal(seen.at(-1).outputAt, T0 + 4000);
  now = T0 + 9000; fire('message.delta', { delta: 'Ahead. ', timestamp: (T0 + 60000) / 1000, seq: 5 });
  assert.equal(seen.at(-1).outputAt, T0 + 9000);
  now = T0 + 20000; fire('message.delta', { delta: 'Untimed. ', seq: 6 });
  assert.equal(seen.at(-1).outputAt, T0 + 20000);
  assert.equal(seen.at(-1).text, 'Old words. More. New. Ahead. Untimed. ', 'the answer text is unchanged by the dating');
});
