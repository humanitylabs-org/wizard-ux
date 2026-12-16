import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The chat onboarding's state machine (web/core/chat-onboarding.js reduce), pure. The whole flow in a real browser:
// tests/qa-chat-onboarding.cjs.
const src = readFileSync(new URL('../web/core/chat-onboarding.js', import.meta.url), 'utf8');
const win = {};
// Onboarding has no switches (wizard-os#1656); data-tweaks stays empty like a fresh install.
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
  assert.equal(st.at, 'finish', 'three steps: Messages is the last'); assert.equal(r.open, '');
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
  // the phone line as history (the pane moved on or closed): no "on the right" pointing at nothing
  assert.match(lineText('phone', { host: 'mac' }), /Scan the code on the right/);
  assert.equal(lineText('phone', { host: 'mac', past: true }), 'Use Wizard on the go. Scan the code in the phone steps with your phone\'s camera to get the WizardOS app for Android or iPhone, then follow its three steps.');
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

test('three steps, no Feedback step (Miguel, 16 Dec 2026): feedback goes through the agent, Finish says so', () => {
  const O = win.WosChatOnboarding;
  assert.deepEqual([...O.ALL_STEPS], ['importer', 'phone', 'messenger']);
  assert.equal(O.BUTTONS.feedback, undefined, 'no Feedback step buttons');
  assert.match(lineText('welcome', { host: 'mac', count: 3 }), /set up in three quick steps/);
  assert.match(lineText('welcome', { host: 'mac' }), /three quick steps/, 'three by default');
  // Finish: where to talk, where the apps live, Sent; then feedback through the agent; then the daily-tips question
  assert.equal(lineText('finish', {}), 'You\u2019re all set. Three things to know: tap the mic to talk to me; the apps we just set up are pinned on the left; and chats I\u2019m still working on wait in Sent. If you hit a bug or want a feature, just tell me here. Your feedback makes WizardOS better. Ask me anything, or try \u201cRemind me tomorrow at 9 to call Mom.\u201d Want one short tip a day for the next five days?');
  assert.equal(lineText('later-feedback', {}), '');
  let st = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'start'] }, T + 1).state;
  st = reduce(st, { tap: ['importer', 'later'] }, T + 2).state;
  st = reduce(st, { tap: ['phone', 'later'] }, T + 3).state;
  // Do this later and typed replies on Messages, the last step: Finish, never a Feedback step or pane
  let r = reduce(st, { tap: ['messenger', 'later'] }, T + 4);
  assert.equal(r.state.at, 'finish'); assert.equal(r.open, ''); assert.deepEqual(keys(r.state).slice(-3), ['me:messenger.later', 'bot:later-messenger', 'bot:finish']);
  assert.equal(JSON.stringify(O.typedAction(st, 'done')?.tap), '["messenger","next"]');
  assert.equal(reduce(st, O.typedAction(st, 'done'), T + 4).state.at, 'finish');
  // a feedback fact (an old shell's poll) and a goto to the old step do nothing
  assert.deepEqual(reduce(st, { type: 'facts', facts: { feedback: true } }, T + 5).state, st);
  assert.equal(reduce(st, { type: 'goto', step: 'feedback' }, T + 5).state, st);
  // a box left at the old Feedback step (before this change): the next paint moves it on to Finish, once
  const old = { ...st, at: 'feedback', log: [...st.log, `me:messenger.next:${(T + 5).toString(36)}`, `bot:feedback:${(T + 5).toString(36)}`] };
  r = reduce(old, { type: 'show' }, T + 6);
  assert.equal(r.state.at, 'finish'); assert.equal(prompt(r.state), 'finish'); assert.equal(keys(r.state).at(-1), 'bot:finish');
  assert.equal(reduce(r.state, { type: 'show' }, T + 7).state, r.state, 'only once');
  // its old line still draws as history (no "on the right")
  assert.doesNotMatch(lineText('feedback', {}), /on the right/);
  // resume finds the first open step; Feedback is never one
  const mid = reduce({ ...st, paused: true }, { type: 'resume' }, T + 6);
  assert.equal(mid.open, 'importer');
});

test('a tap on a checklist row goes to that step (wizard-ux#2973): from the welcome, from a pause, on a skipped step; never a done one', () => {
  const shown = reduce(fresh(), { type: 'show' }, T).state;
  // from the welcome, instead of Let's start: the owner's line (the step's title), then the step with its buttons
  let r = reduce(shown, { type: 'goto', step: 'phone' }, T + 1), st = r.state;
  assert.equal(r.open, 'phone'); assert.equal(st.at, 'phone'); assert.equal(prompt(st), 'phone');
  assert.deepEqual(keys(st), ['bot:welcome', 'me:phone.goto', 'bot:phone']);
  assert.equal(JSON.stringify(st.steps), '{}', 'a tap never ticks a step');
  // the flow then goes on as today: Do this later moves to the next open step
  r = reduce(st, { tap: ['phone', 'later'] }, T + 2);
  assert.equal(r.open, 'messenger');
  // the step that is now: nothing to write (the shell opens its app again)
  assert.equal(reduce(st, { type: 'goto', step: 'phone' }, T + 3).state, st);
  // from the pause (Just chat for now): unpaused, at that step
  const p = reduce(shown, { tap: ['welcome', 'chat'] }, T + 1).state;
  r = reduce(p, { type: 'goto', step: 'messenger' }, T + 2);
  assert.equal(r.open, 'messenger'); assert.equal(r.state.paused, false); assert.equal(prompt(r.state), 'messenger');
  // a skipped step is open again once the owner goes back to it this way
  let s = reduce(reduce(shown, { tap: ['welcome', 'start'] }, T + 1).state, { tap: ['importer', 'skip'] }, T + 2).state;
  assert.equal(s.steps.importer, 'skipped'); assert.equal(s.at, 'phone');
  r = reduce(s, { type: 'goto', step: 'importer' }, T + 3);
  assert.equal(r.open, 'importer'); assert.equal(r.state.steps.importer, undefined); assert.equal(prompt(r.state), 'importer');
  // after Finish too
  const fin = reduce(reduce(s, { tap: ['phone', 'later'] }, T + 4).state, { tap: ['messenger', 'later'] }, T + 5).state;
  assert.equal(fin.at, 'finish');
  const done = reduce(fin, { type: 'goto', step: 'messenger' }, T + 6);
  assert.equal(done.open, 'messenger');
  // ignored: a done step, an unknown step, no chat, nothing shown yet
  const ticked = reduce(st, { type: 'facts', facts: { importer: true } }, T + 4).state;
  assert.equal(reduce(ticked, { type: 'goto', step: 'importer' }, T + 5).state, ticked, 'a done step is never gone to (its row opens its app)');
  assert.equal(reduce(st, { type: 'goto', step: 'nope' }, T + 5).state, st);
  const noChat = { ...shown, chat: '' };
  assert.equal(reduce(noChat, { type: 'goto', step: 'phone' }, T + 5).state, noChat);
  const unshown = fresh();
  assert.equal(reduce(unshown, { type: 'goto', step: 'phone' }, T + 5).state, unshown);
});

test('checklist row taps across two devices on one box (wizard-ux#2973): the box merge keeps every line and done step', async () => {
  const { mergeChatOnboarding } = await import('./fixtures/chat-onboarding-merge.mjs');
  // one fake box (its PUT merges like the Agent Service), two devices that each act on the copy they last read
  const box = { st: null };
  const put = next => (box.st = box.st ? mergeChatOnboarding(box.st, next) : next);
  const device = () => { const d = { st: null, read() { d.st = JSON.parse(JSON.stringify(box.st)); return d; }, act(a, now) { const r = reduce(d.st, a, now); if (r.state !== d.st) d.st = put(r.state); return r; } }; return d; };
  // both at the phone step with the Importer skipped
  let s = reduce(fresh(), { type: 'show' }, T).state;
  s = reduce(reduce(s, { tap: ['welcome', 'start'] }, T + 1).state, { tap: ['importer', 'skip'] }, T + 2).state;
  put(s);
  // 1 · A reopens the skipped Importer from its row; B reads before acting (the shell's act() always does): B sees it
  let A = device().read(), B = device().read();
  A.act({ type: 'goto', step: 'importer' }, T + 10);
  assert.equal(box.st.at, 'importer'); assert.equal(box.st.steps?.importer, undefined, 'the skipped step is open again on the box');
  B.read(); assert.equal(prompt(B.st), 'importer', 'the other device shows the Importer step with its buttons');
  B.act({ type: 'facts', facts: { importer: true } }, T + 11);
  assert.equal(box.st.steps.importer, 'done', 'a real import there ticks it');
  // 2 · a stale device finishes another step while A reopens the skipped one: both survive
  box.st = JSON.parse(JSON.stringify(s)); A = device().read(); B = device().read();
  B.act({ type: 'facts', facts: { phone: true } }, T + 20);   // a phone pairs on B: phone done, on to Messages
  A.act({ type: 'goto', step: 'importer' }, T + 21);          // A never saw that, taps the skipped Importer row
  assert.equal(box.st.steps.phone, 'done', 'the other device\'s done step is never lost');
  assert.equal(box.st.steps.importer, undefined); assert.equal(box.st.at, 'importer', 'the newer tap wins the current step');
  assert.ok(box.st.log.includes(`me:importer.goto:${(T + 21).toString(36)}`) && box.st.log.includes(`bot:phone-ok:${(T + 20).toString(36)}`), 'both devices\' lines are kept');
  // 3 · a stale device's step tap after A's row tap: the newest action sets the step, every line is kept
  box.st = JSON.parse(JSON.stringify(s)); A = device().read(); B = device().read();
  A.act({ type: 'goto', step: 'importer' }, T + 30);
  B.act({ tap: ['phone', 'later'] }, T + 31);
  assert.equal(box.st.at, 'messenger', 'the newest action (Do this later on the other device) leads');
  assert.ok(['me:importer.goto', 'bot:importer', 'me:phone.later', 'bot:later-phone', 'bot:messenger'].every(k => keys(box.st).includes(k)));
  A.read(); assert.equal(prompt(A.st), 'messenger', 'the tapping device follows the box on its next read');
  // 4 · a step done on another device is never reopened by a stale row tap
  box.st = JSON.parse(JSON.stringify(s)); A = device().read(); B = device().read();
  B.act({ type: 'facts', facts: { importer: true } }, T + 40);
  A.act({ type: 'goto', step: 'importer' }, T + 41);
  assert.equal(box.st.steps.importer, 'done'); assert.equal(box.st.at, 'phone', 'the flow stays on the open step the box holds');
});
