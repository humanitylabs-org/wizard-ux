import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Wizard-messenger issue 603: Reply in an app on the phone restarted Wizard. Reply puts the cursor in the reply box, the
// keyboard comes up and the app's adjustResize page loses its lower part at once; the taps just made there (scrolling
// with the thumb, the message, Reply) then pointed below the page, and the phone's "page ignored taps" check (TapWatch)
// counted them as never received: three of them rebuild the page. This runs the app's own watcher script (the Java text
// block, as evaluateJavascript runs it) in a small page: an app frame filling the screen below a 44 px bar.
const java = readFileSync(new URL('../android/app/src/main/java/ai/wizards/os/TapWatch.java', import.meta.url), 'utf8');
const SCRIPT = java.split('static final String SCRIPT = """')[1].split('""";')[0].replace(/\\\\/g, '\\');
const policy = readFileSync(new URL('../android/app/src/main/java/ai/wizards/os/ReachPolicy.java', import.meta.url), 'utf8');
const num = name => Number(policy.match(new RegExp(name + ' = ([\\d_]+)L?;'))[1].replace(/_/g, ''));
const deafPage = (missed, span, streak) => (missed >= num('DEAF_TAPS') && span >= num('DEAF_SPAN_MS')) || streak >= num('DEAD_TAPS');

function phone({ frame = true } = {}) {
  const el = (tagName, className = '') => ({ nodeType: 1, tagName, id: '', className, parentElement: null, closest: () => null,
    getBoundingClientRect: () => ({ width: 10, height: 10 }) });
  const bar = el('DIV', 'bar'), app = frame ? el('IFRAME', 'appframe') : el('DIV', 'cover'), body = el('BODY');
  const win = {
    innerWidth: 412, innerHeight: 915, devicePixelRatio: 2.625, location: { href: 'https://wizard/' },
    performance: { now: () => 100_000 }, addEventListener() {}, setTimeout() {}, JSON,
    getComputedStyle: () => ({ visibility: 'visible', display: 'block', opacity: '1' }),
    MutationObserver: class { observe() {} },
  };
  win.document = {
    body, documentElement: el('HTML'), activeElement: body, hasFocus: () => true,
    // A real page: no element outside the viewport; the bar on top, the app's frame below it.
    elementFromPoint: (x, y) => (x < 0 || y < 0 || x >= win.innerWidth || y >= win.innerHeight) ? null : y < 44 ? bar : app,
    elementsFromPoint: (x, y) => [win.document.elementFromPoint(x, y)].filter(Boolean),
  };
  win.window = win;
  vm.createContext(win);
  assert.equal(vm.runInContext(SCRIPT, win), 1);
  return { win, ask: taps => JSON.parse(win.__wosTapWatch.state(taps.map(([x, y, age]) => [x * win.devicePixelRatio, y * win.devicePixelRatio, age]))) };
}

// The taps before Reply, in page px with their age at the check: two thumb scrolls, the message, Reply in its menu.
const REPLY_TAPS = [[200, 760, 4900], [200, 600, 3600], [60, 700, 2300], [206, 640, 1000]];

test('taps the keyboard covered are not taken for taps the page never got', () => {
  const p = phone();
  const before = p.ask(REPLY_TAPS);
  assert.equal(before.frames, 4, 'before the keyboard every tap was on the app frame');
  assert.equal(before.missed, 0);
  p.win.innerHeight = 915 - 340; // the keyboard comes up: the page gets shorter
  const after = p.ask(REPLY_TAPS);
  assert.equal(after.missed, 0, JSON.stringify(after));
  assert.equal(after.off, 4, 'they are only no longer on the page');
  assert.equal(deafPage(after.missed, after.span, after.streak), false, 'so the app does not rebuild the page');
  // The tap in the reply box, above the keyboard, is on the app frame as usual.
  const typing = p.ask([...REPLY_TAPS, [120, 520, 400]]);
  assert.equal(typing.frames, 1); assert.equal(typing.missed, 0);
});

test('a page that really ignores taps on screen is still found out', () => {
  const p = phone({ frame: false }); // a cover over the page took the taps, and the page never saw them
  const a = p.ask([[200, 300, 4000], [200, 400, 2500], [200, 500, 1000]]);
  assert.equal(a.missed, 3); assert.equal(a.off, 0);
  assert.equal(deafPage(a.missed, a.span, a.streak), true);
  // With the keyboard up, the taps still on the page still count.
  p.win.innerHeight = 575;
  const b = p.ask([[200, 300, 4000], [200, 400, 2500], [200, 500, 1000], [200, 800, 600]]);
  assert.equal(b.missed, 3); assert.equal(b.off, 1);
  assert.equal(deafPage(b.missed, b.span, b.streak), true);
});
