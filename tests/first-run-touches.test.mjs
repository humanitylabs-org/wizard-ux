// core/first-run-touches.js (team feedback, 11 Dec 2026): the long-task celebration's rules and line, and the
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

test('the line: measured minutes rounded and worded as about; no number without a seen start', () => {
  assert.equal(F.celebrateLine(12.4 * MIN), 'Done: about 12 min of work handled for you. Keep on wizarding.');
  assert.equal(F.celebrateLine(NaN), 'Done. That was a long one. Keep on wizarding.');
  assert.ok(!/30 min/.test(F.celebrateLine(4 * MIN)), 'never an invented figure');
});

test('only long or helper runs, off switch honoured, at most once an hour', () => {
  const now = 10 * 3600e3;
  assert.equal(F.shouldCelebrate({ ms: 2.9 * MIN }, now, 0, false), false, 'under 3 min: nothing');
  assert.equal(F.shouldCelebrate({ ms: 3 * MIN }, now, 0, false), true);
  assert.equal(F.shouldCelebrate({ ms: NaN, helper: true }, now, 0, false), true, 'helper work, start unseen');
  assert.equal(F.shouldCelebrate({ ms: NaN }, now, 0, false), false, 'a run whose start this page missed: nothing');
  assert.equal(F.shouldCelebrate({ ms: 10 * MIN }, now, 0, true), false, 'Settings off');
  assert.equal(F.shouldCelebrate({ ms: 10 * MIN }, now, now - 59 * MIN, false), false, 'within the hour');
  assert.equal(F.shouldCelebrate({ ms: 10 * MIN }, now, now - 61 * MIN, false), true);
});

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

test('done note (wizard/long-task-done-note, ux#2866): the chat title and "is done", long titles cut, no minutes', () => {
  assert.equal(F.NOTE_ID, 'wizard/long-task-done-note');
  assert.equal(F.doneLine('Thai learning app spec'), 'Thai learning app spec is done');
  assert.equal(F.doneLine('  Plan\n the   trip '), 'Plan the trip is done');
  assert.equal(F.doneLine(''), 'New chat is done', 'an untitled chat still says which one');
  const long = F.doneLine('x'.repeat(200));
  assert.ok(long.endsWith('\u2026 is done') && long.length <= 80 + ' is done'.length, long);
  assert.ok(!/min|wizarding/i.test(F.doneLine('Report')));
});

test('done note: same runs as before, no hourly limit, never for the chat in front', () => {
  const run = { id: 'a', ms: 4 * MIN };
  assert.equal(F.shouldNote(run, '', false), true);
  assert.equal(F.shouldNote(run, 'b', false), true, 'another chat in front');
  assert.equal(F.shouldNote(run, 'a', false), false, 'that chat is open: no note');
  assert.equal(F.shouldNote({ id: 'a', ms: 2 * MIN }, '', false), false, 'under 3 min');
  assert.equal(F.shouldNote({ id: 'a', ms: NaN, helper: true }, '', false), true, 'helper work');
  assert.equal(F.shouldNote(run, '', true), false, 'Settings off');
});

test('done note: Settings calls it "Long-task done note" with the switch on, as before with it off', () => {
  const html = tweaks => {
    let reg = null;
    const window = { addEventListener() {}, setTimeout() {}, setInterval() {}, WosSettings: { register(r) { reg = r; } } };
    const document = { readyState: 'complete', querySelector: () => null, documentElement: { dataset: { tweaks } } };
    vm.runInNewContext(SRC, { window, document, addEventListener() {}, setTimeout() {}, setInterval() {}, localStorage: { getItem: () => null, setItem() {} } });
    return reg.html();
  };
  const on = html('wizard/long-task-done-note'), off = html('');
  assert.match(on, /<b>Long-task done note<\/b>/); assert.ok(!/once an hour|Celebrate/.test(on));
  assert.match(off, /<b>Celebrate long tasks<\/b>.*At most once an hour/);
  assert.match(on, /aria-checked="true"/, 'still on by default, a device setting');
});
