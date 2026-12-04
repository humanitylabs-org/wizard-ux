import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Wizard-messenger issue 620: Forward to Wizard in Messenger on the phone restarted Wizard. The taps were made in
// Messenger's frame (the shell page never sees those), and the phone's "page ignored taps" check (TapWatch) took a tap
// for received only while its point was still on an app frame. Forward to Wizard opens the shell's Send to Wizard sheet
// over the whole screen, so the chat, the message and Forward to Wizard then pointed at the sheet's backdrop: three
// "ignored" taps, and the page was rebuilt. The same happened behind Wizard's photo viewer. This runs the app's own
// watcher script (the Java text block, as evaluateJavascript runs it) in a small page: an app frame under a 44 px bar,
// with a MutationObserver the test drives, so a layer can come up after the taps like the sheet does.
const java = readFileSync(new URL('../android/app/src/main/java/ai/wizards/os/TapWatch.java', import.meta.url), 'utf8');
const SCRIPT = java.split('static final String SCRIPT = """')[1].split('""";')[0].replace(/\\\\/g, '\\');
const RESET = java.match(/static final String RESET = "(.*)";/)[1].replace(/\\"/g, '"');
const policy = readFileSync(new URL('../android/app/src/main/java/ai/wizards/os/ReachPolicy.java', import.meta.url), 'utf8');
const num = name => Number(policy.match(new RegExp(name + ' = ([\\d_]+)L?;'))[1].replace(/_/g, ''));
const deafPage = (missed, span, streak) => (missed >= num('DEAF_TAPS') && span >= num('DEAF_SPAN_MS')) || streak >= num('DEAD_TAPS');

function phone() {
  let clock = 100_000, observer = null;
  const el = (tagName, className = '', parent = null) => ({ nodeType: 1, tagName, id: '', className, parentElement: parent, closest: () => null,
    getBoundingClientRect: () => ({ width: 10, height: 10 }), getAttribute: () => null });
  const html = el('HTML'), body = el('BODY', '', html), bar = el('DIV', 'bar', body), frame = el('IFRAME', 'appframe', body);
  let cover = null; // what lies over the app frame now: [layer, its part at the point]
  const win = {
    innerWidth: 412, innerHeight: 915, devicePixelRatio: 2.625, location: { href: 'https://wizard/' },
    performance: { now: () => clock }, addEventListener() {}, setTimeout() {}, JSON, WeakMap,
    getComputedStyle: () => ({ visibility: 'visible', display: 'block', opacity: '1' }),
    MutationObserver: class { constructor(cb) { observer = cb; } observe() {} },
  };
  const stack = (x, y) => (x < 0 || y < 0 || x >= win.innerWidth || y >= win.innerHeight) ? [] : y < 44 ? [bar, body, html] : [...(cover ? [cover[1], cover[0]] : []), frame, body, html];
  win.document = { body, documentElement: html, activeElement: body, hasFocus: () => true,
    elementFromPoint: (x, y) => stack(x, y)[0] || null, elementsFromPoint: stack };
  win.window = win;
  vm.createContext(win);
  assert.equal(vm.runInContext(SCRIPT, win), 1);
  return {
    win, body, frame,
    later: ms => { clock += ms; },
    mutate: records => observer(records),
    // A layer appended to the page (Send to Wizard's sheet, the photo viewer), or one that was there all along.
    layer(name, { fresh = true, under = true } = {}) {
      const layer = el('DIV', name, body), part = el('DIV', name + '-scrim', layer);
      cover = [layer, part];
      if (!under) win.document.elementsFromPoint = (x, y) => stack(x, y).filter(n => n !== frame);
      if (fresh) observer([{ type: 'childList', target: body, addedNodes: [layer], removedNodes: [] }]);
      return layer;
    },
    ask: taps => JSON.parse(win.__wosTapWatch.state(taps.map(([x, y, age]) => [x * win.devicePixelRatio, y * win.devicePixelRatio, age]))),
  };
}

// In Messenger (page px, age at the check): open the chat, the message, Forward to Wizard in its menu.
const FORWARD_TAPS = [[200, 300, 3300], [80, 610, 2100], [206, 520, 1000]];

test('taps made in an app before a sheet covered it are not taken for ignored taps', () => {
  const p = phone();
  assert.equal(p.ask(FORWARD_TAPS).frames, 3, 'before the sheet every tap was on the app frame');
  p.later(200);
  p.layer('wz-share'); // Forward to Wizard: the shell's sheet comes up over the whole screen
  p.later(800);
  const a = p.ask(FORWARD_TAPS.map(([x, y, age]) => [x, y, age + 1000]));
  assert.equal(a.missed, 0, JSON.stringify(a));
  assert.equal(a.covered, 3, 'all three lie on the app frame under the sheet that came after them');
  assert.equal(deafPage(a.missed, a.span, a.streak), false, 'so the app never reports, let alone rebuilds, the page');
});

test('a layer that changes after the taps (the photo viewer opening) counts the same', () => {
  const p = phone();
  const viewer = p.layer('mviewer', { fresh: false }); // the viewer is always in the page; here it covers the frame
  p.later(500);
  assert.equal(p.ask(FORWARD_TAPS).missed, 3, 'a cover that was there before the taps and did not change: ignored taps');
  p.later(300);
  p.mutate([{ type: 'attributes', target: viewer, attributeName: 'class', oldValue: 'mviewer' }]); // it opens after the taps
  p.later(700);
  const a = p.ask(FORWARD_TAPS.map(([x, y, age]) => [x, y, age + 1000]));
  assert.equal(a.missed, 0, JSON.stringify(a)); assert.equal(a.covered, 3);
});

test('a cover that was over the app frame before the taps, and the page never saw them, is still found out', () => {
  const p = phone();
  p.layer('cover', { fresh: false });
  p.later(1000);
  const a = p.ask([[200, 300, 4000], [200, 400, 2500], [200, 500, 1000]]);
  assert.equal(a.missed, 3); assert.equal(a.covered, 0);
  assert.equal(deafPage(a.missed, a.span, a.streak), true);
});

test('a fresh layer with no app frame under it does not excuse taps', () => {
  const p = phone();
  p.later(100);
  p.layer('cover', { under: false });
  p.later(1000);
  const a = p.ask([[200, 300, 4000], [200, 400, 2500], [200, 500, 1500]]);
  assert.equal(a.missed, 3, JSON.stringify(a));
});

test('after a report the page counts afresh (RESET), so the same taps are not reported with every tap', () => {
  const p = phone();
  const W = p.win.__wosTapWatch;
  W.streak = num('DEAD_TAPS'); W.dead = ['x'];
  assert.equal(vm.runInContext(RESET, p.win), 1);
  assert.equal(W.streak, 0); assert.deepEqual([...W.dead], []);
});

test('the app reports a deaf page and never rebuilds it; a page that runs no script is still rebuilt', () => {
  const main = readFileSync(new URL('../android/app/src/main/java/ai/wizards/os/MainActivity.java', import.meta.url), 'utf8');
  const deaf = main.split('private void deafCheck(')[1].split('\n    }\n')[0];
  assert.match(deaf, /HangWatch\.deafPage\(/, 'it is reported to the box');
  assert.doesNotMatch(deaf, /rebuild/i, 'it is never rebuilt: ' + deaf);
  assert.match(deaf, /TapWatch\.RESET/);
  assert.match(main, /HangWatch\.pageRebuilt\(MainActivity\.this, "silent"/, 'the no-script rebuild stays');
});
