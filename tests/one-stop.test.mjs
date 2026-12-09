// One Stop button (wizard-os issue 1381, on for everyone, switch wizard/one-stop removed): while a chat runs, the red
// square in the message box is its only Stop. The row under the last reply drops its Stop pill (Stop watching), the
// red square stops the run and the follow-up watcher, and a chat kept Working only by a watcher gets the red square too.
// Runs the real thread paint statements (core/chats-threadpaint.js) and the real red-square click line
// (core/chats-bind.js), for every agent kind.
// Browser proof: tests/qa-one-stop.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const paint = read('web/core/chats-threadpaint.js');
const bind = read('web/core/chats-bind.js');
const line = (src, marker) => { const i = src.indexOf(marker); assert.ok(i >= 0, marker); return src.slice(i, src.indexOf('\n', i)); };
const KINDS = [['main', ''], ['host-ops', 'host-profile'], ['box', 'container'], ['locked', 'restricted']];
function core(listWorking = () => false) {
  const ctx = vm.createContext({ document: { documentElement: { dataset: { tweaks: 'wizard/update-bug-reports' } } } });
  ctx.window = ctx;
  vm.runInContext(read('web/core/chats-threadacts.js'), ctx);
  ctx.WizChatsListModel = { isListWorking: listWorking };
  return ctx;
}
const watcher = { active: true, count: 1 };

// The paint's Stop statements: canStop (unchanged) and oneStop.
function stops(s, { working = true, held = false, isNew = false, listWorking = false } = {}) {
  const ctx = core(() => listWorking);
  Object.assign(ctx, { s, working, held, isNew });
  vm.runInContext(`${line(paint, '    const canStop = ')}\n${line(paint, '    const oneStop = ')}\nthis.out = { canStop, oneStop, red: canStop || oneStop, watch: !canStop && oneStop };`, ctx);
  return ctx.out;
}

test('a running chat has one Stop, the red square, also when only a watcher keeps it running', () => {
  for (const [agent, kind] of KINDS) {
    const run = stops({ status: 'running', runId: 'r1', agent, kind, followUp: watcher });
    assert.equal(run.red, true, `${agent}: the run's red square`); assert.equal(run.watch, false);
    const w = stops({ status: 'idle', agent, kind, followUp: watcher }, { working: false, listWorking: true });
    assert.deepEqual({ ...w }, { canStop: false, oneStop: true, red: true, watch: true }, `${agent}: a watcher-only running chat gets the red square`);
    // settled (the watcher is not keeping it Working, e.g. it needs the owner): no red square, the row keeps Stop watching
    assert.equal(stops({ status: 'idle', agent, followUp: watcher }, { working: false, listWorking: false }).red, false);
    // a send a restart holds is saved, not running; a new chat has no watcher
    assert.equal(stops({ status: 'running', runId: 'r1', followUp: watcher }, { held: true, listWorking: true }).red, false);
    assert.equal(stops({ status: 'idle', followUp: watcher }, { working: false, listWorking: true, isNew: true }).red, false);
    assert.equal(stops({ status: 'idle', followUp: { active: true, count: 0 } }, { working: false, listWorking: true }).red, false, 'no live watcher');
  }
});

// The row under the last reply, the real statements.
const ACT = Object.fromEntries(['snooze', 'done', 'restore', 'stop_watch'].map(a => [a, { icon: '', hint: a }]));
function row(oneStop, acts) {
  const ctx = core();
  Object.assign(ctx, { NV: null, NQ: false, acts, turns: [{}], pend: [], s: { id: 's1', followUp: watcher }, c: {}, ACT, oneStop,
    actionLabel: (s, a, compact) => a === 'stop_watch' && compact ? 'Stop' : a, esc: v => String(v), MARK_DONE_SVG: '', needsAsk: () => false, canMarkDone: () => true });
  vm.runInContext(`${line(paint, '    const headActs = ')}\n${paint.slice(paint.indexOf('    const tacts = NV ?'), paint.indexOf('    clearReading(w.id);'))}\nthis.out = tacts;`, ctx);
  return [...ctx.out.matchAll(/data-chact="(\w+)"[^>]*>(?:<[^>]*>)*([^<]*)<\/span>/g)].map(m => `${m[1]}:${m[2]}`);
}

test('the row under the last reply: no Stop pill while the chat runs; Stop watching stays on a settled chat', () => {
  assert.deepEqual(row(true, ['snooze', 'stop_watch', 'done']), ['snooze:snooze', 'done:done'], 'running: informational row, no Stop');
  assert.deepEqual(row(true, ['stop_watch']), [], 'a watcher check running: the row has no buttons at all');
  assert.deepEqual(row(false, ['snooze', 'stop_watch', 'done']), ['snooze:snooze', 'stop_watch:Stop', 'done:done'], 'settled chat: Stop watching stays (no red square there)');
});

// The red square's click line, with a stub LIVE.
const click = bind.split('\n').find(l => l.includes("if (e.target.closest('[data-chstop]'))"));
function tap(s, chstop, { win = '', routed = null } = {}) {
  const calls = [], w = { id: 'w1', thread: 't1', agent: win };
  const ctx = vm.createContext({ calls, w });
  Object.assign(ctx, {
    winAgent: x => x.agent || '',
    LIVE: { session: () => s, sessionFor: (id, a) => (routed && routed.agent === a ? routed : null), cancelSend() {}, ownerOf: x => x.agent || '', stopWatching: async (id, owner) => { calls.push(['stopWatching', id, owner]); return true; } },
    stopTapped: () => calls.push(['tapped']), stopPendingSend: (ww, sid, run) => calls.push(['stopPendingSend', sid, run]),
    toast: (...a) => calls.push(['toast', a[1]]), renderThreadNow() {},
  });
  vm.runInContext(`function click(e) {\n${click}\n  return false;\n}\nthis.ok = click({ target: { closest: q => (q === '[data-chstop]' ? { dataset: { chstop: ${JSON.stringify(chstop)} } } : null) } });`, ctx);
  assert.equal(ctx.ok, true);
  return calls;
}

test('red square: stops the run and the watcher; a watcher-only square stops just the watcher', () => {
  for (const [agent] of KINDS) {
    const s = { id: 't1', runId: 'r9', agent, followUp: watcher };
    assert.deepEqual(tap(s, ''), [['tapped'], ['stopWatching', 't1', agent], ['stopPendingSend', 't1', 'r9']], `${agent}: the run and its watcher (owner scope kept)`);
    assert.deepEqual(tap({ id: 't1', agent, followUp: watcher }, 'watch'), [['tapped'], ['toast', 'Stopping…'], ['stopWatching', 't1', agent]], `${agent}: watcher only: never a cancelSend`);
    assert.deepEqual(tap({ id: 't1', runId: 'r9', agent }, ''), [['tapped'], ['stopPendingSend', 't1', 'r9']], `${agent}: no watcher: the run only`);
  }
  // Same thread id on main and a routed agent: the routed window's red square stops the routed watcher, never main's
  // watcher or main's run.
  for (const [agent] of KINDS.slice(1)) {
    const main = { id: 't1', runId: 'r-main', agent: '' }, routed = { id: 't1', agent, followUp: watcher };
    assert.deepEqual(tap(main, 'watch', { win: agent, routed }), [['tapped'], ['toast', 'Stopping…'], ['stopWatching', 't1', agent]], `${agent}: the routed watcher, by the window's agent`);
    assert.deepEqual(tap({ ...main, followUp: watcher }, '', { win: '', routed }), [['tapped'], ['stopWatching', 't1', ''], ['stopPendingSend', 't1', 'r-main']], `${agent}: the main window stops main's own`);
  }
});

test('the retired switch is gone from the catalog and its tweak folder', () => {
  const cat = JSON.parse(read('web/tweaks/catalog.json'));
  assert.ok(!cat.tweaks.includes('wizard/one-stop'));
  assert.ok(!existsSync(new URL('../web/tweaks/wizard/one-stop', import.meta.url)));
});

