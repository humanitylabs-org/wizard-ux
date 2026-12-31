// wizard-ux issue 3341, an app's row clicked while AI Chats is the one
// thing showing keeps AI Chats, on the left (WosAppRail.beside makes the split ready, the row opens its app as ever).
// Runs the real desktop/desktop-apprail.js in a vm with a small fake page. Browser proof: tests/qa-app-beside-chats.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/desktop/desktop-apprail.js', import.meta.url), 'utf8');

function page({ tweaks = '', panel = '', saved = {}, data = {} } = {}) {
  const store = new Map([['wos.app-rail.state.v1', JSON.stringify(saved)]]), panes = { slots: ['chats', 'app'], app2: null }, view = { panel };
  const root = { dataset: { shell: 'desktop', layout: 'ai-apps', tweaks, ...data }, style: { getPropertyValue: () => '', setProperty() {}, removeProperty() {} } };
  const ids = ['notes', 'mail', 'messenger'], wins = {}, ws = ids.map((id, i) => { wins['w' + i] = { id: 'w' + i, app: 'frame', appId: id }; return { wins: ['w' + i], focus: 'w' + i }; });
  const node = id => { const i = ids.indexOf(id); return i < 0 ? null : { dataset: { ws: String(i) }, querySelector: () => null, closest: () => null }; };
  const APP = Object.fromEntries(ids.map(id => [id, { id, name: id }]));
  const ctx = {
    document: { documentElement: root, readyState: 'complete', body: { appendChild() {} }, addEventListener() {}, querySelectorAll: () => [], createElement: () => ({ style: {}, remove() {} }),
      querySelector: sel => sel.includes('data-aad-role="app"]') ? node(view.panel) : sel.includes('data-aad-role="app2"]') ? node(panes.app2) : null },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    WizDesktop: { host: { onChange: () => () => {} } }, __wux: { arrange: fn => { fn?.(); return true; }, ws, wins, cur: 0, toast() {}, openApp: a => { view.panel = a.id; return true; } },
    WizCore: { apps: () => ({ APP, APPS: Object.values(APP) }), panes: { get: () => ({ ...panes, slots: [...panes.slots] }), set: p => Object.assign(panes, p), subscribe() {} } },
    MutationObserver: class { observe() {} }, Event: class { constructor(type) { this.type = type; } }, addEventListener() {}, dispatchEvent: () => true,
    requestAnimationFrame: fn => fn(), getComputedStyle: () => ({ backgroundColor: '' }), setTimeout, Date, JSON, Object, String, Number, Array, Set, Math,
  };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  // the row's click: the split made ready, then the view's own opener
  const click = id => { const did = ctx.WosAppRail.beside(id); view.panel = id; return did; };
  return { rail: ctx.WosAppRail, click, view, state: () => JSON.parse(store.get('wos.app-rail.state.v1')), sides: () => { const s = ctx.WosAppRail.state; return [s?.left || null, s?.right || null]; } };
}

test('AI Chats alone: the app opens on the right, AI Chats stays on the left', () => {
  const p = page({ saved: { alock: 'left' } }); assert.equal(p.click('mail'), true);
  assert.deepEqual(p.sides(), ['wizard', 'mail']); assert.equal(p.rail.state.lock, null, 'a new split starts unlocked');
  p.rail.pick('notes'); assert.deepEqual(p.sides(), ['wizard', 'notes'], 'the next app replaces the right side');
});

test('nothing changes: an app showing, the narrow window, another layout or Look, AI Chats itself, an unknown app', () => {
  for (const [why, opts, id = 'mail'] of [['an app showing', { panel: 'notes' }], ['narrow', { data: { aadTabs: 'bar' } }],
    ['a Look', { data: { look: 'x' } }], ['two sidebars', { tweaks: 'wizard/two-sidebars' }], ['the phone', { data: { shell: 'mobile' } }], ['AI Chats', {}, 'wizard'], ['not installed', {}, 'nope']]) {
    const p = page(opts); assert.equal(p.rail.beside(id), false, why); assert.deepEqual(p.sides(), [null, null], why); assert.equal(p.state().chats ?? null, null, why);
  }
});

test('a split resting since the narrow window: AI Chats beside this app comes back as it was, two apps give way to AI Chats', () => {
  const was = { app2: null, chats: 'right', first: false, alock: 'left', width: null };
  const own = page({ saved: { rest: { app: 'mail', was } } }); assert.equal(own.click('mail'), false); own.rail.opened('mail');
  assert.deepEqual([own.sides(), own.rail.state.lock], [['mail', 'wizard'], 'left']);
  const two = page({ saved: { rest: { app: 'mail', was: { ...was, app2: 'notes', chats: null } } } }); assert.equal(two.click('mail'), true);
  assert.deepEqual([two.sides(), two.state().rest], [['wizard', 'mail'], null]);
});

test('a chat an app opened (its Reply) shows beside that app, never under it; the narrow window says no (tasks#9)', () => {
  const p = page({ panel: 'mail' });
  assert.equal(p.rail.withChats('mail'), true); assert.deepEqual([p.sides(), p.view.panel], [['wizard', 'mail'], 'mail']);
  assert.equal(p.rail.withChats('nope'), false);
  const n = page({ panel: 'mail', data: { aadTabs: 'bar' } }); assert.equal(n.rail.withChats('mail'), false); assert.deepEqual(n.sides(), [null, null]);
});
