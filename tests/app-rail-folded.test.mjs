// owner-correction: humanitylabs-org/wizard-ux#2293 · 2026-12-02 · "That app rail is on the left. That looks good, but it doesn't slide over when I hover over it. It makes me click this expand button."
// The Apps column on the left (switch wizard/app-rail): a fold saved earlier with the old fold toggle shows, with the
// switch on, the same collapsed strip and hover slide-out as an unfolded column (data-aad-tabs "open", never the 52 px
// "rail"), the fold / Expand button is gone and the fold toggle (and its ⌥ key) does nothing; the saved fold is kept, so
// with the switch off the folded rail and its button work as before. Runs the real layouts/ai-apps/desktop-tabs.js.
// Browser proof (1440x900, folded saved, hover, reload, ⌥R, switch off again): tests/qa-app-rail.cjs case "folded".
// Run: node --test tests/app-rail-folded.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { tabsPart } from '../web/layouts/ai-apps/desktop-tabs.js';

function node() {
  const attrs = {};
  return { hidden: false, title: '', dataset: {}, style: {}, childElementCount: 0, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: k => attrs[k] ?? null, removeAttribute: k => { delete attrs[k]; },
    append() {}, replaceChildren() {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, attrs };
}
function make({ on, folded }) {
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', tweaks: on ? 'wizard/app-rail' : '', ...(on ? { appRail: '' } : {}) } };
  const saved = [], vtTog = node(), aadVars = { vtFolded: folded, vtDrawn: '' };
  const api = { listen() {}, after: () => () => {}, storage: { get: () => folded, set: (k, v) => saved.push([k, v]) }, route: () => ({}) };
  const part = tabsPart({ aadVars, api, applySizes() {}, appName: () => '', appTile: () => node(), badgeText: () => '', behindThread: () => false, closeAll() {}, closeMenu() {}, desks: () => [], el: () => node(), FEED: 'feed', flip: (n, fn) => fn(), focusLeave() {},
    goApp() {}, goHome() {}, host: {}, icon: () => node(), metaOf: () => ({}), one: () => false, oneBack: node(), oneSplit: () => false, openAppMenu() {}, orbBox: node(), paneFrame: () => null, panelWindow: () => null, pTools: node(),
    retileSoon() {}, root, setPins() {}, shownDesks: () => [], top: node(), vChats: node(), vChatsN: node(), vOne: node(), vtList: node(), vtTabs: () => ({ pinned: [], others: [] }), vtTog });
  part.bindLate({ here: () => ({}), paintTop() {}, closeChat() {}, hidePanel() {}, markMedia() {}, setWide() {} });
  return { root, saved, vtTog, aadVars, part };
}

test('switch on, column saved folded: the strip ("open"), no fold / Expand button, the toggle does nothing and the fold is kept', () => {
  const t = make({ on: true, folded: true });
  t.part.paintVt(true);
  assert.equal(t.root.dataset.aadTabs, 'open', 'the collapsed strip with its hover slide-out, never the 52 px folded rail');
  assert.equal(t.vtTog.hidden, true, 'no fold / Expand button');
  t.part.toggleTabs(); t.part.paintVt(true);
  assert.equal(t.aadVars.vtFolded, true, 'the saved fold is left as it is');
  assert.deepEqual(t.saved, [], 'nothing saved');
  assert.equal(t.root.dataset.aadTabs, 'open');
});

test('switch on, column saved unfolded: the strip as before, no fold button', () => {
  const t = make({ on: true, folded: false });
  t.part.paintVt(true);
  assert.equal(t.root.dataset.aadTabs, 'open'); assert.equal(t.vtTog.hidden, true);
});

test('switch off: the saved fold and the fold toggle work as before; the switch coming or going is noticed', () => {
  const t = make({ on: false, folded: true });
  t.part.paintVt(true);
  assert.equal(t.root.dataset.aadTabs, 'rail'); assert.equal(t.vtTog.hidden, false);
  assert.match(t.vtTog.title, /^Expand/);
  assert.equal(t.part.railChanged(), false);
  t.root.dataset.tweaks = 'wizard/app-rail'; t.root.dataset.appRail = '';
  assert.equal(t.part.railChanged(), true, 'the switch came on since the last paint');
  t.part.paintVt(true);
  assert.equal(t.root.dataset.aadTabs, 'open'); assert.equal(t.part.railChanged(), false);
  t.root.dataset.tweaks = ''; delete t.root.dataset.appRail;
  t.part.paintVt(true);
  assert.equal(t.root.dataset.aadTabs, 'rail', 'switch off again: the saved fold is back');
  t.part.toggleTabs();
  assert.equal(t.aadVars.vtFolded, false, 'switch off: the toggle unfolds as before');
  assert.deepEqual(t.saved, [['tabsFolded', false]]);
});
