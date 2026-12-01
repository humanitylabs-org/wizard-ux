// Dock position and pinned chats (wizard-ux issue 2147, switch wizard/desktop-dials, off by default): on the desktop the
// three Shell views become two dials kept on this device. Runs the real web/core/experience.js and web/core/settings.js
// together (the Look page as drawn, taps through its dispatch), and the real web/desktop/desktop-twin.js in a vm with
// the shell's names faked. Switch off: Shell view as before, no marks, no dials. On: the dials start from the view worn
// (AI apps = dock right + AI chats pinned), always wear Desks, mark html[data-dock] / [data-pinned], replace the Shell
// view picker, keep per device and let go when the switch goes off. The columns follow the pinned dial and fold.
// Browser proof (1440x900, every dial, right-click, drag, narrow window, Wizard for Mac): tests/qa-desktop-dials.cjs.
// Run: node --test tests/desktop-dials.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { read } from './fixtures/tweaks.mjs';
import { withSettingsParts } from './fixtures/settings-parts.mjs';

const tick = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
const KEY = 'wos.skin-tweaks.v1', DIALS = 'wizard/desktop-dials', DIALS_KEY = 'wos.desktop-dials.v1';

function box({ shell = 'desktop', storage = new Map(), mix = {}, views } = {}) {
  storage.set(KEY, JSON.stringify({ version: 1, preset: 'none', off: {}, mix, ...(views ? { views } : {}) }));
  const html = { dataset: { shell } };
  const s = { console, Map, Set, Date, String, URL, Event, AbortSignal, CSS: { escape: String }, setTimeout, clearTimeout, setInterval, clearInterval, JSON,
    document: { activeElement: null, documentElement: html, baseURI: 'https://box.test/wizard-os-home/', addEventListener() {}, querySelector: () => null },
    navigator: { userAgent: 'Desktop' }, location: { host: 'box.test', href: 'https://box.test/wizard-os-home/index.html', origin: 'https://box.test' },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) } };
  s.window = s; s.addEventListener = () => {}; s.dispatchEvent = () => {}; s.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
  s.WizCore = { refreshApps: async () => {} };
  s.WizChatsHost = { defaultId: () => 'wizard-chats', installed: () => [] };
  s.WosSkin = { current: 'obsidian-light', list: ['obsidian', 'obsidian-light'], families: [], familyOf: () => null };
  let active = [];
  s.WosSkinHost = { layouts: [{ id: 'ai-apps', name: 'AI apps' }], personalState: { ready: false }, get tweakState() { return active; }, layout: 'classic', setLayout() {}, setStandardLayout(id) { this.layout = id; },
    loadTweaks: async ids => { active = [...ids]; html.dataset.tweaks = ids.join(' '); } };
  s.fetch = async url => {
    const path = String(url.pathname || url).split('/wizard-os-home/')[1] || '';
    if (/^tweaks\/|^core\/(slots|core-features)\.json/.test(path)) return { ok: true, status: 200, json: async () => JSON.parse(read('web/' + path.replace(/\?.*$/, ''))) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  vm.runInNewContext(read('web/core/experience.js'), s);
  vm.runInNewContext(withSettingsParts(read('web/core/settings.js')), s);
  const root = { innerHTML: '', scrollTop: 0, dataset: {}, classList: { add() {} }, contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  const view = s.WosSettings.mount(root, { shell, live: { ok: true, onChange: () => () => {} } });
  // a tap on a Look row, as the click handler passes it to the Look feature
  const tap = dataset => view.dispatch({ classList: { contains: () => false }, closest: sel => sel === '[data-settings-feature]' ? { dataset: { settingsFeature: 'look' } } : sel.includes('[data-dial-') ? { dataset } : null });
  const look = async () => { view.focus('look'); await tick(); return root.innerHTML; };
  return { s, html, storage, tap, look, E: s.WosExperience };
}
const radios = (html, label, attr) => [...(html.match(new RegExp(`aria-label="${label}">([^]*?)</div>`))?.[1] || '').matchAll(new RegExp(`${attr}="([^"]+)" role="radio" aria-checked="(true|false)"`, 'g'))].map(m => m[1] + (m[2] === 'true' ? '*' : ''));

test('switch off: the Shell views as before, no dials, no marks', async () => {
  const b = box(); await b.E.refresh();
  const html = await b.look();
  assert.equal(b.E.dials, null);
  assert.deepEqual(radios(html, 'Shell view', 'data-desktop-view'), ['classic', 'ai-apps*']);
  assert.doesNotMatch(html, /data-desktop-dials|data-dial-/);
  assert.equal(b.html.dataset.dock, undefined); assert.equal(b.html.dataset.pinned, undefined);
  assert.equal(b.s.WosSkinHost.layout, 'ai-apps');
  await b.E.setDials({ dock: 'left' }); assert.equal(b.html.dataset.dock, undefined, 'a dial cannot move while off');
});

test('the phone never gets dials, even with the switch on', async () => {
  const b = box({ shell: 'phone', mix: { [DIALS]: true } }); await b.E.refresh();
  assert.equal(b.E.dials, null); assert.doesNotMatch(await b.look(), /data-desktop-dials|Dock position/);
  assert.equal(b.html.dataset.dock, undefined);
});

test('switch on: two dials replace Shell view, start from the view worn, wear Desks, keep per device, let go when off', async () => {
  const storage = new Map();
  const b = box({ storage, mix: { [DIALS]: true } }); await b.E.refresh();
  // AI apps (the view a fresh desktop wears) = dock right + AI chats pinned, on Desks
  assert.deepEqual({ dock: b.E.dials.dock, pinned: b.E.dials.pinned }, { dock: 'right', pinned: 'ai' });
  assert.equal(b.s.WosSkinHost.layout, 'classic', 'Desks underneath');
  assert.deepEqual([b.html.dataset.dock, b.html.dataset.pinned, b.html.dataset.deskView], ['right', 'ai', 'chats-messenger']);
  assert.match(b.html.dataset.tweaks, /wizard\/chats-messenger-view/, 'the columns come with it (bundle)');
  let html = await b.look();
  assert.doesNotMatch(html, /data-desktop-view=/, 'no Shell view picker');
  assert.deepEqual(radios(html, 'Dock position', 'data-dial-dock'), ['top', 'bottom', 'left', 'right*']);
  assert.deepEqual(radios(html, 'Pinned chats', 'data-dial-pinned'), ['none', 'ai*', 'messenger', 'both']);
  assert.deepEqual([...html.matchAll(/data-dial-preset="([^"]+)" aria-pressed="(true|false)"/g)].map(m => m[1] + (m[2] === 'true' ? '*' : '')), ['ai-apps*', 'classic', 'chats-messenger']);
  // the dials, tapped in Settings
  b.tap({ dialDock: 'bottom' }); await tick(); b.tap({ dialPinned: 'both' }); await tick();
  assert.deepEqual([b.html.dataset.dock, b.html.dataset.pinned, b.html.dataset.deskView], ['bottom', 'both', 'chats-messenger']);
  html = await b.look();
  assert.deepEqual(radios(html, 'Dock position', 'data-dial-dock'), ['top', 'bottom*', 'left', 'right']);
  b.tap({ dialPreset: 'classic' }); await tick();
  assert.deepEqual([b.html.dataset.dock, b.html.dataset.pinned, b.html.dataset.deskView], ['top', 'none', undefined], 'Desks: top, nothing pinned, no columns');
  b.tap({ dialPreset: 'chats-messenger' }); await tick();
  assert.deepEqual([b.html.dataset.dock, b.html.dataset.pinned], ['top', 'both']);
  await b.E.setDials({ dock: 'sideways', pinned: 'messenger' });
  assert.deepEqual([b.html.dataset.dock, b.html.dataset.pinned], ['top', 'messenger'], 'an unknown dock is ignored');
  assert.deepEqual(JSON.parse(storage.get(DIALS_KEY)), { dock: 'top', pinned: 'messenger', on: true }, 'kept on this device; the boot paints Desks');
  assert.equal(JSON.parse(storage.get(KEY)).views, undefined, 'the shared per-shell view is untouched');
  // a reload keeps them
  const again = box({ storage, mix: { [DIALS]: true } }); await again.E.refresh();
  assert.deepEqual([again.html.dataset.dock, again.html.dataset.pinned], ['top', 'messenger']);
  // the switch goes off (Settings, the Tracker): AI apps as before, no marks; the dials wait for next time
  await again.E.toggle(DIALS);
  assert.equal(again.E.dials, null); assert.equal(again.s.WosSkinHost.layout, 'ai-apps');
  assert.deepEqual([again.html.dataset.dock, again.html.dataset.pinned, again.html.dataset.deskView], [undefined, undefined, undefined]);
  assert.deepEqual(JSON.parse(storage.get(DIALS_KEY)), { dock: 'top', pinned: 'messenger', on: false });
});

test('the dials start from Desks (top, nothing) and from Chats + Messenger (both pinned)', async () => {
  const desks = box({ mix: { [DIALS]: true }, views: { desktop: '' } }); await desks.E.refresh();
  assert.deepEqual({ d: desks.E.dials.dock, p: desks.E.dials.pinned }, { d: 'top', p: 'none' });
  const storage = new Map([['wos.desktop-view.cm.v1', '1']]);
  const cm = box({ storage, mix: { [DIALS]: true } }); await cm.E.refresh();
  assert.deepEqual({ d: cm.E.dials.dock, p: cm.E.dials.pinned }, { d: 'top', p: 'both' });
});

/* The columns (web/desktop/desktop-twin.js): the pinned dial decides which side is pinned, and a pinned side folds. */
const twinCode = readFileSync(new URL('../web/desktop/desktop-twin.js', import.meta.url), 'utf8');
function twinWorld(pinned) {
  const calls = [], html = { dataset: { tweaks: `${DIALS} wizard/chats-messenger-view`, deskView: 'chats-messenger', ...(pinned ? { pinned } : {}) }, toggleAttribute() {} };
  const stage = { clientWidth: 1388, style: { setProperty() {}, removeProperty() {} }, querySelector: () => null, appendChild: n => n, addEventListener() {} };
  const document = { documentElement: html, activeElement: null, getElementById: () => null, createElement: () => ({}), querySelector: () => null };
  const APPS = [{ id: 'wizard', kind: 'chats', name: 'Chats', url: '' }, { id: 'messenger', kind: 'wizard', name: 'Messenger', url: '/messenger/' }];
  const APP = Object.fromEntries(APPS.map(a => [a.id, a]));
  const ctx = { window: { WizCore: {} }, document, MutationObserver: class { observe() {} }, localStorage: { getItem: () => null, setItem() {} }, setTimeout: () => 0, requestAnimationFrame: () => 0 };
  vm.createContext(ctx); vm.runInContext(twinCode, ctx);
  const desktopVars = { W: {} }, twin = { left: null, right: null, open: { left: false, right: false }, full: '', fold: { left: false, right: false } };
  let n = 0;
  const sides = () => { const p = html.dataset.pinned; return p === 'ai' ? ['left'] : p === 'messenger' ? ['right'] : p === 'none' ? [] : ['left', 'right']; };
  const part = ctx.window.WizCore.desktopParts.twin({ $$: () => [], APP, APPS, appOf: w => APP[w.appId] || APP.wizard, CHATS: { openChat() {}, openNewDraft() {}, markVisibleThreadsSeen() {}, saveDraft() {}, forget() {} }, desktopVars, esc: String, ico: () => '', mountWin: () => ({}), render: () => calls.push('render'), save() {}, stage, toast: () => calls.push('toast'), twin, twinOn: () => true, twinSides: sides, uid: () => 'w' + (++n), winTitle: () => '' });
  part.bindLate({ focusInside() {}, framePage() {}, openApp() {}, syncChatsPane() {} });
  return { part, twin, APP, html };
}

test('AI chats pinned: Chats goes to the left column, Messenger stays an app; Messenger pinned: the other way round', () => {
  const ai = twinWorld('ai');
  assert.equal(ai.part.twinOpenApp(ai.APP.wizard), true); assert.ok(ai.twin.left);
  assert.equal(ai.part.twinOpenApp(ai.APP.messenger), false, 'Messenger opens in the centre');
  assert.equal(ai.part.twinOpen('right'), null);
  const msg = twinWorld('messenger');
  assert.equal(msg.part.twinOpenApp(msg.APP.wizard), false, 'Chats opens in the centre');
  assert.equal(msg.part.twinThread('s1'), null, 'a chat too');
  assert.equal(msg.part.twinOpenApp(msg.APP.messenger), true); assert.ok(msg.twin.right);
});

test('⌥L / ⌥R fold a pinned side and open it again; never an unpinned side, never without the dials', () => {
  const both = twinWorld('both');
  both.part.twinOpen('left'); both.part.twinOpen('right');
  assert.equal(both.part.twinFold('left'), true); assert.deepEqual({ ...both.twin.fold }, { left: true, right: false });
  assert.equal(both.part.twinFold('right'), true); assert.deepEqual({ ...both.twin.fold }, { left: true, right: true });
  assert.equal(both.part.twinFold('left'), true); assert.deepEqual({ ...both.twin.fold }, { left: false, right: true });
  both.part.twinOpen('right'); assert.equal(both.twin.fold.right, false, 'opening something on a folded side unfolds it');
  const ai = twinWorld('ai'); ai.part.twinOpen('left');
  assert.equal(ai.part.twinFold('right'), false, 'the right side is not pinned');
  const cm = twinWorld(''); cm.part.twinOpen('left');
  assert.equal(cm.part.twinFold('left'), false, 'the Chats + Messenger view alone never folds');
});


/* Centred top dock (wizard-ux issue 2228, switch wizard/centre-dock, off by default; it wears the dials and the
 * Chats + Messenger view with it): one dock place, so no Dock position group and no other dock, while what this
 * device chose is kept for when the switch goes off. Browser proof (bar layout at 1280/1440/1920, right-click, drag,
 * first paint): tests/qa-centre-dock.cjs. */
const CENTRE = 'wizard/centre-dock';
test('centre dock: docks is [top], a saved left dock reads top and is kept, no Dock position group, the dock cannot move', async () => {
  const storage = new Map([[DIALS_KEY, JSON.stringify({ dock: 'left', pinned: 'both', on: true })]]);
  const b = box({ storage, mix: { [CENTRE]: true } }); await b.E.refresh();
  assert.match(b.html.dataset.tweaks, /wizard\/desktop-dials/, 'the dials come with it (bundle)');
  assert.match(b.html.dataset.tweaks, /wizard\/chats-messenger-view/, 'the columns come with it (bundle)');
  assert.deepEqual([...b.E.dials.docks], ['top']);
  assert.deepEqual([b.E.dials.dock, b.E.dials.pinned], ['top', 'both']);
  assert.deepEqual([...b.E.dials.presets.map(p => p.dock)], ['top', 'top', 'top'], 'every starting point is top');
  assert.deepEqual([b.html.dataset.dock, b.html.dataset.pinned, b.html.dataset.deskView], ['top', 'both', 'chats-messenger']);
  assert.deepEqual(JSON.parse(storage.get(DIALS_KEY)), { dock: 'left', pinned: 'both', on: true, top: true }, 'the chosen dock is kept; the boot paints top');
  const html = await b.look();
  assert.doesNotMatch(html, /Dock position|data-dial-dock/, 'no Dock position group');
  assert.match(html, /aria-label="Pinned chats"/, 'Pinned chats stays');
  assert.doesNotMatch(html, /Dock (top|left|right|bottom) ·/, 'the starting points do not name a dock');
  await b.E.setDials({ dock: 'right' });
  assert.equal(b.html.dataset.dock, 'top', 'a dock move is ignored');
  b.tap({ dialPreset: 'ai-apps' }); await tick();
  assert.deepEqual([b.html.dataset.dock, b.html.dataset.pinned], ['top', 'ai'], 'AI apps starts at the top too');
  assert.deepEqual(JSON.parse(storage.get(DIALS_KEY)), { dock: 'left', pinned: 'ai', on: true, top: true });
  // the switch goes off: the dials as before, the kept dock comes back
  await b.E.toggle(CENTRE);
  assert.doesNotMatch(b.html.dataset.tweaks || '', /wizard\/centre-dock/);
  assert.equal(b.E.dials, null, 'the dials came with it and go with it');
  assert.equal(b.html.dataset.dock, undefined);
  assert.deepEqual(JSON.parse(storage.get(DIALS_KEY)), { dock: 'left', pinned: 'ai', on: false }, 'the kept dock waits; the boot no longer paints top');
});

test('centre dock off, dials on: four dock places exactly as before', async () => {
  const storage = new Map([[DIALS_KEY, JSON.stringify({ dock: 'left', pinned: 'both', on: true, top: true })]]);
  const b = box({ storage, mix: { [DIALS]: true } }); await b.E.refresh();
  assert.deepEqual([...b.E.dials.docks], ['top', 'bottom', 'left', 'right']);
  assert.equal(b.html.dataset.dock, 'left', 'the kept dock is worn again');
  assert.deepEqual(JSON.parse(storage.get(DIALS_KEY)), { dock: 'left', pinned: 'both', on: true }, 'the boot paints the kept dock again');
  assert.deepEqual(radios(await b.look(), 'Dock position', 'data-dial-dock'), ['top', 'bottom', 'left*', 'right']);
});
