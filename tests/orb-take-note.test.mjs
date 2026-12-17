// wizard-ux#3073: what a voice take says about itself ("Didn't catch that", the mic didn't start, kept, sent) is shown
// beside the orb that took it (#toast.at-orb), only on the phone shell while that orb is on screen; an ordinary toast and
// the desktop shell keep the top toast. A new take clears the take's note and leaves other toasts alone. The browser
// check of where it sits (360/412 px, dark and light, new chat, thread, corner orb) is tests/qa-orb-take-feedback.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(new URL('../web/' + f, import.meta.url), 'utf8');
const deskbar = read('app-deskbar.js');
const start = deskbar.indexOf('  const orbShown = () =>'), end = deskbar.indexOf("  { const t = $('#toast'); if (t) SWIPE?.(t,", start);
const body = deskbar.slice(start, end);

function shell({ shellKind = 'phone', cls = [] } = {}) {
  const classes = el => { const s = new Set(); return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c), toggle: (c, on) => (on ? s.add(c) : s.delete(c), on), get list() { return [...s]; } }; };
  const toastEl = { dataset: {}, classList: classes(), innerHTML: '', title: '', get textContent() { return this.innerHTML.split('<').map((part, i) => (i ? part.slice(part.indexOf('>') + 1) : part)).join(''); } };
  const device = { classList: classes() }; cls.forEach(c => device.classList.add(c));
  const timer = { fn: null, ms: 0, cleared: 0 };
  const ctx = {
    $: s => (s === '#toast' ? toastEl : null), device, document: { documentElement: { dataset: { shell: shellKind } } },
    window: { WizBrand: { icon: i => i } }, toastT: { set: (f, ms) => { timer.fn = f; timer.ms = ms; }, clear: () => { timer.cleared++; timer.fn = null; } },
  };
  vm.createContext(ctx);
  vm.runInContext(body + '\nthis.toast = toast; this.clearOrbToast = clearOrbToast;', ctx);
  return { ctx, toastEl, timer, device };
}

test('a take note sits beside the orb on the phone shell; an ordinary toast stays at the top', () => {
  const s = shell();
  s.ctx.toast('◌', 'Didn’t catch that', 2200, { orb: true });
  assert.ok(s.toastEl.classList.contains('at-orb') && s.toastEl.classList.contains('show'));
  assert.equal(s.toastEl.title, '◌Didn’t catch that', 'the whole note stays readable when the pill cuts it');
  assert.equal(s.timer.ms, 2200, 'it still expires on its own timer');
  s.ctx.toast('✓', 'Saved');
  assert.ok(!s.toastEl.classList.contains('at-orb') && s.toastEl.classList.contains('show'), 'an ordinary toast is the top toast again');
  assert.equal(s.toastEl.title, '');
});

test('no orb on screen, or the desktop shell: the take note is an ordinary toast', () => {
  for (const [shellKind, cls] of [['desktop', []], ['phone', ['immersive']], ['phone', ['capturing-screen']]]) {
    const s = shell({ shellKind, cls });
    s.ctx.toast('◌', 'Didn’t catch that', 2200, { orb: true });
    assert.ok(!s.toastEl.classList.contains('at-orb') && s.toastEl.classList.contains('show'), `${shellKind} ${cls.join(' ')}`);
  }
  const corner = shell({ cls: ['immersive', 'orb-corner'] });
  corner.ctx.toast('◌', 'Didn’t catch that', 2200, { orb: true });
  assert.ok(corner.toastEl.classList.contains('at-orb'), 'full screen with the corner orb: beside the corner orb');
});

test('a new take clears the last take note, never an ordinary toast', () => {
  const s = shell();
  s.ctx.toast('◌', 'Didn’t catch that', 2200, { orb: true });
  s.ctx.clearOrbToast();
  assert.ok(!s.toastEl.classList.contains('show') && s.timer.cleared === 1);
  s.ctx.toast('✓', 'Saved');
  s.ctx.clearOrbToast();
  assert.ok(s.toastEl.classList.contains('show') && s.timer.cleared === 1, 'an ordinary toast is left alone');
});

// static-rule: every message onRecStop shows about the take passes { orb: true }, and startVoice clears the last one.
test('every toast a finished take shows is a take note; a new take clears it', () => {
  const app = read('app.js');
  const rec = app.slice(app.indexOf('  async function onRecStop('), app.indexOf('\n  }\n', app.indexOf('  async function onRecStop(')));
  const calls = rec.match(/toast\([^;]*?\)(?=;|\s*\}|\s*$)/gm) || [];
  assert.ok(calls.length >= 6, JSON.stringify(calls));
  for (const c of calls) assert.match(c, /\{ orb: true \}\)$/, c);
  const start = app.slice(app.indexOf('  async function startVoice('), app.indexOf('Object.assign(V, { kind, custodyCapture'));
  assert.match(start, /clearOrbToast\(\);/);
});
