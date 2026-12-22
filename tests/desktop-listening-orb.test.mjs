// wizard-ux#3145 (Robert's approved mockup, on for everyone): desktop Chats has one record control, the message box's
// flat mic. Runs the real layouts/ai-apps/desktop-voice.js against a small fake page and checks the two marks its CSS
// reads: html[data-aad-orb-rest] (the corner orb steps away: the box in front at rest, or the box's own take running)
// and html[data-aad-orb-rec] (that take Listening: the orb above the box, its button out of the Tab order). Browser
// check of the drawing: tests/qa-desktop-listening-orb.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { voicePart } from '../web/layouts/ai-apps/desktop-voice.js';

function harness({ thread = 'qa-1' } = {}) {
  const listeners = [], on = {};
  let v = { state: 'idle' };
  const node = (extra = {}) => ({ dataset: {}, style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {} }, contains: () => false, setAttribute() {}, removeAttribute() {}, append() {}, hidden: false, isConnected: true, ...extra });
  const attrs = new Set();
  const root = { dataset: { aiFront: 'chat' }, hasAttribute: k => attrs.has(k), toggleAttribute: (k, on) => { if (on) attrs.add(k); else attrs.delete(k); } };
  const made = [];
  const doc = node({ createElement: tag => { const n = node({ tag, textContent: '' }); made.push(n); return n; } });
  const mic = { closest: s => s === '.ch-mic' ? mic : null };
  const row = { getClientRects: () => [1] };
  const win = { closest: s => s === '[data-chats]' ? { dataset: { chats: 'w1' } } : null };
  const composer = { contains: n => n === mic, closest: s => s === '.ch-thread' ? null : win.closest(s), querySelector: s => s === '.ch-row2' ? row : null, getBoundingClientRect: () => ({ left: 500, top: 820, width: 768 }) };
  const orbBtn = node({ tabIndex: 0 });
  const w = { id: 'w1', kind: 'chats', thread };
  const api = {
    listen: (target, type, fn, capture) => { listeners.push({ target, type, fn, capture }); return () => {}; },
    on: (k, fn) => { on[k] = fn; }, after: () => () => {}, frame: fn => fn(),
    orb: { ready: () => Promise.resolve(false), onLevel() {} },
    voice: { state: () => v, reply: () => {}, talk: () => {}, onTap() {} },
  };
  const part = voicePart({ aadVars: { glideUntil: 0 }, api, appName: () => '', chrome: { orbIn() {}, orbHome: () => null }, closeFly() {}, closeMenu() {}, closeWs() {}, cv: node(), desks: () => [], doc, fb: node(), homeComposer: () => composer, host: { windows: () => [w] }, lit: () => null, mainChatWindow: () => null, near: () => true, one: () => true, openWs() {}, orbAt: {}, orbBox: node(), orbBtn, paintFuel() {}, paintWs() {}, pinApps: () => [], placeHome() {}, placementOf: () => null, placements: () => [], plus() {}, rail: node(), refreshPins() {}, root, rWs: node(), scene: node(), wsBtn: node() });
  const voice = next => { v = next; on.voice(v); };
  const click = () => { for (const l of listeners) if (l.target === doc && l.type === 'click' && l.capture) l.fn({ target: mic, stopPropagation() {}, preventDefault() {} }); };
  const marks = () => ({ rest: attrs.has('data-aad-orb-rest'), rec: attrs.has('data-aad-orb-rec'), tab: orbBtn.tabIndex });
  return { part, voice, click, marks, root, attrs, w, made };
}

test('the message box in front at rest: no corner orb (its flat mic is the one record control)', () => {
  const h = harness(); h.part.placeOrb(true);
  assert.deepEqual(h.marks(), { rest: true, rec: false, tab: 0 });
});

test("a reply take from the box: the orb listens above it, out of the Tab order; paused or sending it is gone; idle, rest again", () => {
  const h = harness();
  h.click(); h.voice({ state: 'listen', mode: 'talk', reply: 'qa-1', elapsed: 7200 });
  assert.deepEqual(h.marks(), { rest: true, rec: true, tab: -1 });
  assert.ok(h.made.some(n => n.className === 'aad-reclab' && n.textContent === 'Listening · 0:07'), 'the label reads Listening · 0:07');
  assert.equal(h.made.filter(n => n.tag === 'i').length, 7, 'a seven-bar waveform');
  h.voice({ state: 'paused', mode: 'talk', reply: 'qa-1' });
  assert.deepEqual(h.marks(), { rest: true, rec: false, tab: 0 }, 'paused: no orb, no Listening, no corner orb');
  h.voice({ state: 'listen', mode: 'talk', reply: 'qa-1' });
  assert.equal(h.marks().rec, true, 'resumed: back above the box');
  h.voice({ state: 'think', mode: 'talk', reply: '' });   // (the shell clears its reply target once it sends)
  assert.deepEqual(h.marks(), { rest: true, rec: false, tab: 0 }, 'sending: still this box\'s take, no orb anywhere');
  h.voice({ state: 'idle' });
  assert.deepEqual(h.marks(), { rest: true, rec: false, tab: 0 });
});

test('the Home box (no thread): its own take listens above it too', () => {
  const h = harness({ thread: null });
  h.click(); h.voice({ state: 'listen', mode: 'talk', reply: '' });
  assert.equal(h.marks().rec, true);
});

test('another chat in front, a command take or dictation: never the listening orb there', () => {
  const h = harness();
  h.voice({ state: 'listen', mode: 'talk', reply: 'qa-other' });
  assert.deepEqual(h.marks(), { rest: false, rec: false, tab: 0 }, "a reply into another chat: the corner orb shows that take, as before");
  h.voice({ state: 'idle' });
  h.voice({ state: 'listen', mode: 'talk', command: true });
  assert.equal(h.marks().rec, false, 'a command take');
  h.voice({ state: 'idle' });
  // (the shell's command key starts a plain take and marks it a command a moment later: the corner orb shows it)
  h.click(); h.voice({ state: 'listen', mode: 'talk', reply: 'qa-1' }); h.voice({ state: 'listen', mode: 'talk', reply: 'qa-1', command: true });
  assert.deepEqual(h.marks(), { rest: false, rec: false, tab: 0 }, 'a command take turned so: the corner orb shows it');
  h.voice({ state: 'idle' });
  h.voice({ state: 'listen', mode: 'dictate' });
  assert.equal(h.marks().rec, false, 'dictation');
});

test('the reply stays with its chat: another thread in front hides the orb, its own thread brings it back', () => {
  const h = harness();
  h.click(); h.voice({ state: 'listen', mode: 'talk', reply: 'qa-1' });
  h.w.thread = 'qa-2'; h.part.placeOrb(true);
  assert.equal(h.marks().rec, false, 'not over another chat\'s box');
  h.w.thread = 'qa-1'; h.part.placeOrb(true);
  assert.equal(h.marks().rec, true);
});

test('the narrower window\'s bar (wizard-ux issue 3197): the orb stays in the bar\'s centre, never steps away or moves above the box', () => {
  const h = harness(); h.root.dataset.aadTabs = 'bar'; h.part.placeOrb(true);
  assert.deepEqual(h.marks(), { rest: false, rec: false, tab: 0 }, 'at rest: the orb in the bar');
  h.click(); h.voice({ state: 'listen', mode: 'talk', reply: 'qa-1' });
  assert.deepEqual(h.marks(), { rest: false, rec: false, tab: 0 }, 'the box\'s take: the orb listens where it is');
  h.voice({ state: 'idle' }); delete h.root.dataset.aadTabs; h.part.placeOrb(true);
  assert.deepEqual(h.marks(), { rest: true, rec: false, tab: 0 }, 'wide again: #3145 as before');
});

test('the layout taken down mid-take leaves no orb marks behind (desktop.js teardown)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../web/layouts/ai-apps/desktop.js', import.meta.url), 'utf8');
  const keys = /for \(const k of (\[[^\]]*'aiApps'[^\]]*\])\) delete root\.dataset\[k\]/.exec(src)?.[1] || '[]';
  const list = JSON.parse(keys.replace(/'/g, '"'));
  for (const k of ['aadOrbRest', 'aadOrbRec']) assert.ok(list.includes(k), k + ' is cleared on teardown');
});

test('an app in front: the corner orb stays (no rest mark); beside the chat (split) it stays at rest too', () => {
  const h = harness();
  h.root.dataset.aadOne = 'app'; h.part.placeOrb(true);
  assert.deepEqual(h.marks(), { rest: false, rec: false, tab: 0 });
  delete h.root.dataset.aadOne; h.attrs.add('data-aad-split'); h.part.placeOrb(true);
  assert.equal(h.marks().rest, false, 'split at rest: the app keeps its corner orb');
  h.click(); h.voice({ state: 'listen', mode: 'talk', reply: 'qa-1' });
  assert.deepEqual(h.marks(), { rest: true, rec: true, tab: -1 }, "split, the chat box's take: above that box, no corner orb");
});
