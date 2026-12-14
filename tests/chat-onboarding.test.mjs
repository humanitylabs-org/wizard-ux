import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The chat onboarding's state machine (web/core/chat-onboarding.js reduce), pure. The whole flow in a real browser:
// tests/qa-chat-onboarding.cjs.
const src = readFileSync(new URL('../web/core/chat-onboarding.js', import.meta.url), 'utf8');
const win = {};
// The switch wizard/onboarding-feedback (wizard-ux#2920) is read from <html data-tweaks>; tests flip it here.
const doc = { addEventListener() {}, documentElement: { dataset: { tweaks: '' } } };
vm.runInContext(src, vm.createContext({ window: win, document: doc, addEventListener() {}, setTimeout, console }));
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

test('Do this later moves on to the next step (the last to Finish); only Just chat for now pauses, Continue setup resumes', () => {
  let st = reduce(fresh(), { type: 'show' }, T).state;
  st = reduce(st, { tap: ['welcome', 'start'] }, T + 1).state;
  st = reduce(st, { tap: ['importer', 'skip'] }, T + 2).state;
  assert.equal(st.steps.importer, 'skipped');
  let r = reduce(st, { tap: ['phone', 'later'] }, T + 3); st = r.state;
  assert.equal(st.paused, false); assert.equal(r.open, 'messenger'); assert.equal(keys(st).slice(-2).join(), 'bot:later-phone,bot:messenger');
  r = reduce(st, { tap: ['messenger', 'later'] }, T + 4); st = r.state;
  assert.equal(st.at, 'finish'); assert.equal(prompt(st), 'finish');
  // the pause: Just chat for now on the welcome; its line carries Continue setup
  let p = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'chat'] }, T + 1).state;
  assert.equal(p.paused, true); assert.equal(keys(p).at(-1), 'bot:later'); assert.equal(prompt(p), 'later');
  r = reduce(p, { tap: ['later', 'resume'] }, T + 2);
  assert.equal(r.open, 'importer'); assert.equal(r.state.paused, false);
  r = reduce(p, { type: 'resume', typed: true }, T + 2);
  assert.equal(r.open, 'importer');
  assert.match(lineText('later', {}), /^No problem\. Tap Continue setup or say “finish setup” anytime/);
  // each step leads with its benefit, then one sentence on what it does (wizard-ux#2845); Messages, never Messenger
  assert.match(lineText('importer', { host: 'mac' }), /^Import memories from the AI you already use\. [^.]*ChatGPT, Claude, Claude Code or Hermes[^.]*\.$/);
  assert.match(lineText('phone', { host: 'mac' }), /^Use Wizard on the go\. [^.]*Android or iPhone[^.]*\.$/);
  assert.match(lineText('messenger', {}), /^Never miss a message again\. Messages on the right [^.]*\.$/);
  for (const k of ['importer', 'phone', 'messenger']) assert.doesNotMatch(lineText(k, { host: 'mac' }), /Messenger|Gemini/);
  assert.match(lineText('welcome', { name: 'Ana', wizard: 'Merlin', host: 'mac' }), /^Hi Ana, I'm Merlin, your Wizard\. I live on this Mac/);
  assert.doesNotMatch(lineText('importer', { host: 'linux' }), /this Mac/);
});

test('short typed replies answer the current step; anything else goes to the AI', () => {
  const { typedAction } = win.WosChatOnboarding;
  let st = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'start'] }, T + 1).state;
  for (const [w, key] of [['done', 'next'], ['Next', 'next'], ['ok!', 'next'], ['skip', 'later'], ['later', 'later']]) assert.equal(JSON.stringify(typedAction(st, w)?.tap), JSON.stringify(['importer', key]), w);
  assert.equal(typedAction(st, 'what does the importer copy?'), null);
  assert.equal(typedAction(st, 'no'), null, 'no is not an answer to a step');
  st = reduce(st, typedAction(st, 'done'), T + 2).state;
  assert.equal(st.at, 'phone'); assert.equal(keys(st).at(-2), 'me:importer.next.t-done');
  const p = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'chat'] }, T + 1).state;
  assert.equal(JSON.stringify(typedAction(p, 'continue')?.tap), '["later","resume"]');
  assert.equal(typedAction(p, 'later')?.type, 'noted');
});

test('Feedback step (wizard-ux#2920): switch off changes nothing; on, it comes after Messages, ticks from a fact, later moves to Finish', () => {
  // off: three steps, Messages goes straight to Finish, the welcome says three
  doc.documentElement.dataset.tweaks = '';
  let st = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'start'] }, T + 1).state;
  st = reduce(st, { tap: ['importer', 'later'] }, T + 2).state;
  st = reduce(st, { tap: ['phone', 'later'] }, T + 3).state;
  let r = reduce(st, { tap: ['messenger', 'next'] }, T + 4);
  assert.equal(r.state.at, 'finish'); assert.equal(r.open, '');
  assert.match(lineText('welcome', { host: 'mac', count: 3 }), /three quick steps/);
  assert.deepEqual(reduce(r.state, { type: 'facts', facts: { feedback: true } }, T + 5).state, r.state, 'off: a feedback fact does nothing');
  // on: importer -> phone -> messenger -> feedback -> finish
  doc.documentElement.dataset.tweaks = 'wizard/devices-page wizard/onboarding-feedback';
  r = reduce(st, { tap: ['messenger', 'next'] }, T + 4); let f = r.state;
  assert.equal(r.open, 'feedback'); assert.equal(f.at, 'feedback'); assert.equal(prompt(f), 'feedback');
  assert.deepEqual(keys(f).slice(-2), ['me:messenger.next', 'bot:feedback']);
  assert.equal(lineText('feedback', {}), 'Help shape Wizard. Feedback on the right sends anything broken or anything you wish it did straight to the team; tell us one thing you\u2019d change.');
  assert.match(lineText('welcome', { host: 'mac', count: 4 }), /four quick steps/);
  assert.equal(win.WosChatOnboarding.BUTTONS.feedback.map(b => b[1]).join('|'), 'Sent it, next|Maybe later');
  // a tap never ticks; a real item in Feedback's api/feedback does
  const tapped = reduce(f, { tap: ['feedback', 'next'] }, T + 5).state;
  assert.equal(tapped.at, 'finish'); assert.equal(tapped.steps.feedback, undefined);
  const ticked = reduce(f, { type: 'facts', facts: { feedback: true } }, T + 5).state;
  assert.equal(ticked.steps.feedback, 'done'); assert.equal(ticked.at, 'feedback', 'ticked, the owner still taps on');
  // Maybe later: its later line, on to Finish, still open for the nudge
  r = reduce(f, { tap: ['feedback', 'later'] }, T + 5);
  assert.equal(r.state.at, 'finish'); assert.deepEqual(keys(r.state).slice(-3), ['me:feedback.later', 'bot:later-feedback', 'bot:finish']);
  assert.equal(lineText('later-feedback', {}), 'Sure, Feedback stays pinned on the left for later.');
  // typed replies answer it like any step
  assert.equal(JSON.stringify(win.WosChatOnboarding.typedAction(f, 'done')?.tap), '["feedback","next"]');
  assert.equal(JSON.stringify(win.WosChatOnboarding.typedAction(f, 'later')?.tap), '["feedback","later"]');
  // a box mid-onboarding (at Messages, from before the switch) gains the step before Finish; resume finds it
  const mid = reduce({ ...st, paused: true }, { type: 'resume' }, T + 6);
  assert.equal(mid.open, 'importer');
  // switch off again while at the Feedback step: the box keeps it (never stranded)
  doc.documentElement.dataset.tweaks = '';
  assert.equal(prompt(f), 'feedback');
  r = reduce(f, { tap: ['feedback', 'next'] }, T + 7);
  assert.equal(r.state.at, 'finish');
});
