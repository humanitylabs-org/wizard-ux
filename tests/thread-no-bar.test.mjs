// Hide the bottom bar in an open chat (wizard-ux issue 2120, switch wizard/thread-no-bar). Runs the shell's real
// threadOpenSolo + syncImmersive (sliced from web/app.js) against fake desks: #device gets thread-nobar only while the
// visible desk shows one Chats window with a thread open, for the main agent and for routed agents of every kind
// (host-profile, container, restricted); the list, a split desk, full screen and a hosted thread keep the bar. The switch's
// CSS is the only rule that reads the class, scoped to the switch and the phone shell; the switch is in no bundle.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const from = app.indexOf('  function threadOpenSolo(d) {'), to = app.indexOf('  /* Full-screen Chats (James, 10 Oct)');
assert.ok(from > 0 && to > from, 'threadOpenSolo and syncImmersive are in app.js');
const code = app.slice(from, to);

function shell() {
  const cls = new Set(['device']);
  const device = { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: c => cls.has(c), add: c => cls.add(c), remove: c => cls.delete(c) }, get offsetWidth() { return 0; } };
  const ctx = { device, desks: [], idx: 0, W: {}, hosted: new Set(), immOn: false, immTipT: 0, V: { kind: '', state: 'idle' }, FIELDS: null,
    store: { get: () => 9, set() {} }, toast() {}, trackCornerLift() {}, shareCutout() {}, setTimeout: () => 0, clearTimeout() {}, window: {} };
  ctx.CHATS = { isHosted: id => ctx.hosted.has(id) };
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.sync = syncImmersive;', ctx);
  return { ctx, on: () => (ctx.sync(), cls.has('thread-nobar')), cls };
}

const KINDS = [['main', undefined], ['host-ops', 'host-profile'], ['box', 'container'], ['locked', 'restricted']];

test('an open chat on the visible desk hides the bar, for every agent kind', () => {
  for (const [agent, kind] of KINDS) {
    const s = shell();
    s.ctx.W.c = { id: 'c', app: 'chats', thread: 'sid-1', ...(kind ? { agent, agentKind: kind } : {}) };
    s.ctx.desks = [{ wins: ['c'] }];
    assert.equal(s.on(), true, `${agent}: thread open -> thread-nobar`);
    s.ctx.W.c.thread = null; // Back (chatsBack) clears the thread
    assert.equal(s.on(), false, `${agent}: back on the list -> the bar returns`);
  }
});

test('the bar stays everywhere else', () => {
  const s = shell();
  s.ctx.W.c = { id: 'c', app: 'chats', thread: 'sid-1' };
  s.ctx.W.n = { id: 'n', app: 'notes' };
  s.ctx.desks = [{ wins: ['c', 'n'] }]; assert.equal(s.on(), false, 'split desk keeps the bar');
  s.ctx.desks = [{ wins: ['n'] }]; assert.equal(s.on(), false, 'another app keeps the bar');
  s.ctx.desks = [{ wins: [] }]; assert.equal(s.on(), false, 'Home keeps the bar');
  s.ctx.desks = [{ wins: ['n'] }, { wins: ['c'] }]; s.ctx.idx = 0; assert.equal(s.on(), false, 'an open chat on another desk does not hide it');
  s.ctx.idx = 1; assert.equal(s.on(), true, 'swiping to that desk does');
  s.ctx.hosted.add('c'); assert.equal(s.on(), false, 'a thread hosted inside an app keeps the bar');
  s.ctx.hosted.clear();
  s.ctx.desks[1].full = true; s.ctx.desks[1].focus = 'c';
  assert.equal(s.on(), false, 'full screen has its own (immersive) layout');
  assert.ok(s.cls.has('immersive'));
});

// static-rule: the switch's CSS scope, the catalog entry and the bundle list (an inventory, not behaviour; tests/qa-thread-no-bar.cjs runs it)
test('only the switch reads the class: off changes nothing', () => {
  const css = fs.readFileSync(new URL('../web/tweaks/wizard/thread-no-bar/tweak.css', import.meta.url), 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(r => r.trim()).filter(Boolean);
  assert.ok(rules.length >= 2);
  for (const r of rules) assert.match(r, /^html\[data-tweaks~="wizard\/thread-no-bar"\]\[data-shell="phone"\] #device\.thread-nobar:not\(\.immersive\)/);
  // While a voice take records, is paused or a command is held the bar stays: its buttons landed on the message box (wizard-os issue 1114;
  // tests/qa-thread-record-composer.cjs measures it in a browser).
  // Since wizard-ux issue 2175 the chat keeps its full height while a take records and the bar rises above the message box
  // (.nobar-lift, set by web/app.js syncNobarLift), so the message box and its send arrow never jump under the thumb.
  for (const r of rules) assert.ok(r.includes(':not([data-voice="listen"], [data-voice="paused"], [data-voice="command"])') || r.includes('.nobar-lift'), 'the bar stays while recording: ' + r.split('{')[0]);
  assert.ok(rules.some(r => r.includes('.nobar-lift') && r.includes(':is(.dock, #voice)') && /translateY\(calc\(-1 \* var\(--wos-nobar-lift/.test(r)), 'while recording the bar and its voice buttons rise above the message box');
  for (const f of ['../web/styles.css', '../web/core/base.css']) assert.doesNotMatch(fs.readFileSync(new URL(f, import.meta.url), 'utf8'), /thread-nobar/, f);
  const cat = JSON.parse(fs.readFileSync(new URL('../web/tweaks/catalog.json', import.meta.url), 'utf8'));
  assert.ok(cat.tweaks.includes('wizard/thread-no-bar'));
  assert.ok(!cat.defaults.includes('wizard/thread-no-bar'), 'off by default');
  for (const [b, members] of Object.entries(cat.bundles || {})) assert.ok(b !== 'wizard/thread-no-bar' && !members.includes('wizard/thread-no-bar'), 'its own switch, in no bundle (#2117)');
  const m = JSON.parse(fs.readFileSync(new URL('../web/tweaks/wizard/thread-no-bar/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(m.issues, ['humanitylabs-org/wizard-ux#2120']);
});
