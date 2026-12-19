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

test('the first-time tips are folded into the chat onboarding\'s Finish (Miguel, 15 Dec 2026): no orb / rail / Sent bubbles', async () => {
  assert.equal(F.nextTip, undefined); assert.equal(F.TIPS, undefined);
  // run it after a finished onboarding, with the orb on screen and a chat running: nothing floats, nothing is claimed
  const ticks = [], fetched = [], added = [];
  const node = { getClientRects: () => [1], getBoundingClientRect: () => ({ width: 40, height: 40, top: 100, bottom: 140, left: 100, right: 140 }), isConnected: true, addEventListener() {} };
  const window = { addEventListener() {}, WizCore: { sentRunning: () => 1 }, WosChatOnboarding: { loaded: true, state: { at: 'done' } } };
  const document = { readyState: 'complete', querySelector: () => node, querySelectorAll: () => [node], createElement: () => ({ dataset: {}, style: {}, setAttribute() {}, querySelector: () => ({}), remove() {} }),
    body: { appendChild: n => added.push(n) }, documentElement: { dataset: {} } };
  const fetch = async u => { fetched.push(u); return { ok: true, json: async () => ({ migrations: {}, seeded: true }) }; };
  vm.runInNewContext(SRC, { window, document, fetch, innerWidth: 400, innerHeight: 800, addEventListener() {}, setTimeout: f => f(), setInterval: f => ticks.push(f),
    localStorage: { getItem: () => null, setItem() {} }, location: { search: '' } });
  for (const t of ticks) t();
  await new Promise(r => setImmediate(r));
  for (const t of ticks) t();
  await new Promise(r => setImmediate(r));
  // the orb, app rail and Sent bubbles are gone; the one tip left is Feedback's on the rail (Miguel, 16 Dec 2026)
  assert.deepEqual(added.map(n => n.dataset.tip), ['feedback'], 'only the Feedback rail tip');
  assert.ok(fetched.every(u => /ui-preferences/.test(u)), 'only its own once-per-box marker: ' + JSON.stringify(fetched));
});

test('Feedback rail tip (Miguel, 16 Dec 2026): "Check the status of your feedback here", only once the onboarding reached Finish', () => {
  assert.equal(F.FEEDBACK_TIP.text, 'Check the status of your feedback here');
  assert.match(F.FEEDBACK_TIP.at, /\[data-app="feedback"\]/, 'beside Feedback on the left rail');
  // phone and the phone bar hide the rail: the tip points at the bar's Apps tile and says where Feedback is
  assert.match(F.FEEDBACK_TIP.phoneAt, /data-sec="apps"/);
  assert.equal(F.FEEDBACK_TIP.phoneText, 'Check the status of your feedback in Apps \u203a Feedback');
  const seen = new Set();
  const due = (at, extra = {}) => F.feedbackTipDue({ onboarding: at ? { at, ...extra } : null, seen, onRail: true });
  assert.equal(due(null), false, 'a box that never had the chat onboarding');
  for (const at of ['welcome', 'importer', 'phone', 'messenger']) assert.equal(due(at), false, 'never during a step: ' + at);
  assert.equal(due('finish', { paused: true }), false);
  assert.equal(due('finish'), true); assert.equal(due('done'), true);
  assert.equal(F.feedbackTipDue({ onboarding: { at: 'done' }, seen, onRail: false }), false, 'Feedback not on the rail yet');
  seen.add(F.FEEDBACK_TIP.marker);
  assert.equal(due('done'), false, 'once per box');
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

test('done note swipes away (ux#3159): wired to the shared WizCore.swipeAway sideways only; a swipe closes without opening, a tap opens, a finger pauses the 7 s fade', () => {
  const made = [], swipes = [], timers = [], routed = [];
  const node = () => { const n = { onclick: null, textContent: '' }; return n; };
  const mk = () => {
    const parts = { '.wfr-open': node(), '.wfr-x': node(), span: node() };
    const el = { dataset: {}, style: {}, classList: { add() {} }, removed: 0, setAttribute() {}, querySelector: s => parts[s], remove() { this.removed++; } };
    made.push(el); return el;
  };
  const timer = () => { const t = { set: (f, ms) => { t.fn = f; t.ms = ms; }, clear: () => { t.cleared = (t.cleared || 0) + 1; }, hold: on => (t.held = t.held || []).push(on) }; timers.push(t); return t; };
  const swipeAway = Object.assign((el, opts) => { swipes.push({ el, opts }); return () => false; }, { timer });
  const later = [];
  const window = { addEventListener() {}, WizCore: { swipeAway, deeplink: { route: u => { routed.push(u); return true; } } } };
  const document = { readyState: 'complete', querySelector: () => null, createElement: mk, body: { appendChild() {} } };
  vm.runInNewContext(SRC, { window, document, addEventListener() {}, setTimeout: f => later.push(f), setInterval() {}, matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem() {} }, location: { pathname: '/', search: '' } });
  const F2 = window.WosFirstRun;
  // a sideways swipe: the shared gesture (no copy), never up or down (the dock and composer are below it)
  F2._noteDone('wizard_r1_x', 'Plan the trip');
  assert.equal(swipes.length, 1, 'the note is handed to WizCore.swipeAway');
  const [{ el, opts }] = swipes, t = timers[0];
  assert.equal(opts.x, true); assert.equal(opts.y, 'none');
  assert.equal(t.ms, 7000, 'the 7 s auto-hide runs on the shared pausable timer');
  opts.onHold(true); opts.onHold(false);
  assert.deepEqual(t.held, [true, false], 'a finger on it pauses the fade; the release resumes it');
  opts.onDismiss(); for (const f of later.splice(0)) f();
  assert.equal(el.removed, 1, 'the swipe removes the note'); assert.ok(t.cleared >= 1, 'and stops its fade');
  assert.deepEqual(routed, [], 'a swipe never opens the chat');
  // a tap on the note opens the chat; × only closes
  F2._noteDone('wizard_r2_y', 'Sort receipts');
  made[1].querySelector('.wfr-open').onclick();
  assert.equal(routed.length, 1); assert.match(routed[0], /session=wizard_r2_y/); assert.equal(made[1].removed, 1);
  F2._noteDone('wizard_r3_z', 'Inbox');
  made[2].querySelector('.wfr-x').onclick();
  assert.equal(routed.length, 1, '× never opens'); assert.equal(made[2].removed, 1); assert.ok(timers[2].cleared >= 1);
});
