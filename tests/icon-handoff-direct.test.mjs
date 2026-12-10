// An app icon's hand-off is a jump, not a navigation (wizard-ux issue 2791). The real core/deeplink.js runs in a vm:
// a link marked iw=1 (an app's icon, core/home-screen-policy.js / Android AppWindows.inWizardPath) hands the shell's
// app handler a jump(shown) that holds <html data-icon-jump> until the app is in front, then a moment longer; a cold boot
// at that link starts it as "cold" (the screen Wizard was last on stays hidden, core/base.css). A plain ?open= link and
// a link tapped inside Wizard never jump. The browser run (every frame of the hand-off, phone and desktop, Nebula and
// Grove) is tests/qa-icon-handoff-direct.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ORIGIN = 'https://wizard.example';

function fixture(qs = '') {
  const root = { dataset: {} }, frames = [], timers = [];
  let now = 0;
  const location = new URL(ORIGIN + '/wizard-os-home/index.html' + qs);
  const c = { URL, URLSearchParams, console, location,
    document: { documentElement: root },
    history: { state: null, replaceState() {} },
    performance: { now: () => now },
    requestAnimationFrame: fn => frames.push(fn),
    setTimeout: (fn, ms) => { timers.push({ fn, at: now + ms }); return timers.length; } };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(read('web/core/deeplink.js'), c);
  const calls = [];
  c.WizCore.deeplink.handle({ app: (...a) => calls.push(a) });
  // One painted frame: time moves 16 ms, queued frames run, due timers fire.
  const frame = () => {
    now += 16;
    for (const fn of frames.splice(0)) fn();
    for (const t of timers.filter(t => t.at <= now)) { timers.splice(timers.indexOf(t), 1); t.fn(); }
  };
  return { c, D: c.WizCore.deeplink, root, calls, frame, at: () => now };
}

test('a cold boot at an icon link hides the last screen until the app is in front, then lets go', () => {
  const f = fixture('?open=wizard-music&iw=1');
  assert.equal(f.root.dataset.iconJump, 'cold', 'set before the shell paints');
  f.D.consume();
  assert.equal(f.calls.length, 1);
  const [id, src, outside, jump] = f.calls[0];
  assert.equal(id, 'wizard-music'); assert.equal(src, null);
  assert.equal(outside, false, 'never the app\'s own window (iw=1)');
  assert.equal(typeof jump, 'function', 'the shell gets jump()');
  let front = false;
  jump(() => front);
  for (let i = 0; i < 10; i++) f.frame();
  assert.equal(f.root.dataset.iconJump, 'cold', 'held while the app is not in front yet');
  front = true;
  for (let i = 0; i < 20; i++) f.frame();
  assert.equal(f.root.dataset.iconJump, 'cold', 'still held for the settle time (entrance animations never restart)');
  for (let i = 0; i < 25; i++) f.frame();
  assert.equal(f.root.dataset.iconJump, undefined, 'gone after the settle time');
});

test('a warm hand-off (the Android app routes the icon link into the open page) jumps; plain links never do', () => {
  const f = fixture();
  assert.equal(f.root.dataset.iconJump, undefined, 'a plain boot never jumps');
  assert.equal(f.D.route(ORIGIN + '/wizard-os-home/?open=wizard-music'), true);
  assert.equal(f.calls[0][3], null, 'a plain ?open= link animates as before');
  assert.equal(f.D.route(ORIGIN + '/wizard-os-home/?open=wizard-music&iw=1'), true);
  const jump = f.calls[1][3];
  assert.equal(typeof jump, 'function');
  jump(() => true);
  assert.equal(f.root.dataset.iconJump, 'warm', 'set at once, no slide from the first frame');
  for (let i = 0; i < 40; i++) f.frame();
  assert.equal(f.root.dataset.iconJump, undefined);
});

test('an app that never shows lets go after 3 s; a shell that never takes the link lets a cold boot go', () => {
  const f = fixture();
  f.D.route(ORIGIN + '/wizard-os-home/?open=nope&iw=1');
  f.calls[0][3](() => false);
  for (let i = 0; i < 150; i++) f.frame();
  assert.equal(f.root.dataset.iconJump, 'warm', 'still waiting before 3 s');
  for (let i = 0; i < 80; i++) f.frame();
  assert.equal(f.root.dataset.iconJump, undefined, 'never stuck');
  const g = fixture('?open=wizard-music&iw=1');
  for (let i = 0; i < 800; i++) g.frame();
  assert.equal(g.root.dataset.iconJump, undefined, 'a cold boot no shell ever handled is shown anyway');
});
