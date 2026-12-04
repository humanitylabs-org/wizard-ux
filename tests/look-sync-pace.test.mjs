// wizard-os issue 1317: an owner tapping through colours (or switches) sent one look.json write per tap, and the shell's
// write guard (core/write-guard.js: more than 20 writes a minute to one endpoint) paused it and filed a "write loop" bug.
// Look sync now paces its own writes: one per 4 s, at most 10 a minute; choices made meanwhile go out together.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { read } from './fixtures/tweaks.mjs';

const PATH = '/wizard/v1/pages/wizard-look/look.json';
const clone = v => JSON.parse(JSON.stringify(v));

function load() {
  const window = {};
  vm.runInNewContext(read('web/core/look-sync.js'), { window, JSON, Object, Date, Math, Number, Error, setTimeout, clearTimeout });
  return window.WosLookSync;
}

// A simulated minute: a fake clock, timers that fire in time order, and a versioned Pages file (409 on a stale save).
function world(doc) {
  let T = 1_000_000, n = 1, text = JSON.stringify(doc), version = 'v1';
  const timers = [], puts = [];
  const box = {
    async req(url, init = {}) {
      assert.equal(url, PATH);
      const reply = (status, data) => ({ status, ok: status < 300, json: async () => clone(data) });
      if (!init.method) return reply(200, { text, version });
      const body = JSON.parse(init.body); puts.push(T);
      if (body.version !== version) return reply(409, { current: { exists: true, text, version } });
      text = body.text; version = 'v' + (++n); return reply(200, { version });
    },
  };
  const skin = { id: doc.skin?.id || 'nebula' };
  const L = load();
  const sync = L.create({
    req: box.req, exp: { mix: {}, state: { tweaks: [] }, tweakIds: async () => [], adopt() {} },
    store: { getItem: () => null, setItem() {} },
    skin: { get chosen() { return skin.id; }, get current() { return skin.id; }, has: () => true, set: id => { skin.id = id; } },
    now: () => T, paceClock: () => T,
    later: (f, ms) => { const t = { f, due: T + ms }; timers.push(t); return t; },
    cancel: t => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
  });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
  // Run every timer due up to `until`, in order.
  async function run(until) {
    for (;;) {
      timers.sort((a, b) => a.due - b.due);
      const t = timers[0]; if (!t || t.due > until) break;
      timers.shift(); T = t.due; await t.f(); await settle();
    }
    T = until;
  }
  return { sync, puts, run, skin, get T() { return T; }, file: () => JSON.parse(text) };
}
const busiestMinute = puts => Math.max(0, ...puts.map(t => puts.filter(u => u >= t && u < t + 60000).length));

test('tapping through colours every 2.5 s for a minute stays well under the write guard, and the last pick is saved', async () => {
  const w = world({ version: 1, skin: { id: 'nebula', at: 1 }, tweaks: {} });
  await w.sync.sync(); // first observation: nothing to save
  assert.equal(w.puts.length, 0);
  const colours = ['obsidian', 'tide', 'ember', 'grove', 'signal', 'landscapes'];
  let picked = '';
  for (let i = 0; i < 24; i++) {
    picked = colours[i % colours.length];
    w.skin.id = picked; w.sync.skinChoice(picked); // what WosSkin.set raises (wos:skin)
    await w.run(w.T + 2500);
  }
  await w.run(w.T + 60000); // let the queue drain
  assert.ok(w.puts.length >= 2, 'the picks were saved');
  assert.ok(busiestMinute(w.puts) <= 10, `at most 10 writes in any minute (was ${busiestMinute(w.puts)} of ${w.puts.length}; the guard trips above 20)`);
  for (let i = 1; i < w.puts.length; i++) assert.ok(w.puts[i] - w.puts[i - 1] >= 4000, 'writes are at least 4 s apart');
  assert.equal(w.file().skin.id, picked, 'the box ends on the last pick');
  assert.deepEqual(w.sync.state.pending.skin, null, 'nothing left waiting');
});

test('a lone choice after a quiet spell still saves at once', async () => {
  const w = world({ version: 1, skin: { id: 'nebula', at: 1 }, tweaks: {} });
  await w.sync.sync();
  w.skin.id = 'tide'; w.sync.skinChoice('tide');
  await w.run(w.T + 1000);
  assert.equal(w.puts.length, 1, 'saved within a second');
  assert.equal(w.file().skin.id, 'tide');
  await w.run(w.T + 10000);
  w.skin.id = 'ember'; w.sync.skinChoice('ember');
  await w.run(w.T + 1000);
  assert.equal(w.puts.length, 2, 'the next lone choice 10 s later also saves within a second');
  assert.equal(w.file().skin.id, 'ember');
});

test('a choice made while the pace holds stays worn here and goes out with the next write', async () => {
  const w = world({ version: 1, skin: { id: 'nebula', at: 1 }, tweaks: { 'qa/a': { on: false, at: 1 } } });
  await w.sync.sync();
  w.skin.id = 'tide'; w.sync.skinChoice('tide');
  await w.run(w.T + 700);
  assert.equal(w.puts.length, 1);
  w.sync.tweakChoice('qa/a', true); w.skin.id = 'ember'; w.sync.skinChoice('ember');
  await w.run(w.T + 1000);
  assert.equal(w.puts.length, 1, 'held: too soon after the last write');
  assert.equal(w.sync.state.pending.skin.id, 'ember', 'still queued on this device');
  await w.sync.sync(); // a wake (focus, back online) meanwhile does not jump the pace
  assert.equal(w.puts.length, 1);
  await w.run(w.T + 4000);
  assert.equal(w.puts.length, 2, 'both choices in one write');
  assert.equal(w.file().skin.id, 'ember'); assert.equal(w.file().tweaks['qa/a'].on, true);
});
