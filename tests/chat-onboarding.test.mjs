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
  assert.equal(r.open, 'phone'); assert.equal(JSON.stringify(st.steps), '{"importer":"done"}', 'Done, next step on the Importer: the owner is through with it (Miguel, 17 Dec 2026)');
  assert.equal(reduce(st, { tap: ['importer', 'next'] }, T + 4).state, st, 'a stale tap does nothing');
  r = reduce(st, { type: 'facts', facts: { phone: true } }, T + 5); st = r.state;
  assert.equal(st.steps.phone, 'done'); assert.equal(r.open, 'messenger', 'a real pairing ticks and moves on');
  r = reduce(st, { tap: ['messenger', 'next'] }, T + 6); st = r.state;
  assert.equal(st.at, 'finish', 'three steps: Messages is the last'); assert.equal(r.open, '');
  r = reduce(st, { tap: ['finish', 'tips'] }, T + 7); st = r.state;
  assert.equal(r.tips, 'start'); assert.equal(st.at, 'done'); assert.equal(st.tips, 'yes');
  assert.deepEqual(keys(st), ['bot:welcome', 'me:welcome.start', 'bot:importer', 'me:importer.next', 'bot:phone', 'bot:phone-ok', 'bot:messenger', 'me:messenger.next', 'bot:finish', 'me:finish.tips', 'bot:tips-yes', 'bot:ask']);
  assert.ok(st.nudgeAt, 'messenger still open: one nudge the next day');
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
  // (Miguel, 17 Dec 2026: one idea per line, key words bold, the same content and the tips question last)
  const fin = lineText('finish', {}), finLines = fin.split('\n').filter(Boolean);
  assert.equal(finLines[0], 'You\u2019re all set. Three things to know:');
  for (const b of ['**Tap the mic**', '**pinned on the left**', '**Sent**', '**just tell me here**']) assert.ok(fin.includes(b), 'bold: ' + b);
  assert.match(fin, /If you hit a bug or want a feature, \*\*just tell me here\*\*\. Your feedback makes WizardOS better\./);
  assert.equal(finLines.at(-1), 'Want one short tip a day for the next five days?');
  // One question per message (wizard-ux#3167): Finish holds only the tips question, and the invite to ask anything is
  // its own line, said only after the tips answer (tapped or typed, yes or no)
  assert.doesNotMatch(fin, /Ask me anything/);
  assert.match(lineText('ask', {}), /^Now ask me anything, or try \u201cRemind me tomorrow at 9 to call Mom\.\u201d$/);
  const asks = t => (t.match(/\?/g) || []).length + (/\bask me anything\b/i.test(t) ? 1 : 0);
  for (const k of ['welcome', 'importer', 'phone', 'phone-ok', 'messenger', 'finish', 'later', 'later-importer', 'later-phone', 'later-messenger', 'tips-yes', 'ask'])
    assert.ok(asks(lineText(k, { host: 'mac', count: 3, open: ['phone'] })) <= 1, 'one ask per message: ' + k);
  assert.ok(asks(lineText('nudge', { open: ['phone'] })) <= 1, 'one ask per message: nudge');
  assert.ok(finLines.length >= 6 && finLines.every(l => l.length <= 100), 'short lines: ' + JSON.stringify(finLines));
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
  B.act({ type: 'walked' }, T + 11);
  assert.equal(box.st.steps.importer, 'done', 'the Importer walk ending there ticks it');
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


test('the Importer step ticks when its walk ends or on Done, next step, never on the first import (Miguel, 17 Dec 2026)', () => {
  let st = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'start'] }, T + 1).state;
  assert.equal(st.at, 'importer');
  // Hermes came in, the walk is now on "Claude Code · Step 2 of 3": the step on screen stays open
  assert.equal(reduce(st, { type: 'facts', facts: { importer: true } }, T + 2).state, st, 'one finished import while the Importer step is on: nothing ticks');
  // the walk's done screen: the step ticks, the flow stays on it (the owner taps Done, next step, which glows)
  let r = reduce(st, { type: 'walked' }, T + 3);
  assert.equal(r.state.steps.importer, 'done'); assert.equal(r.state.at, 'importer'); assert.equal(r.open, ''); assert.equal(prompt(r.state), 'importer');
  assert.equal(reduce(r.state, { type: 'walked' }, T + 4).state, r.state, 'once');
  r = reduce(r.state, { tap: ['importer', 'next'] }, T + 5);
  assert.equal(r.state.at, 'phone'); assert.equal(r.open, 'phone'); assert.equal(r.state.steps.importer, 'done');
  // Done, next step alone (no walk end seen, e.g. an older Importer): done too
  r = reduce(st, { tap: ['importer', 'next'] }, T + 6);
  assert.equal(r.state.steps.importer, 'done');
  // I don't use another AI stays a skip; Do this later stays open
  assert.equal(reduce(st, { tap: ['importer', 'skip'] }, T + 7).state.steps.importer, 'skipped');
  assert.equal(reduce(st, { tap: ['importer', 'later'] }, T + 7).state.steps.importer, undefined);
  // an import while another step is on (the owner left the Importer for later): real state still ticks it
  const later = reduce(st, { tap: ['importer', 'later'] }, T + 8).state;
  assert.equal(reduce(later, { type: 'facts', facts: { importer: true } }, T + 9).state.steps.importer, 'done');
  // paused at the Importer: the same
  const paused = { ...JSON.parse(JSON.stringify(st)), paused: true };
  assert.equal(reduce(paused, { type: 'facts', facts: { importer: true } }, T + 9).state.steps.importer, 'done');
  // no onboarding log yet: a walk end changes nothing
  const blank = fresh(); assert.equal(reduce(blank, { type: 'walked' }, T).state, blank);
});

test('Done, next step glows only once the Importer walk ended, and the Finish line is skimmable markdown', () => {
  let st = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'start'] }, T + 1).state;
  // rowHtml is internal: render through threadParts with the state boot() reads (a fetch stub). Its poll loop waits on
  // timers that never fire here, so node is not held open.
  const render = async (s) => {
    const w = {}, ctx = vm.createContext({ window: w, document: { ...doc, visibilityState: 'hidden' }, addEventListener() {}, setTimeout: () => 0, clearTimeout() {}, console, Event: class {}, dispatchEvent() {},
      fetch: async () => ({ ok: true, status: 200, json: async () => ({ chatOnboarding: s }) }) });
    w.WosChat = { md: t => t.split(/\n{2,}/).map(p => '<p>' + p.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>') + '</p>').join('') };
    vm.runInContext(src, ctx);
    await w.WosChatOnboarding.boot({});
    return w.WosChatOnboarding.threadParts(s.chat).rest();
  };
  return (async () => {
    let h = await render(st);
    assert.ok(h.includes('data-cob="importer.next"') && !h.includes('cob-glow'), 'no glow while the walk runs');
    const walked = reduce(st, { type: 'walked' }, T + 2).state;
    h = await render(walked);
    assert.match(h, /<button type="button" data-cob="importer.next" class="cob-glow">Done, next step<\/button>/, 'Done, next step glows');
    assert.equal((h.match(/cob-glow/g) || []).length, 1, 'only that button');
    const fin = reduce(walked, { tap: ['importer', 'next'] }, T + 3).state;
    h = await render(fin);
    assert.ok(!h.includes('cob-glow'), 'the glow ends once tapped');
    // Finish: drawn by the chat's markdown renderer, bold key words, line breaks
    let f = reduce(fin, { tap: ['phone', 'later'] }, T + 4).state; f = reduce(f, { tap: ['messenger', 'later'] }, T + 5).state;
    h = await render(f);
    for (const b of ['Tap the mic', 'pinned on the left', 'Sent', 'just tell me here']) assert.ok(h.includes('<strong>' + b + '</strong>'), 'bold ' + b);
    assert.ok((h.match(/<br>/g) || []).length >= 3, 'one idea per line');
    assert.ok(!/\*\*/.test(h), 'no raw markdown stars');
  })();
});


test('wizard-ux#3167: the tips question is asked alone; the invite to ask anything follows its answer, never with it', () => {
  const O = win.WosChatOnboarding;
  const atFinish = () => {
    let st = reduce(reduce(fresh(), { type: 'show' }, T).state, { tap: ['welcome', 'start'] }, T + 1).state;
    for (const k of ['importer', 'phone', 'messenger']) st = reduce(st, { tap: [k, 'later'] }, T + 2).state;
    assert.equal(st.at, 'finish'); assert.equal(prompt(st), 'finish', 'the tips buttons are live');
    return st;
  };
  let st = atFinish();
  assert.ok(!keys(st).includes('bot:ask'), 'no invite before the tips answer');
  // No thanks: the invite still comes, as its own line
  let r = reduce(st, { tap: ['finish', 'notips'] }, T + 3);
  assert.equal(r.tips, ''); assert.equal(r.state.tips, 'no');
  assert.deepEqual(keys(r.state).slice(-3), ['bot:finish', 'me:finish.notips', 'bot:ask']);
  assert.equal(prompt(r.state), '', 'the invite has no buttons');
  // typed "yes": tips start, then the confirmation, then the invite
  r = reduce(st, O.typedAction(st, 'yes'), T + 3);
  assert.equal(r.tips, 'start'); assert.deepEqual(keys(r.state).slice(-4), ['bot:finish', 'me:finish.tips.t-yes', 'bot:tips-yes', 'bot:ask']);
  // a real question typed at Finish goes to the AI and leaves the tips question (and its buttons) as it was
  assert.equal(O.typedAction(st, 'what can you do'), null); assert.equal(prompt(st), 'finish');
});
