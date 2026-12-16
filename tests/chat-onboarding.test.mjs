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
  assert.equal(st.at, 'feedback'); assert.equal(r.open, 'feedback');
  r = reduce(st, { tap: ['feedback', 'next'] }, T + 6); st = r.state;
  assert.equal(st.at, 'finish');
  r = reduce(st, { tap: ['finish', 'tips'] }, T + 7); st = r.state;
  assert.equal(r.tips, 'start'); assert.equal(st.at, 'done'); assert.equal(st.tips, 'yes');
  assert.deepEqual(keys(st), ['bot:welcome', 'me:welcome.start', 'bot:importer', 'me:importer.next', 'bot:phone', 'bot:phone-ok', 'bot:messenger', 'me:messenger.next', 'bot:feedback', 'me:feedback.next', 'bot:finish', 'me:finish.tips', 'bot:tips-yes']);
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
  assert.equal(st.at, 'feedback');
  r = reduce(st, { tap: ['feedback', 'later'] }, T + 4); st = r.state;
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

test('Feedback step (wizard-ux#2920): on for every new setup (no switch), after Messages, ticks from a fact, later moves to Finish', () => {
  let st = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'start'] }, T + 1).state;
  st = reduce(st, { tap: ['importer', 'later'] }, T + 2).state;
  st = reduce(st, { tap: ['phone', 'later'] }, T + 3).state;
  let r;
  // on: importer -> phone -> messenger -> feedback -> finish
  r = reduce(st, { tap: ['messenger', 'next'] }, T + 4); let f = r.state;
  assert.equal(r.open, 'feedback'); assert.equal(f.at, 'feedback'); assert.equal(prompt(f), 'feedback');
  assert.deepEqual(keys(f).slice(-2), ['me:messenger.next', 'bot:feedback']);
  assert.equal(lineText('feedback', {}), 'Help shape Wizard. Feedback on the right sends what\u2019s broken, or what you\u2019d like next, straight to the team. No sign-in needed.');
  assert.match(lineText('welcome', { host: 'mac', count: 4 }), /four quick steps/);
  assert.equal(win.WosChatOnboarding.BUTTONS.feedback.map(b => b[1]).join('|'), 'Sent it, next|Do this later');
  // Finish carries the first-time tips (core/first-run-touches.js no longer floats them), then the daily-tips question
  assert.equal(lineText('finish', {}), 'You\u2019re all set. Three things to know: tap the mic to talk to me; the apps we just set up are pinned on the left; and chats I\u2019m still working on wait in Sent. Ask me anything, or try \u201cRemind me tomorrow at 9 to call Mom.\u201d Want one short tip a day for the next five days?');
  // a tap never ticks; a real item in Feedback's api/feedback does
  const tapped = reduce(f, { tap: ['feedback', 'next'] }, T + 5).state;
  assert.equal(tapped.at, 'finish'); assert.equal(tapped.steps.feedback, undefined);
  const ticked = reduce(f, { type: 'facts', facts: { feedback: true } }, T + 5).state;
  assert.equal(ticked.steps.feedback, 'done'); assert.equal(ticked.at, 'feedback', 'ticked, the owner still taps on');
  // Do this later (the same words as every step): its later line, on to Finish, still open for the nudge
  r = reduce(f, { tap: ['feedback', 'later'] }, T + 5);
  assert.equal(r.state.at, 'finish'); assert.deepEqual(keys(r.state).slice(-3), ['me:feedback.later', 'bot:later-feedback', 'bot:finish']);
  assert.equal(lineText('later-feedback', {}), 'Sure, Feedback stays pinned on the left for later.');
  // typed replies answer it like any step
  assert.equal(JSON.stringify(win.WosChatOnboarding.typedAction(f, 'done')?.tap), '["feedback","next"]');
  assert.equal(JSON.stringify(win.WosChatOnboarding.typedAction(f, 'later')?.tap), '["feedback","later"]');
  // a box mid-onboarding (at Messages, from before the switch) gains the step before Finish; resume finds it
  const mid = reduce({ ...st, paused: true }, { type: 'resume' }, T + 6);
  assert.equal(mid.open, 'importer');
  // with no switch at all (a fresh install), Feedback is still step four
  doc.documentElement.dataset.tweaks = '';
  assert.equal(reduce(st, { tap: ['messenger', 'next'] }, T + 4).open, 'feedback');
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
  const done = reduce(reduce(s, { tap: ['phone', 'later'] }, T + 4).state, { type: 'goto', step: 'feedback' }, T + 5);
  assert.equal(done.open, 'feedback');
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
