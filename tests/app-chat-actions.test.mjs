// App chats: the app's own quick actions (wizard-ux issue 2629, on for everyone). An app
// hands Wizard up to 4 { label, prompt } (WizardApp.chat.setActions, core/app-services.js); a new chat over that app's
// window draws only those, in order, or no row at all (core/chats-status.js quickLinksHtml); every other new chat keeps
// the generic links. Runs the real files in a vm; the paint, tap and send run in a real browser in
// tests/qa-app-chat-actions.cjs (phone shell and an app's home-screen page, two skins).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withServicesParts } from './fixtures/app-services-parts.mjs';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// A chip's label is its full words (the main row's second chip also carries a short label, wizard-ux issue 3005).
const chips = html => [...html.matchAll(/<button type="button" data-chquick="([^"]*)">(?:<span class="q-full">)?([^<]*)/g)].map(m => [m[2], m[1].replace(/&#39;/g, "'")]);
const GENERIC = [['Catch me up', 'catch me up'], ['What’s waiting on me', "What's waiting on me?"], ['Plan my day', 'Plan my day']];

// core/chats-status.js with given hosted windows and declared actions per app.
function status({ hosted = ['w-cal', 'w-notes'], acts = {} } = {}) {
  const window = { WizCore: { chatsParts: {} }, WizConfig: {}, WizAppServices: { chatActions: app => acts[app] || [] } };
  const document = { documentElement: { dataset: { tweaks: 'wizard/other' } } };
  vm.runInNewContext(fs.readFileSync(new URL('../web/core/chats-status.js', import.meta.url), 'utf8'), { window, document, globalThis: window, Date });
  return window.WizCore.chatsParts.status({ agentName: () => 'Wizard', agentRec: () => null, AGS: () => null, esc, H: {}, handledNow: () => 0, isHosted: id => hosted.includes(id), isWorking: () => false });
}
const CAL = { id: 'w-cal', appId: 'qa-calendar' }, NOTES = { id: 'w-notes', appId: 'qa-notes' }, MAIN = { id: 'w-chats', appId: 'chats' };
const TWO = [{ label: 'What’s next today', prompt: 'What is next on my calendar today?' }, { label: 'Find a free hour', prompt: 'Find me a free hour this week' }];

test('a new chat over an app draws exactly its declared actions, in order, tagged Quick actions', () => {
  const S = status({ acts: { 'qa-calendar': TWO } });
  const html = S.quickLinksHtml(CAL, '');
  assert.deepEqual(chips(html), TWO.map(a => [a.label, a.prompt]));
  assert.match(html, /^<div class="ch-quick" role="group" aria-label="Quick actions">/);
});

test('an app that declares none draws no row and no placeholder; another app\'s actions never cross', () => {
  const S = status({ acts: { 'qa-calendar': TWO } });
  assert.equal(S.quickLinksHtml(NOTES, ''), '');
  assert.equal(status({ acts: {} }).quickLinksHtml(CAL, ''), '');
});

// Main versus routed threads: a routed agent's new chat (host-profile, container, restricted: its TAG) never had quick
// links and gets no app actions either, over an app or not; only the main agent's new chat changes.
const ROUTED = ['philosopher-host-profile', 'coder-container', 'private-restricted'];
test('main versus routed: the main agent\'s new chat over an app draws the app\'s actions; a routed agent\'s draws none', () => {
  const S = status({ acts: { 'qa-calendar': TWO } });
  assert.deepEqual(chips(S.quickLinksHtml(CAL, '')), TWO.map(a => [a.label, a.prompt]));
  assert.deepEqual(chips(S.quickLinksHtml(MAIN, '')), GENERIC);
  for (const tag of ROUTED) for (const w of [CAL, NOTES, MAIN]) assert.equal(S.quickLinksHtml(w, tag), '', `${tag} over ${w.appId}`);
  assert.deepEqual(chips(status().quickLinksHtml(undefined)), GENERIC);
});

// core/app-services.js: what an app declares, per app id.
const services = withServicesParts(fs.readFileSync(new URL('../web/core/app-services.js', import.meta.url), 'utf8'));
function host() {
  const location = new URL('https://wizard.example/wizard-os-home/');
  const root = { dataset: { shell: 'phone', tweaks: '' } };
  const apps = [{ id: 'qa-calendar', name: 'Calendar', kind: 'wizard', url: '/qa-calendar/' }, { id: 'qa-notes', name: 'Notes', kind: 'wizard', url: '/qa-notes/' }];
  const events = [];
  const window = { WizCore: { apps: () => ({ APPS: apps }), workspaceNav: { setCount() {} } }, dispatchEvent: e => { if (e.type === 'wizard:app-chat-actions') events.push(e.detail.appId); } };
  class MutationObserver { observe() {} disconnect() {} }
  vm.runInNewContext(services, { window, location, URL, MutationObserver, CSS: { escape: s => s }, addEventListener() {}, setInterval() {}, setTimeout, clearTimeout, document: { hidden: false, readyState: 'loading', documentElement: root, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}) }, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } }, navigator: {}, JSON });
  const S = window.WizAppServices;
  const open = app => {
    const child = { location: new URL(app.url, location), document: {}, addEventListener() {}, postMessage() {} };
    const frame = { tagName: 'IFRAME', src: child.location.href, isConnected: true, contentWindow: child, hasAttribute: () => false, toggleAttribute() {}, addEventListener() {}, removeEventListener() {}, closest: () => null, dataset: {} };
    child.frameElement = frame;
    const detach = S.attach(frame, { appId: app.id, path: app.url, isVisible: () => true });
    return { service: S.connect(child, {}), detach };
  };
  return { S, events, cal: open(apps[0]), notes: open(apps[1]) };
}

test('an app declares up to 4 actions; Wizard keeps them under that app only, cleaned, and null or [] takes them away', () => {
  const { S, events, cal, notes } = host();
  assert.equal(cal.service.chat.setActions([{ label: '  What’s\nnext ', prompt: ' What is next? ' }, TWO[1]]), true);
  assert.deepEqual(JSON.parse(JSON.stringify(S.chatActions('qa-calendar'))), [{ label: 'What’s next', prompt: 'What is next?' }, TWO[1]]);
  assert.deepEqual([...S.chatActions('qa-notes')], []);
  assert.deepEqual([...S.chatActions('nope')], []);
  assert.throws(() => notes.service.chat.setActions([1, 2, 3, 4, 5].map(n => ({ label: 'a' + n, prompt: 'b' }))), /up to 4/);
  for (const bad of [[{ label: '', prompt: 'x' }], [{ label: 'x', prompt: '' }], [{ label: 'x'.repeat(41), prompt: 'x' }], [{ label: 'x', prompt: 'x'.repeat(2001) }], 'x']) assert.throws(() => notes.service.chat.setActions(bad));
  assert.deepEqual([...S.chatActions('qa-notes')], []);
  assert.equal(cal.service.chat.setActions(null), true); assert.deepEqual([...S.chatActions('qa-calendar')], []);
  cal.service.chat.setActions(TWO); cal.service.chat.setActions([]); assert.deepEqual([...S.chatActions('qa-calendar')], []);
  // every change tells the open chats (core/chats.js redraws a new chat over that app); a refused list changes nothing
  assert.deepEqual(events, ['qa-calendar', 'qa-calendar', 'qa-calendar', 'qa-calendar']);
});

test('the page\'s actions go when its window goes', () => {
  const { S, events, cal } = host();
  assert.equal(cal.service.chat.setActions(TWO), true);
  cal.detach(); assert.deepEqual([...S.chatActions('qa-calendar')], []);
  assert.deepEqual(events, ['qa-calendar', 'qa-calendar'], 'set, then gone with its window');
});
