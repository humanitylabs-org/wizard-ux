// core/first-run-touches.js (team feedback, 11 Dec 2026): the long-task done note's rules and line, and the
// first-time tips' order and gating (never over the chat onboarding, once each, Sent only while a chat runs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../web/core/first-run-touches.js', import.meta.url), 'utf8');
function load() {
  const window = { addEventListener() {}, setTimeout() {}, setInterval() {} };
  const document = { readyState: 'complete', querySelector: () => null };
  vm.runInNewContext(SRC, { window, document, addEventListener() {}, setTimeout() {}, setInterval() {}, localStorage: { getItem: () => null, setItem() {} } });
  return window.WosFirstRun;
}
const F = load();
const MIN = 60e3;

test('tips: none during or without the chat onboarding; one at a time in order; each once; Sent only while running', () => {
  const all = () => true;
  const f = over => ({ onboarding: 'over', seen: new Set(), visible: all, running: 0, ...over });
  assert.equal(F.nextTip(f({ onboarding: 'on' })), null, 'never over the onboarding');
  assert.equal(F.nextTip(f({ onboarding: 'none' })), null, 'a box set up before it: none');
  assert.equal(F.nextTip(f()).id, 'orb');
  assert.equal(F.nextTip(f({ seen: new Set(['tip-orb-v1']) })).id, 'rail');
  assert.equal(F.nextTip(f({ seen: new Set(['tip-orb-v1', 'tip-rail-v1']) })), null, 'Sent waits for a running chat');
  assert.equal(F.nextTip(f({ seen: new Set(['tip-orb-v1', 'tip-rail-v1']), running: 2 })).id, 'sent');
  assert.equal(F.nextTip(f({ visible: t => t.id !== 'orb' })).id, 'rail', 'an orb not on screen is skipped for now');
  assert.ok(F.TIPS.length <= 3);
  for (const t of F.TIPS) assert.match(t.marker, /^[a-z0-9][a-z0-9._-]{0,79}$/, 'a valid ui-preferences migrations marker');
});

test('done note (ux#2866): the chat title and "is done", long titles cut, no minutes', () => {
  assert.equal(F.doneLine('Thai learning app spec'), 'Thai learning app spec is done');
  assert.equal(F.doneLine('  Plan\n the   trip '), 'Plan the trip is done');
  assert.equal(F.doneLine(''), 'New chat is done', 'an untitled chat still says which one');
  const long = F.doneLine('x'.repeat(200));
  assert.ok(long.endsWith('\u2026 is done') && long.length <= 80 + ' is done'.length, long);
  assert.ok(!/min|wizarding/i.test(F.doneLine('Report')));
});

test('done note: only long or helper runs, Settings off honoured, no hourly limit, never for the chat in front', () => {
  const run = { id: 'a', ms: 4 * MIN };
  assert.equal(F.shouldNote(run, '', false), true);
  assert.equal(F.shouldNote(run, 'b', false), true, 'another chat in front');
  assert.equal(F.shouldNote(run, 'a', false), false, 'that chat is open: no note');
  assert.equal(F.shouldNote({ id: 'a', ms: 2 * MIN }, '', false), false, 'under 3 min');
  assert.equal(F.shouldNote({ id: 'a', ms: NaN, helper: true }, '', false), true, 'helper work');
  assert.equal(F.shouldNote({ id: 'a', ms: NaN }, '', false), false, 'a run whose start this page missed: nothing');
  assert.equal(F.shouldNote(run, '', true), false, 'Settings off');
});

test('done note: Settings calls it "Long-task done note", on by default, a device setting', () => {
  const html = () => {
    let reg = null;
    const window = { addEventListener() {}, setTimeout() {}, setInterval() {}, WosSettings: { register(r) { reg = r; } } };
    const document = { readyState: 'complete', querySelector: () => null };
    vm.runInNewContext(SRC, { window, document, addEventListener() {}, setTimeout() {}, setInterval() {}, localStorage: { getItem: () => null, setItem() {} } });
    return reg.html();
  };
  const h = html();
  assert.match(h, /<b>Long-task done note<\/b>/); assert.ok(!/once an hour|Celebrate/.test(h));
  assert.match(h, /aria-checked="true"/, 'on by default, a device setting');
});

test('tips are off by default (switch wizard/first-time-tips, humanitylabs-org/wizard-ux#2824): nothing read, claimed or shown', async () => {
  const boot = tweaks => {
    const ticks = [], fetched = [], added = [];
    const window = { addEventListener() {}, WizCore: { sentRunning: () => 1 }, WosChatOnboarding: { loaded: true, state: { at: 'done' } } };
    const node = { getClientRects: () => [1], getBoundingClientRect: () => ({ width: 40, height: 40, top: 100, bottom: 140, left: 100, right: 140 }), isConnected: true };
    const el = () => ({ dataset: {}, style: {}, setAttribute() {}, querySelector: () => ({}), remove() {}, offsetWidth: 80, offsetHeight: 30 });
    const document = { readyState: 'complete', querySelector: q => (q === '.aad-orbbtn' ? node : null), createElement: el,
      body: { appendChild: n => added.push(n) }, documentElement: { dataset: { tweaks } } };
    const fetch = async (u, o) => { fetched.push(u); return { ok: true, json: async () => (o?.method === 'POST' ? { seeded: true } : { migrations: {} }) }; };
    vm.runInNewContext(SRC, { window, document, fetch, innerWidth: 400, innerHeight: 800, addEventListener() {}, setTimeout: f => f(), setInterval: f => ticks.push(f),
      localStorage: { getItem: () => null, setItem() {} }, location: { search: '' } });
    return { tick: async () => { for (let i = 0; i < 3; i++) { ticks[0](); await new Promise(r => setImmediate(r)); } }, fetched, added };
  };
  const off = boot(''); await off.tick();
  assert.deepEqual(off.fetched, [], 'off: no box read, no tip claimed');
  assert.equal(off.added.length, 0, 'off: no tip on screen');
  const on = boot('wizard/first-time-tips'); await on.tick();
  assert.ok(on.fetched.includes('/wizard/v1/ui-preferences/seed'), 'on: the orb tip is claimed');
  assert.equal(on.added.length, 1, 'on: the orb tip shows');
  assert.equal(on.added[0].dataset.tip, 'orb');
  assert.equal(F.TIPS_ID, 'wizard/first-time-tips');
});
