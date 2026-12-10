import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The chat onboarding's state machine (web/core/chat-onboarding.js reduce), pure. The whole flow in a real browser:
// tests/qa-chat-onboarding.cjs.
const src = readFileSync(new URL('../web/core/chat-onboarding.js', import.meta.url), 'utf8');
const win = {};
vm.runInContext(src, vm.createContext({ window: win, document: { addEventListener() {} }, addEventListener() {}, setTimeout, console }));
const { reduce, prompt, lineText } = win.WosChatOnboarding;
const T = 1_800_000_000_000;
const fresh = () => ({ chat: 'wizard_1_meet', startedAt: '2026-12-10T03:00:00Z', host: 'mac', at: 'welcome', log: [] });
const keys = st => [...st.log].map(e => e.split(':')[0] + ':' + e.split(':')[1]);

test('welcome once, then each step in order; taps never tick a step, the explicit skip marks it skipped', () => {
  let st = reduce(fresh(), { type: 'show' }, T).state;
  assert.equal(reduce(st, { type: 'show' }, T + 1).state, st, 'the welcome shows once');
  assert.equal(prompt(st), 'welcome');
  let r = reduce(st, { tap: ['welcome', 'start'] }, T + 2); st = r.state;
  assert.equal(r.open, 'importer'); assert.equal(st.at, 'importer');
  r = reduce(st, { tap: ['importer', 'next'] }, T + 3); st = r.state;
  assert.equal(r.open, 'phone'); assert.equal(JSON.stringify(st.steps), '{}', 'Done, next step is not an import');
  assert.equal(reduce(st, { tap: ['importer', 'next'] }, T + 4).state, st, 'a stale tap does nothing');
  r = reduce(st, { type: 'facts', facts: { phone: true } }, T + 5); st = r.state;
  assert.equal(st.steps.phone, 'done'); assert.equal(r.open, 'messenger', 'a real pairing ticks and moves on');
  r = reduce(st, { tap: ['messenger', 'next'] }, T + 6); st = r.state;
  assert.equal(st.at, 'finish');
  r = reduce(st, { tap: ['finish', 'tips'] }, T + 7); st = r.state;
  assert.equal(r.tips, 'start'); assert.equal(st.at, 'done'); assert.equal(st.tips, 'yes');
  assert.deepEqual(keys(st), ['bot:welcome', 'me:welcome.start', 'bot:importer', 'me:importer.next', 'bot:phone', 'bot:phone-ok', 'bot:messenger', 'me:messenger.next', 'bot:finish', 'me:finish.tips', 'bot:tips-yes']);
  assert.ok(st.nudgeAt, 'importer and messenger still open: one nudge the next day');
  assert.equal(reduce(st, { type: 'tick' }, T + 8).state, st, 'not before its time');
  st = reduce(st, { type: 'tick' }, T + 21 * 3600e3).state;
  assert.equal(st.nudged, true); assert.equal(prompt(st), 'nudge');
  assert.equal(reduce(st, { type: 'tick' }, T + 50 * 3600e3).state, st, 'only once');
});

test('later and finish setup resume at the first unfinished step; skip is explicit', () => {
  let st = reduce(fresh(), { type: 'show' }, T).state;
  st = reduce(st, { tap: ['welcome', 'start'] }, T + 1).state;
  st = reduce(st, { tap: ['importer', 'skip'] }, T + 2).state;
  assert.equal(st.steps.importer, 'skipped');
  st = reduce(st, { tap: ['phone', 'later'] }, T + 3).state;
  assert.equal(st.paused, true); assert.equal(keys(st).at(-1), 'bot:later'); assert.equal(prompt(st), '');
  const r = reduce(st, { type: 'resume', typed: true }, T + 4);
  assert.equal(r.open, 'phone'); assert.equal(r.state.paused, false);
  assert.match(lineText('later', {}), /^No problem\. Just say “finish setup” anytime/);
  assert.match(lineText('messenger', {}), /^Last one: this is Messages\./);
  assert.match(lineText('welcome', { name: 'Ana', wizard: 'Merlin', host: 'mac' }), /^Hi Ana, I'm Merlin, your Wizard\. I live on this Mac/);
  assert.doesNotMatch(lineText('importer', { host: 'linux' }), /this Mac/);
});
