// Regression for wizard-ux issue 3236 (James and Robert, 22 Dec 2026, Robert: "it should open this on the left and lock
// it to the left"): in a split, Lock left / Lock right in an app's right-click menu in the Apps column opens that app on
// that side and locks the side, in one step; an app on the other side moves over; Unlock only unlocks. Before, the
// entry only locked whatever was already showing. Runs the real desktop/desktop-apprail.js in a vm with a small fake
// page (the view's app panel, its second app and AI chats' side). Browser proof: tests/qa-app-rail.cjs (QA_ONLY=lock).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/desktop/desktop-apprail.js', import.meta.url), 'utf8');
const IDS = ['messenger', 'calendar', 'money'];

// AI chats | Messenger to start: AI chats on the left, Messenger as the view's app panel
function page() {
  const store = new Map(), panes = { slots: ['chats', 'app'], app2: null };
  const style = { getPropertyValue: () => '', setProperty() {}, removeProperty() {} };
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', appRailChats: 'left' }, style };
  const wins = {}, ws = IDS.map((id, i) => { wins['w' + i] = { id: 'w' + i, app: 'frame', appId: id }; return { wins: ['w' + i], focus: 'w' + i }; });
  const view = { panel: 0 };
  const node = i => i == null || i < 0 ? null : { dataset: { ws: String(i) }, querySelector: () => null, closest: () => null };
  const doc = {
    documentElement: root, readyState: 'complete', body: { appendChild() {} }, addEventListener() {}, querySelectorAll: () => [],
    querySelector: sel => sel.includes('data-aad-role="app"]') ? node(view.panel) : sel.includes('data-aad-role="app2"]') ? node(IDS.indexOf(panes.app2)) : null,
    createElement: () => ({ style: {}, remove() {} }),
  };
  const APP = Object.fromEntries(IDS.map(id => [id, { id, name: id }]));
  const ctx = {
    document: doc, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    __wux: { arrange: fn => { fn?.(); return true; }, ws, wins, cur: 0, toast() {}, openApp: a => { view.panel = IDS.indexOf(a.id); return true; } },
    WizCore: { apps: () => ({ APP, APPS: Object.values(APP) }), panes: { get: () => ({ ...panes, slots: [...panes.slots] }), set: p => Object.assign(panes, p), subscribe() {} } },
    MutationObserver: class { observe() {} },
    Event: class { constructor(type) { this.type = type; } },
    addEventListener() {}, dispatchEvent: () => true,
    requestAnimationFrame: fn => fn(), getComputedStyle: () => ({ backgroundColor: '' }), setTimeout, Date, JSON, Object, String, Number, Array, Set, Math,
  };
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(src, ctx);
  const rail = ctx.WosAppRail;
  const act = (id, key) => { const a = [...rail.columnActs(id)].find(x => x.key === key); assert.ok(a, `${id}: ${key} in ${rail.columnActs(id).map(x => x.label)}`); return a; };
  const now = () => { const s = rail.state; return [s.left, s.right, s.lock]; };
  return { rail, act, now };
}

test('AI chats | Messenger: Calendar › Lock left opens Calendar on the left and locks it', () => {
  const p = page();
  assert.deepEqual(p.now(), ['wizard', 'messenger', null]);
  assert.equal(p.rail.state.front, 'wizard');
  const a = p.act('calendar', 'lock-left');
  assert.equal(a.label, 'Lock left');
  a.run();
  assert.deepEqual(p.now(), ['calendar', 'messenger', 'left'], 'Calendar | Messenger, left locked');
  assert.equal(p.rail.state.front, 'calendar', 'what is in front on the left, also alone');
  assert.equal(p.rail.state.next, 'right', 'a later column click fills the right');
  p.rail.pick('money');
  assert.deepEqual(p.now(), ['calendar', 'money', 'left'], 'the click replaced the right, not Calendar');
});

test('Lock right opens the clicked app on the right and locks it; later clicks fill the left', () => {
  const p = page();
  p.act('calendar', 'lock-right').run();
  assert.deepEqual(p.now(), ['wizard', 'calendar', 'right'], 'AI chats | Calendar, right locked');
  p.rail.pick('money');
  assert.deepEqual(p.now(), ['money', 'calendar', 'right'], 'the click filled the left');
});

test('an app on the other side moves over and is locked there; one lock at a time', () => {
  const p = page();
  p.act('messenger', 'lock-left').run();
  assert.deepEqual(p.now(), ['messenger', 'wizard', 'left'], 'Messenger moved to the left, AI chats to the right');
  p.act('wizard', 'lock-right').run();
  assert.deepEqual(p.now(), ['messenger', 'wizard', 'right'], 'AI chats already on the right: only locked there');
});

test('the app on the locked side shows Unlock left, which only unlocks', () => {
  const p = page();
  p.act('calendar', 'lock-left').run();
  const u = p.act('calendar', 'lock-left');
  assert.equal(u.label, 'Unlock left');
  u.run();
  assert.deepEqual(p.now(), ['calendar', 'messenger', null], 'unlocked, nothing moved');
  p.act('money', 'lock-left').run();
  assert.deepEqual(p.now(), ['money', 'messenger', 'left'], 'Money on the left, locked');
  const m = p.act('messenger', 'lock-left');
  assert.equal(m.label, 'Unlock left', 'any app\'s menu offers Unlock left while the left is locked');
  m.run();
  assert.deepEqual(p.now(), ['money', 'messenger', null], 'only unlocked: Messenger stayed on the right');
});

test('the header lock (WosAppRail.lock) still locks the side as it is, opening nothing', () => {
  const p = page();
  p.rail.lock('left');
  assert.deepEqual(p.now(), ['wizard', 'messenger', 'left']);
});
