// owner-correction: humanitylabs-org/wizard-ux#2366 · 2026-12-03 · "Why is ChatGPT pinned to the third tab instead of Messenger? We decided Messenger would be pinned there."
// The phone bar's Messenger slot (core/phone-bar.js defaultSlot, issue 1929's rule) never takes an AI connection app
// (ChatGPT, Claude, Tinfoil: type external, provides ai-connection) or Chats. With no Messenger and no messaging app the
// slot is empty (the tile reads Messenger) and its menu offers to get Messenger (web/app-appspanel.js apSlotOffer). The
// desktop's Chats + Messenger panel (desktop/desktop-twin.js twinSlot) uses the same rule. In a real browser on a
// synthetic stock box: tests/qa-phone-bar-messenger-slot.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { harness } from './fixtures/apps-panel.mjs';

const barSrc = readFileSync(new URL('../web/core/phone-bar.js', import.meta.url), 'utf8');
function bar(pin = '') {
  const ctx = { window: { WizCore: {} }, document: { documentElement: { dataset: {} } }, localStorage: { getItem: () => pin }, JSON, Object, String, Math, Array };
  ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(barSrc, ctx);
  return ctx.window.WizCore.phoneBar;
}
const app = (id, name, more = {}) => ({ id, name, kind: 'wizard', url: `/${id}/`, ...more });
const ai = (id, name) => app(id, name, { type: 'external', category: 'system', provides: ['ai-connection'] });
const list = apps => { const APP = {}; for (const a of apps) APP[a.id] = a; return { APP, APPS: apps }; };
const CHATS = { id: 'wizard', kind: 'chats', name: 'Chats' };
const slotLabel = (P, apps) => { const { APP, APPS } = list(apps), id = P.slotId(APP, APPS, 'wizard'); return P.tiles({ CHATS_APP: CHATS, slotApp: id ? APP[id] : null }).slot.label; };

test('a stock box without Messenger: ChatGPT, Claude and Tinfoil never fill the slot; it reads Messages', () => {
  const P = bar();
  const apps = [CHATS, ai('wizard-chatgpt', 'ChatGPT'), ai('wizard-claude', 'Claude'), ai('wizard-tinfoil', 'Tinfoil'), app('notes', 'Notes')];
  const { APP, APPS } = list(apps);
  assert.equal(P.defaultSlot(APP, APPS, 'wizard'), '');
  assert.equal(slotLabel(P, apps), 'Messages');
});

test('an old cached list (no provides, no type) still keeps the AI connections out by name', () => {
  const P = bar();
  const apps = [CHATS, app('wizard-chatgpt', 'ChatGPT'), app('chatgpt-connection', 'ChatGPT connection'), app('claude-chat', 'Claude chat')];
  const { APP, APPS } = list(apps);
  assert.equal(P.defaultSlot(APP, APPS, 'wizard'), '');
});

test('Messenger, when installed, is the slot; else a messaging app (provides messaging first, then a chat-named one)', () => {
  const P = bar();
  let { APP, APPS } = list([CHATS, ai('wizard-chatgpt', 'ChatGPT'), app('messenger', 'Messenger')]);
  assert.equal(P.defaultSlot(APP, APPS, 'wizard'), 'messenger');
  ({ APP, APPS } = list([CHATS, ai('wizard-chatgpt', 'ChatGPT'), app('telegram', 'Telegram'), app('relay', 'Relay', { provides: ['messaging'] })]));
  assert.equal(P.defaultSlot(APP, APPS, 'wizard'), 'relay');
  ({ APP, APPS } = list([CHATS, ai('wizard-chatgpt', 'ChatGPT'), app('telegram', 'Telegram')]));
  assert.equal(P.defaultSlot(APP, APPS, 'wizard'), 'telegram');
});

test('Chats and an agent\'s chats never fill the slot', () => {
  const P = bar();
  const { APP, APPS } = list([{ ...app('wizard', 'Chats'), kind: 'chats' }, { ...app('agent:x', 'Chat buddy'), kind: 'chats', agent: 'x' }, app('agent-chat', 'Agent chat', { agent: 'y' })]);
  assert.equal(P.defaultSlot(APP, APPS, 'wizard'), '');
});

test('an app the owner put in the slot stays there, an AI connection too (their pick)', () => {
  const P = bar('wizard-chatgpt');
  const { APP, APPS } = list([CHATS, ai('wizard-chatgpt', 'ChatGPT')]);
  assert.equal(P.slotId(APP, APPS, 'wizard'), 'wizard-chatgpt');
});

// The desktop's Chats + Messenger panel (desktop/desktop-twin.js twinSlot), run with core/phone-bar.js loaded first as
// desktop.html does.
const twinSrc = readFileSync(new URL('../web/desktop/desktop-twin.js', import.meta.url), 'utf8');
function twinSlot(apps, pin = '') {
  const html = { dataset: { tweaks: '' }, toggleAttribute() {} };
  const document = { documentElement: html, activeElement: null, getElementById: () => null, createElement: () => ({}), querySelector: () => null };
  const ctx = { window: { WizCore: {} }, document, MutationObserver: class { observe() {} }, localStorage: { getItem: k => k === 'wos.phone.slot.v1' ? pin : null }, setTimeout: () => 0, queueMicrotask: () => {}, JSON, Object, String, Math, Array };
  vm.createContext(ctx); vm.runInContext(barSrc, ctx); vm.runInContext(twinSrc, ctx);
  const { APP, APPS } = list(apps);
  const part = ctx.window.WizCore.desktopParts.twin({ $$: () => [], APP, APPS, appOf: () => null, CHATS: {}, desktopVars: { W: {} }, esc: String, ico: () => '', mountWin: () => ({}), render() {}, save() {},
    stage: { style: { setProperty() {}, removeProperty() {} }, querySelector: () => null, appendChild: n => n, addEventListener() {} }, toast() {}, twin: { left: null, right: null, open: { left: false, right: false }, full: '' }, twinOn: () => true, uid: () => 'w1', winTitle: () => '' });
  return part.twinSlot()?.id || null;
}
test('the desktop\'s Chats + Messenger panel takes the phone bar\'s rule: never ChatGPT', () => {
  assert.equal(twinSlot([CHATS, ai('wizard-chatgpt', 'ChatGPT'), ai('wizard-claude', 'Claude'), app('notes', 'Notes')]), null);
  assert.equal(twinSlot([CHATS, ai('wizard-chatgpt', 'ChatGPT'), app('wizard-signal', 'Signal')]), 'wizard-signal');
  assert.equal(twinSlot([CHATS, ai('wizard-chatgpt', 'ChatGPT'), app('messenger', 'Messenger')]), 'messenger');
  assert.equal(twinSlot([CHATS, app('notes', 'Notes')], 'notes'), 'notes', 'the owner\'s pin');
});

// The empty slot's menu (web/app-appspanel.js in node:vm, tests/fixtures/apps-panel.mjs): Messenger is offered first.
const nap = () => new Promise(r => setTimeout(r, 0));
const listing = [['messenger', 'Messenger', 'humanitylabs-org/wizard-messenger'], ['photos', 'Photos', 'humanitylabs-org/wizard-photos']]
  .map(([id, name, repo]) => ({ id, name, type: 'service', has_view: true, repo, commit: 'a'.repeat(40), source: 'index', category: 'app' }));
async function slotMenu({ installed, slot }) {
  const h = harness({ fetch: async () => ({ ok: true, json: async () => ({ apps: listing, next_offset: null }) }), without: installed ? [] : ['messenger'] });
  h.ctx.window.WizCore.phoneBar = { defaultSlot: () => slot, point() {} };
  h.ctx.window.WizCore.phoneSections.slotId = () => slot;
  h.ctx.window.WizCore.installs = { start() {}, list: () => [] };
  h.A.openFor('slot', 'tap'); await nap(); await nap(); await nap();
  return h;
}
test('the empty slot\'s menu starts with Get Messenger; with Messenger in the slot it does not', async () => {
  const h = await slotMenu({ installed: false, slot: '' });
  const rows = h.rows();
  assert.deepEqual(rows.slice(0, 3), ['h:Get Messenger', 'messenger', 'h:Pinned'], JSON.stringify(rows));
  assert.match(h.panel.querySelector('[data-apbody]').innerHTML, /data-apget-app="messenger" data-state="get"[^>]*>Get</);
  assert.ok(!rows.includes('photos'), 'only Messenger is offered here');
  const k = await slotMenu({ installed: true, slot: 'messenger' });
  assert.ok(!k.rows().includes('h:Get Messenger'), JSON.stringify(k.rows()));
  // The Apps slot's menu never offers it.
  const a = await slotMenu({ installed: false, slot: '' });
  a.A.close?.(); a.A.openFor('apps', 'tap'); await nap();
  assert.ok(!a.rows().includes('h:Get Messenger'), JSON.stringify(a.rows()));
});

// wizard-ux issue 2631 took the general All apps Available list away (apGetApp/apGetBtn now have only this one
// caller): Get Messenger here still follows the shell's install tracker like a Get in the App Store, so a reload
// keeps the ring, and a failed install says why and offers Get again.
test('Get Messenger follows the shell\'s install tracker; a reload keeps the ring; a failed install offers Get again', async () => {
  const h = await slotMenu({ installed: false, slot: '' });
  const starts = []; h.ctx.window.WizCore.installs = { start: d => starts.push(d), list: () => [] };
  h.click({ apgetApp: 'messenger' });
  assert.match(h.panel.querySelector('[data-apbody]').innerHTML, /data-apget-app="messenger" data-state="busy"/);
  assert.deepEqual(JSON.parse(JSON.stringify(starts)), [{ id: 'messenger', job: 'messenger', name: 'Messenger', view: true }], 'the tracker follows the Get');
  for (let i = 0; i < 5; i++) await nap();
  assert.match(h.panel.querySelector('[data-apbody]').innerHTML, /data-apget-app="messenger" data-state="get"/, 'the install module cannot load here, so it offers Get again');
  assert.equal(h.toasts.length, 1, 'a failed Get says so');
});
