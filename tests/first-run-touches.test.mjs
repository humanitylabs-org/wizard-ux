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

test('the first-time tips are folded into the chat onboarding\'s Finish (Miguel, 15 Dec 2026): no second tips system', () => {
  assert.equal(F.nextTip, undefined); assert.equal(F.TIPS, undefined);
  assert.ok(!/wfr-tip|tip-orb-v1|ui-preferences\/seed/.test(SRC), 'nothing here floats a tip or claims a tip marker');
  const CO = readFileSync(new URL('../web/core/chat-onboarding.js', import.meta.url), 'utf8');
  assert.match(CO, /tap the mic to talk to me; the apps we just set up are pinned on the left; and chats I\\u2019m still working on wait in Sent/);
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
