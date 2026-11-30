// Chats on its own home-screen icon (humanitylabs-org/wizard-os#1103, switch wizard/chats-home-icon, off by default).
// Runs the real web/core/home-screen-apps.js and the real pin check the Android app evaluates
// (HomeScreenShortcuts.java), in vm. The whole flow in a real browser: tests/qa-chats-home-icon.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('../', import.meta.url).pathname;
const read = f => fs.readFileSync(root + f, 'utf8');
const SWITCH = 'wizard/chats-home-icon';
const CHATS = { id: 'wizard', kind: 'chats', name: 'Chats' };
const NOTES = { id: 'notes', kind: 'wizard', name: 'Notes', url: '/notes/' };

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.style = {}; this.isConnected = true; this.classList = { add() {}, contains: () => true }; this.events = new Map(); }
  addEventListener(t, fn) { const l = this.events.get(t) || []; l.push(fn); this.events.set(t, l); }
  append(...e) { this.children.push(...e); } appendChild(e) { this.append(e); } remove() { this.isConnected = false; } setAttribute() {}
  querySelector(sel) { if (sel === '.sgi') return null; return this.children.find(e => e.isConnected && e.tag === sel) || this.children.map(e => e.querySelector?.(sel)).find(Boolean); }
}
function shell({ on = false, port = true, mode = false, status = { status: 'ready' } } = {}) {
  const messages = [], body = new El('body');
  const document = { documentElement: { dataset: { tweaks: on ? `wizard/other ${SWITCH}` : 'wizard/other' } }, body,
    createElement: tag => { const e = new El(tag); if (tag === 'canvas') { e.getContext = () => ({ fillRect() {}, fillText() {} }); e.toDataURL = () => 'data:image/png;base64,fixture'; } return e; } };
  const policy = { mode, validId: id => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(id), isShell: u => u.startsWith('/wizard-os-home'), within: () => true, displayName: a => a.name };
  const window = { WizHomeScreenPolicy: policy, WizSigil: { box: () => '', of: () => ({ color: '#C1AAFF', letter: 'C' }) } };
  if (port) window.wizardHomeScreenPort = { postMessage(raw) { const d = JSON.parse(raw); messages.push(d); this.onmessage({ data: JSON.stringify({ requestId: d.requestId, ...(d.op === 'pin' ? { status: 'pending' } : status) }) }); } };
  const ctx = vm.createContext({ window, document, URL, location: { origin: 'https://box.example' }, performance: { now: () => 0 }, navigator: { userActivation: { isActive: true }, vibrate() {} },
    setTimeout: () => 0, clearTimeout() {}, addEventListener: (t, fn) => { window[t] = fn; } });
  vm.runInContext(read('web/core/home-screen-apps.js'), ctx);
  return { window, document, body, messages };
}
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

test('switch off: Chats is not offered a home-screen icon (today), other apps unchanged', () => {
  const { window } = shell({ on: false });
  assert.equal(window.WizHomeScreenApps.canOffer(CHATS), false);
  assert.equal(window.WizHomeScreenApps.canOffer(NOTES), true);
});
test('switch on: Chats is offered inside the Android app only, never in a plain browser or a pinned window', () => {
  assert.equal(shell({ on: true }).window.WizHomeScreenApps.canOffer(CHATS), true);
  assert.equal(shell({ on: true, port: false }).window.WizHomeScreenApps.canOffer(CHATS), false, 'a plain browser has no Chats page to save');
  assert.equal(shell({ on: true, mode: true }).window.WizHomeScreenApps.canOffer(CHATS), false, 'not from a home-screen window');
  // Only the real Chats: another kind:'chats' tile (an agent's Chats) or a look-alike id is never pinned this way.
  assert.equal(shell({ on: true }).window.WizHomeScreenApps.canOffer({ id: 'agent:x', kind: 'chats', name: 'X' }), false);
  assert.equal(shell({ on: true }).window.WizHomeScreenApps.canOffer({ id: 'wizard', kind: 'wizard', name: 'Chats' }), false);
  assert.equal(shell({ on: true }).window.WizHomeScreenApps.canOffer(NOTES), true);
});
test('switch on: the sheet asks the Android app to pin Chats (app id wizard) with its name and icon', async () => {
  const f = shell({ on: true, status: { status: 'ready', chats: true } });
  assert.equal(f.window.WizHomeScreenApps.offer(CHATS), true); await settle();
  const button = f.body.children[0].querySelector('button');
  assert.equal(button.textContent, 'Add to home screen'); assert.equal(button.disabled, false);
  button.onclick({ isTrusted: true }); await settle();
  const pin = f.messages.filter(m => m.op === 'pin');
  assert.deepEqual(pin.map(m => [m.appId, m.name, m.icon]), [['wizard', 'Chats', 'data:image/png;base64,fixture']]);
});
test('an Android app from before this change: the sheet says to update instead of failing', async () => {
  const f = shell({ on: true, status: { status: 'ready' } });
  f.window.WizHomeScreenApps.offer(CHATS); await settle();
  const button = f.body.children[0].querySelector('button');
  assert.equal(button.textContent, 'Update the Wizard app to add Chats'); assert.equal(button.disabled, true);
  // Every other app keeps today's sheet on that same Android app.
  const g = shell({ on: true, status: { status: 'ready' } });
  g.window.WizHomeScreenApps.offer(NOTES); await settle();
  assert.equal(g.body.children[0].querySelector('button').textContent, 'Add to home screen');
});

// The pin check the Android app runs in the page before it asks the launcher (HomeScreenShortcuts.java).
const java = read('android/app/src/main/java/ai/wizards/os/HomeScreenShortcuts.java');
function nativeCheck(app, { kind, canOffer, pendingId = app, registered = true }) {
  const block = java.split('String activation = ')[1]?.split('view.evaluateJavascript(activation,')[0];
  assert.ok(block, 'the native pin expression exists');
  const expr = vm.runInNewContext(block.trim().replace(/;\s*$/, '').replace(/JSONObject\.quote\(app\)/g, 'JSON.stringify(app)'), { app });
  const a = registered ? { id: app, kind, ...(kind === 'wizard' ? { url: `/${app}/` } : {}) } : null;
  const ctx = { navigator: { userActivation: { isActive: true } }, WizHomeScreenApps: { state: { pending: true, appId: pendingId }, canOffer: () => canOffer },
    WizHomeScreenPolicy: { isShell: () => false, within: () => true }, WizCore: { apps: () => ({ APP: a ? { [app]: a } : {} }) } };
  ctx.window = ctx;
  return vm.runInNewContext(expr, ctx);
}
test('Android pin check: Chats only while the page offers it (switch on), apps as before', () => {
  assert.equal(nativeCheck('wizard', { kind: 'chats', canOffer: true }), true);
  assert.equal(nativeCheck('wizard', { kind: 'chats', canOffer: false }), false, 'switch off: refused');
  assert.equal(nativeCheck('wizard', { kind: 'chats', canOffer: true, pendingId: 'notes' }), false, 'not the sheet in front');
  assert.equal(nativeCheck('notes', { kind: 'wizard', canOffer: false }), true, 'an app page is unchanged');
  assert.equal(nativeCheck('notes', { kind: 'wizard', canOffer: false, registered: false }), false);
  assert.equal(nativeCheck('agent-x', { kind: 'chats', canOffer: true }), false, 'only Chats itself');
});

