// owner-correction: humanitylabs-org/wizard-ux#2293 · 2026-12-02 · "That app rail is on the left. That looks good, but it doesn't slide over when I hover over it. It makes me click this expand button."
// The Apps column on the left (wizard-ux issues 2237 and 2293, on for everyone): a fold saved earlier with the old fold
// toggle shows the same collapsed strip and hover slide-out as an unfolded column (data-aad-tabs "open", never the 52 px
// "rail"), and there is no fold / Expand button. The narrower window keeps its app bar. Runs the real
// layouts/ai-apps/desktop-tabs.js. Browser proof (1440x900, folded saved, hover, reload): tests/qa-app-rail.cjs case "folded".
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
function make({ folded, bar = false }) {
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', tweaks: '' } };
  const saved = [], aadVars = { vtDrawn: '' }, made = [];
  const el = (tag, cls) => { const n = node(); n.className = cls || ''; made.push(n); return n; };
  const api = { listen() {}, after: () => () => {}, storage: { get: () => folded, set: (k, v) => saved.push([k, v]) }, route: () => ({}) };
  const part = tabsPart({ aadVars, api, applySizes() {}, appName: () => '', appTile: () => node(), badgeText: () => '', behindThread: () => false, closeAll() {}, closeMenu() {}, desks: () => [], el, FEED: 'feed', flip: (n, fn) => fn(), focusLeave() {},
    goApp() {}, goHome() {}, host: {}, icon: () => node(), metaOf: () => ({}), one: () => bar, oneBar: () => bar, oneBack: node(), oneSplit: () => false, openAppMenu() {}, orbBox: node(), paneFrame: () => null, panelWindow: () => null, pTools: node(),
    retileSoon() {}, root, setPins() {}, shownDesks: () => [], top: node(), vChats: node(), vChatsN: node(), vOne: node(), vtAll: node(), vtList: node(), vtTabs: () => ({ pinned: [], others: [] }) });
  part.bindLate({ here: () => ({}), paintTop() {}, closeChat() {}, hidePanel() {}, markMedia() {}, setWide() {} });
  return { root, saved, aadVars, part, made };
}

test('column saved folded: the strip ("open"), no fold / Expand button, nothing saved', () => {
  const t = make({ folded: true });
  t.part.paintVt(true);
  assert.equal(t.root.dataset.aadTabs, 'open', 'the collapsed strip with its hover slide-out, never the 52 px folded rail');
  assert.equal(t.part.toggleTabs, undefined, 'no fold toggle');
  assert.ok(!t.made.some(n => /aad-vtog/.test(n.className)), 'no fold / Expand button');
  assert.deepEqual(t.saved, [], 'nothing saved');
});

test('column saved unfolded: the strip as before', () => {
  const t = make({ folded: false });
  t.part.paintVt(true);
  assert.equal(t.root.dataset.aadTabs, 'open');
});

test('the narrower window: the app bar, whatever was saved', () => {
  const t = make({ folded: true, bar: true });
  t.part.paintVt(true);
  assert.equal(t.root.dataset.aadTabs, 'bar');
});
