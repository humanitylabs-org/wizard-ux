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

test('a stock box without Messenger: ChatGPT, Claude and Tinfoil never fill the slot; it reads Messenger', () => {
  const P = bar();
  const apps = [CHATS, ai('wizard-chatgpt', 'ChatGPT'), ai('wizard-claude', 'Claude'), ai('wizard-tinfoil', 'Tinfoil'), app('notes', 'Notes')];
  const { APP, APPS } = list(apps);
  assert.equal(P.defaultSlot(APP, APPS, 'wizard'), '');
  assert.equal(slotLabel(P, apps), 'Messenger');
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

test('the desktop\'s Chats + Messenger panel takes the phone bar\'s rule', () => {
  const src = readFileSync(new URL('../web/desktop/desktop-twin.js', import.meta.url), 'utf8');
  const twin = src.slice(src.indexOf('function twinSlot()'), src.indexOf('const twinEl'));
  assert.match(twin, /phoneBar[\s\S]*defaultSlot\(APP, APPS/, 'twinSlot asks core/phone-bar.js defaultSlot');
});

test('the empty slot\'s menu offers Messenger first (Get, the App Store\'s own install)', () => {
  const src = readFileSync(new URL('../web/app-appspanel.js', import.meta.url), 'utf8');
  const offer = src.slice(src.indexOf('function apSlotOffer()'), src.indexOf('function apHtml()'));
  assert.match(offer, /apState\.target !== 'slot'/, 'only in the Messenger slot\'s menu');
  assert.match(offer, /r\.id === 'messenger'/, 'the Messenger listing');
  assert.match(offer, /apSlotHome\(\)/, 'only while no app fills the slot');
  assert.match(offer, /apGetBtn\(x\)/, 'with Get');
  assert.match(src, /return apSlotOffer\(\) \+ apHead\(/, 'above Pinned');
});
