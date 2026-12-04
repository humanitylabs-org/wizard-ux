// Chats left, Apps right (wizard-os issue 1341, switch wizard/two-sidebars, off by default): on the wide AI apps desktop
// the chats sidebar sits on the left, the open chat and the app panel share the centre, and the Apps column sits on the
// right edge, collapsed to its icon strip (tweak.css slides it out on hover); its header's pin keeps it open, laid out,
// and a second tap collapses it. Below 1100 px (the narrow-desktop breakpoint) nothing changes. Runs the real AI apps
// desktop view (tests/fixtures/ai-apps-world.mjs). Browser proof: tests/qa-two-sidebars.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { El, FakePointerEvent, deskWorld, layout } from './fixtures/ai-apps-world.mjs';
import { appsStrip, twoSides } from '../web/layouts/ai-apps/desktop-panes.js';

const ID = 'wizard/two-sidebars';

// The real AI apps desktop view at `width` px; `tweaks` is the root's data-tweaks, `pinned` the pin kept on this device.
async function desk({ tweaks = '', width = 1440, pinned = false } = {}) {
  const had = globalThis.innerWidth; globalThis.innerWidth = width;
  const d = deskWorld(), { w } = d;
  if (pinned) d.store.appsPinned = true;
  const stage = new El('div'); stage.id = 'stage'; const chatDesk = new El('div'); chatDesk.className = 'wsp'; const dchats = new El('div'); dchats.className = 'dchats';
  chatDesk.append(dchats); stage.append(chatDesk); w.html.children[0].append(stage);
  w.html.setAttribute('data-shell', 'desktop'); w.html.setAttribute('data-layout', 'ai-apps');
  if (tweaks) w.html.setAttribute('data-tweaks', tweaks);
  const heard = {}, hadAdd = globalThis.addEventListener;
  globalThis.addEventListener = (t, fn) => { (heard[t] ||= []).push(fn); };
  try { (await layout()).default(w.api); } finally { if (hadAdd) globalThis.addEventListener = hadAdd; else delete globalThis.addEventListener; }
  const fire = t => { for (const fn of heard[t] || []) fn(new Event(t)); };
  const restore = () => { if (had === undefined) delete globalThis.innerWidth; else globalThis.innerWidth = had; };
  const pin = () => w.q('.aad-vt .aad-vth .aad-vtpin');
  const tap = n => n.dispatchEvent(new FakePointerEvent('click', { target: n }));
  return { w, d, fire, restore, pin, tap, ds: () => ({ one: w.html.dataset.aadOne, tabs: w.html.dataset.aadTabs, edge: w.html.dataset.aadDockEdge, side: w.html.dataset.aadPaneSide, pinned: w.html.dataset.aadAppsPinned !== undefined, strip: appsStrip(w.html), chatsRow: !!w.q('.aad-vone') && !w.q('.aad-vone').hidden }) };
}

test('switch off: today\'s wide layout (the Apps strip on the left, one app at a time), no pin', async () => {
  const d = await desk({ width: 1440 });
  try {
    assert.equal(twoSides(d.w.html), false);
    assert.deepEqual([d.ds().edge, d.ds().tabs, d.ds().strip, d.ds().pinned], ['start', 'open', true, false]);
    assert.equal(d.ds().chatsRow, true, 'AI chats is an item of the column (one app at a time)');
    assert.equal(d.pin(), null, 'no pin');
  } finally { d.restore(); }
});

test('switch on, wide: Chats left, the chat and the app in the centre, Apps a collapsed strip on the right edge', async () => {
  for (const width of [1100, 1440, 1920]) {
    const d = await desk({ tweaks: ID, width });
    try {
      assert.equal(d.ds().edge, 'end', width + ': Apps on the right edge');
      assert.equal(d.ds().side, 'start', width + ': Chats on the left');
      assert.equal(d.ds().one, undefined, width + ': not the one-app layout (two centre panels)');
      assert.equal(d.ds().tabs, 'open', width + ': the column, not the app bar');
      assert.equal(d.ds().strip, true, width + ': collapsed by default (the 56 px strip)');
      assert.equal(d.w.html.dataset.aadSide, 'open', width + ': Chats open by default');
      assert.equal(d.ds().chatsRow, false, width + ': no AI chats item in the column (Chats has its own sidebar)');
      assert.ok(d.pin(), width + ': the pin in the column\'s header');
      assert.equal(d.pin().getAttribute('aria-pressed'), 'false');
    } finally { d.restore(); }
  }
});

test('the pin keeps Apps open (laid out, kept on this device); a second tap collapses it', async () => {
  const d = await desk({ tweaks: ID, width: 1440 });
  try {
    d.tap(d.pin());
    assert.deepEqual([d.ds().pinned, d.ds().strip], [true, false], 'pinned: the open column takes its room');
    assert.equal(d.pin().getAttribute('aria-pressed'), 'true'); assert.equal(d.pin().getAttribute('aria-label'), 'Collapse Apps');
    assert.equal(d.d.store.appsPinned, true, 'kept on this device');
    d.tap(d.pin());
    assert.deepEqual([d.ds().pinned, d.ds().strip], [false, true], 'collapsed again');
    assert.ok(d.w.q('.aad-vt').classList.contains('aad-vt-rest'), 'collapsed at once, even under the pointer');
    d.w.q('.aad-vt').dispatchEvent(new FakePointerEvent('pointerleave'));
    assert.equal(d.w.q('.aad-vt').classList.contains('aad-vt-rest'), false, 'the pointer gone: hover slides it out again');
    assert.equal(d.d.store.appsPinned, false);
  } finally { d.restore(); }
  const r = await desk({ tweaks: ID, width: 1440, pinned: true });
  try { assert.deepEqual([r.ds().pinned, r.ds().strip], [true, false], 'a reload keeps it pinned'); } finally { r.restore(); }
});

test('below 1100 px and with the switch off the pin and its mark are gone, even when pinned before', async () => {
  const base = await desk({ width: 900 }), b = base.ds(); base.restore();
  const n = await desk({ tweaks: ID, width: 900, pinned: true });
  try {
    assert.deepEqual(n.ds(), b, 'the narrow window: the same as with the switch off');
    assert.equal(n.ds().tabs, 'bar'); assert.equal(n.pin(), null);
  } finally { n.restore(); }
  const o = await desk({ width: 1440, pinned: true });
  try { assert.equal(o.ds().pinned, false); assert.equal(o.ds().edge, 'start'); } finally { o.restore(); }
});

test('flipping the switch lays the window out again at once, both ways', async () => {
  const d = await desk({ width: 1440 });
  try {
    d.w.html.setAttribute('data-tweaks', ID); d.fire('wos:experience');
    assert.deepEqual([d.ds().edge, d.ds().one], ['end', undefined], 'on: Apps right, two centre panels'); assert.ok(d.pin());
    d.w.html.setAttribute('data-tweaks', ''); d.fire('wos:experience');
    assert.equal(d.ds().edge, 'start', 'off: the Apps strip on the left again'); assert.equal(d.ds().chatsRow, true); assert.equal(d.pin(), null);
  } finally { d.restore(); }
});
